import { Prisma } from "@prisma/client";
import { getTransitionChangeType, normalizeForComparison } from "@/lib/change-history";
import {
  compareLawVersionsChronologically,
  lawVersionOrderByAscending,
  lawVersionOrderByDescending,
} from "@/lib/law-version-order";
import { fragmentPlace, lowerFirst, splitArticleTitle, splitFragmentNumber } from "@/lib/fragment-layout";
import { PUBLIC_LAW_SLUG, PUBLIC_VERSION_STATUSES } from "@/lib/law-scope";
import { PUBLIC_READER_STATUSES } from "@/lib/publication-policy";
import { prisma } from "@/lib/prisma";
import {
  BoundedMemoryCache,
  getPublicReaderCacheMarker,
} from "@/lib/reader-cache";
import { extractLawReferences, type LawReference } from "@/lib/law-references";
import {
  formatRewordedNote,
  loadPublicMaterials,
  selectNormMaterials,
  type NormMaterials,
} from "@/lib/norm-materials";
import {
  makeSafeSourceLink,
  parseSafeSourceLinks,
  type SafeSourceLink,
} from "@/lib/source-links";
import {
  buildFullTextSnippet,
  buildTextDiffSummary,
  type DiffSegment,
} from "@/lib/text-diff";
import { formatVersionLabel, getNextEffectiveTime, isNotYetInForce } from "@/lib/version-label";

type FragmentChangeStatus = "current" | "unchanged" | "changed" | "deleted";

export type ReaderChangeHistoryEntry = {
  changeId: string;
  status: "introduced" | "changed" | "deleted";
  stableId: string;
  fromVersionId: string;
  toVersionId: string;
  versionId: string;
  versionLabel: string;
  previousVersionLabel: string | null;
  /** As the source prints them: "04.08.2023 N 457-ФЗ". Empty when it names none. */
  amendingLaws: string[];
  /** Where the same words stood before this change, or stand after it, under another number. */
  movedWith: string | null;
  beforeSnippet: string | null;
  afterSnippet: string | null;
  beforeSegments: DiffSegment[];
  afterSegments: DiffSegment[];
  hasPublishedExplanation: boolean;
  reason: string;
  purpose: string;
  practicalMeaning: string;
  sourceLinks: SafeSourceLink[];
};

export type ReaderCommentBlock = {
  title: string;
  text: string;
  /** What the authors of this block cited, without repeats. */
  sourceLinks: SafeSourceLink[];
};

export type ReaderFragment = {
  id: string;
  stableId: string;
  parentStableId: string | null;
  type: string;
  title: string;
  text: string;
  changeStatus: FragmentChangeStatus;
  changeHistory: ReaderChangeHistoryEntry[];
  blocks: ReaderCommentBlock[];
  /** References to other federal laws, extracted from this fragment's official text only. */
  references: LawReference[];
};

/**
 * Materials about an article as a whole. An article with parts is not a fragment the reader prints,
 * only a heading, so what was written about it is carried separately.
 */
export type ReaderArticleMaterials = {
  id: string;
  stableId: string;
  title: string;
  blocks: ReaderCommentBlock[];
};

export type ReaderTocItem = {
  id: string;
  stableId: string;
  parentStableId: string | null;
  title: string;
  type: string;
};

export type ReaderVersion = {
  id: string;
  title: string;
  label: string;
  effectiveDate: string | null;
  sourceLink: SafeSourceLink | null;
  sourceName: string | null;
  sourceRetrievedAt: string | null;
  status: string;
  isCurrent: boolean;
  /** Takes effect after the moment the snapshot was built. */
  notYetInForce: boolean;
};

export type ReaderData = {
  isDemo: boolean;
  versions: ReaderVersion[];
  selectedVersionId: string | null;
  currentVersionId: string | null;
  selectedVersionLabel: string | null;
  toc: ReaderTocItem[];
  fragments: ReaderFragment[];
  articleMaterials: ReaderArticleMaterials[];
  changeSummary: {
    introduced: number;
    unchanged: number;
    changed: number;
    deleted: number;
  };
};

type ReaderDbFragment = {
  anchor: string;
  id: string;
  parentId: string | null;
  stableId: string;
  text: string;
  title: string | null;
  type: string;
};

type ReaderDbChangeExplanation = {
  fromVersionId: string;
  practicalMeaning: string | null;
  purpose: string | null;
  reason: string | null;
  sourceLinks: string | null;
  stableId: string;
  toVersionId: string;
};

type ReaderHistoryFragment = {
  amendedBy: string[];
  stableId: string;
  text: string;
  title: string | null;
  type: string;
};

type ReaderArticleHeading = {
  amendedBy: string[];
  lawVersionId: string;
  stableId: string;
  title: string | null;
};

type ReaderTextFragment = {
  text: string;
};

type ReaderCacheEntry = {
  data: ReaderData;
  marker: number;
  /** When the next edition takes effect: the snapshot's labels and flags go stale then. */
  validUntil: number | null;
};

type ReaderVersionRecord = {
  createdAt: Date;
  effectiveDate: Date | null;
  id: string;
  sourceName: string | null;
  sourceRetrievedAt: Date | null;
  sourceUrl: string | null;
  status: string;
  title: string;
};

type ReaderLawRecord = {
  currentVersion: ReaderVersionRecord | null;
  id: string;
  title: string;
  versions: ReaderVersionRecord[];
};

const readerDataCache = new BoundedMemoryCache<ReaderCacheEntry>();
let lastReaderCacheMarker: number | null = null;

export async function getReaderData(requestedVersionId?: string): Promise<ReaderData> {
  if (!process.env.DATABASE_URL) {
    return getDemoReaderData();
  }

  const marker = await getPublicReaderCacheMarker();
  if (lastReaderCacheMarker !== null && lastReaderCacheMarker !== marker) {
    readerDataCache.clear();
  }
  lastReaderCacheMarker = marker;

  const selection = await getReaderVersionSelection(requestedVersionId);
  if (!selection) {
    return getDemoReaderData();
  }

  const cacheKey = selection.selectedVersion.id;
  const cached = readerDataCache.get(cacheKey);
  const now = new Date();
  if (cached && isReaderCacheEntryFresh(cached, marker, now)) {
    return cached.data;
  }

  try {
    const data = await getReaderDataFromDatabase(selection, now);
    readerDataCache.set(cacheKey, {
      data,
      marker,
      validUntil: getNextEffectiveTime(
        selection.versions.map((version) => version.effectiveDate),
        now,
      ),
    });
    return data;
  } catch (error) {
    const fallback = getSafeReaderDataCacheFallback({
      cacheKey,
      cached,
      marker,
    });
    if (fallback) {
      return fallback;
    }

    throw error;
  }
}

export function isReaderCacheEntryFresh(
  entry: Pick<ReaderCacheEntry, "marker" | "validUntil">,
  marker: number,
  now: Date,
) {
  return entry.marker === marker && (entry.validUntil === null || now.getTime() < entry.validUntil);
}

export function clearReaderDataMemoryCache() {
  readerDataCache.clear();
  lastReaderCacheMarker = null;
}

export function getReaderDataMemoryCacheState() {
  return readerDataCache.state();
}

export function getSafeReaderDataCacheFallback({
  cacheKey,
  cached,
  marker,
}: {
  cacheKey: string | null;
  // Expiry is deliberately ignored here: with the database down, a snapshot whose "not yet in
  // force" labels went stale is still better than an error page.
  cached: Pick<ReaderCacheEntry, "data" | "marker"> | undefined;
  marker: number;
}) {
  if (!cacheKey || cached?.marker !== marker) {
    return null;
  }

  return cached.data;
}

async function getReaderVersionSelection(requestedVersionId?: string) {
  const law = await prisma.law.findUnique({
    where: { slug: PUBLIC_LAW_SLUG },
    select: {
      id: true,
      title: true,
      currentVersion: {
        select: readerVersionSelect,
      },
      versions: {
        where: { status: { in: [...PUBLIC_VERSION_STATUSES] } },
        orderBy: lawVersionOrderByDescending,
        select: readerVersionSelect,
      },
    },
  });

  const currentVersion = law?.currentVersion ?? null;
  const versions = (law?.versions ?? []).filter((version) => !isDemoVersion(version.title));
  const selectedVersionId = resolveReaderVersionCacheKey({
    currentVersionId: currentVersion?.id ?? null,
    requestedVersionId,
    versionIds: versions.map((version) => version.id),
  });
  const selectedVersion = versions.find((version) => version.id === selectedVersionId) ?? null;

  if (!law || !selectedVersion) {
    return null;
  }

  return { law, versions, currentVersion, selectedVersion };
}

export function resolveReaderVersionCacheKey({
  currentVersionId,
  requestedVersionId,
  versionIds,
}: {
  currentVersionId: string | null;
  requestedVersionId?: string;
  versionIds: string[];
}) {
  if (requestedVersionId && versionIds.includes(requestedVersionId)) {
    return requestedVersionId;
  }

  if (currentVersionId && versionIds.includes(currentVersionId)) {
    return currentVersionId;
  }

  return versionIds[0] ?? null;
}

async function getReaderDataFromDatabase(
  {
    currentVersion,
    law,
    selectedVersion,
    versions,
  }: {
    currentVersion: ReaderVersionRecord | null;
    law: ReaderLawRecord;
    selectedVersion: ReaderVersionRecord;
    versions: ReaderVersionRecord[];
  },
  now: Date,
): Promise<ReaderData> {
  const fragments = await prisma.lawFragment.findMany({
    where: { lawVersionId: selectedVersion.id },
    orderBy: { order: "asc" },
  });

  if (fragments.length === 0) {
    return getDemoReaderData();
  }

  const currentFragments =
    currentVersion && currentVersion.id !== selectedVersion.id
      ? await prisma.lawFragment.findMany({
          where: { lawVersionId: currentVersion.id },
          orderBy: { order: "asc" },
        })
      : fragments;
  const stableIdsById = new Map(fragments.map((fragment) => [fragment.id, fragment.stableId]));
  const currentFragmentsByStableId = new Map(
    currentFragments.map((fragment) => [fragment.stableId, fragment]),
  );
  const displayFragments = selectDisplayFragments(fragments);
  const displayStableIds = displayFragments.map((fragment) => fragment.stableId);
  const [historyVersions, articleHeadings, changeExplanations, materials] = await Promise.all([
    prisma.lawVersion.findMany({
      where: {
        id: { in: versions.map((version) => version.id) },
      },
      orderBy: lawVersionOrderByAscending,
      select: {
        createdAt: true,
        effectiveDate: true,
        id: true,
        title: true,
        fragments: {
          // The full text of an article repeats its parts, and all editions of it are megabytes.
          where: { OR: [{ type: { not: "article" } }, { stableId: { in: displayStableIds } }] },
          select: {
            amendedBy: true,
            stableId: true,
            text: true,
            title: true,
            type: true,
          },
        },
      },
    }),
    prisma.lawFragment.findMany({
      where: { type: "article", lawVersionId: { in: versions.map((version) => version.id) } },
      select: { amendedBy: true, lawVersionId: true, stableId: true, title: true },
    }),
    prisma.fragmentChangeExplanation.findMany({
      where: {
        status: PUBLIC_READER_STATUSES.changeExplanation,
        stableId: { in: displayStableIds },
        fromVersion: { lawId: law.id },
        toVersion: { lawId: law.id },
      },
    }),
    loadPublicMaterials(law.id),
  ]);
  const changeHistoriesByStableId = buildChangeHistoriesByStableId(
    historyVersions,
    articleHeadings,
    changeExplanations,
    displayStableIds,
    now,
  );

  const isCurrent = selectedVersion.id === currentVersion?.id;
  const materialsOf = (fragment: ReaderDbFragment) =>
    selectNormMaterials(materials, fragment, selectedVersion, { isCurrent, now });
  const displayIds = new Set(displayFragments.map((fragment) => fragment.id));

  return {
    isDemo: law?.title.includes("DEMO DATA") ?? false,
    versions: versions.map((version) => ({
      id: version.id,
      title: version.title,
      label: formatVersionLabel(version.title, version.effectiveDate, now),
      effectiveDate: version.effectiveDate?.toISOString() ?? null,
      sourceLink: makeSafeSourceLink(version.sourceUrl, version.sourceName),
      sourceName: version.sourceName ?? null,
      sourceRetrievedAt: version.sourceRetrievedAt?.toISOString() ?? null,
      status: version.status,
      isCurrent: version.id === currentVersion?.id,
      notYetInForce: isNotYetInForce(version.effectiveDate, now),
    })),
    selectedVersionId: selectedVersion?.id ?? null,
    currentVersionId: currentVersion?.id ?? null,
    selectedVersionLabel: selectedVersion
      ? formatVersionLabel(selectedVersion.title, selectedVersion.effectiveDate, now)
      : null,
    toc: buildToc(fragments),
    fragments: displayFragments.map((fragment) =>
      mapReaderFragment({
        currentFragment: currentFragmentsByStableId.get(fragment.stableId) ?? null,
        currentVersionId: currentVersion?.id ?? null,
        fragment,
        materials: materialsOf(fragment),
        changeHistory: changeHistoriesByStableId.get(fragment.stableId) ?? [],
        selectedVersionId: selectedVersion?.id ?? null,
        stableIdsById,
      }),
    ),
    articleMaterials: fragments
      .filter((fragment) => fragment.type === "article" && !displayIds.has(fragment.id))
      .map((fragment) => ({
        id: fragment.anchor,
        stableId: fragment.stableId,
        title: formatFragmentTitle(fragment.title, fragment.stableId),
        blocks: buildCommentBlocks(materialsOf(fragment)),
      }))
      .filter((article) => article.blocks.length > 0),
    changeSummary: summarizeChanges(
      displayFragments,
      currentFragmentsByStableId,
      countIntroducedDisplayFragments(displayFragments, currentFragments),
      {
        currentVersionId: currentVersion?.id ?? null,
        selectedVersionId: selectedVersion?.id ?? null,
      },
    ),
  };
}

const readerVersionSelect = Prisma.validator<Prisma.LawVersionSelect>()({
  createdAt: true,
  effectiveDate: true,
  id: true,
  sourceName: true,
  sourceRetrievedAt: true,
  sourceUrl: true,
  status: true,
  title: true,
});

function isDemoVersion(title: string) {
  return title.toUpperCase().includes("DEMO DATA");
}

function getDemoReaderData(): ReaderData {
  return {
    isDemo: true,
    versions: [],
    selectedVersionId: null,
    currentVersionId: null,
    selectedVersionLabel: "DEMO DATA",
    toc: [
      {
        id: "63fz.article_1",
        stableId: "63fz.article_1",
        parentStableId: null,
        title: "Статья 1. Сфера действия",
        type: "article",
      },
      {
        id: "63fz.article_2.part_1",
        stableId: "63fz.article_2.part_1",
        parentStableId: "63fz.article_2",
        title: "Статья 2, часть 1. Основные понятия",
        type: "part",
      },
    ],
    fragments: [
      {
        id: "63fz.article_1",
        stableId: "63fz.article_1",
        parentStableId: null,
        type: "article",
        title: "Статья 1. Сфера действия",
        text: "DEMO DATA: здесь будет неизменяемый официальный текст выбранной версии закона.",
        changeStatus: "current",
        changeHistory: [],
        blocks: [],
        references: [],
      },
      {
        id: "63fz.article_2.part_1",
        stableId: "63fz.article_2.part_1",
        parentStableId: "63fz.article_2",
        type: "part",
        title: "Статья 2, часть 1. Основные понятия",
        text: "DEMO DATA: фрагмент нужен только для проверки структуры, якорей и двухколоночного интерфейса.",
        changeStatus: "current",
        changeHistory: [],
        blocks: [],
        references: [],
      },
    ],
    articleMaterials: [],
    changeSummary: {
      introduced: 0,
      unchanged: 0,
      changed: 0,
      deleted: 0,
    },
  };
}

function mapReaderFragment({
  currentFragment,
  currentVersionId,
  changeHistory,
  fragment,
  materials,
  selectedVersionId,
  stableIdsById,
}: {
  currentFragment: ReaderDbFragment | null;
  currentVersionId: string | null;
  changeHistory: ReaderChangeHistoryEntry[];
  fragment: ReaderDbFragment;
  materials: NormMaterials;
  selectedVersionId: string | null;
  stableIdsById: Map<string, string>;
}): ReaderFragment {
  const isCurrentVersion = Boolean(currentVersionId && selectedVersionId === currentVersionId);
  const changeStatus = getFragmentChangeStatus(fragment, currentFragment, isCurrentVersion);

  return {
    id: fragment.anchor,
    stableId: fragment.stableId,
    parentStableId: fragment.parentId ? (stableIdsById.get(fragment.parentId) ?? null) : null,
    type: fragment.type,
    title: formatFragmentTitle(fragment.title, fragment.stableId),
    text: fragment.text,
    changeStatus,
    changeHistory,
    blocks: buildCommentBlocks(materials),
    // Official text only: editorial blocks must never contribute reader-facing references.
    references: extractLawReferences(fragment.text),
  };
}

function buildChangeHistoriesByStableId(
  versions: Array<{
    createdAt: Date;
    effectiveDate: Date | null;
    fragments: ReaderHistoryFragment[];
    id: string;
    title: string;
  }>,
  articleHeadings: ReaderArticleHeading[],
  changeExplanations: ReaderDbChangeExplanation[],
  displayStableIds: string[],
  now: Date,
) {
  const histories = new Map<string, ReaderChangeHistoryEntry[]>();
  const chronologicalVersions = [...versions].sort(compareVersionsAscending);
  const explanationsByTransition = new Map(
    changeExplanations.map((explanation) => [transitionKey(explanation), explanation]),
  );

  for (let index = 1; index < chronologicalVersions.length; index += 1) {
    const previousVersion = chronologicalVersions[index - 1];
    const version = chronologicalVersions[index];
    const previousVersionLabel = formatVersionLabel(
      previousVersion.title,
      previousVersion.effectiveDate,
      now,
    );
    const versionLabel = formatVersionLabel(version.title, version.effectiveDate, now);
    const previousFragmentsByStableId = indexEdition(previousVersion, articleHeadings);
    const fragmentsByStableId = indexEdition(version, articleHeadings);
    const moves = findRenumberedNorms(previousFragmentsByStableId, fragmentsByStableId);

    for (const stableId of displayStableIds) {
      const previousFragment = previousFragmentsByStableId.get(stableId) ?? null;
      const fragment = fragmentsByStableId.get(stableId) ?? null;
      const changeType = getTransitionChangeType(previousFragment, fragment);
      if (!changeType) {
        continue;
      }

      const snippets = summarizeHistoryText(changeType, previousFragment, fragment);
      const entries = histories.get(stableId) ?? [];
      const explanation = explanationsByTransition.get(
        transitionKey({
          fromVersionId: previousVersion.id,
          stableId,
          toVersionId: version.id,
        }),
      );
      entries.push({
        changeId: encodeChangeId({
          fromVersionId: previousVersion.id,
          stableId,
          toVersionId: version.id,
        }),
        status: changeType,
        stableId,
        fromVersionId: previousVersion.id,
        toVersionId: version.id,
        versionId: version.id,
        versionLabel,
        previousVersionLabel,
        amendingLaws: findAmendingLaws(stableId, previousFragmentsByStableId, fragmentsByStableId),
        movedWith: moves.get(stableId) ?? null,
        beforeSnippet: snippets.before,
        afterSnippet: snippets.after,
        beforeSegments: snippets.beforeSegments,
        afterSegments: snippets.afterSegments,
        hasPublishedExplanation: Boolean(explanation),
        // Empty when no explanation is published: the reader shows its own "not filled in" label.
        // Placeholder text in the data was searchable and crowded real hits out (2026-12-12).
        reason: explanation?.reason?.trim() ?? "",
        purpose: explanation?.purpose?.trim() ?? "",
        practicalMeaning: explanation?.practicalMeaning?.trim() ?? "",
        sourceLinks: parseSafeSourceLinks(explanation?.sourceLinks),
      });
      histories.set(stableId, entries);
    }
  }

  return histories;
}

/**
 * The laws the source names on the new wording and did not name on the old one. A norm that came
 * together with its whole article or part usually has no note of its own: the note is on the heading.
 */
export function findAmendingLaws(
  stableId: string,
  previous: Map<string, Pick<ReaderHistoryFragment, "amendedBy">>,
  next: Map<string, Pick<ReaderHistoryFragment, "amendedBy">>,
): string[] {
  const known = previous.get(stableId);
  const laws = (next.get(stableId)?.amendedBy ?? []).filter((law) => !known?.amendedBy.includes(law));
  if (laws.length > 0 || known || !next.has(stableId)) {
    return laws;
  }

  const parent = stableId.slice(0, stableId.lastIndexOf("."));
  return next.has(parent) && !previous.has(parent) ? findAmendingLaws(parent, previous, next) : [];
}

/** The headings stand in for the articles whose text was not loaded: their title and notes matter. */
function indexEdition(
  { fragments, id }: { fragments: ReaderHistoryFragment[]; id: string },
  articleHeadings: ReaderArticleHeading[],
) {
  const edition = new Map<string, Pick<ReaderHistoryFragment, "amendedBy" | "text" | "title">>();
  for (const heading of articleHeadings) {
    if (heading.lawVersionId === id) edition.set(heading.stableId, { ...heading, text: "" });
  }
  for (const fragment of fragments) edition.set(fragment.stableId, fragment);
  return edition;
}

/** `Статья 10, пункт 1`, without the name of the article. */
function describeNorm(
  stableId: string,
  title: string | null,
  edition: Map<string, Pick<ReaderHistoryFragment, "title">>,
) {
  const article = edition.get(stableId.split(".").slice(0, 2).join("."))?.title;
  const { number } = splitArticleTitle(article ?? "");
  return article && title && number && title !== article
    ? `Статья ${number}, ${lowerFirst(fragmentPlace(title, article))}`
    : (title ?? stableId);
}

/** Norms that left one address and appeared at another with the same words, each way round. */
export function findRenumberedNorms(
  previous: Map<string, Pick<ReaderHistoryFragment, "text" | "title">>,
  next: Map<string, Pick<ReaderHistoryFragment, "text" | "title">>,
) {
  const onlyIn = (
    from: Map<string, Pick<ReaderHistoryFragment, "text" | "title">>,
    other: Map<string, unknown>,
  ) => {
    const byText = new Map<string, Array<{ stableId: string; title: string }>>();
    for (const [stableId, { text, title }] of from) {
      if (other.has(stableId)) continue;
      // The number at the start is what changes: "1) …" may become "2) …".
      const words = normalizeForComparison(splitFragmentNumber(text).body);
      byText.set(words, [...(byText.get(words) ?? []), { stableId, title: describeNorm(stableId, title, from) }]);
    }
    return byText;
  };
  const removed = onlyIn(previous, next);
  const moves = new Map<string, string>();
  for (const [words, added] of onlyIn(next, previous)) {
    const gone = removed.get(words);
    // Two norms with the same words ("утратил силу") say nothing about which became which.
    if (!words || added.length !== 1 || gone?.length !== 1) continue;
    moves.set(added[0].stableId, gone[0].title);
    moves.set(gone[0].stableId, added[0].title);
  }
  return moves;
}

export function encodeChangeId({
  fromVersionId,
  stableId,
  toVersionId,
}: {
  fromVersionId: string;
  stableId: string;
  toVersionId: string;
}) {
  return `${encodeURIComponent(stableId)}..${encodeURIComponent(fromVersionId)}..${encodeURIComponent(toVersionId)}`;
}

function transitionKey({
  fromVersionId,
  stableId,
  toVersionId,
}: {
  fromVersionId: string;
  stableId: string;
  toVersionId: string;
}) {
  return `${stableId}\u0000${fromVersionId}\u0000${toVersionId}`;
}

const compareVersionsAscending = compareLawVersionsChronologically;

function buildCommentBlocks(materials: NormMaterials): ReaderCommentBlock[] {
  const blocks: ReaderCommentBlock[] = [];

  if (materials.plainExplanations.length > 0) {
    blocks.push({
      title: "Простыми словами",
      text: formatPlainExplanations(materials.plainExplanations),
      sourceLinks: collectSourceLinks(materials.plainExplanations),
    });
  }

  const expertComments = materials.expertComments.filter((item) => item.kind === "comment");
  const recommendations = materials.expertComments.filter((item) => item.kind === "recommendation");
  if (expertComments.length > 0) {
    blocks.push({
      title: "Комментарии экспертов",
      text: formatExpertComments(expertComments),
      sourceLinks: collectSourceLinks(expertComments),
    });
  }
  if (recommendations.length > 0) {
    blocks.push({
      title: "Практические рекомендации",
      text: formatExpertComments(recommendations),
      sourceLinks: collectSourceLinks(recommendations),
    });
  }

  if (materials.issues.length > 0) {
    blocks.push({
      title: "Ошибки и спорные места",
      text: formatIssues(materials.issues),
      sourceLinks: [],
    });
  }

  const proposedRevision = materials.proposedRevisions[0];
  if (proposedRevision) {
    blocks.push({
      title: "Предложенная редакция",
      text: withRewordedNote(proposedRevision.proposedText, proposedRevision),
      sourceLinks: [],
    });
  }

  return blocks;
}

function collectSourceLinks(items: Array<{ sourceLinks: string | null }>) {
  return parseSafeSourceLinks(items.map((item) => item.sourceLinks ?? "").join("\n"));
}

function getFragmentChangeStatus(
  fragment: ReaderDbFragment,
  currentFragment: ReaderDbFragment | null,
  isCurrentVersion: boolean,
): FragmentChangeStatus {
  if (isCurrentVersion) {
    return "current";
  }

  if (!currentFragment) {
    return "deleted";
  }

  return normalizeForComparison(fragment.text) === normalizeForComparison(currentFragment.text)
    ? "unchanged"
    : "changed";
}

function summarizeChanges(
  fragments: ReaderDbFragment[],
  currentFragmentsByStableId: Map<string, ReaderDbFragment>,
  introduced: number,
  versions: { currentVersionId: string | null; selectedVersionId: string | null },
) {
  if (!versions.currentVersionId || versions.selectedVersionId === versions.currentVersionId) {
    return {
      introduced: 0,
      unchanged: 0,
      changed: 0,
      deleted: 0,
    };
  }

  return fragments.reduce(
    (summary, fragment) => {
      const currentFragment = currentFragmentsByStableId.get(fragment.stableId) ?? null;
      const status = getFragmentChangeStatus(fragment, currentFragment, false);
      if (status === "unchanged" || status === "changed" || status === "deleted") {
        summary[status] += 1;
      }
      return summary;
    },
    { introduced, unchanged: 0, changed: 0, deleted: 0 },
  );
}

/**
 * The fragments a reader sees: those with text, minus article rows that only group their parts.
 * Exported for the change summary test.
 */
export function selectDisplayFragments<
  T extends { id: string; parentId: string | null; text: string; type: string },
>(fragments: T[]): T[] {
  const parentIds = getParentIds(fragments);
  return fragments.filter(
    (fragment) =>
      fragment.text.trim().length > 0 && (fragment.type !== "article" || !parentIds.has(fragment.id)),
  );
}

/**
 * "Introduced" counts fragments the reader would see in the current edition and not in the selected
 * one. Counting every current row also counted article rows that only group their parts: 199
 * instead of 170 for the 2011 edition on production (found 2026-12-12).
 */
export function countIntroducedDisplayFragments(
  selectedDisplay: Array<{ stableId: string }>,
  currentFragments: Array<{ id: string; parentId: string | null; stableId: string; text: string; type: string }>,
) {
  const selectedStableIds = new Set(selectedDisplay.map((fragment) => fragment.stableId));
  return selectDisplayFragments(currentFragments).filter(
    (fragment) => !selectedStableIds.has(fragment.stableId),
  ).length;
}

function getParentIds(fragments: Array<{ parentId: string | null }>) {
  return new Set(
    fragments
      .map((fragment) => fragment.parentId)
      .filter((parentId): parentId is string => Boolean(parentId)),
  );
}


function summarizeHistoryText(
  changeType: ReaderChangeHistoryEntry["status"],
  previousFragment: ReaderTextFragment | null,
  fragment: ReaderTextFragment | null,
) {
  if (changeType === "changed" && previousFragment && fragment) {
    const diff = buildTextDiffSummary(previousFragment.text, fragment.text);
    return {
      before: diff.beforeSnippet,
      after: diff.afterSnippet,
      beforeSegments: diff.beforeSegments,
      afterSegments: diff.afterSegments,
    };
  }

  return {
    before: previousFragment ? buildFullTextSnippet(previousFragment.text) : null,
    after: fragment ? buildFullTextSnippet(fragment.text) : null,
    beforeSegments: [],
    afterSegments: [],
  };
}

function buildToc(
  fragments: Array<{ anchor: string; id: string; parentId: string | null; stableId: string; title: string | null; type: string }>,
): ReaderTocItem[] {
  const stableIdsById = new Map(fragments.map((fragment) => [fragment.id, fragment.stableId]));

  return fragments
    .filter((fragment) =>
      ["law", "article", "part", "point", "paragraph"].includes(fragment.type),
    )
    .map((fragment) => ({
      // The reader prints every article heading, so an article is reached by its own anchor.
      id: fragment.anchor,
      stableId: fragment.stableId,
      parentStableId: fragment.parentId ? (stableIdsById.get(fragment.parentId) ?? null) : null,
      title: formatFragmentTitle(fragment.title, fragment.stableId),
      type: fragment.type,
    }));
}

function formatFragmentTitle(title: string | null, stableId: string) {
  return title?.trim() || stableId;
}

/** Appended to the material itself: one block may hold several, written for different editions. */
function withRewordedNote(text: string, { writtenForLabel }: { writtenForLabel: string | null }) {
  return writtenForLabel ? `${text}\n(${formatRewordedNote(writtenForLabel)})` : text;
}

function formatPlainExplanations(explanations: NormMaterials["plainExplanations"]) {
  if (explanations.length === 0) {
    return "Пояснение пока не добавлено.";
  }

  return explanations
    .map((explanation) => withRewordedNote(`${explanation.authorName ? `${explanation.authorName}: ` : ""}${explanation.text}${explanation.origin === "ai_assisted" ? "\n(ИИ использован при подготовке; материал проверен и опубликован экспертом.)" : ""}`, explanation))
    .join("\n\n");
}

function formatExpertComments(
  comments: NormMaterials["expertComments"],
) {
  if (comments.length === 0) {
    return "Пока не добавлено.";
  }

  return comments
    .map((comment) => {
      const title = comment.expertTitle ? `, ${comment.expertTitle}` : "";
      return withRewordedNote(`${comment.expertName}${title}: ${comment.text}${comment.origin === "ai_assisted" ? "\n(ИИ использован при подготовке; материал проверен и опубликован экспертом.)" : ""}`, comment);
    })
    .join("\n\n");
}

function formatIssues(
  issues: NormMaterials["issues"],
) {
  if (issues.length === 0) {
    return "Пока не добавлено.";
  }

  return issues
    .map((issue) =>
      withRewordedNote(`[${issue.severity}] ${issue.title}: ${issue.description}`, issue),
    )
    .join("\n\n");
}

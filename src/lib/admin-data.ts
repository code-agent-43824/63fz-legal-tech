import { prisma } from "@/lib/prisma";
import {
  getTransitionChangeType,
  type TransitionChangeType,
} from "@/lib/change-history";
import {
  compareLawVersionsChronologically,
  lawVersionOrderByAscending,
} from "@/lib/law-version-order";
import { PUBLIC_LAW_SLUG, PUBLIC_VERSION_STATUSES } from "@/lib/law-scope";
import { BoundedMemoryCache } from "@/lib/reader-cache";
import { getRevisionNeed } from "@/lib/norm-materials";
import { normalizeSearchText } from "@/lib/reader-search";
import { buildFullTextSnippet, buildTextDiffSummary } from "@/lib/text-diff";
import { formatVersionLabel } from "@/lib/version-label";

export type AdminFragmentListItem = {
  id: string;
  stableId: string;
  parentId: string | null;
  title: string;
  type: string;
  number: string | null;
  anchor: string;
  text: string;
  explanationCount: number;
  expertCommentCount: number;
  issueCount: number;
  proposedRevisionCount: number;
};

/** Where a material was written, when that is not the wording now on the page. */
type AdminMaterialOrigin = {
  /** The edition it was written for if this page shows another wording of the norm; else null. */
  writtenForLabel: string | null;
};

export type AdminFragmentDetails = AdminFragmentListItem & {
  /** The norm is not in the current edition: this is its last text, and nothing here is shown there. */
  isRemovedFromCurrent: boolean;
  originalText: string;
  plainExplanations: Array<AdminMaterialOrigin & {
    id: string;
    text: string;
    status: string;
    authorName: string | null;
    authorId: string | null;
    origin: string;
    sourceLinks: string | null;
    reviewedAt: Date | null;
  }>;
  expertComments: Array<AdminMaterialOrigin & {
    id: string;
    expertName: string;
    expertTitle: string | null;
    text: string;
    status: string;
    authorId: string | null;
    kind: string;
    origin: string;
    sourceLinks: string | null;
    reviewedAt: Date | null;
  }>;
  issues: Array<AdminMaterialOrigin & {
    id: string;
    type: string;
    title: string;
    description: string;
    severity: string;
    status: string;
  }>;
  proposedRevisions: Array<AdminMaterialOrigin & {
    id: string;
    originalText: string;
    proposedText: string;
    rationale: string;
    status: string;
  }>;
};

export type AdminChangeTransition = {
  changeType: TransitionChangeType;
  stableId: string;
  title: string;
  type: string;
  fromVersionId: string;
  fromVersionLabel: string;
  toVersionId: string;
  toVersionLabel: string;
  beforeSnippet: string;
  afterSnippet: string;
  explanation: {
    id: string;
    reason: string | null;
    purpose: string | null;
    practicalMeaning: string | null;
    sourceLinks: string | null;
    status: string;
    origin: string;
    reviewerId: string | null;
    reviewedAt: Date | null;
  } | null;
};

export type AdminChangeFilters = {
  article?: string;
  fromVersionId?: string;
  q?: string;
  source?: string;
  status?: string;
  toVersionId?: string;
  type?: string;
};

export type ActiveEditorialExpert = {
  id: string;
  displayName: string;
  professionalTitle: string | null;
};

export async function getActiveEditorialExperts(): Promise<ActiveEditorialExpert[]> {
  if (!process.env.DATABASE_URL) return [];
  return prisma.editorialUser.findMany({
    where: { role: "expert", status: "active" },
    orderBy: [{ displayName: "asc" }, { id: "asc" }],
    select: { id: true, displayName: true, professionalTitle: true },
  });
}

export async function getAdminFragments(): Promise<AdminFragmentListItem[]> {
  if (!process.env.DATABASE_URL) {
    return [
      {
        id: "demo-fragment-1",
        stableId: "63fz.article_1",
        parentId: null,
        title: "DEMO DATA: Статья 1. Сфера действия",
        type: "article",
        number: "1",
        anchor: "63fz.article_1",
        text: "DEMO DATA: база не подключена.",
        explanationCount: 0,
        expertCommentCount: 0,
        issueCount: 0,
        proposedRevisionCount: 0,
      },
    ];
  }

  const law = await prisma.law.findUnique({
    where: { slug: PUBLIC_LAW_SLUG },
    include: { currentVersion: true },
  });

  if (!law?.currentVersionId) {
    return [];
  }

  const fragments = await prisma.lawFragment.findMany({
    where: { lawVersionId: law.currentVersionId },
    orderBy: { order: "asc" },
  });
  const counts = await countNormMaterials(law.id);

  return fragments.map((fragment) => ({
    id: fragment.id,
    stableId: fragment.stableId,
    parentId: fragment.parentId,
    title: fragment.title ?? fragment.stableId,
    type: fragment.type,
    number: fragment.number,
    anchor: fragment.anchor,
    text: fragment.text,
    ...(counts.get(fragment.stableId) ?? NO_MATERIALS),
  }));
}

const NO_MATERIALS = {
  explanationCount: 0,
  expertCommentCount: 0,
  issueCount: 0,
  proposedRevisionCount: 0,
};

/** Materials of every norm, whichever edition they were written for. */
async function countNormMaterials(lawId: string) {
  const rows = await prisma.lawFragment.findMany({
    where: {
      lawVersion: { lawId },
      OR: [
        { plainExplanations: { some: {} } },
        { expertComments: { some: {} } },
        { issues: { some: {} } },
        { proposedRevisions: { some: {} } },
      ],
    },
    select: {
      stableId: true,
      _count: {
        select: {
          plainExplanations: true,
          expertComments: true,
          issues: true,
          proposedRevisions: true,
        },
      },
    },
  });
  const counts = new Map<string, typeof NO_MATERIALS>();
  for (const { _count, stableId } of rows) {
    const total = counts.get(stableId) ?? NO_MATERIALS;
    counts.set(stableId, {
      explanationCount: total.explanationCount + _count.plainExplanations,
      expertCommentCount: total.expertCommentCount + _count.expertComments,
      issueCount: total.issueCount + _count.issues,
      proposedRevisionCount: total.proposedRevisionCount + _count.proposedRevisions,
    });
  }
  return counts;
}

/**
 * The row of the current edition that stands for the same norm. Materials are edited against the
 * text in force, so a link to an older row of a norm that still exists leads there.
 */
export async function findCurrentFragmentId(fragmentId: string) {
  if (!process.env.DATABASE_URL) return null;
  const fragment = await prisma.lawFragment.findUnique({
    where: { id: fragmentId },
    select: { stableId: true, lawVersion: { select: { law: { select: { currentVersionId: true } } } } },
  });
  const currentVersionId = fragment?.lawVersion.law.currentVersionId;
  if (!fragment || !currentVersionId) return null;
  const current = await prisma.lawFragment.findUnique({
    where: { lawVersionId_stableId: { lawVersionId: currentVersionId, stableId: fragment.stableId } },
    select: { id: true },
  });
  return current?.id ?? null;
}

export async function getAdminFragmentDetails(
  fragmentId: string,
): Promise<AdminFragmentDetails | null> {
  if (!process.env.DATABASE_URL) {
    if (fragmentId !== "demo-fragment-1") {
      return null;
    }

    return {
      id: "demo-fragment-1",
      stableId: "63fz.article_1",
      parentId: null,
      title: "DEMO DATA: Статья 1. Сфера действия",
      type: "article",
      number: "1",
      anchor: "63fz.article_1",
      text: "DEMO DATA: база не подключена.",
      isRemovedFromCurrent: false,
      originalText: "DEMO DATA: база не подключена, поэтому это read-only fallback.",
      explanationCount: 0,
      expertCommentCount: 0,
      issueCount: 0,
      proposedRevisionCount: 0,
      plainExplanations: [],
      expertComments: [],
      issues: [],
      proposedRevisions: [],
    };
  }

  const fragment = await prisma.lawFragment.findUnique({
    where: { id: fragmentId },
    include: { lawVersion: { select: { lawId: true, law: { select: { currentVersionId: true } } } } },
  });

  if (!fragment) {
    return null;
  }

  // The materials of the norm, not of this row: see src/lib/norm-materials.ts.
  const query = {
    where: { fragment: { stableId: fragment.stableId, lawVersion: { lawId: fragment.lawVersion.lawId } } },
    orderBy: { updatedAt: "desc" },
    include: {
      fragment: { select: { text: true, lawVersion: { select: { title: true, effectiveDate: true } } } },
    },
  } as const;
  const [plainExplanations, expertComments, issues, proposedRevisions] = await Promise.all([
    prisma.plainExplanation.findMany(query),
    prisma.expertComment.findMany(query),
    prisma.issue.findMany(query),
    prisma.proposedRevision.findMany(query),
  ]);
  const now = new Date();
  const withOrigin = <
    T extends { fragment: { text: string; lawVersion: { title: string; effectiveDate: Date | null } } },
  >(
    item: T,
  ) => ({
    ...item,
    writtenForLabel: getRevisionNeed(item.fragment, fragment)
      ? formatVersionLabel(item.fragment.lawVersion.title, item.fragment.lawVersion.effectiveDate, now)
      : null,
  });

  return {
    id: fragment.id,
    stableId: fragment.stableId,
    parentId: fragment.parentId,
    title: fragment.title ?? fragment.stableId,
    type: fragment.type,
    number: fragment.number,
    anchor: fragment.anchor,
    text: fragment.text,
    isRemovedFromCurrent: fragment.lawVersionId !== fragment.lawVersion.law.currentVersionId,
    originalText: fragment.text,
    explanationCount: plainExplanations.length,
    expertCommentCount: expertComments.length,
    issueCount: issues.length,
    proposedRevisionCount: proposedRevisions.length,
    plainExplanations: plainExplanations.map(withOrigin),
    expertComments: expertComments.map(withOrigin),
    issues: issues.map(withOrigin),
    proposedRevisions: proposedRevisions.map(withOrigin),
  };
}

export async function getAdminChangeTransitions(
  filters: AdminChangeFilters = {},
): Promise<AdminChangeTransition[]> {
  if (!process.env.DATABASE_URL) {
    return [];
  }

  const law = await prisma.law.findUnique({
    where: { slug: PUBLIC_LAW_SLUG },
    include: {
      versions: {
        where: { status: { in: [...PUBLIC_VERSION_STATUSES] } },
        orderBy: lawVersionOrderByAscending,
      },
    },
  });

  if (!law) {
    return [];
  }

  const versions = law.versions
    .filter((version) => !isDemoVersion(version.title))
    .sort(compareLawVersionsChronologically);
  const explanations = await prisma.fragmentChangeExplanation.findMany({
    where: {
      fromVersion: { lawId: law.id },
      toVersion: { lawId: law.id },
    },
  });
  const explanationsByTransition = new Map(
    explanations.map((explanation) => [transitionKey(explanation), explanation]),
  );
  const now = new Date();
  const labels = new Map(
    versions.map((version) => [
      version.id,
      formatVersionLabel(version.title, version.effectiveDate, now),
    ]),
  );
  const transitions = (await getTextTransitions(versions)).map((transition) => {
    const explanation = explanationsByTransition.get(transitionKey(transition));
    return {
      ...transition,
      fromVersionLabel: labels.get(transition.fromVersionId) ?? transition.fromVersionId,
      toVersionLabel: labels.get(transition.toVersionId) ?? transition.toVersionId,
      explanation: explanation
        ? {
            id: explanation.id,
            reason: explanation.reason,
            purpose: explanation.purpose,
            practicalMeaning: explanation.practicalMeaning,
            sourceLinks: explanation.sourceLinks,
            status: explanation.status,
            origin: explanation.origin,
            reviewerId: explanation.reviewerId,
            reviewedAt: explanation.reviewedAt,
          }
        : null,
    };
  });

  return filterChangeTransitions(transitions, filters);
}

type TextTransition = Omit<
  AdminChangeTransition,
  "explanation" | "fromVersionLabel" | "toVersionLabel"
>;

const textTransitionsCache = new BoundedMemoryCache<TextTransition[]>(1);

/**
 * What changed between neighbouring editions. Reading every edition and comparing it took two
 * seconds on production for each request (2026-12-23), while the texts change only on an import.
 * The importer writes the edition row together with its fragments, so `updatedAt` names the text.
 */
async function getTextTransitions(
  versions: Array<{ id: string; updatedAt: Date }>,
): Promise<TextTransition[]> {
  const cacheKey = JSON.stringify(versions.map((version) => [version.id, version.updatedAt]));
  const cached = textTransitionsCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const fragments = await prisma.lawFragment.findMany({
    where: { lawVersionId: { in: versions.map((version) => version.id) } },
    orderBy: { order: "asc" },
    select: { lawVersionId: true, stableId: true, text: true, title: true, type: true },
  });
  const fragmentsByVersion = new Map(
    versions.map((version) => [version.id, new Map<string, (typeof fragments)[number]>()]),
  );
  for (const fragment of fragments) {
    fragmentsByVersion.get(fragment.lawVersionId)?.set(fragment.stableId, fragment);
  }

  const transitions: TextTransition[] = [];
  for (let index = 1; index < versions.length; index += 1) {
    const fromVersionId = versions[index - 1].id;
    const toVersionId = versions[index].id;
    const previousFragments = fragmentsByVersion.get(fromVersionId) ?? new Map();
    const nextFragments = fragmentsByVersion.get(toVersionId) ?? new Map();

    for (const stableId of new Set([...previousFragments.keys(), ...nextFragments.keys()])) {
      const previousFragment = previousFragments.get(stableId) ?? null;
      const fragment = nextFragments.get(stableId) ?? null;
      const changeType = getTransitionChangeType(previousFragment, fragment);
      if (!changeType) {
        continue;
      }

      const snippets = summarizeTransitionText(changeType, previousFragment, fragment);
      transitions.push({
        changeType,
        stableId,
        title: fragment?.title ?? previousFragment?.title ?? stableId,
        type: fragment?.type ?? previousFragment?.type ?? "fragment",
        fromVersionId,
        toVersionId,
        beforeSnippet: snippets.before,
        afterSnippet: snippets.after,
      });
    }
  }

  const result = removeAggregateArticleDuplicates(transitions);
  textTransitionsCache.set(cacheKey, result);
  return result;
}

function filterChangeTransitions(
  transitions: AdminChangeTransition[],
  filters: AdminChangeFilters,
) {
  const article = filters.article?.trim();
  const query = normalizeSearchText(filters.q ?? "");
  const fromVersionId = filters.fromVersionId?.trim();
  const source = filters.source?.trim();
  const status = filters.status?.trim();
  const toVersionId = filters.toVersionId?.trim();
  const type = filters.type?.trim();

  return transitions.filter((transition) => {
    if (article && getArticleNumber(transition.stableId) !== article) {
      return false;
    }

    if (fromVersionId && transition.fromVersionId !== fromVersionId) {
      return false;
    }

    if (toVersionId && transition.toVersionId !== toVersionId) {
      return false;
    }

    if (
      (type === "changed" || type === "introduced" || type === "deleted") &&
      transition.changeType !== type
    ) {
      return false;
    }

    if (status === "missing" && transition.explanation) {
      return false;
    }

    if (
      (["draft", "in_review", "published", "unpublished"].includes(status ?? "")) &&
      transition.explanation?.status !== status
    ) {
      return false;
    }

    if (source === "with" && !transition.explanation?.sourceLinks?.trim()) {
      return false;
    }

    if (source === "without" && transition.explanation?.sourceLinks?.trim()) {
      return false;
    }

    if (query) {
      const haystack = normalizeSearchText([
        transition.stableId,
        transition.title,
        transition.beforeSnippet,
        transition.afterSnippet,
        transition.explanation?.reason,
        transition.explanation?.purpose,
        transition.explanation?.practicalMeaning,
        transition.explanation?.sourceLinks,
      ]
        .filter(Boolean)
        .join(" "));
      if (!haystack.includes(query)) {
        return false;
      }
    }

    return true;
  });
}

function isDemoVersion(title: string) {
  return title.toUpperCase().includes("DEMO DATA");
}

function getArticleNumber(stableId: string) {
  const match = stableId.match(/^63fz\.article_(\d+(?:_\d+)?)(?:\.|$)/);
  return match?.[1].replace("_", ".") ?? null;
}


function removeAggregateArticleDuplicates(transitions: TextTransition[]) {
  return transitions.filter((transition) => {
    if (transition.type !== "article") {
      return true;
    }

    const descendantPrefix = `${transition.stableId}.`;
    return !transitions.some(
      (candidate) =>
        candidate.fromVersionId === transition.fromVersionId &&
        candidate.toVersionId === transition.toVersionId &&
        candidate.stableId.startsWith(descendantPrefix),
    );
  });
}

function summarizeTransitionText(
  changeType: AdminChangeTransition["changeType"],
  previousFragment: { text: string } | null,
  fragment: { text: string } | null,
) {
  if (changeType === "changed" && previousFragment && fragment) {
    const diff = buildTextDiffSummary(previousFragment.text, fragment.text);
    return {
      before: diff.beforeSnippet,
      after: diff.afterSnippet,
    };
  }

  return {
    before: previousFragment ? buildFullTextSnippet(previousFragment.text) : "",
    after: fragment ? buildFullTextSnippet(fragment.text) : "",
  };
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

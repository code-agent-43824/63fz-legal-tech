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

export type AdminFragmentDetails = AdminFragmentListItem & {
  originalText: string;
  plainExplanations: Array<{
    id: string;
    text: string;
    status: string;
    authorName: string | null;
    authorId: string | null;
    origin: string;
    sourceLinks: string | null;
    reviewedAt: Date | null;
    updatedAt: Date;
  }>;
  expertComments: Array<{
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
    updatedAt: Date;
  }>;
  issues: Array<{
    id: string;
    type: string;
    title: string;
    description: string;
    severity: string;
    status: string;
    updatedAt: Date;
  }>;
  proposedRevisions: Array<{
    id: string;
    originalText: string;
    proposedText: string;
    rationale: string;
    status: string;
    updatedAt: Date;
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
    updatedAt: Date;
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
    include: {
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

  return fragments.map((fragment) => ({
    id: fragment.id,
    stableId: fragment.stableId,
    parentId: fragment.parentId,
    title: fragment.title ?? fragment.stableId,
    type: fragment.type,
    number: fragment.number,
    anchor: fragment.anchor,
    text: fragment.text,
    explanationCount: fragment._count.plainExplanations,
    expertCommentCount: fragment._count.expertComments,
    issueCount: fragment._count.issues,
    proposedRevisionCount: fragment._count.proposedRevisions,
  }));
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
    include: {
      plainExplanations: { orderBy: { updatedAt: "desc" } },
      expertComments: { orderBy: { updatedAt: "desc" } },
      issues: { orderBy: { updatedAt: "desc" } },
      proposedRevisions: { orderBy: { updatedAt: "desc" } },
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

  if (!fragment) {
    return null;
  }

  return {
    id: fragment.id,
    stableId: fragment.stableId,
    parentId: fragment.parentId,
    title: fragment.title ?? fragment.stableId,
    type: fragment.type,
    number: fragment.number,
    anchor: fragment.anchor,
    text: fragment.text,
    originalText: fragment.text,
    explanationCount: fragment._count.plainExplanations,
    expertCommentCount: fragment._count.expertComments,
    issueCount: fragment._count.issues,
    proposedRevisionCount: fragment._count.proposedRevisions,
    plainExplanations: fragment.plainExplanations,
    expertComments: fragment.expertComments,
    issues: fragment.issues,
    proposedRevisions: fragment.proposedRevisions,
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
            updatedAt: explanation.updatedAt,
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

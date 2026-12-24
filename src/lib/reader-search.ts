import type { ReaderData, ReaderFragment } from "@/lib/law-data";

export type ReaderSearchResult = {
  id: string;
  stableId: string;
  fragmentId: string;
  fragmentTitle: string;
  label: string;
  excerpt: string;
  kind: "law-text" | "editorial" | "change-history";
};

export const MAX_SEARCH_RESULTS = 50;
const MAX_EXCERPT_LENGTH = 180;

export type ReaderSearchOutcome = {
  /** At most `MAX_SEARCH_RESULTS` hits: law text first, then editorial blocks, then history. */
  results: ReaderSearchResult[];
  /** Every hit, so the reader can say the list was cut short. */
  total: number;
};

export function buildReaderSearchResults(
  readerData: ReaderData,
  rawQuery: string,
): ReaderSearchOutcome {
  const query = normalizeSearchText(rawQuery);
  if (query.length < 2) {
    return { results: [], total: 0 };
  }

  // Grouped by kind rather than interleaved by fragment: the law text is what a reader searches for,
  // and history hits from early articles used to fill the cap before a later article's text was
  // reached (found 2026-12-12).
  const lawText: ReaderSearchResult[] = [];
  const editorial: ReaderSearchResult[] = [];
  const history: ReaderSearchResult[] = [];
  for (const article of readerData.articleMaterials) {
    pushEditorialResults(editorial, article, query);
  }
  for (const fragment of readerData.fragments) {
    pushLawTextResult(lawText, fragment, query);
    pushEditorialResults(editorial, fragment, query);
    pushChangeHistoryResults(history, fragment, query);
  }

  const all = [...lawText, ...editorial, ...history];
  return { results: all.slice(0, MAX_SEARCH_RESULTS), total: all.length };
}

/** "ё" is folded into "е": the law is typed without it, readers type either (found 2026-12-23). */
export function normalizeSearchText(value: string) {
  return value.replace(/\s+/g, " ").trim().toLocaleLowerCase("ru-RU").replaceAll("ё", "е");
}

function pushLawTextResult(
  results: ReaderSearchResult[],
  fragment: ReaderFragment,
  query: string,
) {
  const haystack = `${fragment.title} ${fragment.stableId} ${fragment.text}`;
  if (!matches(haystack, query)) {
    return;
  }

  results.push({
    id: `${fragment.stableId}:law-text`,
    stableId: fragment.stableId,
    fragmentId: fragment.id,
    fragmentTitle: fragment.title,
    label: "Текст закона",
    excerpt: excerptAroundMatch(fragment.text || fragment.title, query),
    kind: "law-text",
  });
}

function pushEditorialResults(
  results: ReaderSearchResult[],
  fragment: Pick<ReaderFragment, "blocks" | "id" | "stableId" | "title">,
  query: string,
) {
  for (const block of fragment.blocks) {
    const haystack = `${block.title} ${block.text}`;
    if (!matches(haystack, query)) {
      continue;
    }

    results.push({
      id: `${fragment.stableId}:editorial:${block.title}`,
      stableId: fragment.stableId,
      fragmentId: fragment.id,
      fragmentTitle: fragment.title,
      label: block.title,
      excerpt: excerptAroundMatch(block.text, query),
      kind: "editorial",
    });
  }
}

function pushChangeHistoryResults(
  results: ReaderSearchResult[],
  fragment: ReaderFragment,
  query: string,
) {
  for (const entry of fragment.changeHistory) {
    const sourceText = entry.sourceLinks.map((link) => `${link.label} ${link.href}`).join(" ");
    const haystack = [
      entry.previousVersionLabel,
      entry.versionLabel,
      entry.reason,
      entry.purpose,
      entry.practicalMeaning,
      entry.beforeSnippet,
      entry.afterSnippet,
      sourceText,
    ].join(" ");
    if (!matches(haystack, query)) {
      continue;
    }

    results.push({
      id: `${fragment.stableId}:change:${entry.fromVersionId}:${entry.toVersionId}`,
      stableId: fragment.stableId,
      fragmentId: fragment.id,
      fragmentTitle: fragment.title,
      label: "История изменений",
      excerpt: excerptAroundMatch(haystack, query),
      kind: "change-history",
    });
  }
}

function matches(value: string, query: string) {
  return normalizeSearchText(value).includes(query);
}

function excerptAroundMatch(value: string, query: string) {
  const compact = value.replace(/\s+/g, " ").trim();
  const lower = normalizeSearchText(compact);
  const index = lower.indexOf(query);
  if (index < 0) {
    return truncate(compact);
  }

  const start = Math.max(0, index - 60);
  const end = Math.min(compact.length, index + query.length + 90);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < compact.length ? "..." : "";
  return `${prefix}${compact.slice(start, end)}${suffix}`;
}

function truncate(value: string) {
  if (value.length <= MAX_EXCERPT_LENGTH) {
    return value;
  }

  return `${value.slice(0, MAX_EXCERPT_LENGTH - 3)}...`;
}

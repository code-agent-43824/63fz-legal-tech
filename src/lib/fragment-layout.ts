import type { ReaderFragment, ReaderTocItem } from "@/lib/law-data";

// The reader sets an article as one continuous text with the numbers of its parts and points in the
// margin, the way the law is printed. These helpers derive that layout from the fragments; none of
// them changes the official text.

/** `1.`, `2.1.`, `7.1-8.`, `3)`, `1.2)`, `б)` at the very start of a fragment. */
const NUMBER_PATTERN = /^(\d+(?:\.\d+)*(?:-\d+(?:\.\d+)*)?[.)]|[а-яё]\))(\s+)(?=\S)/u;

/** The parts joined back together are always the exact source text. */
export function splitFragmentNumber(text: string): { number: string; gap: string; body: string } {
  const match = NUMBER_PATTERN.exec(text);
  return match
    ? { number: match[1], gap: match[2], body: text.slice(match[0].length) }
    : { number: "", gap: "", body: text };
}

/** `Статья 17.1. Название` → `17.1` and `Название`. */
export function splitArticleTitle(title: string): { number: string; name: string } {
  const match = /^Статья\s+(\d+(?:\.\d+)*)\.?\s+(\S[\s\S]*)$/u.exec(title);
  return match ? { number: match[1], name: match[2] } : { number: "", name: title };
}

/** `Статья 5. Виды подписей, часть 3, пункт 1` → `Часть 3, пункт 1`. */
export function fragmentPlace(title: string, articleTitle: string | null): string {
  const prefix = `${articleTitle}, `;
  if (!articleTitle || !title.startsWith(prefix)) {
    return title;
  }
  const place = title.slice(prefix.length);
  return place.charAt(0).toUpperCase() + place.slice(1);
}

export type FragmentLine = {
  fragment: ReaderFragment;
  /** 0 for a part of the article, 1 for a point inside a part, 2 for a subpoint of that point. */
  level: number;
  /** Where the fragment belongs, given only when the text around it does not show that. */
  place: string | null;
};

export type FragmentGroup = {
  key: string;
  /** The article heading, or null for text outside the articles. */
  article: ReaderTocItem | null;
  lines: FragmentLine[];
};

/** Consecutive fragments of one article, under one heading. */
export function groupByArticle(
  fragments: ReaderFragment[],
  tocByStableId: Map<string, ReaderTocItem>,
): FragmentGroup[] {
  const groups: FragmentGroup[] = [];
  const shown = new Set<string>();
  let previousParent: string | null = null;

  for (const fragment of fragments) {
    const article = findArticle(fragment.stableId, tocByStableId);
    const key = article?.stableId ?? fragment.stableId;
    let group = groups.at(-1);
    if (!group || group.key !== key) {
      group = { key, article, lines: [] };
      groups.push(group);
      previousParent = null;
    }

    const parent = fragment.parentStableId;
    const isNested = Boolean(article && parent && parent !== article.stableId);
    const hasContext = !isNested || shown.has(parent!) || previousParent === parent;
    group.lines.push({
      fragment,
      // The address spells out the nesting: law, article, part, point, subpoint.
      level: isNested ? Math.max(1, fragment.stableId.split(".").length - 3) : 0,
      place: hasContext ? null : fragmentPlace(fragment.title, article!.title),
    });
    shown.add(fragment.stableId);
    previousParent = parent;
  }

  return groups;
}

/** The article a node belongs to, the node itself included. */
export function findArticle(
  stableId: string | null,
  tocByStableId: Map<string, ReaderTocItem>,
): ReaderTocItem | null {
  let item = stableId ? tocByStableId.get(stableId) : undefined;
  while (item && item.type !== "article") {
    item = item.parentStableId ? tocByStableId.get(item.parentStableId) : undefined;
  }
  return item ?? null;
}

/** The articles before and after the given one, in the order of the law. */
export function findNeighbourArticles(toc: ReaderTocItem[], articleStableId: string) {
  const articles = toc.filter((item) => item.type === "article");
  const index = articles.findIndex((item) => item.stableId === articleStableId);
  return {
    previous: index > 0 ? articles[index - 1] : null,
    next: index >= 0 ? (articles[index + 1] ?? null) : null,
  };
}

type HistoryEntry = ReaderFragment["changeHistory"][number];

const HISTORY_STATUS_LABELS: Record<HistoryEntry["status"], string> = {
  changed: "Изменено",
  deleted: "Удалено",
  introduced: "Введено",
};

/** A norm that only got another number was neither written nor removed by the law. */
export function historyLabel({ movedWith, status }: Pick<HistoryEntry, "movedWith" | "status">): string {
  return movedWith ? "Перенумеровано" : HISTORY_STATUS_LABELS[status];
}

/** The note under a fragment. The history runs from the oldest edition to the newest. */
export function historySummary(entries: HistoryEntry[]): string {
  const latest = entries[entries.length - 1];
  const change = `${historyLabel(latest).toLowerCase()}: ${lowerFirst(latest.versionLabel)}${formatLawNumbers(latest.amendingLaws)}`;
  return entries.length === 1
    ? `(${change})`
    : `(изменений: ${entries.length}, последнее — ${change})`;
}

/** `04.08.2023 N 457-ФЗ` → `, 457-ФЗ`: the edition beside it already carries a date. */
function formatLawNumbers(laws: string[]) {
  return laws.map((law) => `, ${law.replace(/^.* N /, "")}`).join("");
}

export function lowerFirst(value: string): string {
  return value.charAt(0).toLowerCase() + value.slice(1);
}

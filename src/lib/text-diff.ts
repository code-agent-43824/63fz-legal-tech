import { normalizeForComparison } from "@/lib/change-history";

export type DiffSegment = {
  text: string;
  changed: boolean;
};

export type TextDiffSummary = {
  beforeSegments: DiffSegment[];
  afterSegments: DiffSegment[];
  beforeSnippet: string;
  afterSnippet: string;
};

/** Unchanged words kept on each side of a change; longer unchanged stretches collapse to "...". */
const CONTEXT_WORDS = 8;

/**
 * Unchanged runs this short between two changes are shown as changed. A word-level LCS happily
 * matches a lone "и" or "в" inside a rewritten sentence, which breaks one change into confetti.
 */
const MAX_BRIDGED_RUN = 2;

/** Above this many cells the middle part is marked changed as a whole instead of aligned. */
const MAX_ALIGNMENT_CELLS = 4_000_000;

/**
 * Word-level diff of two versions of a fragment.
 *
 * Each word is marked changed or unchanged by a longest-common-subsequence alignment, so two
 * separate amendments in one part are highlighted as two places. The previous version marked one
 * block from the first to the last differing word: "30 миллионов" -> "100 миллионов" plus a later
 * edit highlighted 79 words, 96% of them unchanged (found 2026-12-12).
 */
export function buildTextDiffSummary(before: string, after: string): TextDiffSummary {
  const beforeWords = normalizeWords(before);
  const afterWords = normalizeWords(after);
  const alignment = alignWords(beforeWords, afterWords);
  const beforeSegments = excerptSegments(beforeWords, alignment.beforeChanged, alignment.beforeGaps);
  const afterSegments = excerptSegments(afterWords, alignment.afterChanged, alignment.afterGaps);

  return {
    beforeSegments,
    afterSegments,
    beforeSnippet: segmentsToText(beforeSegments),
    afterSnippet: segmentsToText(afterSegments),
  };
}

/** The start of an introduced or deleted fragment: its first 49 words, as before the rewrite. */
export function buildFullTextSnippet(value: string) {
  const words = normalizeWords(value);
  const shown = words.slice(0, FULL_SNIPPET_WORDS);
  return shown.join(" ") + (words.length > shown.length ? " ..." : "");
}

const FULL_SNIPPET_WORDS = 49;

function normalizeWords(value: string) {
  return normalizeForComparison(value).split(" ").filter(Boolean);
}

type Alignment = {
  beforeChanged: boolean[];
  afterChanged: boolean[];
  /** Positions (word indices) where the other side inserted words that have no counterpart here. */
  beforeGaps: Set<number>;
  afterGaps: Set<number>;
};

function alignWords(before: string[], after: string[]): Alignment {
  const beforeChanged = new Array<boolean>(before.length).fill(false);
  const afterChanged = new Array<boolean>(after.length).fill(false);
  const beforeGaps = new Set<number>();
  const afterGaps = new Set<number>();

  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) {
    start += 1;
  }
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > start && afterEnd > start && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }

  const rows = beforeEnd - start;
  const columns = afterEnd - start;
  if (rows === 0 || columns === 0 || rows * columns > MAX_ALIGNMENT_CELLS) {
    markRange(beforeChanged, start, beforeEnd);
    markRange(afterChanged, start, afterEnd);
    if (rows === 0) beforeGaps.add(start);
    if (columns === 0) afterGaps.add(start);
    return { beforeChanged, afterChanged, beforeGaps, afterGaps };
  }

  // lengths[i][j] = LCS length of before[start+i..] and after[start+j..], flattened.
  const width = columns + 1;
  const lengths = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = columns - 1; j >= 0; j -= 1) {
      lengths[i * width + j] =
        before[start + i] === after[start + j]
          ? lengths[(i + 1) * width + j + 1] + 1
          : Math.max(lengths[(i + 1) * width + j], lengths[i * width + j + 1]);
    }
  }

  let i = 0;
  let j = 0;
  while (i < rows && j < columns) {
    if (before[start + i] === after[start + j]) {
      i += 1;
      j += 1;
    } else if (lengths[(i + 1) * width + j] >= lengths[i * width + j + 1]) {
      beforeChanged[start + i] = true;
      afterGaps.add(start + j);
      i += 1;
    } else {
      afterChanged[start + j] = true;
      beforeGaps.add(start + i);
      j += 1;
    }
  }
  for (; i < rows; i += 1) {
    beforeChanged[start + i] = true;
    afterGaps.add(afterEnd);
  }
  for (; j < columns; j += 1) {
    afterChanged[start + j] = true;
    beforeGaps.add(beforeEnd);
  }

  bridgeShortRuns(beforeChanged);
  bridgeShortRuns(afterChanged);
  return { beforeChanged, afterChanged, beforeGaps, afterGaps };
}

function markRange(flags: boolean[], from: number, to: number) {
  for (let index = from; index < to; index += 1) {
    flags[index] = true;
  }
}

function bridgeShortRuns(changed: boolean[]) {
  let index = 0;
  while (index < changed.length) {
    if (changed[index]) {
      index += 1;
      continue;
    }
    const runStart = index;
    while (index < changed.length && !changed[index]) {
      index += 1;
    }
    const between = runStart > 0 && index < changed.length;
    if (between && index - runStart <= MAX_BRIDGED_RUN) {
      markRange(changed, runStart, index);
    }
  }
}

/**
 * The words worth showing: every changed word and every insertion point of the other side, each with
 * `CONTEXT_WORDS` of surrounding text. Anything else collapses to "...".
 */
function excerptSegments(words: string[], changed: boolean[], gaps: Set<number>): DiffSegment[] {
  if (words.length === 0) {
    return [];
  }

  const keep = new Array<boolean>(words.length).fill(false);
  const focus = (position: number, before: number, after: number) => {
    const from = Math.max(0, position - before);
    const to = Math.min(words.length - 1, position + after);
    for (let index = from; index <= to; index += 1) {
      keep[index] = true;
    }
  };
  changed.forEach((isChanged, index) => {
    if (isChanged) focus(index, CONTEXT_WORDS, CONTEXT_WORDS);
  });
  // An insertion at position p sits between words p-1 and p.
  gaps.forEach((position) => focus(position, CONTEXT_WORDS, CONTEXT_WORDS - 1));

  const segments: DiffSegment[] = [];
  let index = 0;
  while (index < words.length) {
    if (!keep[index]) {
      while (index < words.length && !keep[index]) {
        index += 1;
      }
      segments.push({ text: "...", changed: false });
      continue;
    }
    const isChanged = changed[index];
    const runStart = index;
    while (index < words.length && keep[index] && changed[index] === isChanged) {
      index += 1;
    }
    segments.push({ text: words.slice(runStart, index).join(" "), changed: isChanged });
  }

  return segments;
}

function segmentsToText(segments: DiffSegment[]) {
  return segments.map((segment) => segment.text).join(" ");
}

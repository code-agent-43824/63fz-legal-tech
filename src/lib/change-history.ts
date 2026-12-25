export type TransitionChangeType = "changed" | "deleted" | "introduced";

export function normalizeForComparison(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

export function getTransitionChangeType(
  previousFragment: { text: string } | null,
  fragment: { text: string } | null,
): TransitionChangeType | null {
  if (previousFragment && fragment) {
    return normalizeForComparison(previousFragment.text) === normalizeForComparison(fragment.text)
      ? null
      : "changed";
  }

  if (fragment) {
    return "introduced";
  }

  if (previousFragment) {
    return "deleted";
  }

  return null;
}

/**
 * The laws the source names on the new wording and did not name on the old one. A norm that came
 * together with its whole article or part usually has no note of its own: the note is on the heading.
 */
export function findAmendingLaws(
  stableId: string,
  previous: Map<string, { amendedBy: string[] }>,
  next: Map<string, { amendedBy: string[] }>,
): string[] {
  const known = previous.get(stableId);
  const laws = (next.get(stableId)?.amendedBy ?? []).filter((law) => !known?.amendedBy.includes(law));
  if (laws.length > 0 || known || !next.has(stableId)) {
    return laws;
  }

  const parent = stableId.slice(0, stableId.lastIndexOf("."));
  return next.has(parent) && !previous.has(parent) ? findAmendingLaws(parent, previous, next) : [];
}

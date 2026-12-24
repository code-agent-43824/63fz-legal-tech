// Transitions between imported editions that skip editions the source does not have. The laws below
// changed 63-FZ in between: the notes in the source's own text name them, its list of editions has
// none for them (checked 2026-12-24, docs/JOURNAL.md). Remove an entry once its editions are imported.

export type HistoryGap = {
  fromVersionId: string;
  toVersionId: string;
  /** Laws whose own editions are missing, as the source names them. */
  laws: string[];
};

const HISTORY_GAPS: HistoryGap[] = [
  {
    fromVersionId: "63fz-revision-2011-04-06-effective-2011-04-08",
    toVersionId: "63fz-revision-2014-06-28-effective-2015-07-01",
    laws: [
      "от 01.07.2011 N 169-ФЗ",
      "от 10.07.2012 N 108-ФЗ",
      "от 05.04.2013 N 60-ФЗ",
      "от 02.07.2013 N 171-ФЗ",
      "от 02.07.2013 N 185-ФЗ",
      "от 12.03.2014 N 33-ФЗ",
    ],
  },
];

/** The gap that starts at this edition: its text stopped being in force before the next one begins. */
export function findGapAfterVersion(versionId: string | null | undefined) {
  return HISTORY_GAPS.find((gap) => gap.fromVersionId === versionId) ?? null;
}

export function findTransitionGap(fromVersionId: string, toVersionId: string) {
  return (
    HISTORY_GAPS.find(
      (gap) => gap.fromVersionId === fromVersionId && gap.toVersionId === toVersionId,
    ) ?? null
  );
}

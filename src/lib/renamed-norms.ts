/**
 * Addresses corrected once, on 2026-12-24 (docs/STABLE-ID.md). Links with the old ones were shared
 * and must keep opening the norm. The same pairs stand in the migration `correct_norm_addresses`.
 */
export const RENAMED_NORMS: Record<string, string> = {
  "63fz.article_8.part_5.paragraph_1": "63fz.article_8.part_6",
  "63fz.article_8.part_5.point_ru1": "63fz.article_8.part_5.point_2_1.point_ru1",
  "63fz.article_8.part_5.point_ru2": "63fz.article_8.part_5.point_2_1.point_ru2",
  "63fz.article_8.part_5.point_ru3": "63fz.article_8.part_5.point_2_1.point_ru3",
  "63fz.article_8.part_5.point_ru4": "63fz.article_8.part_5.point_2_1.point_ru4",
  "63fz.article_13.part_2.point_ru2": "63fz.article_13.part_2.point_6",
  "63fz.article_16.part_3.point_ru1": "63fz.article_16.part_3.point_1.point_ru1",
  "63fz.article_16.part_3.point_ru2": "63fz.article_16.part_3.point_1.point_ru2",
  "63fz.article_16.part_3_1.point_ru1": "63fz.article_16.part_3_1.point_2.point_ru1",
  "63fz.article_16.part_3_1.point_ru2": "63fz.article_16.part_3_1.point_2.point_ru2",
  "63fz.article_16.part_3_1.point_ru3": "63fz.article_16.part_3_1.point_2.point_ru3",
  "63fz.article_16.part_3_1.point_ru4": "63fz.article_16.part_3_1.point_2.point_ru4",
  "63fz.article_18.part_1.point_ru1": "63fz.article_18.part_1.point_1.point_ru1",
  "63fz.article_18.part_1.point_ru2": "63fz.article_18.part_1.point_1.point_ru2",
  "63fz.article_18.part_1.point_ru3": "63fz.article_18.part_1.point_1.point_ru3",
  "63fz.article_18.part_1.point_ru4": "63fz.article_18.part_1.point_1.point_ru4",
  "63fz.article_18.part_1.paragraph_1": "63fz.article_18.part_1.point_1.point_ru5",
  "63fz.article_18.part_2.point_ru2": "63fz.article_18.part_2.point_6",
};

/** An address the law really has wins over a renamed one: a later edition may use it again. */
export function resolveRenamedNorm(stableId: string, exists: (stableId: string) => boolean) {
  const renamed = Object.hasOwn(RENAMED_NORMS, stableId) ? RENAMED_NORMS[stableId] : null;
  return renamed && !exists(stableId) ? renamed : stableId;
}

/** A change is named by the norm and the two editions (`encodeChangeId`). */
export function resolveRenamedChange(changeId: string, exists: (stableId: string) => boolean) {
  const [stableId, ...editions] = changeId.split("..");
  return editions.length === 2 ? [resolveRenamedNorm(stableId, exists), ...editions].join("..") : changeId;
}

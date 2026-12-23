import {
  EDITORIAL_REVIEW_FIELD_NAMES,
  type EditorialReviewChecklist,
} from "@/lib/editorial-workflow";

const CHECKLIST_ITEMS = Object.keys(EDITORIAL_REVIEW_FIELD_NAMES) as Array<
  keyof EditorialReviewChecklist
>;

/** The publication checkboxes, named the way `readEditorialReviewChecklist` reads them. */
export function ReviewChecklistFields({
  labels,
}: {
  labels: Record<keyof EditorialReviewChecklist, string>;
}) {
  return (
    <div className="mt-2 grid gap-2">
      {CHECKLIST_ITEMS.map((item) => (
        <label className="flex gap-2 text-sm" key={item}>
          <input name={EDITORIAL_REVIEW_FIELD_NAMES[item]} required type="checkbox" value="yes" />
          {labels[item]}
        </label>
      ))}
    </div>
  );
}

// Two people, or two tabs, may have the same material open. A form therefore names the content it was
// opened with, and a write applies only while that content is still the stored one. Before, the later
// save silently erased the earlier one (found 2026-12-23).

import { EditorialInputError } from "@/lib/editorial-input-error";
import { EDITORIAL_VERSION_FIELD } from "@/lib/editorial-version-field";
import { hashEditorialContent } from "@/lib/editorial-workflow";

const EDITED_FIELDS = [
  "authorId", "reviewerId", "origin", "kind", "text", "sourceLinks",
  "reason", "purpose", "practicalMeaning",
  "type", "title", "description", "severity",
  "originalText", "proposedText", "rationale",
] as const;

type EditedContent = Partial<Record<(typeof EDITED_FIELDS)[number], string | null>> & { status?: string };

/**
 * A fingerprint of what the editor can change, not a timestamp: sending a material for review must
 * not make the text form next to it look outdated. `withStatus` is for kinds whose status is a field.
 */
export function formatEditorialVersion(content: EditedContent, { withStatus = false } = {}) {
  return hashEditorialContent([
    ...EDITED_FIELDS.map((field) => content[field]),
    withStatus ? content.status : null,
  ]);
}

export function assertOpenedVersion(formData: FormData, storedVersion: string) {
  if (formData.get(EDITORIAL_VERSION_FIELD) !== storedVersion) {
    throw staleVersionError();
  }
}

/** For an `updateMany` limited to the row as it was read: no row means a write came in between. */
export function assertEditorialVersionWritten({ count }: { count: number }) {
  if (count === 0) {
    throw staleVersionError();
  }
}

export function staleVersionError() {
  return new EditorialInputError(
    "Материал изменили, пока он был открыт у вас, поэтому ничего не сохранено. Скопируйте свой текст, обновите страницу и внесите правку ещё раз.",
  );
}

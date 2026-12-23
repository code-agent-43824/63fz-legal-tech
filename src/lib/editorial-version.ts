// Two people, or two tabs, may have the same material open. A form therefore names the version it
// was opened with, and a write applies only while that version is still the stored one. Before, the
// later save silently erased the earlier one (found 2026-12-23).

import { EditorialInputError } from "@/lib/editorial-input-error";

/** Form field with the version; the forms and the server both take the name from here. */
export const EDITORIAL_VERSION_FIELD = "openedVersion";

export function formatEditorialVersion(updatedAt: Date) {
  return updatedAt.toISOString();
}

export function readEditorialVersion(formData: FormData) {
  const version = new Date(String(formData.get(EDITORIAL_VERSION_FIELD) ?? ""));
  if (Number.isNaN(version.getTime())) {
    throw staleVersionError();
  }
  return version;
}

/** Pass the count of a conditional `updateMany`: no row means that the version has moved on. */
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

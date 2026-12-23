import { unstable_rethrow } from "next/navigation";
import { getCurrentEditorialActor } from "@/lib/auth";
import { EditorialInputError } from "@/lib/editorial-input-error";
import type { EditorialActor } from "@/lib/editorial-policy";

export type EditorialActionState = { status: "idle" | "done" } | { status: "failed"; message: string };

/**
 * Turns a write into an action whose failure goes back to its form. Before, a refusal was thrown, the
 * page was replaced by a server error, and the text the editor had typed was lost (found 2026-12-23).
 */
export function editorialAction(write: (formData: FormData) => Promise<void>) {
  return async (_previous: EditorialActionState, formData: FormData): Promise<EditorialActionState> => {
    try {
      await write(formData);
      return { status: "done" };
    } catch (error) {
      // `redirect()` works by throwing and must reach Next.
      unstable_rethrow(error);
      if (error instanceof EditorialInputError) {
        return { status: "failed", message: error.message };
      }
      console.error("Editorial action failed", error);
      return { status: "failed", message: "Не удалось сохранить: ошибка сервера. Попробуйте ещё раз." };
    }
  };
}

/** An expired session is a refusal as well: a redirect to the login page would discard the text. */
export async function requireEditorialActor(): Promise<EditorialActor> {
  const actor = await getCurrentEditorialActor();
  if (!actor) {
    throw new EditorialInputError(
      "Сессия закончилась. Войдите в соседней вкладке и отправьте форму ещё раз: текст здесь сохранится.",
    );
  }
  return actor;
}

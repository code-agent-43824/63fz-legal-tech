"use client";

import { unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import type { EditorialActionState } from "./editorial-action";

const IDLE: EditorialActionState = { status: "idle" };
const REQUEST_FAILED: EditorialActionState = {
  status: "failed",
  message:
    "Не удалось отправить. Проверьте связь и попробуйте ещё раз; если не поможет, скопируйте текст и обновите страницу.",
};

export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = false,
}: {
  action: (state: EditorialActionState, formData: FormData) => Promise<EditorialActionState>;
  children: ReactNode;
  className?: string;
  /** For forms that add something: leave them empty for the next entry. */
  resetOnSuccess?: boolean;
}) {
  const [state, dispatch, isPending] = useActionState(
    async (previous: EditorialActionState, formData: FormData) => {
      try {
        return await action(previous, formData);
      } catch (error) {
        unstable_rethrow(error);
        // No connection, or the page is older than the release and its action is gone.
        return REQUEST_FAILED;
      }
    },
    IDLE,
  );
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (resetOnSuccess && state.status === "done") {
      formRef.current?.reset();
    }
  }, [resetOnSuccess, state]);

  // React resets a form after its `action` has run, also when the action reported a failure, and the
  // typed text would be gone. Dispatching from `onSubmit` does not reset. `action` stays because React
  // replays a submit made before hydration only for a form that has one.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) {
      return;
    }
    const formData = new FormData(event.currentTarget);
    startTransition(() => dispatch(formData));
  }

  return (
    <form action={dispatch} aria-busy={isPending} className={className} onSubmit={submit} ref={formRef}>
      {children}
      {state.status === "failed" ? (
        <p className="mt-3 text-sm font-medium text-red-700" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

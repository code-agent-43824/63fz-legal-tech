"use client";

import { unstable_rethrow } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { EDITORIAL_VERSION_FIELD } from "@/lib/editorial-version-field";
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
  doneMessage = "Сохранено.",
  openedVersion,
  resetOnSuccess = false,
}: {
  action: (state: EditorialActionState, formData: FormData) => Promise<EditorialActionState>;
  children: ReactNode;
  className?: string;
  doneMessage?: string;
  /** What the stored material looked like when the page was built; see `editorial-version.ts`. */
  openedVersion?: string;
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
  const [editedSince, setEditedSince] = useState<EditorialActionState | null>(null);
  const basedOn = useRef(openedVersion);
  const lastStored = useRef<FormFields | null>(null);
  const lastSent = useRef<FormFields | null>(null);

  // Any action refreshes the page, and with it `openedVersion`. Text typed here is still based on the
  // older content then, so the new version is taken over only when nothing was typed or this form has
  // just saved it. Otherwise the save would pass the check and erase another person's edit.
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const stored = readFields(form, "stored");
    const shown = readFields(form, "shown");
    const untouched = [...shown].every(
      ([name, value]) => value === stored.get(name) || value === lastStored.current?.get(name),
    );
    if (untouched) {
      if (!hasSameFields(shown, stored)) {
        // The browser keeps the old text in a hydrated field although its stored value has changed.
        form.reset();
      }
      basedOn.current = openedVersion;
    } else if (lastSent.current && hasSameFields(lastSent.current, stored)) {
      basedOn.current = openedVersion;
    }
    lastStored.current = stored;
  }, [openedVersion]);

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
    if (basedOn.current !== undefined) {
      formData.set(EDITORIAL_VERSION_FIELD, basedOn.current);
    }
    lastSent.current = readFields(event.currentTarget, "shown");
    setEditedSince(null);
    startTransition(() => dispatch(formData));
  }

  return (
    <form action={dispatch} aria-busy={isPending} className={className} onInput={() => setEditedSince(state)} onSubmit={submit} ref={formRef}>
      {openedVersion === undefined ? null : (
        <input name={EDITORIAL_VERSION_FIELD} type="hidden" value={openedVersion} />
      )}
      {children}
      <div role="status">
        {state.status === "done" && !isPending && editedSince !== state ? (
          <p className="mt-3 text-sm font-medium text-emerald-800">{doneMessage}</p>
        ) : null}
      </div>
      {state.status === "failed" ? (
        <p className="mt-3 text-sm font-medium text-red-700" role="alert">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}

type FormFields = Map<string, string>;

function hasSameFields(left: FormFields, right: FormFields) {
  return [...left].every(([name, value]) => right.get(name) === value);
}

/** The editable fields as text: `stored` as the server rendered them, `shown` as they are on screen. */
function readFields(form: HTMLFormElement, source: "stored" | "shown"): FormFields {
  const fields = [...form.elements].flatMap((element) => {
    if (element instanceof HTMLTextAreaElement || (element instanceof HTMLInputElement && element.type === "text")) {
      return [[element.name, source === "stored" ? element.defaultValue : element.value]];
    }
    if (element instanceof HTMLSelectElement) {
      const stored = [...element.options].find((option) => option.defaultSelected)?.value;
      return [[element.name, source === "stored" ? (stored ?? "") : element.value]];
    }
    return [];
  });
  return new Map(fields.map(([name, value]) => [name, value.replace(/\r\n/g, "\n").trim()]));
}

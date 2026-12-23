import assert from "node:assert/strict";
import test from "node:test";
import { redirect } from "next/navigation";
import { editorialAction } from "../src/app/admin/editorial-action";
import { readRequiredText, requireDeleteConfirmation } from "../src/lib/admin-validation";

const IDLE = { status: "idle" } as const;

// Found 2026-12-23: a refusal was thrown, the page became a server error, and the text was lost.
test("a refusal goes back to the form in the editor's language", async () => {
  const save = editorialAction(async (formData) => {
    readRequiredText(formData, "text", 5);
  });
  const form = new FormData();

  assert.deepEqual(await save(IDLE, form), { status: "failed", message: "Текст: заполните поле." });
  form.set("text", "слишком длинно");
  assert.deepEqual(await save(IDLE, form), {
    status: "failed",
    message: "Текст: не больше 5 символов, сейчас 14.",
  });
  form.set("text", "ровно");
  assert.deepEqual(await save(IDLE, form), { status: "done" });

  const remove = editorialAction(async (formData) => requireDeleteConfirmation(formData));
  assert.equal((await remove(IDLE, form)).status, "failed");
});

test("an unexpected error is reported without its details", async (context) => {
  const log = context.mock.method(console, "error", () => {});
  const save = editorialAction(async () => {
    throw new Error("connect postgresql://user:secret@host");
  });

  const state = await save(IDLE, new FormData());
  assert.equal(state.status, "failed");
  assert.doesNotMatch(JSON.stringify(state), /secret|postgresql/);
  assert.equal(log.mock.callCount(), 1, "the details stay in the server log");
});

test("a redirect is not swallowed as a failure", async () => {
  const save = editorialAction(async () => redirect("/admin/login"));

  await assert.rejects(save(IDLE, new FormData()), /NEXT_REDIRECT/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  assertEditorialVersionWritten,
  EDITORIAL_VERSION_FIELD,
  formatEditorialVersion,
  readEditorialVersion,
} from "../src/lib/editorial-version";

test("a form carries the exact version it was opened with", () => {
  const updatedAt = new Date("2026-12-23T10:11:12.345Z");
  const form = new FormData();
  form.set(EDITORIAL_VERSION_FIELD, formatEditorialVersion(updatedAt));

  assert.equal(readEditorialVersion(form).getTime(), updatedAt.getTime());
});

test("a missing or outdated version refuses the write", () => {
  const form = new FormData();
  assert.throws(() => readEditorialVersion(form), /изменили, пока он был открыт/);
  form.set(EDITORIAL_VERSION_FIELD, "yesterday");
  assert.throws(() => readEditorialVersion(form), /изменили, пока он был открыт/);

  assert.throws(() => assertEditorialVersionWritten({ count: 0 }), /ничего не сохранено/);
  assert.doesNotThrow(() => assertEditorialVersionWritten({ count: 1 }));
});

// Found 2026-12-23: with the same material open in two tabs, the second save erased the first.
test("editorial saves and publications never write unconditionally", () => {
  for (const file of ["fragments/[id]/actions.ts", "changes/actions.ts"]) {
    const source = readFileSync(new URL(`../src/app/admin/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(
      source,
      /\b(plainExplanation|expertComment|issue|proposedRevision|fragmentChangeExplanation)\.(update|upsert)\(/,
      file,
    );
  }
});

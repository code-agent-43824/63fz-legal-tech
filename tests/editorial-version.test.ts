import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assertEditorialVersionWritten, assertOpenedVersion, formatEditorialVersion } from "../src/lib/editorial-version";
import { EDITORIAL_VERSION_FIELD } from "../src/lib/editorial-version-field";

const material = { authorId: "e1", origin: "human", text: "Текст", sourceLinks: null, status: "draft" };

function openedWith(version: string) {
  const form = new FormData();
  form.set(EDITORIAL_VERSION_FIELD, version);
  return form;
}

test("a form opened with the stored content may write", () => {
  const form = openedWith(formatEditorialVersion(material));
  assert.doesNotThrow(() => assertOpenedVersion(form, formatEditorialVersion({ ...material })));
});

test("any edited field makes the opened content outdated", () => {
  const form = openedWith(formatEditorialVersion(material));
  for (const change of [{ text: "Другой" }, { authorId: "e2" }, { sourceLinks: "https://a.example" }]) {
    const stored = formatEditorialVersion({ ...material, ...change });
    assert.throws(() => assertOpenedVersion(form, stored), /изменили, пока он был открыт/);
  }
  assert.throws(() => assertOpenedVersion(new FormData(), formatEditorialVersion(material)), /ничего не сохранено/);
  assert.throws(() => assertEditorialVersionWritten({ count: 0 }), /ничего не сохранено/);
});

test("a workflow step does not outdate the text, but an edited status does", () => {
  const reviewed = { ...material, status: "in_review" };
  assert.equal(formatEditorialVersion(material), formatEditorialVersion(reviewed));
  assert.notEqual(
    formatEditorialVersion(material, { withStatus: true }),
    formatEditorialVersion(reviewed, { withStatus: true }),
  );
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

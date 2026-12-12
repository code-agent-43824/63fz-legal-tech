import assert from "node:assert/strict";
import test from "node:test";
import { buildTextDiffSummary } from "../src/lib/text-diff";

test("highlights changed text range in both versions", () => {
  const diff = buildTextDiffSummary(
    "one two old words five six",
    "one two new better words five six",
  );

  assert.deepEqual(
    diff.beforeSegments.filter((segment) => segment.changed).map((segment) => segment.text),
    ["old"],
  );
  assert.deepEqual(
    diff.afterSegments.filter((segment) => segment.changed).map((segment) => segment.text),
    ["new better"],
  );
});

test("keeps context around changed words", () => {
  const diff = buildTextDiffSummary("alpha beta gamma", "alpha beta delta");

  assert.equal(diff.beforeSnippet, "alpha beta gamma");
  assert.equal(diff.afterSnippet, "alpha beta delta");
});

const changedTexts = (segments: { text: string; changed: boolean }[]) =>
  segments.filter((segment) => segment.changed).map((segment) => segment.text);

// Found 2026-12-12 on production: two amendments in one part were highlighted as a single block of
// 79 words, 96% of which had not changed.
test("two separate amendments are highlighted as two places, not one block", () => {
  const filler = Array.from({ length: 30 }, (_, index) => `слово${index}`).join(" ");
  const diff = buildTextDiffSummary(
    `в размере 30 миллионов рублей ${filler} в лицензии федерального органа`,
    `в размере 100 миллионов рублей ${filler} в лицензии уполномоченного федерального органа`,
  );

  assert.deepEqual(changedTexts(diff.beforeSegments), ["30"]);
  assert.deepEqual(changedTexts(diff.afterSegments), ["100", "уполномоченного"]);
  assert.ok(
    diff.afterSegments.some((segment) => segment.text === "..." && !segment.changed),
    "the long unchanged stretch between the two places collapses",
  );
});

test("a pure insertion keeps context around the insertion point on the old side", () => {
  const diff = buildTextDiffSummary(
    "срок не превышающий десяти дней со дня принятия решения",
    "срок не превышающий десяти календарных дней со дня принятия решения",
  );

  assert.deepEqual(changedTexts(diff.beforeSegments), []);
  assert.equal(diff.beforeSnippet, "срок не превышающий десяти дней со дня принятия решения");
  assert.deepEqual(changedTexts(diff.afterSegments), ["календарных"]);
});

test("a lone matching word inside a rewritten passage does not split the highlight", () => {
  const diff = buildTextDiffSummary(
    "центр обязан хранить и выдавать копии",
    "центр должен передать и уничтожить копии",
  );

  assert.deepEqual(changedTexts(diff.beforeSegments), ["обязан хранить и выдавать"]);
  assert.deepEqual(changedTexts(diff.afterSegments), ["должен передать и уничтожить"]);
});

import assert from "node:assert/strict";
import test from "node:test";
import { findGapAfterVersion, findTransitionGap } from "../src/lib/history-gaps";
import { formatRewordedNote, getMaterialFit, getRevisionNeed } from "../src/lib/norm-materials";

const version = (id: string, effectiveDate: string) => ({ createdAt: effectiveDate, effectiveDate, id, title: id });
const past = version("past", "2025-01-01T00:00:00Z");
const current = version("current", "2026-03-01T00:00:00Z");
const future = version("future", "2027-03-01T00:00:00Z");
const source = { lawVersion: past, text: "Прежний текст." };

test("a material fits every edition that has the wording it was written for", () => {
  for (const shown of [past, current, future]) {
    assert.equal(getMaterialFit(source, "Прежний  текст.\n", shown, shown === current), "same");
  }
});

test("only the current edition shows a material written for an earlier wording, and marks it", () => {
  assert.equal(getMaterialFit(source, "Новый текст.", current, true), "reworded-since");
  assert.equal(getMaterialFit(source, "Новый текст.", past, false), "other-wording");
  assert.equal(getMaterialFit(source, "Новый текст.", future, false), "other-wording");
  // Written for an edition still ahead: "the text has changed since" would be untrue.
  assert.equal(getMaterialFit({ ...source, lawVersion: future }, "Новый текст.", current, true), "other-wording");
  assert.equal(
    formatRewordedNote("Ред. от 01.01.2025, действует с 01.01.2025"),
    "Написано для редакции: ред. от 01.01.2025, действует с 01.01.2025. С тех пор текст нормы изменился.",
  );
});

test("an author is asked to revise what the current edition reworded or dropped", () => {
  assert.equal(getRevisionNeed(source, { text: "Прежний текст." }), null);
  assert.equal(getRevisionNeed(source, { text: "Новый текст." }), "reworded");
  assert.equal(getRevisionNeed(source, null), "removed");
});

test("the editions missing between 2011 and 2015 are named, other transitions are not", () => {
  const gap = findGapAfterVersion("63fz-revision-2011-04-06-effective-2011-04-08");
  assert.equal(gap?.laws.length, 6);
  assert.equal(findTransitionGap(gap!.fromVersionId, gap!.toVersionId), gap);
  assert.equal(findGapAfterVersion(gap!.toVersionId), null);
  assert.equal(findGapAfterVersion(null), null);
});

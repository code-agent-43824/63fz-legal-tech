import assert from "node:assert/strict";
import test from "node:test";
import { countIntroducedDisplayFragments, selectDisplayFragments } from "../src/lib/law-data";

function row(id: string, type: string, text: string, parentId: string | null = null) {
  return { id, stableId: id, parentId, type, text };
}

test("article rows that only group their parts are not displayed", () => {
  const rows = [
    row("63fz.article_1", "article", "", null),
    row("63fz.article_1.part_1", "part", "Текст", "63fz.article_1"),
    row("63fz.article_2", "article", "Статья без частей", null),
    row("63fz.article_3.part_1", "part", "   ", null),
  ];

  assert.deepEqual(
    selectDisplayFragments(rows).map((fragment) => fragment.stableId),
    ["63fz.article_1.part_1", "63fz.article_2"],
  );
});

// Found 2026-12-12: the 2011 edition showed "Введено 199" while 170 displayed fragments were new.
test("introduced counts only displayed fragments missing from the selected edition", () => {
  const selected = [{ stableId: "63fz.article_1.part_1" }];
  const current = [
    row("63fz.article_1", "article", "Статья 1", null),
    row("63fz.article_1.part_1", "part", "Текст", "63fz.article_1"),
    row("63fz.article_17_1", "article", "Статья 17.1", null),
    row("63fz.article_17_1.part_1", "part", "Новая часть", "63fz.article_17_1"),
    row("63fz.article_17_1.part_2", "part", "Новая часть", "63fz.article_17_1"),
  ];

  assert.equal(countIntroducedDisplayFragments(selected, current), 2);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import type { ReaderData } from "../src/lib/law-data";
import type { ReaderFragment } from "../src/lib/law-data";
import { buildReaderSearchResults, MAX_SEARCH_RESULTS } from "../src/lib/reader-search";

test("searches public law text, editorial blocks, and change history", () => {
  const readerData = makeReaderData();

  assert.equal(buildReaderSearchResults(readerData, "нотариальной").results.at(0)?.kind, "law-text");
  assert.equal(
    buildReaderSearchResults(readerData, "простое объяснение").results.at(0)?.kind,
    "editorial",
  );
  assert.equal(buildReaderSearchResults(readerData, "457-ФЗ").results.at(0)?.kind, "change-history");
});

// Found 2026-12-23: the law is typed without "ё", so "учёт" found nothing where "учет" found 24 hits.
test("treats ё and е as the same letter, in the query and in the text", () => {
  const readerData = makeReaderData();
  readerData.fragments[0].text = "Ведется учет ключей. Срок продлён.";

  for (const query of ["учет", "учёт", "УЧЁТ", "продлен", "продлён"]) {
    const [hit] = buildReaderSearchResults(readerData, query).results;
    assert.equal(hit?.kind, "law-text", query);
    assert.match(hit.excerpt, /Срок продлён/, query);
  }
});

test("does not return results for short or absent queries", () => {
  const readerData = makeReaderData();

  assert.deepEqual(buildReaderSearchResults(readerData, "н"), { results: [], total: 0 });
  assert.deepEqual(buildReaderSearchResults(readerData, "нет такого текста"), {
    results: [],
    total: 0,
  });
});

// Found 2026-12-12: history entries of early articles filled the 50-result cap, so the only match
// in the law text, in a later article, never appeared.
test("law text hits come first even when history hits precede them in the law", () => {
  const base = makeReaderData().fragments[0];
  const historyEntry = base.changeHistory[0];
  const early: ReaderFragment[] = Array.from({ length: 60 }, (_, index) => ({
    ...base,
    id: `early-${index}`,
    stableId: `63fz.article_1.part_${index + 1}`,
    text: "Текст без совпадения.",
    blocks: [],
    changeHistory: [{ ...historyEntry, changeId: `c${index}`, reason: "Практический пример." }],
  }));
  const late: ReaderFragment = {
    ...base,
    id: "late",
    stableId: "63fz.article_12.part_1",
    text: "обеспечивают практическую невозможность вычисления ключа",
    blocks: [],
    changeHistory: [],
  };
  const readerData = { ...makeReaderData(), fragments: [...early, late] };

  const { results, total } = buildReaderSearchResults(readerData, "практическ");

  assert.equal(results[0].stableId, "63fz.article_12.part_1");
  assert.equal(results[0].kind, "law-text");
  assert.equal(results.length, MAX_SEARCH_RESULTS);
  assert.equal(total, 61, "the total counts every hit, not just the ones shown");
});

test("the reader data carries no placeholder text for search to match", () => {
  const source = readFileSync("src/lib/law-data.ts", "utf8");

  assert.doesNotMatch(source, /пока не заполнено/);
});

function makeReaderData(): ReaderData {
  return {
    isDemo: false,
    versions: [],
    selectedVersionId: "current",
    currentVersionId: "current",
    selectedVersionLabel: "Текущая редакция",
    toc: [],
    fragments: [
      {
        id: "63fz.article_18.part_2.point_8",
        stableId: "63fz.article_18.part_2.point_8",
        parentStableId: "63fz.article_18.part_2",
        type: "point",
        title: "Пункт 8",
        text: "Текст закона про нотариальной доверенности.",
        changeStatus: "current",
        references: [],
        blocks: [{ title: "Простыми словами", text: "Простое объяснение нормы.", sourceLinks: [] }],
        changeHistory: [
          {
            changeId: "63fz.article_18.part_2.point_8..old..current",
            status: "introduced",
            stableId: "63fz.article_18.part_2.point_8",
            fromVersionId: "old",
            toVersionId: "current",
            versionId: "current",
            versionLabel: "Текущая редакция",
            previousVersionLabel: "Старая редакция",
            amendingLaws: [],
            movedWith: null,
            beforeSnippet: null,
            afterSnippet: "нотариальная доверенность",
            beforeSegments: [],
            afterSegments: [],
            hasPublishedExplanation: true,
            reason: "Введено 457-ФЗ.",
            purpose: "Уточнить полномочия.",
            practicalMeaning: "Практический смысл.",
            sourceLinks: [
              {
                href: "https://publication.pravo.gov.ru/document/0001202308040064",
                label: "publication.pravo.gov.ru",
              },
            ],
          },
        ],
      },
    ],
    articleMaterials: [],
    changeSummary: {
      introduced: 0,
      unchanged: 0,
      changed: 0,
      deleted: 0,
    },
  };
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  findArticle,
  findNeighbourArticles,
  fragmentPlace,
  groupByArticle,
  historySummary,
  splitArticleTitle,
  splitFragmentNumber,
} from "../src/lib/fragment-layout";
import type { ReaderFragment, ReaderTocItem } from "../src/lib/law-data";

const ARTICLE = "Статья 5. Виды электронных подписей, их проверка";

function node(stableId: string, parentStableId: string | null, title: string, type: string): ReaderTocItem {
  return { id: `a-${stableId}`, parentStableId, stableId, title, type };
}

const TOC = [
  node("63fz.document", null, "Закон", "law"),
  node("63fz.article_5", "63fz.document", ARTICLE, "article"),
  node("63fz.article_5.part_1", "63fz.article_5", `${ARTICLE}, часть 1`, "part"),
  node("63fz.article_5.part_1.point_1", "63fz.article_5.part_1", `${ARTICLE}, часть 1, пункт 1`, "point"),
  node("63fz.article_5.part_1.point_2", "63fz.article_5.part_1", `${ARTICLE}, часть 1, пункт 2`, "point"),
  node("63fz.article_5_1", "63fz.document", "Статья 5.1. Иное", "article"),
  node("63fz.article_5_1.paragraph_1", "63fz.article_5_1", "Статья 5.1. Иное, абзац 1", "paragraph"),
];
const TOC_MAP = new Map(TOC.map((item) => [item.stableId, item]));

function fragments(...stableIds: string[]): ReaderFragment[] {
  return stableIds.map((stableId) => ({
    ...TOC_MAP.get(stableId)!,
    blocks: [],
    changeHistory: [],
    changeStatus: "current",
    references: [],
    text: "",
  }));
}

test("the number of a fragment is set apart without changing the official text", () => {
  const cases: Array<[string, string]> = [
    ["1. Видами электронных подписей", "1."],
    ["2.1. Удостоверяющему центру", "2.1."],
    ["7.1-8. Части утратили силу.", "7.1-8."],
    ["1.2) создает сертификаты", "1.2)"],
    ["б) отказать заявителю", "б)"],
    ["3)\nпозволяет", "3)"],
    ["6 апреля 2011 года", ""],
    ["Настоящий Федеральный закон", ""],
    ["1.", ""],
    ["", ""],
  ];

  for (const [text, number] of cases) {
    const split = splitFragmentNumber(text);
    assert.equal(split.number, number, text);
    assert.equal(split.number + split.gap + split.body, text);
  }
});

test("titles split into the article and the place inside it", () => {
  assert.deepEqual(splitArticleTitle("Статья 17.1. Использование"), { number: "17.1", name: "Использование" });
  assert.deepEqual(splitArticleTitle("DEMO"), { number: "", name: "DEMO" });
  assert.equal(fragmentPlace(`${ARTICLE}, часть 1, пункт 2`, ARTICLE), "Часть 1, пункт 2");
  assert.equal(fragmentPlace("Другое, часть 1", ARTICLE), "Другое, часть 1");
});

test("an article is one group with its points nested under their part", () => {
  const groups = groupByArticle(
    fragments(
      "63fz.document",
      "63fz.article_5.part_1",
      "63fz.article_5.part_1.point_1",
      "63fz.article_5_1.paragraph_1",
    ),
    TOC_MAP,
  );

  assert.deepEqual(
    groups.map((group) => [
      group.article?.stableId ?? null,
      group.lines.map(({ level, place }) => [level, place]),
    ]),
    [
      [null, [[0, null]]],
      ["63fz.article_5", [[0, null], [1, null]]],
      ["63fz.article_5_1", [[0, null]]],
    ],
  );
});

test("a subpoint stands one step deeper than its point", () => {
  const point = "63fz.article_5.part_1.point_1";
  const subpoint = node(`${point}.point_ru1`, point, `${ARTICLE}, часть 1, пункт 1, подпункт «а»`, "point");
  const fragment = { ...fragments(point)[0], ...subpoint };
  const [inPart] = groupByArticle([...fragments("63fz.article_5.part_1", point), fragment], new Map([...TOC_MAP, [subpoint.stableId, subpoint]]));
  const [alone] = groupByArticle([fragment], new Map([...TOC_MAP, [subpoint.stableId, subpoint]]));

  assert.deepEqual(inPart.lines.map((line) => line.level), [0, 1, 2]);
  assert.equal(alone.lines[0].place, "Часть 1, пункт 1, подпункт «а»");
});

test("the note names the amending law, and a renumbered norm is not called new", () => {
  const entry = { status: "introduced", versionLabel: "Ред. от 04.08.2023" } as ReaderFragment["changeHistory"][number];
  assert.equal(
    historySummary([{ ...entry, amendingLaws: ["04.08.2023 N 457-ФЗ"], movedWith: null }]),
    "(введено: ред. от 04.08.2023, 457-ФЗ)",
  );
  assert.equal(
    historySummary([{ ...entry, amendingLaws: [], movedWith: "Статья 10, пункт 1" }]),
    "(перенумеровано: ред. от 04.08.2023)",
  );
});

test("a point shown without its part names its place once", () => {
  const [group] = groupByArticle(
    fragments("63fz.article_5.part_1.point_1", "63fz.article_5.part_1.point_2"),
    TOC_MAP,
  );

  assert.deepEqual(group.lines.map((line) => line.place), ["Часть 1, пункт 1", null]);
});

test("neighbouring articles follow the order of the law", () => {
  assert.equal(findArticle("63fz.article_5.part_1.point_2", TOC_MAP)?.stableId, "63fz.article_5");
  assert.equal(findArticle("63fz.document", TOC_MAP), null);
  assert.equal(findNeighbourArticles(TOC, "63fz.article_5").previous, null);
  assert.equal(findNeighbourArticles(TOC, "63fz.article_5").next?.stableId, "63fz.article_5_1");
  assert.equal(findNeighbourArticles(TOC, "63fz.article_5_1").next, null);
});

test("the history note names the newest change", () => {
  const entry = (status: string, versionLabel: string) =>
    ({ amendingLaws: [] as string[], movedWith: null, status, versionLabel }) as ReaderFragment["changeHistory"][number];
  const introduced = entry("introduced", "Ред. от 30.12.2015");
  const changed = entry("changed", "Ред. от 27.12.2019");

  assert.equal(historySummary([introduced]), "(введено: ред. от 30.12.2015)");
  assert.equal(
    historySummary([introduced, changed]),
    "(изменений: 2, последнее — изменено: ред. от 27.12.2019)",
  );
});

test("the reader's fonts are served with the site", () => {
  const source = readFileSync("src/app/reader-fonts.ts", "utf8");
  assert.doesNotMatch(source, /next\/font\/google|https?:/);
});

test("a folded change history says that it holds a published explanation", () => {
  const source = readFileSync("src/app/law-reader.tsx", "utf8");
  const summary = /<summary[^]*?<\/summary>/g;
  const history = source.match(summary)?.find((markup) => markup.includes("historySummary("));

  assert.match(history ?? "", /hasPublishedExplanation[^]*есть пояснение/);
});

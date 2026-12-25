import assert from "node:assert/strict";
import test from "node:test";
import { findAmendingLaws } from "../src/lib/change-history";
import { findRenumberedNorms } from "../src/lib/law-data";
import {
  compareEditions,
  hashSourceText,
  listEditorialContentOnRemovedFragments,
  parseLawHtml,
  reconstructFullTextFromDetailedFragments,
  sha256,
  validateParsedLaw,
} from "../scripts/import-63fz";

const fixtureHtml = `
<html>
  <body>
    <div id="js-revisions-status">Редакция от 31.07.2025</div>
    <div id="js-doc-text-content-part">
      <p>ФЕДЕРАЛЬНЫЙ ЗАКОН
ОБ ЭЛЕКТРОННОЙ ПОДПИСИ</p>
      <h3>Статья 1. Общие положения</h3>
      <p class="dt-m1"><span class="dt-m">1.</span> 1. Первая часть.</p>
      <p class="dt-m2"><span class="dt-m">1)</span> 1) Первый пункт.</p>
      <p>Ненумерованный абзац.</p>
      <h3>Статья 16.1. Составная статья</h3>
      <p class="dt-m1"><span class="dt-m">1.</span> 1. Другая часть.</p>
    </div>
  </body>
</html>`;

test("importer fixture preserves stable IDs and detailed reconstruction", () => {
  const parsed = parseLawHtml(fixtureHtml, {
    effectiveDate: "2026-03-01",
    revisionDate: "2025-07-31",
  });

  assert.deepEqual(
    parsed.fragments.map((fragment) => fragment.stableId),
    [
      "63fz.document",
      "63fz.article_1",
      "63fz.article_1.part_1",
      "63fz.article_1.part_1.point_1",
      "63fz.article_1.part_1.paragraph_1",
      "63fz.article_16_1",
      "63fz.article_16_1.part_1",
    ],
  );
  assert.deepEqual(
    parsed.fragments.map((fragment) => fragment.title),
    [
      "Федеральный закон от 06.04.2011 N 63-ФЗ «Об электронной подписи»",
      "Статья 1. Общие положения",
      "Статья 1. Общие положения, часть 1",
      "Статья 1. Общие положения, часть 1, пункт 1",
      "Статья 1. Общие положения, часть 1, абзац 1",
      "Статья 16.1. Составная статья",
      "Статья 16.1. Составная статья, часть 1",
    ],
  );
  assert.equal(reconstructFullTextFromDetailedFragments(parsed), parsed.fullText);
  assert.equal(sha256(parsed.fullText).length, 64);
});

test("historical article sequences may omit only later inserted articles", () => {
  const articleHtml = Array.from(
    { length: 20 },
    (_, index) =>
      `<h3>Статья ${index + 1}. Историческая статья</h3><p>Исторический текст статьи ${index + 1}, достаточный для проверки.</p>`,
  ).join("");
  const parsed = parseLawHtml(
    `<div id="js-revisions-status">Редакция от 06.04.2011</div><div id="js-doc-text-content-part"><p>ФЕДЕРАЛЬНЫЙ ЗАКОН ОБ ЭЛЕКТРОННОЙ ПОДПИСИ</p>${articleHtml}</div>`,
    { effectiveDate: "2011-04-08", revisionDate: "2011-04-06" },
  );

  assert.equal(
    validateParsedLaw(parsed).some((warning) => warning.startsWith("Unexpected article sequence")),
    false,
  );

  parsed.articles.splice(9, 1);
  assert.equal(
    validateParsedLaw(parsed).some((warning) => warning.startsWith("Unexpected article sequence")),
    true,
  );
});

const page = (body: string) =>
  `<div id="js-revisions-status">Редакция от 31.07.2025</div><div id="js-doc-text-content-part"><p>ФЕДЕРАЛЬНЫЙ ЗАКОН ОБ ЭЛЕКТРОННОЙ ПОДПИСИ</p>${body}</div>`;
const metadata = { effectiveDate: "2026-03-01", revisionDate: "2025-07-31" };
const warningsOf = (body: string, start: string) =>
  validateParsedLaw(parseLawHtml(page(body), metadata)).filter((warning) => warning.startsWith(start));

// Independent audit, 2026-12-24.
test("a lettered subpoint belongs to its point, and a number typed into the text is still a number", () => {
  const { fragments } = parseLawHtml(
    page(
      `<h3>Статья 18. Выдача квалифицированного сертификата</h3>
       <p class="dt-m1"><span class="dt-m">1.</span> Удостоверяющий центр обязан:</p>
       <p class="dt-m2"><span class="dt-m">1)</span> идентифицировать заявителя:</p>
       <p class="dt-m2"><span class="dt-m">а)</span> в отношении физического лица;</p>
       <p class="dt-p">б)&nbsp;в отношении государственного органа. <span class="dt-r">(в ред. Федерального закона <a>от 21.04.2025 N 94-ФЗ</a>)</span></p>
       <p class="dt-m2"><span class="dt-m">2)</span> получить подтверждение.</p>
       <p>Абзац без номера от 6 апреля.</p>
       <p class="dt-p">2.&nbsp;Вторая часть.</p>`,
    ),
    metadata,
  );
  assert.deepEqual(
    fragments.slice(2).map(({ amendedBy, stableId, title, type }) => [stableId.slice(16), type, title.split(", ").slice(1).join(", "), ...amendedBy]),
    [
      ["part_1", "part", "часть 1"],
      ["part_1.point_1", "point", "часть 1, пункт 1"],
      ["part_1.point_1.point_ru1", "point", "часть 1, пункт 1, подпункт «а»"],
      ["part_1.point_1.point_ru2", "point", "часть 1, пункт 1, подпункт «б»", "21.04.2025 N 94-ФЗ"],
      ["part_1.point_2", "point", "часть 1, пункт 2"],
      ["part_1.paragraph_1", "paragraph", "часть 1, абзац 1"],
      ["part_2", "part", "часть 2"],
    ],
  );
});

test("an edition with articles 13.1 and 14.1 raises no sequence warning, a missing or misplaced one does", () => {
  const numbers = Array.from({ length: 20 }, (_, index) => `${index + 1}`);
  const law = (list: string[]) =>
    list.map((number) => `<h3>Статья ${number}. Статья</h3><p>Текст статьи ${number}, достаточный для проверки.</p>`).join("");
  const start = "Unexpected article sequence";
  const extended = [...numbers.slice(0, 13), "13.1", "14", "14.1", ...numbers.slice(14)];

  assert.deepEqual(warningsOf(law(extended), start), []);
  assert.equal(warningsOf(law(numbers.filter((number) => number !== "7")), start).length, 1);
  assert.equal(warningsOf(law(["2", "1", ...numbers.slice(2)]), start).length, 1);
});

test("a misprinted number is corrected only where it is listed, and stops the import elsewhere", () => {
  const points = (article: number, text: string) =>
    `<h3>Статья ${article}. Статья</h3><p class="dt-m1"><span class="dt-m">1.</span> Первая.</p><p class="dt-m1"><span class="dt-m">2.</span> Вторая:</p>
     ${[1, 2, 3, 4, 5].map((point) => `<p class="dt-m2"><span class="dt-m">${point})</span> пункт;</p>`).join("")}
     <p class="dt-m2"><span class="dt-m">б)</span> ${text}</p><p class="dt-m2"><span class="dt-m">7)</span> пункт.</p>`;
  const start = "Numbering break";
  const listed = points(18, "номер свидетельства о постановке на учет в налоговом органе;");
  const parsed = parseLawHtml(page(listed), metadata);

  assert.deepEqual(warningsOf(listed, start), []);
  assert.deepEqual(parsed.corrections.map((item) => item.parent), ["63fz.article_18.part_2"]);
  const point = parsed.fragments.find((fragment) => fragment.stableId === "63fz.article_18.part_2.point_6")!;
  assert.match(point.text, /^6\) номер свидетельства/);
  assert.equal(reconstructFullTextFromDetailedFragments(parsed), parsed.fullText);
  // The stored hash is of what the source says, so the edition can still be checked against it.
  assert.equal(hashSourceText(parsed), sha256(parsed.fullText.replace("6) номер", "б) номер")));

  assert.equal(warningsOf(points(12, "другой текст;"), start).length, 2);
});

test("the report lists every change and points at one no law is named for", () => {
  const norm = (stableId: string, text: string, amendedBy: string[] = [], type = "part") =>
    ({ amendedBy, stableId, text, type }) as Parameters<typeof compareEditions>[0][number];
  const law = "26.06.2026 N 210-ФЗ";
  const { changes, ...counts } = compareEditions(
    [norm("63fz.article_2", "а б в", [], "article"), norm("63fz.article_2.part_1", "а"), norm("63fz.article_2.part_2", "б"), norm("63fz.article_2.part_3", "в")],
    [norm("63fz.article_2", "А Б", [], "article"), norm("63fz.article_2.part_1", "А", [law]), norm("63fz.article_2.part_2", "Б"), norm("63fz.article_13_1", "", [law], "article"), norm("63fz.article_13_1.part_1", "н")],
  );

  assert.deepEqual(counts, { added: 2, changed: 3, deleted: 1, unchanged: 0 });
  assert.deepEqual(changes, [
    `changed 63fz.article_2.part_1: ${law}`,
    "changed 63fz.article_2.part_2: NO LAW NAMED IN THE SOURCE",
    `added 63fz.article_13_1: ${law}`,
    `added 63fz.article_13_1.part_1: ${law}`,
    "deleted 63fz.article_2.part_3",
  ]);
});

test("a reference of the law to its own part must have a target", () => {
  const law = (number: number) =>
    `<h3>Статья 8. Орган</h3><p class="dt-m1"><span class="dt-m">1.</span> В соответствии с частью ${number} статьи 8 настоящего Федерального закона.</p>`;
  assert.deepEqual(warningsOf(law(1), "Reference without"), []);
  assert.deepEqual(warningsOf(law(6), "Reference without"), [
    "Reference without a target: 63fz.article_8.part_1 speaks of 63fz.article_8.part_6.",
  ]);
});

test("the history names the law of a change and tells a renumbered norm from a new one", () => {
  const edition = (rows: Array<[string, string, string, string[]?]>) =>
    new Map(rows.map(([stableId, title, text, amendedBy = []]) => [stableId, { amendedBy, text, title }]));
  const title = "Статья 10. Обязанности, и не только";
  const before = edition([
    ["63fz.article_10", title, ""],
    ["63fz.article_10.point_1", `${title}, пункт 1`, "1) хранить ключ;"],
    ["63fz.article_10.point_2", `${title}, пункт 2`, "2) утратил силу;"],
    ["63fz.article_10.point_3", `${title}, пункт 3`, "3) утратил силу;"],
  ]);
  const after = edition([
    ["63fz.article_10", title, "", ["27.12.2019 N 476-ФЗ"]],
    ["63fz.article_10.part_1", `${title}, часть 1`, "1. Участники обязаны:"],
    ["63fz.article_10.part_1.point_1", `${title}, часть 1, пункт 1`, "1) хранить ключ;"],
    ["63fz.article_10.part_1.point_2", `${title}, часть 1, пункт 2`, "2) утратил силу;"],
    ["63fz.article_16_1", "Статья 16.1. Контроль", "", ["27.12.2019 N 476-ФЗ"]],
    ["63fz.article_16_1.part_1", "Статья 16.1. Контроль, часть 1", "1. Контроль."],
  ]);

  assert.deepEqual([...findRenumberedNorms(before, after)], [
    ["63fz.article_10.part_1.point_1", "Статья 10, пункт 1"],
    ["63fz.article_10.point_1", "Статья 10, часть 1, пункт 1"],
  ]);
  assert.deepEqual(findAmendingLaws("63fz.article_10", before, after), ["27.12.2019 N 476-ФЗ"]);
  assert.deepEqual(findAmendingLaws("63fz.article_16_1.part_1", before, after), ["27.12.2019 N 476-ФЗ"]);
  // The article was there before, so its note does not say who added this part.
  assert.deepEqual(findAmendingLaws("63fz.article_10.part_1", before, after), []);
  assert.deepEqual(findAmendingLaws("63fz.article_10", after, after), []);
  assert.deepEqual(findAmendingLaws("63fz.article_10.point_1", before, after), []);
});

const sourceNotesHtml = `
<html>
  <body>
    <div id="js-revisions-status">Редакция от 31.07.2025</div>
    <div id="js-doc-text-content-part">
      <p>ФЕДЕРАЛЬНЫЙ ЗАКОН
ОБ ЭЛЕКТРОННОЙ ПОДПИСИ</p>
      <h3>Статья 17.2. Использование подписи</h3>
      <p class="dt-p dt-m1"><span class="dt-m">1.</span> Первая часть.</p>
      <p class="dt-p">Первый абзац части.</p>
      <p class="dt-n">До 31.08.2023 допускается использование КЭП (пункт 2.3 статьи 3 Федерального закона от 27.12.2019 N 476-ФЗ).</p>
      <p class="dt-p">Второй абзац части.</p>
      <div class="dt-nw">Пункт 2 части 1 статьи 17.2 действует с 01.03.2022.</div>
      <p class="dt-p dt-nf dt-nff dt-m2"><span class="dt-m">2)</span> Пункт, ещё не вступивший в силу.</p>
    </div>
  </body>
</html>`;

test("importer leaves source editorial notes out of the law text without shifting paragraph IDs", () => {
  const parsed = parseLawHtml(sourceNotesHtml, {
    effectiveDate: "2026-03-01",
    revisionDate: "2025-07-31",
  });

  assert.deepEqual(
    parsed.fragments.map((fragment) => [fragment.stableId, fragment.text]),
    [
      ["63fz.document", "ФЕДЕРАЛЬНЫЙ ЗАКОН\nОБ ЭЛЕКТРОННОЙ ПОДПИСИ"],
      [
        "63fz.article_17_2",
        "1. Первая часть.\n\nПервый абзац части.\n\nВторой абзац части.\n\n2) Пункт, ещё не вступивший в силу.",
      ],
      ["63fz.article_17_2.part_1", "1. Первая часть."],
      ["63fz.article_17_2.part_1.paragraph_1", "Первый абзац части."],
      ["63fz.article_17_2.part_1.paragraph_2", "Второй абзац части."],
      ["63fz.article_17_2.part_1.point_2", "2) Пункт, ещё не вступивший в силу."],
    ],
  );
  assert.equal(parsed.sourceNotesSkipped, 2);
  assert.equal(parsed.fullText.includes("476-ФЗ"), false);
  assert.equal(parsed.fullText.includes("действует с 01.03.2022"), false);
  assert.deepEqual(parsed.unexpectedElements, []);
  assert.equal(reconstructFullTextFromDetailedFragments(parsed), parsed.fullText);
});

test("importer warns about a source element it cannot place instead of dropping it", () => {
  const parsed = parseLawHtml(
    sourceNotesHtml.replace(
      '<div class="dt-nw">',
      '<table><tr><td>Таблица с текстом закона.</td></tr></table><div class="dt-nw">',
    ),
    { effectiveDate: "2026-03-01", revisionDate: "2025-07-31" },
  );

  assert.equal(parsed.unexpectedElements.length, 1);
  assert.match(parsed.unexpectedElements[0], /^<table> in Статья 17\.2\. Использование подписи: Таблица с текстом закона\./);
  assert.ok(
    validateParsedLaw(parsed).some((warning) => warning.startsWith("Source element not imported: <table>")),
  );
});

test("importer lists editorial content that removing a fragment would delete or orphan", () => {
  const none = { expertComments: 0, issues: 0, plainExplanations: 0, proposedRevisions: 0 };

  assert.deepEqual(
    listEditorialContentOnRemovedFragments({
      changeExplanations: [
        { stableId: "63fz.article_17_2.part_1.paragraph_1" },
        { stableId: "63fz.article_17_2.part_1.paragraph_1" },
      ],
      changeFeedback: [{ stableId: "63fz.article_17_3.paragraph_2" }],
      staleFragments: [
        { stableId: "63fz.article_16.part_3.paragraph_1", _count: none },
        {
          stableId: "63fz.article_17_2.part_1.paragraph_1",
          _count: { ...none, plainExplanations: 1 },
        },
        { stableId: "63fz.article_17_3.paragraph_2", _count: none },
      ],
    }),
    [
      "- 63fz.article_17_2.part_1.paragraph_1: 1 plain explanations, 2 change explanations",
      "- 63fz.article_17_3.paragraph_2: 1 change feedback",
    ],
  );
});

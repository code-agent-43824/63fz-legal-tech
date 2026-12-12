import assert from "node:assert/strict";
import test from "node:test";
import {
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

import assert from "node:assert/strict";
import test from "node:test";

// Opt-in integration test: point INTEGRATION_DATABASE_URL to a DISPOSABLE
// database with applied migrations (prisma migrate deploy). The test deletes
// and recreates the public `63fz` law, so never run it against a real database.
const integrationDatabaseUrl = process.env.INTEGRATION_DATABASE_URL;

const PUBLISHED_EXPLANATION = "Опубликованное пояснение простыми словами.";
const PUBLISHED_ISSUE_TITLE = "Подтверждённая проблема нормы";
const ACCEPTED_REVISION = "Принятая предлагаемая формулировка.";
const PUBLISHED_CHANGE_REASON = "Опубликованная причина изменения статьи 1.";
const PUBLISHED_EXPERT_NAME = "Ирина Экспертова";
const PRIVATE_PASSWORD_HASH = "PRIVATE_PASSWORD_HASH_MUST_NOT_LEAK";
const PUBLISHED_RECOMMENDATION = "Проверенная практическая рекомендация.";

const DRAFT_MARKERS = [
  "ЧЕРНОВОЕ ПОЯСНЕНИЕ не должно попадать в публичный вывод",
  "ЧЕРНОВОЙ ЭКСПЕРТНЫЙ КОММЕНТАРИЙ",
  "ГИПОТЕЗА О ПРОБЛЕМЕ",
  "ЧЕРНОВАЯ ФОРМУЛИРОВКА",
  "ЧЕРНОВАЯ ПРИЧИНА ИЗМЕНЕНИЯ",
  "ЧЕРНОВАЯ РЕДАКЦИЯ ЗАКОНА",
  "ИИ-МАТЕРИАЛ НА ПРОВЕРКЕ",
  "СНЯТЫЙ С ПУБЛИКАЦИИ МАТЕРИАЛ",
];

test(
  "integration: public reader exposes only published versions and editorial content",
  {
    skip: integrationDatabaseUrl
      ? false
      : "set INTEGRATION_DATABASE_URL to a disposable migrated database to run",
  },
  async () => {
    process.env.DATABASE_URL = integrationDatabaseUrl;
    const { PrismaClient } = await import("@prisma/client");
    const { PUBLIC_LAW_SLUG } = await import("../src/lib/law-scope");
    const lawData = await import("../src/lib/law-data");
    const prisma = new PrismaClient();

    async function resetLaw() {
      await prisma.law.deleteMany({ where: { slug: PUBLIC_LAW_SLUG } });
      // Only its own user: other test files share the database at the same time.
      await prisma.editorialUser.deleteMany({ where: { username: "integration.expert" } });
    }

    async function createVersionFragments({
      articleText,
      lawVersionId,
      withSecondArticle,
    }: {
      articleText: string;
      lawVersionId: string;
      withSecondArticle: boolean;
    }) {
      const root = await prisma.lawFragment.create({
        data: {
          lawVersionId,
          stableId: "63fz.document",
          type: "law",
          number: "63-ФЗ",
          title: "Федеральный закон 63-ФЗ",
          text: "Преамбула закона.",
          order: 0,
          anchor: "63fz.document",
        },
      });
      const article1 = await prisma.lawFragment.create({
        data: {
          lawVersionId,
          parentId: root.id,
          stableId: "63fz.article_1",
          type: "article",
          number: "1",
          title: "Статья 1. Сфера действия",
          text: articleText,
          order: 1000,
          anchor: "63fz.article_1",
        },
      });
      if (withSecondArticle) {
        await prisma.lawFragment.create({
          data: {
            lawVersionId,
            parentId: root.id,
            stableId: "63fz.article_2",
            type: "article",
            number: "2",
            title: "Статья 2. Новая статья",
            text: "Текст новой статьи 2.",
            order: 2000,
            anchor: "63fz.article_2",
          },
        });
      }
      return article1;
    }

    try {
      await resetLaw();

      const law = await prisma.law.create({
        data: {
          slug: PUBLIC_LAW_SLUG,
          title: "Федеральный закон 63-ФЗ (интеграционный тест)",
          number: "63-ФЗ",
        },
      });
      const versionV1 = await prisma.lawVersion.create({
        data: {
          lawId: law.id,
          title: "Редакция от 01.01.2020",
          status: "published",
          effectiveDate: new Date("2020-01-01T00:00:00Z"),
        },
      });
      const versionV2 = await prisma.lawVersion.create({
        data: {
          lawId: law.id,
          title: "Редакция от 01.01.2021",
          status: "published",
          effectiveDate: new Date("2021-01-01T00:00:00Z"),
        },
      });
      const versionDraft = await prisma.lawVersion.create({
        data: {
          lawId: law.id,
          title: "Редакция от 01.01.2022",
          status: "draft",
          effectiveDate: new Date("2022-01-01T00:00:00Z"),
        },
      });
      await prisma.law.update({
        where: { id: law.id },
        data: { currentVersionId: versionV2.id },
      });

      await createVersionFragments({
        articleText: "Старый текст статьи 1.",
        lawVersionId: versionV1.id,
        withSecondArticle: false,
      });
      const articleV2 = await createVersionFragments({
        articleText: "Новый текст статьи 1.",
        lawVersionId: versionV2.id,
        withSecondArticle: true,
      });
      const expert = await prisma.editorialUser.create({
        data: {
          username: "integration.expert",
          displayName: PUBLISHED_EXPERT_NAME,
          professionalTitle: "Юрист по электронной подписи",
          passwordHash: PRIVATE_PASSWORD_HASH,
          role: "expert",
        },
      });
      await createVersionFragments({
        articleText: `${DRAFT_MARKERS[5]}: будущий текст статьи 1.`,
        lawVersionId: versionDraft.id,
        withSecondArticle: true,
      });

      await prisma.plainExplanation.createMany({
        data: [
          { fragmentId: articleV2.id, text: PUBLISHED_EXPLANATION, status: "published", sourceLinks: "https://example.org/published Опубликованный источник", authorId: expert.id, authorName: expert.displayName },
          { fragmentId: articleV2.id, text: DRAFT_MARKERS[0], status: "draft", sourceLinks: "https://example.org/draft-source" },
        ],
      });
      await prisma.expertComment.create({
        data: {
          fragmentId: articleV2.id,
          expertName: "Эксперт",
          text: DRAFT_MARKERS[1],
          status: "draft",
        },
      });
      await prisma.expertComment.createMany({data:[
        {fragmentId:articleV2.id,expertName:expert.displayName,authorId:expert.id,text:DRAFT_MARKERS[6],status:"in_review",origin:"ai_assisted"},
        {fragmentId:articleV2.id,expertName:expert.displayName,authorId:expert.id,text:DRAFT_MARKERS[7],status:"unpublished",origin:"human"},
        {fragmentId:articleV2.id,expertName:expert.displayName,authorId:expert.id,text:PUBLISHED_RECOMMENDATION,status:"published",kind:"recommendation",origin:"ai_assisted",reviewedAt:new Date(),reviewedContentSha256:"integration-reviewed"},
      ]});
      await prisma.expertComment.create({
        data: {
          fragmentId: articleV2.id,
          expertName: expert.displayName,
          expertTitle: expert.professionalTitle,
          authorId: expert.id,
          text: "Опубликованный именной комментарий.",
          status: "published",
        },
      });
      await prisma.issue.createMany({
        data: [
          {
            fragmentId: articleV2.id,
            type: "ambiguity",
            title: PUBLISHED_ISSUE_TITLE,
            description: "Описание подтверждённой проблемы.",
            status: "confirmed",
          },
          {
            fragmentId: articleV2.id,
            type: "ambiguity",
            title: DRAFT_MARKERS[2],
            description: "Описание гипотезы.",
            status: "hypothesis",
          },
        ],
      });
      await prisma.proposedRevision.createMany({
        data: [
          {
            fragmentId: articleV2.id,
            originalText: "Новый текст статьи 1.",
            proposedText: ACCEPTED_REVISION,
            rationale: "Обоснование принятой правки.",
            status: "accepted",
          },
          {
            fragmentId: articleV2.id,
            originalText: "Новый текст статьи 1.",
            proposedText: DRAFT_MARKERS[3],
            rationale: "Обоснование черновой правки.",
            status: "draft",
          },
        ],
      });
      await prisma.fragmentChangeExplanation.createMany({
        data: [
          {
            stableId: "63fz.article_1",
            fromVersionId: versionV1.id,
            toVersionId: versionV2.id,
            reason: PUBLISHED_CHANGE_REASON,
            status: "published",
          },
          {
            stableId: "63fz.article_2",
            fromVersionId: versionV1.id,
            toVersionId: versionV2.id,
            reason: DRAFT_MARKERS[4],
            status: "draft",
          },
        ],
      });

      lawData.clearReaderDataMemoryCache();
      const readerData = await lawData.getReaderData();

      assert.equal(readerData.isDemo, false);
      assert.deepEqual(
        readerData.versions.map((version) => version.id).sort(),
        [versionV1.id, versionV2.id].sort(),
        "public reader must list only published/archived versions",
      );
      assert.equal(readerData.selectedVersionId, versionV2.id);
      assert.equal(readerData.currentVersionId, versionV2.id);

      const serialized = JSON.stringify(readerData);
      assert.ok(serialized.includes(PUBLISHED_EXPLANATION));
      assert.ok(serialized.includes(PUBLISHED_EXPERT_NAME));
      // Found 2026-12-23: sources were entered for explanations and comments but never shown.
      assert.deepEqual(
        readerData.fragments
          .flatMap((fragment) => fragment.blocks)
          .find((block) => block.title === "Простыми словами")
          ?.sourceLinks.map((link) => link.href),
        ["https://example.org/published"],
      );
      assert.ok(!serialized.includes("draft-source"), "a draft's source must not leak");
      assert.ok(!serialized.includes(PRIVATE_PASSWORD_HASH));
      assert.ok(!serialized.includes("integration.expert"));
      assert.ok(serialized.includes(PUBLISHED_ISSUE_TITLE));
      assert.ok(serialized.includes(ACCEPTED_REVISION));
      assert.ok(serialized.includes(PUBLISHED_CHANGE_REASON));
      assert.ok(serialized.includes(PUBLISHED_RECOMMENDATION));
      assert.ok(serialized.includes("Практические рекомендации"));
      assert.ok(serialized.includes("ИИ использован при подготовке"));
      assert.ok(!serialized.includes(versionDraft.id), "draft version id must not leak");
      for (const marker of DRAFT_MARKERS) {
        assert.ok(!serialized.includes(marker), `draft content must not leak: ${marker}`);
      }

      const article1 = readerData.fragments.find(
        (fragment) => fragment.stableId === "63fz.article_1",
      );
      assert.ok(article1, "article 1 must be present in reader fragments");
      const changedEntry = article1.changeHistory.find((entry) => entry.status === "changed");
      assert.ok(changedEntry, "article 1 must have a changed history entry");
      assert.equal(changedEntry.fromVersionId, versionV1.id);
      assert.equal(changedEntry.toVersionId, versionV2.id);
      assert.equal(changedEntry.hasPublishedExplanation, true);
      assert.equal(changedEntry.reason, PUBLISHED_CHANGE_REASON);

      const article2 = readerData.fragments.find(
        (fragment) => fragment.stableId === "63fz.article_2",
      );
      assert.ok(article2, "article 2 must be present in reader fragments");
      const introducedEntry = article2.changeHistory.find(
        (entry) => entry.status === "introduced",
      );
      assert.ok(introducedEntry, "article 2 must have an introduced history entry");
      assert.equal(
        introducedEntry.hasPublishedExplanation,
        false,
        "draft change explanation must not count as published",
      );

      lawData.clearReaderDataMemoryCache();
      const draftRequest = await lawData.getReaderData(versionDraft.id);
      assert.equal(
        draftRequest.selectedVersionId,
        versionV2.id,
        "requesting a draft version id must fall back to the current public version",
      );
      assert.ok(!JSON.stringify(draftRequest).includes(DRAFT_MARKERS[5]));

      lawData.clearReaderDataMemoryCache();
      const historicalRequest = await lawData.getReaderData(versionV1.id);
      assert.equal(historicalRequest.selectedVersionId, versionV1.id);
      const historicalArticle1 = historicalRequest.fragments.find(
        (fragment) => fragment.stableId === "63fz.article_1",
      );
      assert.ok(historicalArticle1);
      assert.equal(historicalArticle1.text, "Старый текст статьи 1.");
    } finally {
      await resetLaw();
      lawData.clearReaderDataMemoryCache();
      await prisma.$disconnect();
    }
  },
);

// Found by an independent audit, 2026-12-24: materials were read through the rows of one edition, so
// a new edition hid all of them, even where it left the norm as it was.
test(
  "integration: published materials follow their norm into the next edition",
  {
    skip: integrationDatabaseUrl
      ? false
      : "set INTEGRATION_DATABASE_URL to a disposable migrated database to run",
  },
  async () => {
    process.env.DATABASE_URL = integrationDatabaseUrl;
    const { PrismaClient } = await import("@prisma/client");
    const { PUBLIC_LAW_SLUG } = await import("../src/lib/law-scope");
    const { clearReaderDataMemoryCache, getReaderData } = await import("../src/lib/law-data");
    const { buildMarkdownExport, getMarkdownExportData } = await import("../src/lib/markdown-export");
    const { getAdminFragments, getAdminFragmentDetails, findCurrentFragmentId } = await import(
      "../src/lib/admin-data"
    );
    const prisma = new PrismaClient();
    const KEPT = "63fz.article_1";
    const REWORDED = "63fz.article_2";
    const REMOVED = "63fz.article_3";

    const addVersion = (lawId: string, id: string, effectiveDate: string, texts: Record<string, string>) =>
      prisma.lawVersion.create({
        data: {
          id,
          lawId,
          title: `63-ФЗ (ред. от ${id})`,
          status: "published",
          effectiveDate: new Date(effectiveDate),
          fragments: {
            create: Object.entries(texts).map(([stableId, text], index) => ({
              stableId,
              anchor: stableId,
              type: "article" as const,
              title: stableId,
              text,
              order: (index + 1) * 1000,
            })),
          },
        },
        include: { fragments: true },
      });
    const materialsIn = async (versionId: string) => {
      clearReaderDataMemoryCache();
      const data = await getReaderData(versionId);
      assert.equal(data.selectedVersionId, versionId);
      return Object.fromEntries(
        data.fragments.map((fragment) => [
          fragment.stableId,
          fragment.blocks.map((block) => `${block.title}: ${block.text}`),
        ]),
      );
    };

    await prisma.law.deleteMany({ where: { slug: PUBLIC_LAW_SLUG } });
    try {
      const law = await prisma.law.create({
        data: { slug: PUBLIC_LAW_SLUG, number: "63-ФЗ", title: "63-ФЗ" },
      });
      const oldTexts = { [KEPT]: "Норма без изменений.", [REWORDED]: "Норма до правки.", [REMOVED]: "Исключаемая норма." };
      const before = await addVersion(law.id, "edition-before", "2024-03-01T00:00:00Z", oldTexts);
      await prisma.law.update({ where: { id: law.id }, data: { currentVersionId: before.id } });
      for (const { id: fragmentId, stableId } of before.fragments) {
        await prisma.plainExplanation.createMany({
          data: [
            { fragmentId, text: `О ${stableId}.`, status: "published" },
            { fragmentId, text: "ЧЕРНОВИК", status: "draft" },
          ],
        });
        await prisma.expertComment.create({
          data: { fragmentId, expertName: "Эксперт", text: "Комментарий.", status: "published" },
        });
        await prisma.issue.create({
          data: { fragmentId, type: "other", title: "Спор", description: "Описание.", status: "confirmed" },
        });
        await prisma.proposedRevision.create({
          data: { fragmentId, originalText: "Было", proposedText: "Предложение.", rationale: "Затем", status: "accepted" },
        });
      }
      const plainBlocks = (stableId: string) => [
        `Простыми словами: О ${stableId}.`,
        "Комментарии экспертов: Эксперт: Комментарий.",
        "Ошибки и спорные места: [low] Спор: Описание.",
        "Предложенная редакция: Предложение.",
      ];
      const asWritten = { [KEPT]: plainBlocks(KEPT), [REWORDED]: plainBlocks(REWORDED), [REMOVED]: plainBlocks(REMOVED) };
      assert.deepEqual(await materialsIn(before.id), asWritten);

      const after = await addVersion(law.id, "edition-after", "2025-06-01T00:00:00Z", {
        [KEPT]: "Норма без изменений.",
        [REWORDED]: "Норма после правки.",
      });
      // Imported but not current yet: the reworded norm has nothing written for its new text.
      assert.deepEqual(await materialsIn(after.id), { [KEPT]: plainBlocks(KEPT), [REWORDED]: [] });

      // In force by its date while the operator has not switched yet: the reader must know.
      const waiting = async () =>
        (await getReaderData()).versions.filter((version) => version.awaitsSwitch).map(({ id }) => id);
      assert.deepEqual(await waiting(), [after.id]);

      await prisma.law.update({ where: { id: law.id }, data: { currentVersionId: after.id } });
      clearReaderDataMemoryCache();
      assert.deepEqual(await waiting(), []);
      const note =
        "\n(Написано для редакции: ред. от edition-before, действует с 01.03.2024. С тех пор текст нормы изменился.)";
      assert.deepEqual(await materialsIn(after.id), {
        [KEPT]: plainBlocks(KEPT),
        [REWORDED]: plainBlocks(REWORDED).map((block) => block + note),
      });
      assert.deepEqual(await materialsIn(before.id), asWritten, "the past edition keeps its materials");

      const exported = buildMarkdownExport((await getMarkdownExportData())!);
      assert.match(exported, /О 63fz\.article_1\./);
      assert.equal(exported.match(/Написано для редакции: ред\. от edition-before/g)?.length, 4);
      assert.doesNotMatch(exported, /ЧЕРНОВИК/);

      // An article with parts is only a heading in the reader, yet people write about it as a whole.
      const heading = after.fragments.find((item) => item.stableId === KEPT)!;
      await prisma.lawFragment.create({
        data: {
          lawVersionId: after.id, parentId: heading.id, stableId: `${KEPT}.part_1`, anchor: `${KEPT}.part_1`,
          type: "part", title: "Часть 1", text: "Норма без изменений.", order: 1001,
        },
      });
      clearReaderDataMemoryCache();
      const structured = await getReaderData(after.id);
      assert.ok(!structured.fragments.some((fragment) => fragment.stableId === KEPT));
      assert.deepEqual(
        structured.articleMaterials.map(({ blocks, stableId }) => [
          stableId,
          blocks.map((block) => `${block.title}: ${block.text}`),
        ]),
        [[KEPT, plainBlocks(KEPT)]],
      );
      const structuredExport = buildMarkdownExport((await getMarkdownExportData())!);
      assert.match(structuredExport, /О 63fz\.article_1\./);
      assert.equal(structuredExport.match(/Норма без изменений\./g)?.length, 1, "the text is not repeated");
      await prisma.lawFragment.deleteMany({ where: { stableId: `${KEPT}.part_1`, lawVersionId: after.id } });

      // The administration counts and opens them from the current edition too.
      const listed = (await getAdminFragments()).map((fragment) => [fragment.stableId, fragment.explanationCount]);
      assert.deepEqual(listed, [[KEPT, 2], [REWORDED, 2]]);
      const oldRow = (stableId: string) => before.fragments.find((item) => item.stableId === stableId)!.id;
      const newRow = after.fragments.find((item) => item.stableId === REWORDED)!.id;
      assert.equal(await findCurrentFragmentId(oldRow(REWORDED)), newRow);
      assert.equal(await findCurrentFragmentId(oldRow(REMOVED)), null);
      const details = await getAdminFragmentDetails(newRow);
      assert.deepEqual(
        [details!.isRemovedFromCurrent, details!.plainExplanations.map((item) => item.writtenForLabel)],
        [false, Array(2).fill("Ред. от edition-before, действует с 01.03.2024")],
      );
      assert.equal((await getAdminFragmentDetails(oldRow(REMOVED)))!.isRemovedFromCurrent, true);
    } finally {
      await prisma.law.deleteMany({ where: { slug: PUBLIC_LAW_SLUG } });
      clearReaderDataMemoryCache();
      await prisma.$disconnect();
    }
  },
);

// Kept in this file on purpose: test files run in parallel, and every integration test destroys
// and recreates the same `63fz` law in the one disposable database.
test(
  "integration: re-import refuses to delete a fragment that carries editorial content",
  {
    skip: integrationDatabaseUrl
      ? false
      : "set INTEGRATION_DATABASE_URL to a disposable migrated database to run",
  },
  async () => {
    process.env.DATABASE_URL = integrationDatabaseUrl;
    const { PrismaClient } = await import("@prisma/client");
    const { PUBLIC_LAW_SLUG } = await import("../src/lib/law-scope");
    const importer = await import("../scripts/import-63fz");
    const prisma = new PrismaClient();
    const versionId = "63fz-revision-2025-07-31-integration";
    const metadata = { effectiveDate: "2026-03-01", revisionDate: "2025-07-31" };
    const source = (noteClass: string) => `
<html><body>
  <div id="js-revisions-status">Редакция от 31.07.2025</div>
  <div id="js-doc-text-content-part">
    <p>ФЕДЕРАЛЬНЫЙ ЗАКОН
ОБ ЭЛЕКТРОННОЙ ПОДПИСИ</p>
    <h3>Статья 17.3. Использование подписи предпринимателем</h3>
    <p class="dt-p">Первый абзац статьи.</p>
    <p class="${noteClass}">До 31.08.2024 представитель ИП может подписываться КЭП (примечание источника).</p>
  </div>
</body></html>`;
    const write = (noteClass: string) =>
      importer.writeParsedLaw(importer.parseLawHtml(source(noteClass), metadata), {
        htmlSha256: "integration",
        retrievedAt: "2026-12-12T00:00:00.000Z",
        setCurrent: false,
        sourceUrl: "https://normativ.kontur.ru/document?moduleId=1&documentId=1",
        textSha256: "integration",
        versionId,
      });
    const noteStableId = "63fz.article_17_3.paragraph_2";

    await prisma.law.deleteMany({ where: { slug: PUBLIC_LAW_SLUG } });
    try {
      // The old parser read the note as a paragraph; an explanation was attached to it.
      await write("dt-p");
      const noteFragment = await prisma.lawFragment.findUniqueOrThrow({
        where: { lawVersionId_stableId: { lawVersionId: versionId, stableId: noteStableId } },
      });
      const firstParagraph = await prisma.lawFragment.findUniqueOrThrow({
        where: {
          lawVersionId_stableId: {
            lawVersionId: versionId,
            stableId: "63fz.article_17_3.paragraph_1",
          },
        },
      });
      await prisma.plainExplanation.create({
        data: { fragmentId: noteFragment.id, text: "Пояснение к примечанию источника." },
      });

      await assert.rejects(
        write("dt-n"),
        /Import stopped: removing these fragments from 63fz-revision-2025-07-31-integration would delete or orphan editorial content[\s\S]*- 63fz\.article_17_3\.paragraph_2: 1 plain explanations/,
      );
      assert.equal(await prisma.plainExplanation.count({ where: { fragmentId: noteFragment.id } }), 1);
      assert.equal(
        await prisma.lawFragment.count({ where: { lawVersionId: versionId, stableId: noteStableId } }),
        1,
      );

      // Once the explanation is gone, the re-import removes the note and keeps the real paragraph.
      await prisma.plainExplanation.deleteMany({ where: { fragmentId: noteFragment.id } });
      await write("dt-n");
      assert.equal(
        await prisma.lawFragment.count({ where: { lawVersionId: versionId, stableId: noteStableId } }),
        0,
      );
      const keptParagraph = await prisma.lawFragment.findUniqueOrThrow({
        where: {
          lawVersionId_stableId: {
            lawVersionId: versionId,
            stableId: "63fz.article_17_3.paragraph_1",
          },
        },
      });
      assert.equal(keptParagraph.id, firstParagraph.id);
      assert.equal(keptParagraph.text, "Первый абзац статьи.");
    } finally {
      await prisma.law.deleteMany({ where: { slug: PUBLIC_LAW_SLUG } });
      await prisma.$disconnect();
    }
  },
);

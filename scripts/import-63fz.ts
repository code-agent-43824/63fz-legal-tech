import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { PrismaClient, type FragmentType } from "@prisma/client";
import { HTMLElement, parse } from "node-html-parser";
import { findAmendingLaws, normalizeForComparison } from "../src/lib/change-history";
import { invalidatePublicReaderCache } from "../src/lib/reader-cache";

const DEFAULT_SOURCE_URL =
  "https://normativ.kontur.ru/document?documentId=504436&moduleId=1";
const SOURCE_NAME = "Контур.Норматив";
const LAW_SLUG = "63fz";
const LAW_NUMBER = "63-ФЗ";
const LAW_TITLE = "Федеральный закон от 06.04.2011 N 63-ФЗ «Об электронной подписи»";
const VERSION_ID = "63fz-current-2025-07-31";
const REVISION_DATE = "2025-07-31";
const EFFECTIVE_DATE = "2026-03-01";
const DEFAULT_IMPORT_DIR = ".import/63fz-current";

type CliOptions = {
  dryRun: boolean;
  write: boolean;
  sourceUrl: string;
  sourceFile?: string;
  importDir: string;
  reportFile?: string;
  versionId?: string;
  revisionDate: string;
  effectiveDate: string;
  setCurrent: boolean;
  confirmSetCurrent?: string;
  backupDir: string;
};

type ParsedBlock = {
  stableId: string;
  parentStableId: string | null;
  type: FragmentType;
  number: string | null;
  title: string;
  text: string;
  order: number;
  /** Laws the source names in its "(в ред. …)" notes on this fragment, as "04.08.2023 N 457-ФЗ". */
  amendedBy: string[];
};

type ParsedLaw = {
  preamble: ParsedBlock;
  articles: ParsedBlock[];
  fragments: ParsedBlock[];
  fullText: string;
  revisionDate: string;
  effectiveDate: string;
  /** Source editorial notes left out of the law text (see isSourceNote). */
  sourceNotesSkipped: number;
  corrections: SourceCorrection[];
  /** Source elements with text that the parser does not know how to place; each is a warning. */
  unexpectedElements: string[];
};

type SourceCorrection = {
  /** Where the misprinted point stands. */
  parent: string;
  sourceStart: string;
  correctStart: string;
  correctMarker: string;
  basis: string;
};

/**
 * Misprints of the source that would give a norm a wrong address, corrected one by one by the
 * owner's decision of 2026-12-24. Each must have a basis outside the source's own markup. The import
 * report lists the ones it applied, and the stored source hash is taken before them.
 */
const SOURCE_CORRECTIONS: SourceCorrection[] = [
  {
    parent: "63fz.article_13.part_2",
    sourceStart: "б) отказать заявителю в создании сертификата",
    correctStart: "6) отказать заявителю в создании сертификата",
    correctMarker: "6)",
    basis: "a Cyrillic letter for the digit: it stands right after point 5 and is the only letter in the list",
  },
  {
    parent: "63fz.article_18.part_2",
    sourceStart: "б) номер свидетельства о постановке на учет",
    correctStart: "6) номер свидетельства о постановке на учет",
    correctMarker: "6)",
    basis:
      "a Cyrillic letter for the digit: it stands between points 5 and 7, and the source prints 6) itself from the edition of 28.12.2024 on, which no law changed",
  },
];

/** "а)", "б)" — a subpoint. */
const LETTERED_MARKER = /^[а-я]\)$/;

type ImportReport = {
  sourceName: string;
  sourceUrl: string;
  revisionDate: string;
  effectiveDate: string;
  retrievedAt: string;
  htmlSha256: string;
  textSha256: string;
  fragmentCount: number;
  articleCount: number;
  typeCounts: Record<FragmentType, number>;
  articleNumbers: string[];
  reconstructionSha256: string;
  reconstructionMatchesFullText: boolean;
  sourceNotesSkipped: number;
  corrections: SourceCorrection[];
  warnings: string[];
  comparison: ReturnType<typeof compareEditions> | null;
};

async function main() {
  const options = parseCliOptions(process.argv.slice(2));
  await mkdir(options.importDir, { recursive: true });

  const retrievedAt = new Date().toISOString();
  const html = options.sourceFile
    ? await readFile(options.sourceFile, "utf8")
    : await fetchSourceHtml(options.sourceUrl);

  const rawPath = path.join(options.importDir, "source.html");
  await writeFile(rawPath, html);

  const parsed = parseLawHtml(html, {
    effectiveDate: options.effectiveDate,
    revisionDate: options.revisionDate,
  });
  const htmlSha256 = sha256(html);
  const textSha256 = hashSourceText(parsed);
  const reconstructedFullText = reconstructFullTextFromDetailedFragments(parsed);
  const reconstructionSha256 = sha256(reconstructedFullText);
  const warnings = validateParsedLaw(parsed);
  const versionId = options.versionId ?? buildVersionId(parsed.revisionDate);
  validateCurrentConfirmation(options, versionId);
  const comparison = await compareWithCurrentVersion(parsed.fragments, versionId);
  const report: ImportReport = {
    sourceName: SOURCE_NAME,
    sourceUrl: options.sourceUrl,
    revisionDate: parsed.revisionDate,
    effectiveDate: parsed.effectiveDate,
    retrievedAt,
    htmlSha256,
    textSha256,
    fragmentCount: parsed.fragments.length,
    articleCount: parsed.articles.length,
    typeCounts: countFragmentTypes(parsed.fragments),
    articleNumbers: parsed.articles.map((article) => article.number ?? article.stableId),
    reconstructionSha256,
    reconstructionMatchesFullText: reconstructedFullText === parsed.fullText,
    sourceNotesSkipped: parsed.sourceNotesSkipped,
    corrections: parsed.corrections,
    warnings,
    comparison,
  };

  const reportText = formatReport(report, options.write);
  const reportPath = options.reportFile ?? path.join(options.importDir, "dry-run-report.md");
  await writeFile(reportPath, reportText);
  console.log(reportText);
  console.log(`\nSaved raw source: ${rawPath}`);
  console.log(`Saved report: ${reportPath}`);

  if (warnings.length > 0) {
    throw new Error("Import stopped: parser warnings must be reviewed first.");
  }

  if (options.write) {
    const backupPath = await createDatabaseBackup({
      backupDir: options.backupDir,
      versionId,
    });
    console.log(`\nDatabase backup created: ${backupPath}`);
    await writeParsedLaw(parsed, {
      setCurrent: options.setCurrent,
      sourceUrl: options.sourceUrl,
      retrievedAt,
      htmlSha256,
      textSha256,
      versionId,
    });
    await invalidatePublicReaderCache();
    console.log("\nDatabase import completed.");
    return;
  }

  if (options.dryRun) {
    console.log("\nDry run only. Re-run with --write to update the database.");
  }
}

export function parseCliOptions(args: string[]): CliOptions {
  const options: CliOptions = {
    dryRun: true,
    write: false,
    sourceUrl: DEFAULT_SOURCE_URL,
    importDir: DEFAULT_IMPORT_DIR,
    revisionDate: REVISION_DATE,
    effectiveDate: EFFECTIVE_DATE,
    setCurrent: false,
    backupDir: path.join(DEFAULT_IMPORT_DIR, "backups"),
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--") {
      continue;
    } else if (arg === "--write") {
      options.write = true;
      options.dryRun = false;
    } else if (arg === "--dry-run") {
      options.dryRun = true;
      options.write = false;
    } else if (arg === "--source-url") {
      options.sourceUrl = requireValue(args, index, arg);
      index += 1;
    } else if (arg === "--source-file") {
      options.sourceFile = requireValue(args, index, arg);
      index += 1;
    } else if (arg === "--import-dir") {
      options.importDir = requireValue(args, index, arg);
      index += 1;
    } else if (arg === "--report-file") {
      options.reportFile = requireValue(args, index, arg);
      index += 1;
    } else if (arg === "--version-id") {
      options.versionId = requireValue(args, index, arg);
      index += 1;
    } else if (arg === "--revision-date") {
      options.revisionDate = requireValue(args, index, arg);
      index += 1;
    } else if (arg === "--effective-date") {
      options.effectiveDate = requireValue(args, index, arg);
      index += 1;
    } else if (arg === "--set-current") {
      options.setCurrent = true;
    } else if (arg === "--confirm-set-current") {
      options.confirmSetCurrent = requireValue(args, index, arg);
      index += 1;
    } else if (arg === "--no-set-current") {
      options.setCurrent = false;
    } else if (arg === "--backup-dir") {
      options.backupDir = requireValue(args, index, arg);
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return options;
}

function requireValue(args: string[], index: number, arg: string) {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`Expected value after ${arg}`);
  }
  return value;
}

export function validateCurrentConfirmation(
  options: CliOptions,
  versionId: string,
  now: Date = new Date(),
) {
  if (!options.setCurrent) {
    return;
  }

  if (options.confirmSetCurrent !== versionId) {
    throw new Error(
      `Changing currentVersionId requires --confirm-set-current ${versionId}`,
    );
  }

  // The current edition is the one in force: an edition that takes effect later is imported
  // without --set-current and made current by a new run once its effective date has come.
  const effectiveAt = /^\d{4}-\d{2}-\d{2}$/.test(options.effectiveDate)
    ? Date.parse(`${options.effectiveDate}T00:00:00.000Z`)
    : Number.NaN;
  if (Number.isNaN(effectiveAt)) {
    throw new Error(`Invalid --effective-date ${options.effectiveDate}: expected YYYY-MM-DD`);
  }
  if (effectiveAt > now.getTime()) {
    throw new Error(
      `Refusing to make ${versionId} current: it takes effect on ${options.effectiveDate}`,
    );
  }
}

async function fetchSourceHtml(sourceUrl: string) {
  const response = await fetch(sourceUrl, {
    headers: {
      "user-agent":
        "Mozilla/5.0 (compatible; 63fz-legal-tech-importer/1.0; +https://mescheryakov.pro/63fz)",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch source: HTTP ${response.status}`);
  }

  return response.text();
}

export function parseLawHtml(
  html: string,
  metadata: {
    effectiveDate: string;
    revisionDate: string;
  },
): ParsedLaw {
  const root = parse(html, {
    blockTextElements: {
      script: false,
      noscript: false,
      style: false,
      pre: true,
    },
  });
  const content = root.querySelector("#js-doc-text-content-part");

  if (!content) {
    throw new Error("Could not find #js-doc-text-content-part in source HTML.");
  }

  const revisionStatus = normalizeText(
    root.querySelector("#js-revisions-status")?.innerText ?? "",
  );
  if (!revisionStatus.includes(formatRuDate(metadata.revisionDate))) {
    throw new Error(`Unexpected revision status: ${revisionStatus || "(empty)"}`);
  }

  const preambleLines: string[] = [];
  const articles: ParsedBlock[] = [];
  const detailedFragments: ParsedBlock[] = [];
  let currentArticle: ParsedBlock | null = null;
  let currentPart: ParsedBlock | null = null;
  let currentPoint: ParsedBlock | null = null;
  let paragraphIndex = 0;
  let articleChildIndex = 0;
  let sourceNotesSkipped = 0;
  const unexpectedElements: string[] = [];
  const corrections: SourceCorrection[] = [];

  for (const node of content.childNodes) {
    if (!(node instanceof HTMLElement)) {
      continue;
    }

    const tagName = node.rawTagName.toLowerCase();
    const sourceText = cleanElementText(node);
    if (!sourceText) {
      continue;
    }

    if (isSourceNote(node)) {
      sourceNotesSkipped += 1;
      continue;
    }

    const correction = SOURCE_CORRECTIONS.find(
      (item) =>
        item.parent === (currentPart?.stableId ?? currentArticle?.stableId) &&
        sourceText.startsWith(item.sourceStart),
    );
    const text = correction
      ? correction.correctStart + sourceText.slice(correction.sourceStart.length)
      : sourceText;
    if (correction) {
      corrections.push(correction);
    }

    const amendedBy = readAmendingLaws(node);

    if (tagName === "h3" && /^Статья\s+\d+(?:\.\d+)?\./.test(text)) {
      currentArticle = createArticleBlock(text, articles.length + 1, amendedBy);
      articles.push(currentArticle);
      detailedFragments.push(currentArticle);
      currentPart = null;
      currentPoint = null;
      paragraphIndex = 0;
      articleChildIndex = 0;
      continue;
    }

    if (!currentArticle) {
      if (!node.classNames.includes("dt-rp")) {
        preambleLines.push(text);
      }
      continue;
    }

    if (tagName !== "p" && tagName !== "h2") {
      unexpectedElements.push(
        `<${tagName}${node.classNames ? ` class="${node.classNames}"` : ""}> in ${currentArticle.title}: ${text.slice(0, 120)}`,
      );
      continue;
    }

    currentArticle.text = appendParagraph(currentArticle.text, text);
    articleChildIndex += 1;

    const marker: Marker | null = correction
      ? { type: "point", value: correction.correctMarker }
      : readMarker(node, text);
    const childOrder = currentArticle.order + articleChildIndex;
    if (marker?.type === "part") {
      currentPart = createChildBlock({
        article: currentArticle,
        amendedBy,
        marker: marker.value,
        text,
        type: "part",
        order: childOrder,
      });
      currentPoint = null;
      detailedFragments.push(currentPart);
      continue;
    }

    if (marker?.type === "point") {
      // "а)" belongs to the numbered point it follows, never to the part itself.
      const isSubpoint = LETTERED_MARKER.test(marker.value);
      const parent: ParsedBlock | null = isSubpoint ? (currentPoint ?? currentPart) : currentPart;
      const point = createChildBlock({
        article: currentArticle,
        amendedBy,
        marker: marker.value,
        text,
        type: "point",
        order: childOrder,
        parentStableId: parent?.stableId ?? currentArticle.stableId,
        parentTitle: parent?.title,
      });
      if (!isSubpoint) {
        currentPoint = point;
      }
      detailedFragments.push(point);
      continue;
    }

    paragraphIndex += 1;
    detailedFragments.push(
      createChildBlock({
        article: currentArticle,
        amendedBy,
        marker: `${paragraphIndex}`,
        text,
        type: "paragraph",
        order: childOrder,
        parentStableId: currentPart?.stableId ?? currentArticle.stableId,
        parentTitle: currentPart?.title,
      }),
    );
  }

  const preambleText = preambleLines.join("\n");
  const preamble: ParsedBlock = {
    stableId: "63fz.document",
    parentStableId: null,
    type: "law",
    number: LAW_NUMBER,
    title: LAW_TITLE,
    text: preambleText,
    order: 0,
    amendedBy: [],
  };

  const fullText = [preambleText, ...articles.map((article) => `${article.title}\n${article.text}`)]
    .filter(Boolean)
    .join("\n\n");

  return {
    preamble,
    articles,
    fragments: [preamble, ...detailedFragments],
    fullText,
    corrections,
    revisionDate: metadata.revisionDate,
    effectiveDate: metadata.effectiveDate,
    sourceNotesSkipped,
    unexpectedElements,
  };
}

/**
 * Kontur's consolidated text carries its own editorial notes between the paragraphs of the law:
 * `p.dt-n` (transitional remarks such as "До 31.08.2023 допускается…", "В электронном документе
 * нумерация пунктов соответствует внесенным изменениям") and `div.dt-nw` ("Статья 17.1 действует с
 * 01.03.2022…"). They are not law text. The class is matched exactly: `classNames` is a string, and
 * "dt-n" is a substring of the law-text classes "dt-nf" and "dt-nff".
 */
function isSourceNote(element: HTMLElement) {
  const tagName = element.rawTagName.toLowerCase();
  return (
    (tagName === "p" && element.classList.contains("dt-n")) ||
    (tagName === "div" && element.classList.contains("dt-nw"))
  );
}

function createArticleBlock(title: string, articleIndex: number, amendedBy: string[]): ParsedBlock {
  const match = title.match(/^Статья\s+(\d+(?:\.\d+)?)\.\s*(.+)$/);
  if (!match) {
    throw new Error(`Unexpected article heading: ${title}`);
  }

  const number = match[1];
  return {
    stableId: `63fz.article_${number.replace(".", "_")}`,
    parentStableId: "63fz.document",
    type: "article",
    number,
    title,
    text: "",
    order: articleIndex * 1000,
    amendedBy,
  };
}

function createChildBlock({
  amendedBy,
  article,
  marker,
  text,
  type,
  order,
  parentStableId,
  parentTitle,
}: {
  amendedBy: string[];
  article: ParsedBlock;
  marker: string;
  text: string;
  type: Extract<FragmentType, "part" | "point" | "paragraph">;
  order: number;
  parentStableId?: string;
  parentTitle?: string;
}): ParsedBlock {
  const markerSlug = slugifyMarker(marker);
  const stableBase = parentStableId ?? article.stableId;
  const stableType = type === "paragraph" ? "paragraph" : type;
  const title = formatChildTitle(parentTitle ?? article.title, type, marker);

  return {
    stableId: `${stableBase}.${stableType}_${markerSlug}`,
    parentStableId: stableBase,
    type,
    number: marker,
    title,
    text,
    order,
    amendedBy,
  };
}

function formatChildTitle(parentTitle: string, type: FragmentType, marker: string) {
  if (type === "part") {
    return `${parentTitle}, часть ${trimMarker(marker)}`;
  }

  if (type === "point") {
    return LETTERED_MARKER.test(marker)
      ? `${parentTitle}, подпункт «${trimMarker(marker)}»`
      : `${parentTitle}, пункт ${trimMarker(marker)}`;
  }

  return `${parentTitle}, абзац ${trimMarker(marker)}`;
}

function trimMarker(marker: string) {
  return marker.replace(/[.)]+$/, "");
}

function slugifyMarker(marker: string) {
  return trimMarker(marker)
    .toLowerCase()
    .replace(/[а-я]/g, (letter) => {
      const alphabet = "абвгдеёжзийклмнопрстуфхцчшщъыьэюя";
      const index = alphabet.indexOf(letter);
      return index >= 0 ? `ru${index + 1}` : letter;
    })
    .replace(/[^a-z0-9]+/gi, "_")
    .replace(/^_+|_+$/g, "");
}

type Marker = { type: "part" | "point"; value: string };

/**
 * The number of a part or a point. Kontur normally sets it apart (`.dt-m` inside `dt-m1`/`dt-m2`),
 * but amendments of 2025 arrived as bare paragraphs with the number typed into the text: part 6 of
 * article 8 and subpoint "д" of article 18 were read as unnumbered paragraphs until 2026-12-24.
 */
function readMarker(element: HTMLElement, text: string): Marker | null {
  const marked = normalizeText(element.querySelector(".dt-m")?.innerText ?? "");
  if (marked) {
    if (element.classNames.includes("dt-m1")) return { type: "part", value: marked };
    if (element.classNames.includes("dt-m2")) return { type: "point", value: marked };
    return null;
  }

  const typed = /^(?:(\d+(?:\.\d+)*\.)|(\d+(?:\.\d+)*\)|[а-я]\)))\s/.exec(text);
  if (!typed) return null;
  return typed[1] ? { type: "part", value: typed[1] } : { type: "point", value: typed[2] };
}

function cleanElementText(element: HTMLElement) {
  const clone = parse(element.toString()).firstChild as HTMLElement | null;
  if (!clone) {
    return "";
  }

  for (const editorialNote of clone.querySelectorAll(".dt-r, .dt-rc")) {
    editorialNote.remove();
  }

  for (const anchor of clone.querySelectorAll("a")) {
    if (!normalizeText(anchor.innerText)) {
      anchor.remove();
    }
  }

  return normalizeText(clone.text);
}

/** The notes are not law text, but they say which law made the change: kept beside the text. */
function readAmendingLaws(element: HTMLElement) {
  const notes = element
    .querySelectorAll(".dt-r, .dt-rc")
    .map((note) => normalizeText(note.innerText))
    .join(" ");
  return [
    ...new Set(
      [...notes.matchAll(/от (\d{2}\.\d{2}\.\d{4}) N (\d+-ФЗ)/g)].map(([, date, number]) => `${date} N ${number}`),
    ),
  ];
}

function normalizeText(text: string) {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/\r/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function appendParagraph(text: string, paragraph: string) {
  if (!text) {
    return paragraph;
  }
  return `${text}\n\n${paragraph}`;
}

export function validateParsedLaw(parsed: ParsedLaw) {
  const warnings: string[] = [];
  // Articles may be inserted later ("13.1", "14.1"), so only the order and the original twenty are
  // fixed; what is new or gone shows in the report's comparison with the current edition.
  const numbers = parsed.articles.map((article) => article.number ?? "");
  const isAscending = numbers.every(
    (number, index) => index === 0 || compareNumbers(numbers[index - 1], number) < 0,
  );
  const missing = Array.from({ length: 20 }, (_, index) => `${index + 1}`).filter(
    (number) => !numbers.includes(number),
  );
  if (!isAscending || missing.length > 0) {
    warnings.push(
      `Unexpected article sequence: ${numbers.join(", ")}${missing.length > 0 ? `; missing ${missing.join(", ")}` : ""}`,
    );
  }
  warnings.push(...findNumberingBreaks(parsed.fragments));
  warnings.push(...findBrokenSelfReferences(parsed));

  for (const element of parsed.unexpectedElements) {
    warnings.push(`Source element not imported: ${element}`);
  }

  for (const article of parsed.articles) {
    if (article.text.length < 20) {
      warnings.push(`Article ${article.number} has suspiciously short text.`);
    }
  }

  const reconstructedFullText = reconstructFullTextFromDetailedFragments(parsed);
  if (reconstructedFullText !== parsed.fullText) {
    warnings.push("Detailed fragments do not reconstruct the normalized full law text.");
  }

  const stableIds = new Set<string>();
  for (const fragment of parsed.fragments) {
    if (stableIds.has(fragment.stableId)) {
      warnings.push(`Duplicate stableId detected: ${fragment.stableId}`);
    }
    stableIds.add(fragment.stableId);

    if (fragment.parentStableId && !parsed.fragments.some((item) => item.stableId === fragment.parentStableId)) {
      warnings.push(`Missing parent ${fragment.parentStableId} for ${fragment.stableId}.`);
    }
  }

  if (!parsed.preamble.text.includes("ОБ ЭЛЕКТРОННОЙ ПОДПИСИ")) {
    warnings.push("Preamble does not contain the law title.");
  }

  if (
    !parsed.fullText.includes("Президент") ||
    !/Д\.\s*МЕДВЕДЕВ/.test(parsed.fullText)
  ) {
    warnings.push("Final signature block was not detected.");
  }

  return warnings;
}

function compareNumbers(left: string, right: string) {
  const [leftParts, rightParts] = [left, right].map((value) => value.split(".").map(Number));
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * Numbers of the parts and points under one parent rise without gaps: a repealed point stays in the
 * text as "утратил силу". A break means a misprint or a paragraph read as something else. Both
 * misprints now in SOURCE_CORRECTIONS and both unread numbers of 2025 would have shown up here.
 */
export function findNumberingBreaks(fragments: ParsedBlock[]) {
  const breaks: string[] = [];
  const previousByList = new Map<string, string>();
  for (const { number, parentStableId, stableId, type } of fragments) {
    if ((type !== "part" && type !== "point") || !number) continue;
    // A repealed run is one paragraph: "7.1-8.".
    const [first, last = first] = trimMarker(number).split("-");
    const list = `${parentStableId} ${type}`;
    const previous = previousByList.get(list);
    previousByList.set(list, last);
    if (!isNextNumber(previous, first)) {
      breaks.push(`Numbering break at ${stableId}: ${first} after ${previous ?? "the start"}.`);
    }
  }
  return breaks;
}

/** The part 15.6.2 speaks of came into force half a year after the part that speaks of it. */
const KNOWN_BROKEN_REFERENCES = ["2020-07-01 63fz.article_15.part_6_2 -> 63fz.article_16.part_3_1.point_2"];

/**
 * "пунктом 2 части 3.1 статьи 16 настоящего Федерального закона" must lead to a fragment: the law's
 * own references check the addresses without trusting the source's markup.
 */
export function findBrokenSelfReferences({ effectiveDate, fragments }: Pick<ParsedLaw, "effectiveDate" | "fragments">) {
  const stableIds = new Set(fragments.map((fragment) => fragment.stableId));
  const slug = (number: string) => number.replace(/\./g, "_");
  return fragments
    .filter((fragment) => fragment.type !== "article")
    .flatMap((fragment) =>
      [
        ...fragment.text.matchAll(
          /(?:пункт[а-я]*\s+(\d+(?:\.\d+)?)\s+)?част[а-я]+\s+(\d+(?:\.\d+)?)\s+стать[а-я]+\s+(\d+(?:\.\d+)?)\s+настоящего\s+Федерального\s+закона/g,
        ),
      ].map(([, point, part, article]) => ({
        from: fragment.stableId,
        to: `63fz.article_${slug(article)}.part_${slug(part)}${point ? `.point_${slug(point)}` : ""}`,
      })),
    )
    .filter(({ from, to }) => !stableIds.has(to) && !KNOWN_BROKEN_REFERENCES.includes(`${effectiveDate} ${from} -> ${to}`))
    .map(({ from, to }) => `Reference without a target: ${from} speaks of ${to}.`);
}

function isNextNumber(previous: string | undefined, next: string) {
  if (/^[а-я]$/.test(next)) {
    // "ё", "й" and the like are skipped in some lists, so only the order of letters is checked.
    return previous === undefined ? next === "а" : /^[а-я]$/.test(previous) && previous < next;
  }
  if (previous === undefined) return next === "1";
  return (
    /^[\d.]+$/.test(previous) &&
    compareNumbers(previous, next) < 0 &&
    Number(next.split(".")[0]) - Number(previous.split(".")[0]) <= 1
  );
}

export function reconstructFullTextFromDetailedFragments(parsed: ParsedLaw) {
  const articleTexts = parsed.articles.map((article) => {
    const articleChildren = parsed.fragments
      .filter((fragment) => isDetailedArticleChild(fragment, article.stableId))
      .sort((left, right) => left.order - right.order)
      .map((fragment) => fragment.text)
      .join("\n\n");

    return [article.title, articleChildren].filter(Boolean).join("\n");
  });

  return [parsed.preamble.text, ...articleTexts].filter(Boolean).join("\n\n");
}

function isDetailedArticleChild(fragment: ParsedBlock, articleStableId: string) {
  if (fragment.stableId === articleStableId) {
    return false;
  }

  return fragment.stableId.startsWith(`${articleStableId}.`);
}

function countFragmentTypes(fragments: ParsedBlock[]) {
  return fragments.reduce<Record<FragmentType, number>>(
    (counts, fragment) => {
      counts[fragment.type] += 1;
      return counts;
    },
    {
      law: 0,
      chapter: 0,
      article: 0,
      part: 0,
      point: 0,
      paragraph: 0,
    },
  );
}

function formatReport(report: ImportReport, writeMode: boolean) {
  const warningLines =
    report.warnings.length === 0
      ? "- none"
      : report.warnings.map((warning) => `- ${warning}`).join("\n");

  return `# 63-FZ Current Text Import ${writeMode ? "Write Report" : "Dry Run"}

- Source: ${report.sourceName}
- Source URL: ${report.sourceUrl}
- Revision date: ${report.revisionDate}
- Effective date: ${report.effectiveDate}
- Retrieved at: ${report.retrievedAt}
- Source HTML SHA-256: ${report.htmlSha256}
- Normalized law text SHA-256: ${report.textSha256}
- Detailed reconstruction SHA-256: ${report.reconstructionSha256}
- Detailed reconstruction matches normalized text: ${report.reconstructionMatchesFullText ? "yes" : "no"}
- Source editorial notes left out of the law text: ${report.sourceNotesSkipped}
- Source misprints corrected: ${formatCorrections(report.corrections)}
- Fragment count: ${report.fragmentCount}
- Article count: ${report.articleCount}
- Type counts: ${formatTypeCounts(report.typeCounts)}
- Article sequence: ${report.articleNumbers.join(", ")}
- Comparison with current version: ${formatComparison(report.comparison)}

Changes against the current version:

${report.comparison ? report.comparison.changes.map((change) => `- ${change}`).join("\n") || "- none" : "- not available"}

Warnings:

${warningLines}
`;
}

function formatCorrections(corrections: SourceCorrection[]) {
  return corrections.length === 0
    ? "none"
    : corrections
        .map((item) => `${item.parent}.point_${slugifyMarker(item.correctMarker)} "${item.sourceStart}" -> "${item.correctStart}" (${item.basis})`)
        .join("; ");
}

function formatTypeCounts(typeCounts: Record<FragmentType, number>) {
  return Object.entries(typeCounts)
    .filter(([, count]) => count > 0)
    .map(([type, count]) => `${type} ${count}`)
    .join(", ");
}

function formatComparison(comparison: ImportReport["comparison"]) {
  if (!comparison) {
    return "not available";
  }

  return [
    `unchanged ${comparison.unchanged}`,
    `changed ${comparison.changed}`,
    `added ${comparison.added}`,
    `deleted ${comparison.deleted}`,
  ].join(", ");
}

type ComparedFragment = Pick<ParsedBlock, "amendedBy" | "stableId" | "text" | "type">;

/**
 * What the edition does to the current one. The list is for the person who confirms the import: a
 * change with no law named beside it is either a gap in the source's notes or a misprint of it, as
 * "б)" for "6)" was.
 */
export function compareEditions(current: ComparedFragment[], imported: ComparedFragment[]) {
  const [before, after] = [current, imported].map(
    (fragments) => new Map(fragments.map((fragment) => [fragment.stableId, fragment])),
  );
  const summary = { added: 0, changed: 0, deleted: 0, unchanged: 0, changes: [] as string[] };
  const list = (change: string, { stableId, type }: ComparedFragment) => {
    // The text of an article repeats its parts, which are listed themselves.
    if (change === "changed" && type === "article") return;
    const laws = findAmendingLaws(stableId, before, after);
    const source = change === "deleted" ? "" : `: ${laws.join(", ") || "NO LAW NAMED IN THE SOURCE"}`;
    summary.changes.push(`${change} ${stableId}${source}`);
  };

  for (const fragment of imported) {
    const known = before.get(fragment.stableId);
    if (!known) {
      summary.added += 1;
      list("added", fragment);
    } else if (normalizeForComparison(known.text) === normalizeForComparison(fragment.text)) {
      summary.unchanged += 1;
    } else {
      summary.changed += 1;
      list("changed", fragment);
    }
  }
  for (const fragment of current) {
    if (after.has(fragment.stableId)) continue;
    summary.deleted += 1;
    list("deleted", fragment);
  }

  return summary;
}

async function compareWithCurrentVersion(fragments: ParsedBlock[], versionId: string) {
  if (!process.env.DATABASE_URL) {
    return null;
  }

  const prisma = new PrismaClient();
  try {
    const law = await prisma.law.findUnique({
      where: { slug: LAW_SLUG },
      include: {
        currentVersion: {
          include: {
            fragments: true,
          },
        },
      },
    });

    if (!law?.currentVersion || law.currentVersion.id === versionId) {
      return null;
    }

    return compareEditions(law.currentVersion.fragments, fragments);
  } finally {
    await prisma.$disconnect();
  }
}

async function createDatabaseBackup({
  backupDir,
  versionId,
}: {
  backupDir: string;
  versionId: string;
}) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to create a backup before --write.");
  }

  await mkdir(backupDir, { recursive: true });
  const backupPath = path.join(
    backupDir,
    `${new Date().toISOString().replace(/[:.]/g, "-")}-${versionId}.sql`,
  );
  const dumpUrl = databaseUrl.replace(/\?.*$/, "");
  const result = spawnSync("pg_dump", [dumpUrl], {
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 200,
  });

  if (result.status !== 0) {
    throw new Error(`Backup failed: ${result.stderr || "pg_dump exited unsuccessfully"}`);
  }

  await writeFile(backupPath, result.stdout);
  return backupPath;
}

export async function writeParsedLaw(
  parsed: ParsedLaw,
  source: {
    setCurrent: boolean;
    sourceUrl: string;
    retrievedAt: string;
    htmlSha256: string;
    textSha256: string;
    versionId: string;
  },
) {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required when --write is used.");
  }

  const prisma = new PrismaClient();
  try {
    await prisma.$transaction(async (tx) => {
      const law = await tx.law.upsert({
        where: { slug: LAW_SLUG },
        update: {
          title: LAW_TITLE,
          number: LAW_NUMBER,
        },
        create: {
          slug: LAW_SLUG,
          title: LAW_TITLE,
          number: LAW_NUMBER,
        },
      });

      const version = await tx.lawVersion.upsert({
        where: { id: source.versionId },
        update: {
          lawId: law.id,
          title: `${LAW_TITLE} (ред. от ${formatRuDate(parsed.revisionDate)})`,
          effectiveDate: new Date(`${parsed.effectiveDate}T00:00:00.000Z`),
          sourceUrl: source.sourceUrl,
          sourceName: SOURCE_NAME,
          sourceRetrievedAt: new Date(source.retrievedAt),
          sourceHtmlSha256: source.htmlSha256,
          sourceTextSha256: source.textSha256,
          status: "published",
        },
        create: {
          id: source.versionId,
          lawId: law.id,
          title: `${LAW_TITLE} (ред. от ${formatRuDate(parsed.revisionDate)})`,
          effectiveDate: new Date(`${parsed.effectiveDate}T00:00:00.000Z`),
          sourceUrl: source.sourceUrl,
          sourceName: SOURCE_NAME,
          sourceRetrievedAt: new Date(source.retrievedAt),
          sourceHtmlSha256: source.htmlSha256,
          sourceTextSha256: source.textSha256,
          status: "published",
        },
      });

      const writtenStableIds: string[] = [];
      const fragmentIdsByStableId = new Map<string, string>();

      const preambleRecord = await tx.lawFragment.upsert({
        where: {
          lawVersionId_stableId: {
            lawVersionId: version.id,
            stableId: parsed.preamble.stableId,
          },
        },
        update: {
          parentId: null,
          type: parsed.preamble.type,
          number: parsed.preamble.number,
          title: parsed.preamble.title,
          text: parsed.preamble.text,
          order: parsed.preamble.order,
          anchor: parsed.preamble.stableId,
        },
        create: {
          lawVersionId: version.id,
          stableId: parsed.preamble.stableId,
          type: parsed.preamble.type,
          number: parsed.preamble.number,
          title: parsed.preamble.title,
          text: parsed.preamble.text,
          order: parsed.preamble.order,
          anchor: parsed.preamble.stableId,
        },
      });
      writtenStableIds.push(parsed.preamble.stableId);
      fragmentIdsByStableId.set(parsed.preamble.stableId, preambleRecord.id);

      for (const article of parsed.articles) {
        const articleRecord = await tx.lawFragment.upsert({
          where: {
            lawVersionId_stableId: {
              lawVersionId: version.id,
              stableId: article.stableId,
            },
          },
          update: {
            parentId: fragmentIdsByStableId.get("63fz.document") ?? null,
            type: article.type,
            number: article.number,
            title: article.title,
            text: article.text,
            order: article.order,
            amendedBy: article.amendedBy,
            anchor: article.stableId,
          },
          create: {
            lawVersionId: version.id,
            stableId: article.stableId,
            parentId: fragmentIdsByStableId.get("63fz.document") ?? null,
            type: article.type,
            number: article.number,
            title: article.title,
            text: article.text,
            order: article.order,
            amendedBy: article.amendedBy,
            anchor: article.stableId,
          },
        });
        writtenStableIds.push(article.stableId);
        fragmentIdsByStableId.set(article.stableId, articleRecord.id);
      }

      const detailedChildren = parsed.fragments.filter(
        (fragment) => fragment.type !== "law" && fragment.type !== "article",
      );

      for (const fragment of detailedChildren) {
        const parentId = fragment.parentStableId
          ? (fragmentIdsByStableId.get(fragment.parentStableId) ?? null)
          : null;

        const fragmentRecord = await tx.lawFragment.upsert({
          where: {
            lawVersionId_stableId: {
              lawVersionId: version.id,
              stableId: fragment.stableId,
            },
          },
          update: {
            parentId,
            type: fragment.type,
            number: fragment.number,
            title: fragment.title,
            text: fragment.text,
            order: fragment.order,
            amendedBy: fragment.amendedBy,
            anchor: fragment.stableId,
          },
          create: {
            lawVersionId: version.id,
            stableId: fragment.stableId,
            parentId,
            type: fragment.type,
            number: fragment.number,
            title: fragment.title,
            text: fragment.text,
            order: fragment.order,
            amendedBy: fragment.amendedBy,
            anchor: fragment.stableId,
          },
        });
        writtenStableIds.push(fragment.stableId);
        fragmentIdsByStableId.set(fragment.stableId, fragmentRecord.id);
      }

      // Fragments the new parse no longer has are deleted. Editorial rows hang off them by a
      // cascading foreign key (explanations, expert comments, issues, proposed revisions) or by
      // stableId string (change explanations, change feedback), so deleting would silently destroy
      // or orphan them: stop the whole transaction instead and let the operator move them first.
      const staleFragments = await tx.lawFragment.findMany({
        where: { lawVersionId: version.id, stableId: { notIn: writtenStableIds } },
        select: {
          stableId: true,
          _count: {
            select: {
              expertComments: true,
              issues: true,
              plainExplanations: true,
              proposedRevisions: true,
            },
          },
        },
      });
      if (staleFragments.length > 0) {
        const linkedToThisVersion = {
          stableId: { in: staleFragments.map((fragment) => fragment.stableId) },
          OR: [{ fromVersionId: version.id }, { toVersionId: version.id }],
        };
        const changeExplanations = await tx.fragmentChangeExplanation.findMany({
          where: linkedToThisVersion,
          select: { stableId: true },
        });
        const changeFeedback = await tx.changeFeedback.findMany({
          where: linkedToThisVersion,
          select: { stableId: true },
        });
        const blockers = listEditorialContentOnRemovedFragments({
          changeExplanations,
          changeFeedback,
          staleFragments,
        });
        if (blockers.length > 0) {
          throw new Error(
            `Import stopped: removing these fragments from ${version.id} would delete or orphan editorial content; move or remove it first:\n${blockers.join("\n")}`,
          );
        }
      }

      await tx.lawFragment.deleteMany({
        where: {
          lawVersionId: version.id,
          stableId: { notIn: writtenStableIds },
        },
      });

      if (source.setCurrent) {
        const currentVersion = law.currentVersionId
          ? await tx.lawVersion.findUnique({
              where: { id: law.currentVersionId },
              select: { effectiveDate: true, id: true },
            })
          : null;
        const nextEffectiveDate = new Date(`${parsed.effectiveDate}T00:00:00.000Z`);
        if (
          currentVersion?.effectiveDate &&
          nextEffectiveDate.getTime() < currentVersion.effectiveDate.getTime()
        ) {
          throw new Error(
            `Refusing to make older version current: ${version.id} is effective ${parsed.effectiveDate}, current ${currentVersion.id} is effective ${currentVersion.effectiveDate.toISOString().slice(0, 10)}`,
          );
        }

        await tx.law.update({
          where: { id: law.id },
          data: { currentVersionId: version.id },
        });
      }
    }, { timeout: 60_000 });
  } finally {
    await prisma.$disconnect();
  }
}

export function listEditorialContentOnRemovedFragments({
  changeExplanations,
  changeFeedback,
  staleFragments,
}: {
  changeExplanations: Array<{ stableId: string }>;
  changeFeedback: Array<{ stableId: string }>;
  staleFragments: Array<{
    stableId: string;
    _count: {
      expertComments: number;
      issues: number;
      plainExplanations: number;
      proposedRevisions: number;
    };
  }>;
}) {
  const countBy = (rows: Array<{ stableId: string }>, stableId: string) =>
    rows.filter((row) => row.stableId === stableId).length;

  return staleFragments.flatMap((fragment) => {
    const counts: Array<[string, number]> = [
      ["plain explanations", fragment._count.plainExplanations],
      ["expert comments", fragment._count.expertComments],
      ["issues", fragment._count.issues],
      ["proposed revisions", fragment._count.proposedRevisions],
      ["change explanations", countBy(changeExplanations, fragment.stableId)],
      ["change feedback", countBy(changeFeedback, fragment.stableId)],
    ];
    const present = counts.filter(([, count]) => count > 0);
    return present.length === 0
      ? []
      : [`- ${fragment.stableId}: ${present.map(([label, count]) => `${count} ${label}`).join(", ")}`];
  });
}

function formatRuDate(value: string) {
  const [year, month, day] = value.split("-");
  return `${day}.${month}.${year}`;
}

function buildVersionId(revisionDate: string) {
  if (revisionDate === "2025-07-31") {
    return VERSION_ID;
  }

  return `63fz-revision-${revisionDate}`;
}

/** Of the text as the source has it, so that a stored edition can be checked against the source. */
export function hashSourceText({ corrections, fullText }: Pick<ParsedLaw, "corrections" | "fullText">) {
  return sha256(
    corrections.reduce((text, item) => text.replace(item.correctStart, item.sourceStart), fullText),
  );
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

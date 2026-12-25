import { lawVersionOrderByDescending } from "@/lib/law-version-order";
import { PUBLIC_LAW_SLUG, PUBLIC_VERSION_STATUSES } from "@/lib/law-scope";
import { formatRewordedNote, loadPublicMaterials, selectNormMaterials } from "@/lib/norm-materials";
import { PUBLIC_READER_STATUSES } from "@/lib/publication-policy";
import { prisma } from "@/lib/prisma";
import { makeSafeSourceLink, parseSafeSourceLinks } from "@/lib/source-links";
import { awaitsSwitch, formatVersionLabel, isNotYetInForce } from "@/lib/version-label";

/** Set when the norm was reworded after the material was written. */
type WrittenFor = { writtenForLabel?: string | null };

export type MarkdownExportFragment = {
  stableId: string;
  parentStableId: string | null;
  type: string;
  title: string;
  /** Empty for an article that is there only for its materials: its text is in its parts. */
  text: string;
  plainExplanations: Array<{ text: string; authorName: string | null; origin?: string } & WrittenFor>;
  expertComments: Array<{ expertName: string; expertTitle: string | null; text: string; kind?: string; origin?: string } & WrittenFor>;
  issues: Array<{ severity: string; title: string; description: string } & WrittenFor>;
  proposedRevisions: Array<{ proposedText: string; rationale: string } & WrittenFor>;
  changeExplanations: Array<{
    fromVersionLabel: string;
    toVersionLabel: string;
    reason: string | null;
    purpose: string | null;
    practicalMeaning: string | null;
    sourceLinks: string | null;
  }>;
};

export type MarkdownExportData = {
  lawTitle: string;
  versionLabel: string;
  versionId: string;
  versionStatus: string;
  effectiveDate: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  sourceRetrievedAt: string | null;
  sourceTextSha256: string | null;
  fragments: MarkdownExportFragment[];
};

type DbFragment = {
  id: string;
  parentId: string | null;
  stableId: string;
  type: string;
  title: string | null;
  text: string;
};

export async function getMarkdownExportData(versionId?: string): Promise<MarkdownExportData | null> {
  if (!process.env.DATABASE_URL) {
    return null;
  }

  const law = await prisma.law.findUnique({
    where: { slug: PUBLIC_LAW_SLUG },
    include: {
      currentVersion: true,
      versions: {
        where: { status: { in: [...PUBLIC_VERSION_STATUSES] } },
        orderBy: lawVersionOrderByDescending,
      },
    },
  });

  if (!law) {
    return null;
  }

  const versions = law.versions.filter((version) => !isDemoVersion(version.title));
  // An edition asked for by id is never replaced by another one.
  const selectedVersion = versionId
    ? (versions.find((version) => version.id === versionId) ?? null)
    : (law.currentVersion ?? versions[0] ?? null);

  if (!selectedVersion || isDemoVersion(selectedVersion.title)) {
    return null;
  }

  const fragments = await prisma.lawFragment.findMany({
    where: { lawVersionId: selectedVersion.id },
    orderBy: { order: "asc" },
  });

  if (fragments.length === 0) {
    return null;
  }

  const now = new Date();
  const isCurrent = selectedVersion.id === law.currentVersionId;
  const materials = await loadPublicMaterials(law.id);
  const materialsOf = (fragment: DbFragment) =>
    selectNormMaterials(materials, fragment, selectedVersion, { isCurrent, now });
  const displayFragments = selectExportFragments(fragments, (fragment) =>
    Object.values(materialsOf(fragment)).some((items) => items.length > 0),
  );
  const displayStableIds = displayFragments.map((fragment) => fragment.stableId);
  const changeExplanations = await prisma.fragmentChangeExplanation.findMany({
    where: {
      status: PUBLIC_READER_STATUSES.changeExplanation,
      stableId: { in: displayStableIds },
      fromVersion: { lawId: law.id },
      toVersion: { lawId: law.id },
    },
    orderBy: [{ fromVersionId: "asc" }, { toVersionId: "asc" }, { stableId: "asc" }],
    include: {
      fromVersion: true,
      toVersion: true,
    },
  });
  const changeExplanationsByStableId = new Map<
    string,
    MarkdownExportFragment["changeExplanations"]
  >();

  for (const explanation of changeExplanations) {
    const current = changeExplanationsByStableId.get(explanation.stableId) ?? [];
    current.push({
      fromVersionLabel: formatVersionLabel(
        explanation.fromVersion.title,
        explanation.fromVersion.effectiveDate,
        now,
      ),
      toVersionLabel: formatVersionLabel(
        explanation.toVersion.title,
        explanation.toVersion.effectiveDate,
        now,
      ),
      reason: explanation.reason,
      purpose: explanation.purpose,
      practicalMeaning: explanation.practicalMeaning,
      sourceLinks: explanation.sourceLinks,
    });
    changeExplanationsByStableId.set(explanation.stableId, current);
  }

  const stableIdsById = new Map(fragments.map((fragment) => [fragment.id, fragment.stableId]));

  return {
    lawTitle: law.title,
    versionLabel: formatVersionLabel(selectedVersion.title, selectedVersion.effectiveDate, now),
    versionId: selectedVersion.id,
    versionStatus: isCurrent
      ? "текущая"
      : isNotYetInForce(selectedVersion.effectiveDate, now)
        ? "не вступила в силу"
        : awaitsSwitch(selectedVersion.effectiveDate, law.currentVersion?.effectiveDate ?? null, now)
          ? "вступила в силу"
          : "историческая",
    effectiveDate: formatDate(selectedVersion.effectiveDate),
    sourceName: selectedVersion.sourceName,
    sourceUrl: makeSafeSourceLink(selectedVersion.sourceUrl, selectedVersion.sourceName)?.href ?? null,
    sourceRetrievedAt: formatDate(selectedVersion.sourceRetrievedAt),
    sourceTextSha256: selectedVersion.sourceTextSha256,
    fragments: displayFragments.map((fragment) => ({
      stableId: fragment.stableId,
      parentStableId: fragment.parentId ? (stableIdsById.get(fragment.parentId) ?? null) : null,
      type: fragment.type,
      title: formatFragmentTitle(fragment.title, fragment.stableId),
      text: fragment.isGrouping ? "" : fragment.text,
      ...materialsOf(fragment),
      changeExplanations: changeExplanationsByStableId.get(fragment.stableId) ?? [],
    })),
  };
}

export function buildMarkdownExport(data: MarkdownExportData) {
  const lines: string[] = [
    `# ${escapeMarkdownHeading(data.lawTitle)}`,
    "",
    "## Метаданные",
    "",
    `- Редакция: ${escapeMarkdownInline(data.versionLabel)}`,
    `- ID редакции: \`${escapeBackticks(data.versionId)}\``,
    `- Статус редакции: ${data.versionStatus}`,
    `- Дата начала действия: ${data.effectiveDate ?? "не указана"}`,
    `- Источник текста: ${formatSource(data)}`,
    `- Дата проверки источника: ${data.sourceRetrievedAt ?? "не указана"}`,
    `- SHA-256 нормализованного текста: ${data.sourceTextSha256 ? `\`${escapeBackticks(data.sourceTextSha256)}\`` : "не указан"}`,
    "",
    "## Важно о структуре",
    "",
    "Официальный текст закона и редакционные материалы разделены. Предложенные редакции ниже не заменяют официальный текст; они приведены отдельными блоками.",
    "",
    "## Официальный текст и редакционные материалы",
    "",
  ];

  for (const fragment of data.fragments) {
    appendFragment(lines, fragment);
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function appendFragment(lines: string[], fragment: MarkdownExportFragment) {
  lines.push(`${headingPrefix(fragment.type)} ${escapeMarkdownHeading(fragment.title)}`);
  lines.push("");
  lines.push(`- stableId: \`${escapeBackticks(fragment.stableId)}\``);
  if (fragment.parentStableId) {
    lines.push(`- parentStableId: \`${escapeBackticks(fragment.parentStableId)}\``);
  }
  lines.push(`- Тип: ${escapeMarkdownInline(formatType(fragment.type))}`);
  if (fragment.text) {
    lines.push("");
    lines.push("### Официальный текст");
    lines.push("");
    lines.push(formatParagraph(fragment.text));
  }

  if (fragment.plainExplanations.length > 0) {
    lines.push("");
    lines.push("### Простыми словами");
    for (const explanation of fragment.plainExplanations) {
      lines.push("");
      lines.push(`- ${formatParagraph(explanation.text)}`);
      if (explanation.authorName) {
        lines.push(`  Автор: ${escapeMarkdownInline(explanation.authorName)}`);
      }
      appendRewordedNote(lines, explanation);
    }
  }

  const comments=fragment.expertComments.filter((item)=>item.kind!=="recommendation");
  const recommendations=fragment.expertComments.filter((item)=>item.kind==="recommendation");
  if (comments.length > 0) {
    lines.push("");
    lines.push("### Комментарии экспертов");
    for (const comment of comments) {
      const expertTitle = comment.expertTitle ? `, ${comment.expertTitle}` : "";
      lines.push("");
      lines.push(`- ${escapeMarkdownInline(comment.expertName)}${escapeMarkdownInline(expertTitle)}: ${formatParagraph(comment.text)}`);
      appendRewordedNote(lines, comment);
    }
  }
  if (recommendations.length > 0) {
    lines.push("", "### Практические рекомендации");
    for (const item of recommendations) {
      const title=item.expertTitle?`, ${item.expertTitle}`:"";
      lines.push("", `- ${escapeMarkdownInline(item.expertName)}${escapeMarkdownInline(title)}: ${formatParagraph(item.text)}`);
      appendRewordedNote(lines, item);
    }
  }

  if (fragment.issues.length > 0) {
    lines.push("");
    lines.push("### Подтвержденные проблемы");
    for (const issue of fragment.issues) {
      lines.push("");
      lines.push(`- ${escapeMarkdownInline(issue.title)} (${escapeMarkdownInline(issue.severity)}): ${formatParagraph(issue.description)}`);
      appendRewordedNote(lines, issue);
    }
  }

  if (fragment.changeExplanations.length > 0) {
    lines.push("");
    lines.push("### Пояснения к изменениям");
    for (const explanation of fragment.changeExplanations) {
      lines.push("");
      lines.push(`- Переход: ${escapeMarkdownInline(explanation.fromVersionLabel)} -> ${escapeMarkdownInline(explanation.toVersionLabel)}`);
      appendOptionalNestedLine(lines, "Причина", explanation.reason);
      appendOptionalNestedLine(lines, "Цель", explanation.purpose);
      appendOptionalNestedLine(lines, "Практический смысл", explanation.practicalMeaning);
      const sourceLinks = parseSafeSourceLinks(explanation.sourceLinks);
      if (sourceLinks.length > 0) {
        lines.push(
          `  Источники: ${sourceLinks
            .map((link) => `[${escapeMarkdownInline(link.label)}](${link.href})`)
            .join(", ")}`,
        );
      }
    }
  }

  if (fragment.proposedRevisions.length > 0) {
    lines.push("");
    lines.push("### Принятые предложенные редакции");
    for (const revision of fragment.proposedRevisions) {
      lines.push("");
      lines.push("Официальный текст не заменен. Принятое предложение:");
      lines.push("");
      lines.push(formatParagraph(revision.proposedText));
      lines.push("");
      lines.push(`Обоснование: ${formatParagraph(revision.rationale)}`);
      appendRewordedNote(lines, revision);
    }
  }

  lines.push("");
}

function appendRewordedNote(lines: string[], { writtenForLabel }: WrittenFor) {
  if (writtenForLabel) {
    lines.push(`  ${escapeMarkdownInline(formatRewordedNote(writtenForLabel))}`);
  }
}

function appendOptionalNestedLine(lines: string[], label: string, value: string | null) {
  const text = value?.trim();
  if (!text) {
    return;
  }

  lines.push(`  ${label}: ${formatParagraph(text)}`);
}

/** An article that only groups its parts is exported when something was written about the whole of it. */
function selectExportFragments(
  fragments: DbFragment[],
  hasMaterials: (fragment: DbFragment) => boolean,
) {
  const parentIds = new Set(fragments.map((fragment) => fragment.parentId).filter(Boolean));
  return fragments
    .filter((fragment) => fragment.text.trim())
    .map((fragment) => ({
      ...fragment,
      isGrouping: fragment.type === "article" && parentIds.has(fragment.id),
    }))
    .filter((fragment) => !fragment.isGrouping || hasMaterials(fragment));
}

function formatDate(date: Date | null) {
  if (!date) {
    return null;
  }

  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatFragmentTitle(title: string | null, stableId: string) {
  return title?.trim() || stableId;
}

function formatSource(data: MarkdownExportData) {
  if (!data.sourceUrl) {
    return data.sourceName ? escapeMarkdownInline(data.sourceName) : "не указан";
  }

  const label = data.sourceName ?? data.sourceUrl;
  return `[${escapeMarkdownInline(label)}](${data.sourceUrl})`;
}

function formatParagraph(value: string) {
  return value
    .trim()
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n/g, "\n\n");
}

function headingPrefix(type: string) {
  if (type === "law") {
    return "##";
  }

  if (type === "article") {
    return "##";
  }

  return "###";
}

function formatType(type: string) {
  const labels: Record<string, string> = {
    law: "закон",
    article: "статья",
    part: "часть",
    point: "пункт",
    paragraph: "абзац",
  };
  return labels[type] ?? type;
}

function escapeMarkdownHeading(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/#/g, "\\#").trim();
}

function escapeMarkdownInline(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]").trim();
}

function escapeBackticks(value: string) {
  return value.replace(/`/g, "\\`");
}

function isDemoVersion(title: string) {
  return title.toUpperCase().includes("DEMO DATA");
}

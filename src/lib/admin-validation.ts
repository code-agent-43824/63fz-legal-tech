import { EditorialInputError } from "@/lib/editorial-input-error";
import { parseSafeSourceLinks } from "@/lib/source-links";

const PUBLICATION_STATUSES = ["draft", "published"] as const;
const CONTENT_KINDS = ["explanation", "comment", "issue", "revision"] as const;
const ISSUE_TYPES = [
  "typo",
  "contradiction",
  "ambiguity",
  "outdated_norm",
  "technical_error",
  "enforcement_problem",
  "other",
] as const;
const ISSUE_SEVERITIES = ["low", "medium", "high"] as const;
const ISSUE_STATUSES = ["hypothesis", "confirmed", "rejected", "fixed_in_proposal"] as const;
const REVISION_STATUSES = ["draft", "proposed", "accepted", "rejected"] as const;
const ID_PATTERN = /^[a-z0-9_.:-]+$/i;
const STABLE_ID_PATTERN = /^63fz(?:\.[a-z0-9_]+)+$/i;
const MAX_SHORT_TEXT_LENGTH = 300;
const MAX_LONG_TEXT_LENGTH = 10000;
const MAX_SOURCE_LINKS_LENGTH = 3000;

const FIELD_LABELS: Record<string, string> = {
  authorId: "Ответственный эксперт",
  description: "Описание",
  displayName: "Имя для публикации",
  originalText: "Оригинальный текст",
  password: "Пароль",
  practicalMeaning: "Практический смысл",
  professionalTitle: "Должность / описание",
  proposedText: "Предложенный текст",
  purpose: "Цель изменения",
  rationale: "Обоснование",
  reason: "Причина изменения",
  severity: "Серьёзность",
  sourceLinks: "Источники",
  status: "Статус",
  text: "Текст",
  title: "Заголовок",
  type: "Тип",
  username: "Логин",
};

export type ContentKind = (typeof CONTENT_KINDS)[number];

export function readContentKind(formData: FormData) {
  return readEnum(formData, "kind", CONTENT_KINDS);
}

export function readPublicationStatus(formData: FormData) {
  return readEnum(formData, "status", PUBLICATION_STATUSES);
}

export function readIssueType(formData: FormData) {
  return readEnum(formData, "type", ISSUE_TYPES);
}

export function readIssueSeverity(formData: FormData) {
  return readEnum(formData, "severity", ISSUE_SEVERITIES);
}

export function readIssueStatus(formData: FormData) {
  return readEnum(formData, "status", ISSUE_STATUSES);
}

export function readRevisionStatus(formData: FormData) {
  return readEnum(formData, "status", REVISION_STATUSES);
}

export function readRecordId(formData: FormData, key: string) {
  const value = readRequired(formData, key, MAX_SHORT_TEXT_LENGTH);
  if (!ID_PATTERN.test(value)) {
    throw fieldError(key, "недопустимые символы");
  }
  return value;
}

export function readStableId(formData: FormData, key: string) {
  const value = readRequired(formData, key, MAX_SHORT_TEXT_LENGTH);
  if (!STABLE_ID_PATTERN.test(value)) {
    throw fieldError(key, "неверный идентификатор фрагмента");
  }
  return value;
}

export function readRequiredText(formData: FormData, key: string, maxLength = MAX_LONG_TEXT_LENGTH) {
  return readRequired(formData, key, maxLength);
}

export function readOptionalText(formData: FormData, key: string, maxLength = MAX_LONG_TEXT_LENGTH) {
  const value = String(formData.get(key) ?? "").trim();
  if (!value) {
    return null;
  }
  assertStorableText(value, key, maxLength);
  return value;
}

export function readOptionalShortText(formData: FormData, key: string) {
  return readOptionalText(formData, key, MAX_SHORT_TEXT_LENGTH);
}

/** Read as typed: the login form does not trim, so a trimmed password would never match. */
export function readNewPassword(formData: FormData, key: string) {
  const value = String(formData.get(key) ?? "");
  if (value && value !== value.trim()) {
    throw fieldError(key, "уберите пробелы в начале и в конце");
  }
  return readRequired(formData, key, MAX_SHORT_TEXT_LENGTH);
}

export function readOptionalSourceLinks(formData: FormData, key: string) {
  const value = readOptionalText(formData, key, MAX_SOURCE_LINKS_LENGTH);
  if (!value) {
    return null;
  }
  validateSourceLinkText(value, key);
  return value;
}

export function requireDeleteConfirmation(formData: FormData) {
  if (String(formData.get("confirmDelete") ?? "") !== "yes") {
    throw new EditorialInputError("Отметьте «Подтверждаю удаление», чтобы удалить.");
  }
}

function fieldError(key: string, problem: string) {
  return new EditorialInputError(`${FIELD_LABELS[key] ?? key}: ${problem}.`);
}

function readEnum<const T extends readonly string[]>(formData: FormData, key: string, values: T) {
  const value = readRequired(formData, key, MAX_SHORT_TEXT_LENGTH);
  if (!values.includes(value)) {
    throw fieldError(key, "неизвестное значение");
  }
  return value as T[number];
}

function readRequired(formData: FormData, key: string, maxLength: number) {
  const value = String(formData.get(key) ?? "").trim();

  if (!value) {
    throw fieldError(key, "заполните поле");
  }

  assertStorableText(value, key, maxLength);
  return value;
}

function assertStorableText(value: string, key: string, maxLength: number) {
  // PostgreSQL cannot store a NUL character in text.
  if (value.includes("\u0000")) {
    throw fieldError(key, "недопустимые символы");
  }
  if (value.length > maxLength) {
    throw fieldError(key, `не больше ${maxLength} символов, сейчас ${value.length}`);
  }
}

function validateSourceLinkText(value: string, key: string) {
  const protocolMatches = value.match(/\b[a-z][a-z0-9+.-]*:\/\//gi) ?? [];
  for (const protocol of protocolMatches) {
    if (!protocol.toLowerCase().startsWith("https://")) {
      throw fieldError(key, "допустимы только ссылки https://");
    }
  }

  // The reader shows only https links, so a line without one would vanish without a word.
  for (const line of value.split("\n").map((item) => item.trim()).filter(Boolean)) {
    if (parseSafeSourceLinks(line).length === 0) {
      throw fieldError(key, `в строке «${shorten(line)}» нет ссылки, которая начинается с https://`);
    }
  }
}

function shorten(value: string) {
  return value.length > 60 ? `${value.slice(0, 60)}…` : value;
}

import { EditorialInputError } from "@/lib/editorial-input-error";

export const EDITORIAL_USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,49}$/;

export type EditorialActor =
  | {
      kind: "env-admin";
      id: null;
      role: "admin";
      displayName: "Администратор";
      professionalTitle: null;
    }
  | {
      kind: "user";
      id: string;
      role: "admin" | "expert";
      displayName: string;
      professionalTitle: string | null;
    };

export type EditorialContentKind = "explanation" | "comment" | "issue" | "revision";

export function normalizeEditorialUsername(username: string) {
  return username.trim().toLowerCase();
}

export function assertEditorialUsername(username: string) {
  const normalized = normalizeEditorialUsername(username);
  if (!EDITORIAL_USERNAME_PATTERN.test(normalized) || normalized === "admin") {
    throw new EditorialInputError("Логин: от 3 до 50 латинских букв, цифр, точек, дефисов или подчёркиваний; «admin» занят.");
  }
  return normalized;
}

export function canCreateEditorialContent(actor: EditorialActor, kind: EditorialContentKind) {
  return actor.role === "admin" || kind === "explanation" || kind === "comment";
}

export function canEditEditorialContent(
  actor: EditorialActor,
  kind: EditorialContentKind,
  authorId: string | null,
) {
  if (actor.role === "admin") {
    return true;
  }
  return (kind === "explanation" || kind === "comment") && authorId === actor.id;
}

export function canDeleteEditorialContent(actor: EditorialActor) {
  return actor.role === "admin";
}

export function canPublishEditorialContent(actor: EditorialActor) {
  return actor.role === "admin" || actor.role === "expert";
}

"use server";

import { revalidatePath } from "next/cache";
import {
  readContentKind,
  readIssueSeverity,
  readIssueStatus,
  readIssueType,
  readOptionalSourceLinks,
  readRecordId,
  readRequiredText,
  readRevisionStatus,
  requireDeleteConfirmation,
} from "@/lib/admin-validation";
import { recordEditorialAudit } from "@/lib/editorial-audit";
import { EditorialInputError } from "@/lib/editorial-input-error";
import {
  canCreateEditorialContent,
  canDeleteEditorialContent,
  canEditEditorialContent,
  type EditorialActor,
} from "@/lib/editorial-policy";
import {
  assertEditorialDraftOrigin,
  assertExpertContributionKind,
  canPublishEditorialReview,
  canSubmitEditorialReview,
  canUnpublishEditorialContribution,
  hashEditorialContent,
  readEditorialReviewChecklist,
} from "@/lib/editorial-workflow";
import { assertEditorialVersionWritten, assertOpenedVersion, formatEditorialVersion } from "@/lib/editorial-version";
import { prisma } from "@/lib/prisma";
import { invalidatePublicReaderCache } from "@/lib/reader-cache";
import { editorialAction, requireEditorialActor } from "../../editorial-action";

export const createContent = editorialAction(async (formData) => {
  const actor = await requireEditorialActor();
  const fragmentId = readRecordId(formData, "fragmentId");
  const kind = readContentKind(formData);
  if (!canCreateEditorialContent(actor, kind)) throw new EditorialInputError("Недостаточно прав для материала этого типа.");
  ensureDatabase();

  let createdId: string;
  if (kind === "explanation" || kind === "comment") {
    const responsible = await resolveResponsibleExpert(actor, formData);
    const origin = assertEditorialDraftOrigin(String(formData.get("origin") ?? "human"));
    const sourceLinks = readOptionalSourceLinks(formData, "sourceLinks");
    if (kind === "explanation") {
      createdId = (await prisma.plainExplanation.create({
        data: {
          fragmentId,
          text: readRequiredText(formData, "text"),
          status: "draft",
          authorName: responsible.displayName,
          authorId: responsible.id,
          origin,
          sourceLinks,
        },
      })).id;
    } else {
      createdId = (await prisma.expertComment.create({
        data: {
          fragmentId,
          expertName: responsible.displayName,
          expertTitle: responsible.professionalTitle,
          authorId: responsible.id,
          kind: assertExpertContributionKind(String(formData.get("contributionKind") ?? "comment")),
          origin,
          sourceLinks,
          text: readRequiredText(formData, "text"),
          status: "draft",
        },
      })).id;
    }
    await recordEditorialAudit({ actor, action: "content.create-draft", entityType: kind, entityId: createdId, targetUserId: responsible.id, details: { fragmentId, origin } });
  } else if (kind === "issue") {
    createdId = (await prisma.issue.create({
      data: {
        fragmentId,
        type: readIssueType(formData),
        title: readRequiredText(formData, "title", 300),
        description: readRequiredText(formData, "description"),
        severity: readIssueSeverity(formData),
        status: readIssueStatus(formData),
      },
    })).id;
  } else {
    createdId = (await prisma.proposedRevision.create({
      data: {
        fragmentId,
        originalText: readRequiredText(formData, "originalText"),
        proposedText: readRequiredText(formData, "proposedText"),
        rationale: readRequiredText(formData, "rationale"),
        status: readRevisionStatus(formData),
      },
    })).id;
  }

  if (kind === "issue" || kind === "revision") {
    await recordEditorialAudit({ actor, action: "content.create", entityType: kind, entityId: createdId, details: { fragmentId, status: String(formData.get("status") ?? "") } });
  }
  await revalidateFragment(fragmentId);
});

export const updateContent = editorialAction(async (formData) => {
  const actor = await requireEditorialActor();
  const fragmentId = readRecordId(formData, "fragmentId");
  const id = readRecordId(formData, "id");
  const kind = readContentKind(formData);
  ensureDatabase();
  const existing = await getContentRecord(kind, id, fragmentId);
  if (!canEditEditorialContent(actor, kind, existing.authorId)) throw new EditorialInputError("Редактировать можно только собственные материалы.");
  assertOpenedVersion(formData, existing.version);

  if (kind === "explanation" || kind === "comment") {
    const responsible = actor.role === "admin" ? await resolveResponsibleExpert(actor, formData) : await requireActorExpert(actor);
    const requestedOrigin = assertEditorialDraftOrigin(String(formData.get("origin") ?? existing.origin ?? "human"));
    const origin = existing.origin === "ai_assisted" ? "ai_assisted" : requestedOrigin;
    const sourceLinks = readOptionalSourceLinks(formData, "sourceLinks");
    if (kind === "explanation") {
      assertEditorialVersionWritten(await prisma.plainExplanation.updateMany({
        where: { id, updatedAt: existing.updatedAt },
        data: {
          fragmentId,
          text: readRequiredText(formData, "text"),
          sourceLinks,
          origin,
          status: "draft",
          authorId: responsible.id,
          authorName: responsible.displayName,
          reviewedAt: null,
          reviewedContentSha256: null,
        },
      }));
    } else {
      assertEditorialVersionWritten(await prisma.expertComment.updateMany({
        where: { id, updatedAt: existing.updatedAt },
        data: {
          fragmentId,
          text: readRequiredText(formData, "text"),
          sourceLinks,
          origin,
          kind: assertExpertContributionKind(String(formData.get("contributionKind") ?? existing.contributionKind ?? "comment")),
          status: "draft",
          authorId: responsible.id,
          expertName: responsible.displayName,
          expertTitle: responsible.professionalTitle,
          reviewedAt: null,
          reviewedContentSha256: null,
        },
      }));
    }
    await recordEditorialAudit({ actor, action: "content.edit-reset-to-draft", entityType: kind, entityId: id, targetUserId: responsible.id, details: { fragmentId, beforeStatus: existing.status, origin } });
  } else if (kind === "issue") {
    assertEditorialVersionWritten(await prisma.issue.updateMany({
      where: { id, updatedAt: existing.updatedAt },
      data: {
        fragmentId,
        type: readIssueType(formData),
        title: readRequiredText(formData, "title", 300),
        description: readRequiredText(formData, "description"),
        severity: readIssueSeverity(formData),
        status: readIssueStatus(formData),
      },
    }));
  } else {
    assertEditorialVersionWritten(await prisma.proposedRevision.updateMany({
      where: { id, updatedAt: existing.updatedAt },
      data: {
        fragmentId,
        originalText: readRequiredText(formData, "originalText"),
        proposedText: readRequiredText(formData, "proposedText"),
        rationale: readRequiredText(formData, "rationale"),
        status: readRevisionStatus(formData),
      },
    }));
  }

  if (kind === "issue" || kind === "revision") {
    await recordEditorialAudit({ actor, action: "content.update", entityType: kind, entityId: id, details: { fragmentId, beforeStatus: existing.status, afterStatus: String(formData.get("status") ?? "") } });
  }
  await revalidateFragment(fragmentId);
});

export const submitContentForReview = editorialAction(async (formData) => {
  const actor = await requireEditorialActor();
  const { fragmentId, id, kind, record } = await readWorkflowRecord(formData);
  if (!canSubmitEditorialReview(actor, record.authorId, record.status)) throw new EditorialInputError("Передать на проверку может только ответственный эксперт, и только черновик или снятый материал.");
  assertOpenedVersion(formData, record.version);
  await setContributionWorkflowState(kind, id, record.updatedAt, { status: "in_review", reviewedAt: null, reviewedContentSha256: null });
  await recordEditorialAudit({ actor, action: "content.submit-review", entityType: kind, entityId: id, details: { fragmentId, origin: record.origin } });
  await revalidateFragment(fragmentId);
});

export const publishReviewedContent = editorialAction(async (formData) => {
  const actor = await requireEditorialActor();
  const { fragmentId, id, kind, record } = await readWorkflowRecord(formData);
  const checklist = readEditorialReviewChecklist(formData);
  if (!canPublishEditorialReview(actor, record.authorId, record.status, checklist)) throw new EditorialInputError("Опубликовать может только ответственный эксперт: материал должен быть на проверке, а все пункты чек-листа отмечены.");
  const contentHash = hashContributionRecord(kind, record);
  const reviewedAt = new Date();
  assertOpenedVersion(formData, record.version);
  await setContributionWorkflowState(kind, id, record.updatedAt, { fragmentId, status: "published", reviewedAt, reviewedContentSha256: contentHash });
  await recordEditorialAudit({ actor, action: "content.publish-reviewed", entityType: kind, entityId: id, details: { fragmentId, origin: record.origin, contentHash, checklist } });
  await revalidateFragment(fragmentId);
});

export const unpublishContent = editorialAction(async (formData) => {
  const actor = await requireEditorialActor();
  const { fragmentId, id, kind, record } = await readWorkflowRecord(formData);
  if (!canUnpublishEditorialContribution(actor, record.authorId, record.status)) throw new EditorialInputError("Снять опубликованный материал может только его автор или администратор.");
  // Taking a text down is urgent and loses nothing, so the version on the screen does not matter.
  await setContributionWorkflowState(kind, id, null, { status: "unpublished" });
  await recordEditorialAudit({ actor, action: "content.unpublish", entityType: kind, entityId: id, details: { fragmentId, contentHash: record.reviewedContentSha256 } });
  await revalidateFragment(fragmentId);
});

export const deleteContent = editorialAction(async (formData) => {
  const actor = await requireEditorialActor();
  if (!canDeleteEditorialContent(actor)) throw new EditorialInputError("Удалять материалы может только администратор.");
  requireDeleteConfirmation(formData);
  const fragmentId = readRecordId(formData, "fragmentId");
  const id = readRecordId(formData, "id");
  const kind = readContentKind(formData);
  ensureDatabase();
  const existing = await getContentRecord(kind, id, fragmentId);
  if (kind === "explanation") await prisma.plainExplanation.delete({ where: { id } });
  else if (kind === "comment") await prisma.expertComment.delete({ where: { id } });
  else if (kind === "issue") await prisma.issue.delete({ where: { id } });
  else await prisma.proposedRevision.delete({ where: { id } });
  await recordEditorialAudit({ actor, action: "content.delete", entityType: kind, entityId: id, details: { fragmentId, status: existing.status } });
  await revalidateFragment(fragmentId);
});

async function readWorkflowRecord(formData: FormData) {
  const fragmentId = readRecordId(formData, "fragmentId");
  const id = readRecordId(formData, "id");
  const kind = readContentKind(formData);
  if (kind !== "explanation" && kind !== "comment") throw new EditorialInputError("Материалы этого типа не проходят экспертную проверку.");
  const record = await getContentRecord(kind, id, fragmentId);
  return { fragmentId, id, kind, record } as const;
}

async function setContributionWorkflowState(
  kind: "explanation" | "comment",
  id: string,
  readAt: Date | null,
  data: { fragmentId?: string; status: "draft" | "in_review" | "published" | "unpublished"; reviewedAt?: Date | null; reviewedContentSha256?: string | null },
) {
  const where = readAt ? { id, updatedAt: readAt } : { id };
  assertEditorialVersionWritten(
    kind === "explanation"
      ? await prisma.plainExplanation.updateMany({ where, data })
      : await prisma.expertComment.updateMany({ where, data }),
  );
}

function hashContributionRecord(kind: "explanation" | "comment", record: Awaited<ReturnType<typeof getContentRecord>>) {
  return hashEditorialContent(kind === "explanation"
    ? [kind, record.text, record.sourceLinks, record.origin]
    : [kind, record.contributionKind, record.text, record.sourceLinks, record.origin]);
}

async function resolveResponsibleExpert(actor: EditorialActor, formData: FormData) {
  if (actor.kind === "user" && actor.role === "expert") return requireActorExpert(actor);
  if (actor.role !== "admin") throw new EditorialInputError("Назначить другого эксперта может только администратор.");
  const authorId = readRecordId(formData, "authorId");
  const user = await prisma.editorialUser.findFirst({ where: { id: authorId, role: "expert", status: "active" }, select: { id: true, displayName: true, professionalTitle: true } });
  if (!user) throw new EditorialInputError("Выберите эксперта с действующей учётной записью.");
  return user;
}

function requireActorExpert(actor: EditorialActor) {
  if (actor.kind !== "user" || actor.role !== "expert") throw new EditorialInputError("Нужна именная учётная запись эксперта.");
  return { id: actor.id, displayName: actor.displayName, professionalTitle: actor.professionalTitle };
}

const NORM_OF_FRAGMENT = { select: { stableId: true, lawVersion: { select: { lawId: true } } } } as const;

/**
 * The form names the row whose text was on the page. The material may still point to another
 * edition's row of the same norm, so the norms are compared. Saving or publishing then moves the
 * material to the named row: that is the wording its author had in view.
 */
async function isSameNorm(
  norm: { stableId: string; lawVersion: { lawId: string } },
  fragmentId: string,
) {
  const shown = await prisma.lawFragment.findUnique({ where: { id: fragmentId }, ...NORM_OF_FRAGMENT });
  return shown?.stableId === norm.stableId && shown.lawVersion.lawId === norm.lawVersion.lawId;
}

async function getContentRecord(kind: string, id: string, fragmentId: string) {
  if (kind === "explanation") {
    const item = await prisma.plainExplanation.findUnique({ where: { id }, select: { authorId: true, fragment: NORM_OF_FRAGMENT, status: true, origin: true, sourceLinks: true, text: true, reviewedContentSha256: true, updatedAt: true } });
    if (!item || !(await isSameNorm(item.fragment, fragmentId))) throw new EditorialInputError("Пояснение не найдено: возможно, его уже удалили. Обновите страницу.");
    return { ...item, version: formatEditorialVersion(item), contributionKind: null };
  }
  if (kind === "comment") {
    const item = await prisma.expertComment.findUnique({ where: { id }, select: { authorId: true, fragment: NORM_OF_FRAGMENT, status: true, origin: true, sourceLinks: true, text: true, kind: true, reviewedContentSha256: true, updatedAt: true } });
    if (!item || !(await isSameNorm(item.fragment, fragmentId))) throw new EditorialInputError("Комментарий не найден: возможно, его уже удалили. Обновите страницу.");
    return { ...item, version: formatEditorialVersion(item), contributionKind: item.kind };
  }
  if (kind === "issue") {
    const item = await prisma.issue.findUnique({ where: { id }, include: { fragment: NORM_OF_FRAGMENT } });
    if (!item || !(await isSameNorm(item.fragment, fragmentId))) throw new EditorialInputError("Запись не найдена: возможно, её уже удалили. Обновите страницу.");
    return { status: item.status, updatedAt: item.updatedAt, version: formatEditorialVersion(item, { withStatus: true }), authorId: null, origin: null, sourceLinks: null, text: null, reviewedContentSha256: null, contributionKind: null };
  }
  if (kind === "revision") {
    const item = await prisma.proposedRevision.findUnique({ where: { id }, include: { fragment: NORM_OF_FRAGMENT } });
    if (!item || !(await isSameNorm(item.fragment, fragmentId))) throw new EditorialInputError("Предложенная редакция не найдена: возможно, её уже удалили. Обновите страницу.");
    return { status: item.status, updatedAt: item.updatedAt, version: formatEditorialVersion(item, { withStatus: true }), authorId: null, origin: null, sourceLinks: null, text: null, reviewedContentSha256: null, contributionKind: null };
  }
  throw new Error("Unsupported content kind");
}

function ensureDatabase() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for admin writes");
}

async function revalidateFragment(fragmentId: string) {
  await invalidatePublicReaderCache();
  revalidatePath("/");
  revalidatePath("/admin");
  revalidatePath("/admin/review");
  revalidatePath(`/admin/fragments/${fragmentId}`);
}

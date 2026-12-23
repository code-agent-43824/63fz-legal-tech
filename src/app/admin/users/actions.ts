"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { readNewPassword, readOptionalShortText, readRecordId, readRequiredText } from "@/lib/admin-validation";
import { recordEditorialAudit } from "@/lib/editorial-audit";
import { EditorialInputError } from "@/lib/editorial-input-error";
import { hashEditorialPassword } from "@/lib/editorial-password";
import { assertEditorialUsername, type EditorialActor } from "@/lib/editorial-policy";
import { prisma } from "@/lib/prisma";
import { invalidatePublicReaderCache } from "@/lib/reader-cache";
import { editorialAction, requireEditorialActor } from "../editorial-action";

export const createExpert = editorialAction(async (formData) => {
  const actor = await requireAdministrator();
  const username = assertEditorialUsername(readRequiredText(formData, "username", 50));
  const displayName = readRequiredText(formData, "displayName", 300);
  const professionalTitle = readOptionalShortText(formData, "professionalTitle");
  const passwordHash = await hashEditorialPassword(readNewPassword(formData, "password"));

  const user = await prisma.editorialUser
    .create({ data: { username, displayName, professionalTitle, passwordHash, role: "expert" } })
    .catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new EditorialInputError(`Логин «${username}» уже занят.`);
      }
      throw error;
    });
  await recordEditorialAudit({
    actor,
    action: "user.create",
    entityType: "editorial-user",
    entityId: user.id,
    targetUserId: user.id,
    details: { role: user.role },
  });
  revalidatePath("/admin/users");
});

export const updateExpert = editorialAction(async (formData) => {
  const actor = await requireAdministrator();
  const id = readRecordId(formData, "id");
  const displayName = readRequiredText(formData, "displayName", 300);
  const professionalTitle = readOptionalShortText(formData, "professionalTitle");
  const status = String(formData.get("status") ?? "");
  if (status !== "active" && status !== "disabled") {
    throw new EditorialInputError("Неизвестный статус учётной записи.");
  }

  const user = await prisma.$transaction(async (tx) => {
    const updated = await tx.editorialUser.update({
      where: { id, role: "expert" },
      data: { displayName, professionalTitle, status },
    });
    await tx.plainExplanation.updateMany({ where: { authorId: id }, data: { authorName: displayName } });
    await tx.expertComment.updateMany({ where: { authorId: id }, data: { expertName: displayName, expertTitle: professionalTitle } });
    return updated;
  });
  await recordEditorialAudit({
    actor,
    action: "user.update",
    entityType: "editorial-user",
    entityId: user.id,
    targetUserId: user.id,
    details: { status },
  });
  await invalidatePublicReaderCache();
  revalidatePath("/");
  revalidatePath("/admin/users");
});

export const resetExpertPassword = editorialAction(async (formData) => {
  const actor = await requireAdministrator();
  const id = readRecordId(formData, "id");
  const passwordHash = await hashEditorialPassword(readNewPassword(formData, "password"));
  const user = await prisma.editorialUser.update({
    where: { id, role: "expert" },
    data: { passwordHash },
  });
  await recordEditorialAudit({
    actor,
    action: "user.password-reset",
    entityType: "editorial-user",
    entityId: user.id,
    targetUserId: user.id,
  });
  revalidatePath("/admin/users");
});

async function requireAdministrator(): Promise<EditorialActor> {
  const actor = await requireEditorialActor();
  if (actor.role !== "admin") {
    throw new EditorialInputError("Управлять учётными записями может только администратор.");
  }
  return actor;
}

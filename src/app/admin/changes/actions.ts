"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { readOptionalSourceLinks, readOptionalText, readRecordId, readStableId, requireDeleteConfirmation } from "@/lib/admin-validation";
import { recordEditorialAudit } from "@/lib/editorial-audit";
import { EditorialInputError } from "@/lib/editorial-input-error";
import type { EditorialActor } from "@/lib/editorial-policy";
import { assertEditorialDraftOrigin, canPublishEditorialReview, canSubmitEditorialReview, canUnpublishEditorialContribution, hasChangeExplanationText, hashEditorialContent, readEditorialReviewChecklist } from "@/lib/editorial-workflow";
import { assertEditorialVersionWritten, assertOpenedVersion, formatEditorialVersion, staleVersionError } from "@/lib/editorial-version";
import { prisma } from "@/lib/prisma";
import { invalidatePublicReaderCache } from "@/lib/reader-cache";
import { editorialAction, requireEditorialActor } from "../editorial-action";

export const saveChangeExplanation = editorialAction(async (formData) => {
  const actor = await requireEditorialActor(); ensureDatabase();
  const stableId = readStableId(formData,"stableId"), fromVersionId=readRecordId(formData,"fromVersionId"), toVersionId=readRecordId(formData,"toVersionId");
  const existing=await prisma.fragmentChangeExplanation.findUnique({where:{stableId_fromVersionId_toVersionId:{stableId,fromVersionId,toVersionId}}});
  const reviewer=await resolveReviewer(actor,formData,existing?.reviewerId??null);
  if(actor.role==="expert" && existing?.reviewerId!==actor.id) throw new EditorialInputError("Редактировать можно только назначенные вам пояснения.");
  const requested=assertEditorialDraftOrigin(String(formData.get("origin")??existing?.origin??"human"));
  const origin=existing?.origin==="ai_assisted"?"ai_assisted":requested;
  const data={reason:readOptionalText(formData,"reason"),purpose:readOptionalText(formData,"purpose"),practicalMeaning:readOptionalText(formData,"practicalMeaning"),sourceLinks:readOptionalSourceLinks(formData,"sourceLinks"),origin,reviewerId:reviewer.id,status:"draft" as const,reviewedAt:null,reviewedContentSha256:null};
  let explanationId=existing?.id;
  if(existing){
    assertOpenedVersion(formData,formatEditorialVersion(existing));
    assertEditorialVersionWritten(await prisma.fragmentChangeExplanation.updateMany({where:{id:existing.id,updatedAt:existing.updatedAt},data}));
  }else{
    // Another person may have started the same explanation meanwhile: the unique key refuses the second.
    const created=await prisma.fragmentChangeExplanation.create({data:{stableId,fromVersionId,toVersionId,...data}}).catch((error:unknown)=>{
      if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==="P2002")throw staleVersionError();
      throw error;
    });
    explanationId=created.id;
  }
  await recordEditorialAudit({actor,action:"change-explanation.edit-reset-to-draft",entityType:"change-explanation",entityId:explanationId,targetUserId:reviewer.id,details:{stableId,fromVersionId,toVersionId,beforeStatus:existing?.status??null,origin}}); await revalidateChanges();
});

export const submitChangeForReview = editorialAction(async (formData) => {const actor=await requireEditorialActor();const item=await readItem(formData);if(!canSubmitEditorialReview(actor,item.reviewerId,item.status))throw new EditorialInputError("Передать на проверку может только ответственный эксперт, и только черновик или снятый материал.");assertHasText(item);assertOpenedVersion(formData,formatEditorialVersion(item));assertEditorialVersionWritten(await prisma.fragmentChangeExplanation.updateMany({where:{id:item.id,updatedAt:item.updatedAt},data:{status:"in_review",reviewedAt:null,reviewedContentSha256:null}}));await auditTransition(actor,item,"change-explanation.submit-review");await revalidateChanges();});
export const publishReviewedChange = editorialAction(async (formData) => {const actor=await requireEditorialActor();const item=await readItem(formData);const checklist=readEditorialReviewChecklist(formData);if(!canPublishEditorialReview(actor,item.reviewerId,item.status,checklist))throw new EditorialInputError("Опубликовать может только ответственный эксперт: пояснение должно быть на проверке, а все пункты чек-листа отмечены.");assertHasText(item);assertOpenedVersion(formData,formatEditorialVersion(item));const contentHash=hashEditorialContent([item.stableId,item.fromVersionId,item.toVersionId,item.reason,item.purpose,item.practicalMeaning,item.sourceLinks,item.origin]);assertEditorialVersionWritten(await prisma.fragmentChangeExplanation.updateMany({where:{id:item.id,updatedAt:item.updatedAt},data:{status:"published",reviewedAt:new Date(),reviewedContentSha256:contentHash}}));await recordEditorialAudit({actor,action:"change-explanation.publish-reviewed",entityType:"change-explanation",entityId:item.id,details:{contentHash,checklist,origin:item.origin}});await revalidateChanges();});
export const unpublishChange = editorialAction(async (formData) => {const actor=await requireEditorialActor();const item=await readItem(formData);if(!canUnpublishEditorialContribution(actor,item.reviewerId,item.status))throw new EditorialInputError("Снять пояснение может только ответственный эксперт или администратор.");assertEditorialVersionWritten(await prisma.fragmentChangeExplanation.updateMany({where:{id:item.id},data:{status:"unpublished"}}));await auditTransition(actor,item,"change-explanation.unpublish");await revalidateChanges();});
export const deleteChangeExplanation = editorialAction(async (formData) => {const actor=await requireEditorialActor();if(actor.role!=="admin")throw new EditorialInputError("Удалять пояснения может только администратор.");requireDeleteConfirmation(formData);const id=readRecordId(formData,"id");await prisma.fragmentChangeExplanation.delete({where:{id}});await recordEditorialAudit({actor,action:"change-explanation.delete",entityType:"change-explanation",entityId:id});await revalidateChanges();});

async function readItem(formData:FormData){const id=readRecordId(formData,"id");const item=await prisma.fragmentChangeExplanation.findUnique({where:{id}});if(!item)throw new EditorialInputError("Пояснение не найдено: возможно, его уже удалили. Обновите страницу.");return item;}
function assertHasText(item:Parameters<typeof hasChangeExplanationText>[0]){if(!hasChangeExplanationText(item))throw new EditorialInputError("Пояснение пустое: заполните хотя бы одно из полей «Причина изменения», «Цель изменения», «Практический смысл» и сохраните.");}
async function auditTransition(actor:EditorialActor,item:Awaited<ReturnType<typeof readItem>>,action:string){await recordEditorialAudit({actor,action,entityType:"change-explanation",entityId:item.id,details:{stableId:item.stableId,origin:item.origin}});}
async function resolveReviewer(actor:EditorialActor,formData:FormData,current:string|null){if(actor.kind==="user"&&actor.role==="expert")return{id:actor.id};if(actor.role!=="admin")throw new EditorialInputError("Назначить эксперта может только администратор.");const id=String(formData.get("reviewerId")??current??"").trim();if(!id)throw new EditorialInputError("Выберите эксперта с действующей учётной записью.");const user=await prisma.editorialUser.findFirst({where:{id,role:"expert",status:"active"},select:{id:true}});if(!user)throw new EditorialInputError("Выберите эксперта с действующей учётной записью.");return user;}
function ensureDatabase(){if(!process.env.DATABASE_URL)throw new Error("DATABASE_URL is required");}
async function revalidateChanges(){await invalidatePublicReaderCache();revalidatePath("/");revalidatePath("/admin");revalidatePath("/admin/changes");revalidatePath("/admin/review");}

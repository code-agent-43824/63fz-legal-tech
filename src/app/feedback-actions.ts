"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { readRecordId, readStableId } from "@/lib/admin-validation";
import {
  createBoundedFeedbackRateLimiter,
  isFeedbackKind,
  validateChangeFeedbackTransition,
} from "@/lib/change-feedback";
import { EditorialInputError } from "@/lib/editorial-input-error";
import { lawVersionOrderByAscending } from "@/lib/law-version-order";
import { PUBLIC_LAW_SLUG, PUBLIC_VERSION_STATUSES } from "@/lib/law-scope";
import { prisma } from "@/lib/prisma";

const FEEDBACK_WINDOW_MS = 10 * 60 * 1000;
const FEEDBACK_LIMIT = 20;
const feedbackRateLimiter = createBoundedFeedbackRateLimiter({
  limit: FEEDBACK_LIMIT,
  maxBuckets: 1000,
  windowMs: FEEDBACK_WINDOW_MS,
});

export type ChangeFeedbackResult = "saved" | "limited" | "failed";

export async function submitChangeFeedback(formData: FormData): Promise<ChangeFeedbackResult> {
  if (!process.env.DATABASE_URL) {
    return "failed";
  }

  try {
    const stableId = readStableId(formData, "stableId");
    const fromVersionId = readRecordId(formData, "fromVersionId");
    const toVersionId = readRecordId(formData, "toVersionId");
    const kind = String(formData.get("kind") ?? "");
    if (!isFeedbackKind(kind)) {
      return "failed";
    }

    const clientHash = await getClientHash();
    if (!feedbackRateLimiter.enforce(clientHash)) {
      return "limited";
    }

    const isValidTransition = await validateFeedbackTransition({
      fromVersionId,
      kind,
      stableId,
      toVersionId,
    });
    if (!isValidTransition) {
      return "failed";
    }

    const feedback = { stableId, fromVersionId, toVersionId, kind, clientHash };
    await prisma.changeFeedback.upsert({
      where: { stableId_fromVersionId_toVersionId_kind_clientHash: feedback },
      create: feedback,
      update: {},
    });
    return "saved";
  } catch (error) {
    // Malformed ids are refused by the validators; anything else is worth a look in the log.
    if (!(error instanceof EditorialInputError)) {
      console.error("Change feedback could not be saved", error);
    }
    return "failed";
  }
}

async function getClientHash() {
  const requestHeaders = await headers();
  const forwardedFor = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const realIp = requestHeaders.get("x-real-ip") ?? "";
  const userAgent = requestHeaders.get("user-agent") ?? "";
  const salt = process.env.AUTH_SECRET ?? "development-feedback-salt";
  return createHash("sha256")
    .update(`${salt}\n${forwardedFor || realIp}\n${userAgent}`)
    .digest("hex");
}

async function validateFeedbackTransition({
  fromVersionId,
  kind,
  stableId,
  toVersionId,
}: {
  fromVersionId: string;
  kind: string;
  stableId: string;
  toVersionId: string;
}) {
  const [versions, fragments] = await Promise.all([
    prisma.lawVersion.findMany({
      where: {
        OR: [{ id: fromVersionId }, { id: toVersionId }],
      },
      select: {
        createdAt: true,
        effectiveDate: true,
        id: true,
        lawId: true,
        law: { select: { slug: true } },
        status: true,
      },
    }),
    prisma.lawFragment.findMany({
      where: {
        stableId,
        lawVersionId: { in: [fromVersionId, toVersionId] },
      },
      select: {
        lawVersionId: true,
        stableId: true,
        text: true,
      },
    }),
  ]);
  const fromVersion = versions.find((version) => version.id === fromVersionId) ?? null;
  const toVersion = versions.find((version) => version.id === toVersionId) ?? null;
  const publicVersions =
    fromVersion && toVersion && fromVersion.lawId === toVersion.lawId
      ? await prisma.lawVersion.findMany({
          where: {
            law: { slug: PUBLIC_LAW_SLUG },
            lawId: fromVersion.lawId,
            status: { in: [...PUBLIC_VERSION_STATUSES] },
          },
          orderBy: lawVersionOrderByAscending,
          select: {
            createdAt: true,
            effectiveDate: true,
            id: true,
            lawId: true,
            law: { select: { slug: true } },
            status: true,
          },
        })
      : [];

  const result = validateChangeFeedbackTransition({
    fragments,
    fromVersion: fromVersion ? mapFeedbackVersion(fromVersion) : null,
    kind,
    publicVersions: publicVersions.map(mapFeedbackVersion),
    stableId,
    toVersion: toVersion ? mapFeedbackVersion(toVersion) : null,
  });

  return result.ok;
}

function mapFeedbackVersion(version: {
  createdAt: Date;
  effectiveDate: Date | null;
  id: string;
  law: { slug: string };
  lawId: string;
  status: string;
}) {
  return {
    createdAt: version.createdAt,
    effectiveDate: version.effectiveDate,
    id: version.id,
    lawId: version.lawId,
    lawSlug: version.law.slug,
    status: version.status,
  };
}

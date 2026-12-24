// An editorial material belongs to a norm (`stableId`), not to one edition's row of it. The row it
// points to says which wording its author had in view. Reading materials only through the row of the
// selected edition hid every one of them as soon as the next edition became current, with the text
// of the norm unchanged (independent audit, 2026-12-24).

import { normalizeForComparison } from "@/lib/change-history";
import { lowerFirst } from "@/lib/fragment-layout";
import { PUBLIC_VERSION_STATUSES } from "@/lib/law-scope";
import {
  compareLawVersionsChronologically,
  type ChronologicalLawVersion,
} from "@/lib/law-version-order";
import { PUBLIC_READER_STATUSES } from "@/lib/publication-policy";
import { prisma } from "@/lib/prisma";
import { formatVersionLabel } from "@/lib/version-label";

type NormVersion = ChronologicalLawVersion & { title: string };

/** The wording a material was written for. */
export type MaterialSource = {
  stableId: string;
  text: string;
  lawVersion: NormVersion;
};

export type PublicMaterial<T> = T & {
  /** The edition it was written for, when the norm has been reworded since; null otherwise. */
  writtenForLabel: string | null;
};

const sourceSelect = {
  select: {
    stableId: true,
    text: true,
    lawVersion: { select: { createdAt: true, effectiveDate: true, id: true, title: true } },
  },
} as const;

/** Everything readers may see, over all public editions, in the order it is shown. */
export async function loadPublicMaterials(lawId: string) {
  const fragment = { lawVersion: { lawId, status: { in: [...PUBLIC_VERSION_STATUSES] } } };
  const include = { fragment: sourceSelect };
  const [plainExplanations, expertComments, issues, proposedRevisions] = await Promise.all([
    prisma.plainExplanation.findMany({
      where: { status: PUBLIC_READER_STATUSES.plainExplanation, fragment },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      include,
    }),
    prisma.expertComment.findMany({
      where: { status: PUBLIC_READER_STATUSES.expertComment, fragment },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      include,
    }),
    prisma.issue.findMany({
      where: { status: PUBLIC_READER_STATUSES.issue, fragment },
      orderBy: [{ severity: "desc" }, { updatedAt: "desc" }, { id: "asc" }],
      include,
    }),
    prisma.proposedRevision.findMany({
      where: { status: PUBLIC_READER_STATUSES.proposedRevision, fragment },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      include,
    }),
  ]);
  return { plainExplanations, expertComments, issues, proposedRevisions };
}

export type PublicMaterials = Awaited<ReturnType<typeof loadPublicMaterials>>;

/** The materials of one norm as they apply to its wording in the shown edition. */
export function selectNormMaterials(
  materials: PublicMaterials,
  shown: { stableId: string; text: string },
  version: ChronologicalLawVersion,
  { isCurrent, now }: { isCurrent: boolean; now: Date },
) {
  const pick = <T extends { fragment: MaterialSource }>(items: T[]) =>
    items.flatMap((item): Array<PublicMaterial<T>> => {
      if (item.fragment.stableId !== shown.stableId) return [];
      const fit = getMaterialFit(item.fragment, shown.text, version, isCurrent);
      if (fit === "other-wording") return [];
      const { effectiveDate, title } = item.fragment.lawVersion;
      return [{
        ...item,
        writtenForLabel:
          fit === "reworded-since"
            ? formatVersionLabel(title, effectiveDate ? new Date(effectiveDate) : null, now)
            : null,
      }];
    });

  return {
    plainExplanations: pick(materials.plainExplanations),
    expertComments: pick(materials.expertComments),
    issues: pick(materials.issues),
    proposedRevisions: pick(materials.proposedRevisions),
  };
}

export type NormMaterials = ReturnType<typeof selectNormMaterials>;

/**
 * - `same`: written for exactly this wording.
 * - `reworded-since`: the current edition reworded the norm after the material was written. It is
 *   shown with a mark until its author revises it.
 * - `other-wording`: a past or future edition with another wording. The material is not about it.
 */
export function getMaterialFit(
  source: Pick<MaterialSource, "text" | "lawVersion">,
  shownText: string,
  version: ChronologicalLawVersion,
  isCurrent: boolean,
): "same" | "reworded-since" | "other-wording" {
  if (normalizeForComparison(source.text) === normalizeForComparison(shownText)) {
    return "same";
  }
  return isCurrent && compareLawVersionsChronologically(source.lawVersion, version) < 0
    ? "reworded-since"
    : "other-wording";
}

/** The one sentence readers and the export see next to such a material. */
export function formatRewordedNote(writtenForLabel: string) {
  return `Написано для редакции: ${lowerFirst(writtenForLabel)}. С тех пор текст нормы изменился.`;
}

/** What an author has to do about a material after the current edition changed. */
export function getRevisionNeed(
  source: { text: string },
  currentFragment: { text: string } | null,
): "reworded" | "removed" | null {
  if (!currentFragment) return "removed";
  return normalizeForComparison(source.text) === normalizeForComparison(currentFragment.text)
    ? null
    : "reworded";
}

export const REVISION_NEED_LABELS = {
  reworded: "Требует пересмотра: текст нормы изменился",
  removed: "Требует пересмотра: нормы нет в текущей редакции",
} as const;

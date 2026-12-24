import { redirect } from "next/navigation";
import { getCurrentEditorialActor } from "@/lib/auth";
import { withBasePath } from "@/lib/base-path";
import { getRevisionNeed, REVISION_NEED_LABELS } from "@/lib/norm-materials";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const materialOrder = { updatedAt: "desc" } as const;
const materialInclude = {
  fragment: {
    select: {
      id: true,
      stableId: true,
      text: true,
      title: true,
      lawVersion: { select: { law: { select: { currentVersionId: true } } } },
    },
  },
} as const;

type SourceFragment = {
  id: string;
  stableId: string;
  text: string;
  title: string | null;
  lawVersion: { law: { currentVersionId: string | null } };
};

type QueueRow = {
  id: string;
  type: string;
  status: string;
  origin: string | null;
  title: string;
  href: string;
  need: keyof typeof REVISION_NEED_LABELS | null;
};

export default async function EditorialReviewPage() {
  const actor = await getCurrentEditorialActor();
  if (!actor) redirect("/admin/login");

  const isAdmin = actor.role === "admin";
  const ownerWhere = isAdmin ? {} : { authorId: actor.id };
  const reviewerWhere = isAdmin ? {} : { reviewerId: actor.id };
  const [plain, comments, changes, issues, revisions] = await Promise.all([
    prisma.plainExplanation.findMany({ where: ownerWhere, orderBy: materialOrder, include: materialInclude }),
    prisma.expertComment.findMany({ where: ownerWhere, orderBy: materialOrder, include: materialInclude }),
    prisma.fragmentChangeExplanation.findMany({ where: reviewerWhere, orderBy: materialOrder }),
    // Only the admin works with these two kinds. They have no review, so they are listed just when
    // the norm under them has changed.
    isAdmin ? prisma.issue.findMany({ orderBy: materialOrder, include: materialInclude }) : [],
    isAdmin ? prisma.proposedRevision.findMany({ orderBy: materialOrder, include: materialInclude }) : [],
  ]);

  const currentFragments = await loadCurrentFragments(
    [...plain, ...comments, ...issues, ...revisions].map((item) => item.fragment),
  );
  const placeOf = (source: SourceFragment) => {
    const current =
      currentFragments.get(fragmentKey(source.lawVersion.law.currentVersionId, source.stableId)) ?? null;
    return {
      title: source.title ?? source.stableId,
      href: `/admin/fragments/${current?.id ?? source.id}`,
      need: getRevisionNeed(source, current),
    };
  };

  const rows: QueueRow[] = [
    ...plain.map((item) => ({ id: item.id, type: "Объяснение", status: item.status, origin: item.origin, ...placeOf(item.fragment) })),
    ...comments.map((item) => ({
      id: item.id,
      type: item.kind === "recommendation" ? "Рекомендация" : "Комментарий",
      status: item.status,
      origin: item.origin,
      ...placeOf(item.fragment),
    })),
    ...changes.map((item) => ({
      id: item.id,
      type: "Объяснение изменения",
      status: item.status,
      origin: item.origin,
      title: item.stableId,
      href: `/admin/changes?fromVersionId=${encodeURIComponent(item.fromVersionId)}&toVersionId=${encodeURIComponent(item.toVersionId)}&q=${encodeURIComponent(item.stableId)}`,
      need: null,
    })),
    ...issues.map((item) => ({ id: item.id, type: "Спорное место", status: item.status, origin: null, ...placeOf(item.fragment) })).filter((row) => row.need),
    ...revisions.map((item) => ({ id: item.id, type: "Предложенная редакция", status: item.status, origin: null, ...placeOf(item.fragment) })).filter((row) => row.need),
  ];
  // What the new edition made outdated comes first; the sort keeps the order within each group.
  rows.sort((left, right) => Number(Boolean(right.need)) - Number(Boolean(left.need)));
  const needCount = rows.filter((row) => row.need).length;

  return (
    <main className="min-h-screen bg-stone-50 px-3 py-6 text-slate-950 sm:px-5">
      <div className="mx-auto max-w-6xl">
        <a className="text-sm text-slate-600 hover:underline" href={withBasePath("/admin")}>
          ← Админка
        </a>
        <h1 className="mt-4 text-3xl font-semibold">Редакционная очередь</h1>
        <p className="mt-2 text-sm text-slate-600">
          {isAdmin ? "Все материалы" : "Только ваши материалы и назначенные изменения"}
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {needCount > 0 ? (
            <span className="rounded-full border border-amber-400 bg-amber-50 px-3 py-1 text-sm font-medium text-amber-950">
              Требуют пересмотра: {needCount}
            </span>
          ) : null}
          {["draft", "in_review", "published", "unpublished"].map((status) => (
            <span className="rounded-full border bg-white px-3 py-1 text-sm" key={status}>
              {label(status)}: {rows.filter((row) => row.status === status && row.origin).length}
            </span>
          ))}
          <span className="rounded-full border border-violet-300 bg-violet-50 px-3 py-1 text-sm">
            ИИ: {rows.filter((row) => row.origin === "ai_assisted").length}
          </span>
        </div>
        <section className="mt-6 overflow-hidden rounded-md border border-slate-200 bg-white">
          {rows.length === 0 ? (
            <p className="p-5 text-sm text-slate-600">Материалов в очереди пока нет.</p>
          ) : (
            rows.map((row) => (
              <a
                className="grid gap-2 border-b border-slate-100 px-4 py-4 text-sm last:border-0 hover:bg-slate-50 md:grid-cols-[160px_130px_120px_minmax(0,1fr)]"
                href={withBasePath(row.href)}
                key={`${row.type}-${row.id}`}
              >
                <strong>{row.type}</strong>
                <span>{label(row.status)}</span>
                <span>{row.origin === null ? "—" : row.origin === "ai_assisted" ? "ИИ-черновик" : "Авторский"}</span>
                <span className="wrap-anywhere">
                  {row.title}
                  {row.need ? (
                    <strong className="mt-1 block font-medium text-amber-800">{REVISION_NEED_LABELS[row.need]}</strong>
                  ) : null}
                </span>
              </a>
            ))
          )}
        </section>
      </div>
    </main>
  );
}

async function loadCurrentFragments(sources: SourceFragment[]) {
  const versionIds = new Set(sources.flatMap((source) => source.lawVersion.law.currentVersionId ?? []));
  const fragments = await prisma.lawFragment.findMany({
    where: {
      lawVersionId: { in: [...versionIds] },
      stableId: { in: [...new Set(sources.map((source) => source.stableId))] },
    },
    select: { id: true, lawVersionId: true, stableId: true, text: true },
  });
  return new Map(fragments.map((fragment) => [fragmentKey(fragment.lawVersionId, fragment.stableId), fragment]));
}

function fragmentKey(versionId: string | null, stableId: string) {
  return `${versionId}\u0000${stableId}`;
}

function label(value: string) {
  return (
    (
      {
        draft: "Черновики",
        in_review: "На проверке",
        published: "Опубликовано",
        unpublished: "Снято",
        hypothesis: "Предположение",
        confirmed: "Подтверждено",
        rejected: "Отклонено",
        fixed_in_proposal: "Исправлено в предложении",
        proposed: "Предложено",
        accepted: "Принято",
      } as Record<string, string>
    )[value] ?? value
  );
}

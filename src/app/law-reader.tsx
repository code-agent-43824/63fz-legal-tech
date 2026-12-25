"use client";

import {
  Fragment,
  useActionState,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import type { FormEvent, ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  findArticle,
  findNeighbourArticles,
  fragmentPlace,
  groupByArticle,
  historyLabel,
  historySummary,
  lowerFirst,
  splitArticleTitle,
  splitFragmentNumber,
  type FragmentGroup,
  type FragmentLine,
} from "@/lib/fragment-layout";
import { findGapAfterVersion, findTransitionGap } from "@/lib/history-gaps";
import type { ReaderCommentBlock, ReaderFragment, ReaderTocItem, ReaderVersion } from "@/lib/law-data";
import { formatLawReferenceLabel, type LawReference } from "@/lib/law-references";
import type { ReaderSearchResult } from "@/lib/reader-search";
import {
  buildChangeFilterQuery,
  buildChangeHref,
  buildFragmentPermalink,
  buildReaderHref,
  buildSearchResultHref,
  EMPTY_CHANGE_FILTERS,
  resolveAnchorPageTarget,
  type ChangeFilters,
  type MissingNode,
  type ReaderPagination,
  type ReaderView,
  type ReaderViewMode,
} from "@/lib/reader-view";
import { submitChangeFeedback, type ChangeFeedbackResult } from "@/app/feedback-actions";

type ViewMode = ReaderViewMode;
type TocNode = ReaderTocItem & { children: TocNode[] };

export function LawReader({ view }: { view: ReaderView }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // The server already resolved what this URL displays; the client renders it rather than
  // recomputing it from the query string.
  const { mode, selectedChangeId, selectedStableId } = view;
  // The filter controls show what the reader entered at once, not what the last server answer was for:
  // bound to `view.filters` alone, the field was reset between keystrokes and "17" became "7"
  // (found 2026-12-23).
  const [changeFilters, showChangeFilters] = useOptimistic(view.filters);
  const searchQuery = searchParams.get("q") ?? "";
  const tree = useMemo(() => buildTree(view.toc), [view.toc]);
  const tocByStableId = useMemo(
    () => new Map(view.toc.map((item) => [item.stableId, item])),
    [view.toc],
  );
  // The title block stands for the root of the tree, so the contents start with the articles.
  const contents =
    tree.length === 1 && tree[0].type === "law" && tree[0].children.length > 0
      ? tree[0].children
      : tree;
  const focusedArticle = findArticle(selectedStableId, tocByStableId);
  const [expandedStableIds, setExpandedStableIds] = useState<Set<string>>(
    () => new Set(getDefaultExpandedStableIds(tree, selectedStableId)),
  );
  const [activeStableId, setActiveStableId] = useState<string | null>(selectedStableId);
  const [isTocOpen, setTocOpen] = useState(false);
  // Every view change is a server round trip (0.4-0.9 s measured on production, 2026-12-12). Running
  // the navigation in a transition keeps the old view on screen and tells the reader it is loading.
  const [isNavigating, startTransition] = useTransition();
  const visibleExpandedStableIds = useMemo(() => {
    const next = new Set(expandedStableIds);
    for (const stableId of getAncestorStableIds(view.toc, selectedStableId)) {
      next.add(stableId);
    }
    return next;
  }, [expandedStableIds, view.toc, selectedStableId]);
  const tocActiveStableId = mode === "focus" ? selectedStableId : activeStableId;
  const selectedVersion = useMemo(
    () => view.versions.find((version) => version.id === view.selectedVersionId) ?? null,
    [view.selectedVersionId, view.versions],
  );
  // The list runs from the newest edition down.
  const newerVersion = view.versions.find((version) => version.awaitsSwitch) ?? null;
  const currentVersion = useMemo(
    () => view.versions.find((version) => version.id === view.currentVersionId) ?? null,
    [view.currentVersionId, view.versions],
  );
  const hasChangeFilters = view.hasChangeFilters;
  const groups = useMemo(
    () => groupByArticle(view.fragments, tocByStableId),
    [tocByStableId, view.fragments],
  );

  // The search field and the contents stay on screen while the text is scrolled, so their answer may
  // arrive above the visible part. Bring it into view, but leave the first paint to the browser.
  const answerKey = `${mode === "focus" ? selectedStableId : ""}|${searchQuery}`;
  const shownAnswer = useRef(answerKey);
  useEffect(() => {
    if (shownAnswer.current === answerKey) {
      return;
    }
    const isNewSearch = !shownAnswer.current.endsWith(`|${searchQuery}`);
    shownAnswer.current = answerKey;
    if (isNewSearch ? searchQuery : mode === "focus") {
      document
        .getElementById(isNewSearch ? "search-results" : "law")
        ?.scrollIntoView({ block: "start" });
    }
  }, [answerKey, mode, searchQuery]);

  useEffect(() => {
    document.body.classList.toggle("overflow-hidden", isTocOpen);
    return () => document.body.classList.remove("overflow-hidden");
  }, [isTocOpen]);

  useEffect(() => {
    if (!isTocOpen) {
      return;
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setTocOpen(false);
      }
    }

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isTocOpen]);

  useEffect(() => {
    if (mode !== "feed") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top)[0];
        const stableId = visible?.target.getAttribute("data-stable-id");
        if (stableId) {
          setActiveStableId(stableId);
        }
      },
      { rootMargin: "-20% 0px -65% 0px", threshold: [0, 0.1, 0.35] },
    );

    for (const fragment of view.fragments) {
      const element = document.getElementById(fragment.id);
      if (element) {
        observer.observe(element);
      }
    }

    return () => observer.disconnect();
  }, [mode, selectedStableId, view.fragments]);

  // A link that carries only `#anchor` (every link shared before the feed was paged) lands on the
  // first page, where most fragments are not. Ask the server for the page that holds the anchor.
  useEffect(() => {
    const target = resolveAnchorPageTarget(window.location.hash, view.toc, searchParams.get("page"));
    if (!target) {
      return;
    }

    const hash = `#${target.anchor}`;
    const element = document.getElementById(target.anchor);
    if (element) {
      // The browser has already scrolled to an anchor it could find, but not to a renamed one.
      if (window.location.hash !== hash) {
        window.history.replaceState(null, "", hash);
        element.scrollIntoView();
      }
      return;
    }
    if (mode !== "feed" || !view.pagination || view.pagination.showingAll) {
      return;
    }

    const params = new URLSearchParams(searchParams.toString());
    params.set("page", `of:${target.stableId}`);
    startTransition(() => router.replace(`${pathname}?${params.toString()}${hash}`));
  }, [mode, pathname, router, searchParams, view.pagination, view.toc]);

  function updateMode(nextMode: ViewMode) {
    const nextNode = mode === "feed" ? (activeStableId ?? selectedStableId) : selectedStableId;
    replaceUrl(nextMode, nextMode === "focus" ? nextNode : null);
  }

  function selectNode(item: ReaderTocItem) {
    setTocOpen(false);
    setExpandedStableIds((current) => {
      const next = new Set(current);
      next.add(item.stableId);
      for (const stableId of getAncestorStableIds(view.toc, item.stableId)) {
        next.add(stableId);
      }
      return next;
    });

    if (mode === "focus") {
      replaceUrl("focus", item.stableId);
      return;
    }

    const element = document.getElementById(item.id);
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "start" });
      window.history.replaceState(null, "", `#${item.id}`);
      return;
    }

    // The target sits on another feed page. Ask the server for the page that holds it; it resolves
    // `page=of:<stableId>` to the right page number, so the client never has to know the paging.
    // Note: router navigation takes the bare pathname — Next adds the base path itself here, while
    // a plain <a href> needs it added explicitly. Mixing the two doubles it.
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", `of:${item.stableId}`);
    startTransition(() => router.push(`${pathname}?${params.toString()}#${item.id}`));
  }

  function replaceUrl(nextMode: ViewMode, nextNode: string | null) {
    const params = new URLSearchParams(searchParams.toString());

    if (nextMode === "focus") {
      params.set("mode", "focus");
      if (nextNode) {
        params.set("node", nextNode);
      }
    } else {
      params.delete("mode");
      params.delete("node");
    }

    const query = params.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams(searchParams.toString());
    const formData = new FormData(event.currentTarget);
    const nextQuery = String(formData.get("q") ?? "").trim();

    if (nextQuery) {
      params.set("q", nextQuery);
    } else {
      params.delete("q");
    }

    const query = params.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  }

  function openSearch() {
    setTocOpen(false);
    window.scrollTo({ top: 0 });
    document.getElementById("law-search")?.focus({ preventScroll: true });
  }

  function clearSearch() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("q");
    const query = params.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  }

  function updateChangeFilter(name: keyof ChangeFilters, value: string) {
    applyChangeFilters({ ...changeFilters, [name]: value });
  }

  function clearChangeFilters() {
    applyChangeFilters(EMPTY_CHANGE_FILTERS);
  }

  function applyChangeFilters(filters: ChangeFilters) {
    const query = buildChangeFilterQuery(new URLSearchParams(searchParams.toString()), filters);
    startTransition(() => {
      showChangeFilters(filters);
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    });
  }

  function getPermalink(node: { id: string; stableId: string }) {
    const versionId =
      view.selectedVersionId && view.selectedVersionId !== view.currentVersionId
        ? view.selectedVersionId
        : null;
    return buildFragmentPermalink(pathname, { anchor: node.id, stableId: node.stableId }, versionId);
  }

  function getArticleHref(article: ReaderTocItem) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("mode", "focus");
    params.set("node", article.stableId);
    return buildReaderHref(pathname, params, "law");
  }

  function getChangeHref(fragment: ReaderFragment, entry: ReaderFragment["changeHistory"][number]) {
    return buildChangeHref(pathname, searchParams, fragment.stableId, entry.changeId);
  }

  function getPageHref(page: number | "all") {
    const params = new URLSearchParams(searchParams.toString());
    if (page === 1) {
      params.delete("page");
    } else {
      params.set("page", String(page));
    }
    return buildReaderHref(pathname, params, "law");
  }

  function getSearchResultHref(result: ReaderSearchResult) {
    return buildSearchResultHref(pathname, searchParams, result.stableId, result.fragmentId);
  }

  function updateVersion(versionId: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (versionId === view.currentVersionId) {
      params.delete("version");
    } else {
      params.set("version", versionId);
    }

    const query = params.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  }

  function toggleNode(stableId: string) {
    setExpandedStableIds((current) => {
      const next = new Set(current);
      if (next.has(stableId)) {
        next.delete(stableId);
      } else {
        next.add(stableId);
      }
      return next;
    });
  }

  function expandAll() {
    setExpandedStableIds(new Set(view.toc.map((item) => item.stableId)));
  }

  function collapseAll() {
    setExpandedStableIds(new Set(getDefaultExpandedStableIds(tree, selectedStableId)));
  }

  return (
    <>
      {/* Below `lg` the search row scrolls away and only the contents and the edition stay. */}
      <header className="sticky -top-14 z-40 border-b border-neutral-950 bg-white lg:top-0">
        {isNavigating ? (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-0.5 animate-pulse bg-neutral-950"
            data-testid="reader-navigation-progress"
          />
        ) : null}
        <span className="sr-only" role="status">
          {isNavigating ? "Загрузка…" : ""}
        </span>
        <div className="mx-auto flex w-full max-w-[1180px] flex-wrap items-center gap-3 px-5 py-3 lg:flex-nowrap">
          <span className="law-text mr-3 hidden shrink-0 text-lg font-bold lg:inline">63-ФЗ</span>
          <button
            aria-expanded={isTocOpen}
            aria-label="Открыть оглавление"
            className={`${CONTROL_CLASS} shrink-0 border-neutral-950 px-3.5 lg:hidden`}
            onClick={() => setTocOpen(true)}
            type="button"
          >
            Оглавление
          </button>
          <label className="sr-only" htmlFor="version-select">
            Редакция
          </label>
          <select
            className={`${CONTROL_CLASS} min-w-0 flex-1 px-2.5 lg:w-[440px] lg:flex-none`}
            disabled={view.versions.length <= 1}
            id="version-select"
            onChange={(event) => updateVersion(event.target.value)}
            value={view.selectedVersionId ?? ""}
          >
            {view.versions.length > 0 ? (
              view.versions.map((version) => (
                <option key={version.id} value={version.id}>
                  {version.label}
                  {version.isCurrent && !newerVersion ? " · текущая" : ""}
                </option>
              ))
            ) : (
              <option value="">Текущая редакция</option>
            )}
          </select>
          {view.isDemo ? (
            <span className="shrink-0 border border-neutral-950 px-2 py-0.5 text-xs font-bold">
              DEMO DATA
            </span>
          ) : null}
          <form
            className="order-first flex w-full min-w-0 lg:order-none lg:ml-auto lg:w-[380px]"
            onSubmit={submitSearch}
            role="search"
          >
            <label className="sr-only" htmlFor="law-search">
              Поиск по закону
            </label>
            <input
              className={`${CONTROL_CLASS} min-w-0 flex-1 border-r-0 px-2.5`}
              defaultValue={searchQuery}
              id="law-search"
              key={searchQuery}
              name="q"
              placeholder="Поиск по закону"
              type="search"
            />
            <button
              className={`${CONTROL_CLASS} shrink-0 border-neutral-950 px-3.5 hover:bg-neutral-100`}
              type="submit"
            >
              Найти
            </button>
          </form>
        </div>
      </header>

      <div className="law-text px-5 pb-6 pt-8 text-center lg:pb-9 lg:pt-11">
        <p className="tracking-[0.04em]">РОССИЙСКАЯ ФЕДЕРАЦИЯ</p>
        <p className="mt-1 tracking-[0.04em]">ФЕДЕРАЛЬНЫЙ ЗАКОН</p>
        <h1 className="mt-3.5 text-[30px] font-bold leading-[1.15] lg:text-[44px]">
          Об электронной подписи
        </h1>
        <p className="mt-3.5">6 апреля 2011 г. N 63-ФЗ</p>
      </div>
      <ReaderMetadata
        changeSummary={view.changeSummary}
        currentVersion={currentVersion}
        isRequestedVersionMissing={view.isRequestedVersionMissing}
        newerVersion={newerVersion}
        selectedVersion={selectedVersion}
      />

      {isTocOpen ? (
        <button
          aria-label="Закрыть оглавление"
          className="fixed inset-0 z-40 bg-black/40 lg:hidden"
          onClick={() => setTocOpen(false)}
          type="button"
        />
      ) : null}

      <section className="mx-auto grid w-full max-w-[1180px] gap-x-[72px] px-5 pb-16 pt-8 lg:grid-cols-[280px_minmax(0,1fr)] lg:pt-11">
        <aside className={asideClass(isTocOpen)}>
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-neutral-950 pb-3 lg:hidden">
            <button className={LINK_CLASS} onClick={openSearch} type="button">
              Поиск по закону
            </button>
            <button className={LINK_CLASS} onClick={() => setTocOpen(false)} type="button">
              Закрыть
            </button>
          </div>
          <h2 className="law-text text-lg font-bold">Содержание</h2>
          <div className="mt-2 flex gap-5">
            <button
              aria-pressed={mode === "feed"}
              className={modeButtonClass(mode === "feed")}
              onClick={() => updateMode("feed")}
              type="button"
            >
              Весь закон
            </button>
            <button
              aria-pressed={mode === "focus"}
              className={modeButtonClass(mode === "focus")}
              onClick={() => updateMode("focus")}
              type="button"
            >
              По статьям
            </button>
          </div>
          <nav aria-label="Оглавление закона" className="mt-3">
            <ul>
              {contents.map((node) => (
                <TocTreeNode
                  activeStableId={tocActiveStableId}
                  expandedStableIds={visibleExpandedStableIds}
                  key={node.stableId}
                  node={node}
                  onSelect={selectNode}
                  onToggle={toggleNode}
                  parentTitle={null}
                />
              ))}
            </ul>
          </nav>
          <div className="mt-4 flex gap-5 border-t border-neutral-950 pt-3">
            <button className={LINK_CLASS} onClick={expandAll} type="button">
              Раскрыть всё
            </button>
            <button className={LINK_CLASS} onClick={collapseAll} type="button">
              Свернуть
            </button>
          </div>
        </aside>

        <div
          aria-busy={isNavigating}
          className={`min-w-0 max-w-[720px] scroll-mt-20 transition-opacity ${isNavigating ? "opacity-60" : ""}`}
          id="law"
        >
          <SearchResults
            onClear={clearSearch}
            resultHref={getSearchResultHref}
            results={view.searchResults}
            searchQuery={searchQuery}
            total={view.searchTotal}
          />
          <ChangeFilterPanel
            filters={changeFilters}
            onUpdate={updateChangeFilter}
            versions={view.versions}
          />
          {hasChangeFilters ? (
            <p className="mb-8 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[15px]" role="status">
              <strong>Показаны только изменённые фрагменты: {view.fragments.length}</strong>
              <button className={LINK_CLASS} onClick={clearChangeFilters} type="button">
                Сбросить отбор
              </button>
            </p>
          ) : null}
          {mode === "focus" ? (
            <p className="mb-6 text-[15px] lg:hidden">
              <button className={LINK_CLASS} onClick={() => updateMode("feed")} type="button">
                Показать весь закон
              </button>
            </p>
          ) : null}

          {groups.length > 0 ? (
            <>
              <div className="space-y-12">
                {groups.map((group) => (
                  <ArticleSection
                    blocks={
                      view.articleMaterials.find((item) => item.stableId === group.key)?.blocks ?? []
                    }
                    changeHref={getChangeHref}
                    group={group}
                    key={group.lines[0].fragment.id}
                    isAheadOfCurrent={isAheadOfCurrent(selectedVersion)}
                    openHistory={hasChangeFilters}
                    permalink={getPermalink}
                    selectedChangeId={selectedChangeId}
                  />
                ))}
              </div>
              <FeedPagination pageHref={getPageHref} pagination={view.pagination} />
            </>
          ) : view.missingNode ? (
            <MissingNodeNotice
              missing={view.missingNode}
              onOpenArticle={(stableId) => replaceUrl("focus", stableId)}
              onShowAll={() => replaceUrl("feed", null)}
            />
          ) : (
            <p className="border-y border-neutral-400 py-5">
              {hasChangeFilters
                ? "По выбранным условиям изменений не найдено."
                : "В выбранном разделе нет текста. Выберите статью, часть или пункт в содержании."}
            </p>
          )}
          {mode === "focus" && focusedArticle ? (
            <ArticleNavigation
              articleHref={getArticleHref}
              neighbours={findNeighbourArticles(view.toc, focusedArticle.stableId)}
            />
          ) : null}
        </div>
      </section>
    </>
  );
}

const LINK_CLASS = "text-[#1c3f75] underline underline-offset-4 hover:text-black";
// 16 px keeps iOS from zooming the page in when a field takes focus.
const CONTROL_CLASS = "h-11 rounded-none border border-neutral-500 bg-white text-base text-neutral-950";

function asideClass(isOpen: boolean) {
  // `invisible` keeps the links of the closed drawer out of the keyboard order.
  const mobile = `fixed inset-y-0 left-0 z-50 w-[85vw] max-w-sm overflow-auto border-r border-neutral-950 bg-white p-5 transition-[transform,visibility] duration-200 ${
    isOpen ? "translate-x-0" : "invisible -translate-x-full"
  }`;
  const desktop =
    "lg:visible lg:sticky lg:inset-auto lg:top-[5.5rem] lg:z-auto lg:max-h-[calc(100vh-6.5rem)] lg:w-auto lg:max-w-none lg:translate-x-0 lg:self-start lg:border-0 lg:p-0 lg:pr-2";
  return `min-w-0 text-[15px] leading-[1.4] ${mobile} ${desktop}`;
}

// Shown instead of an empty focus view when the edition has no such node, so a reader who switched
// editions does not take the article for an empty one (found 2026-12-12).
function MissingNodeNotice({
  missing,
  onOpenArticle,
  onShowAll,
}: {
  missing: MissingNode;
  onOpenArticle: (stableId: string) => void;
  onShowAll: () => void;
}) {
  const { article } = missing;
  const message = !article
    ? "Выбранного фрагмента в этой редакции нет."
    : missing.isArticle
      ? `Статьи ${article.number} в этой редакции нет.`
      : article.existsInVersion
        ? `Выбранного фрагмента статьи ${article.number} в этой редакции нет.`
        : `Статьи ${article.number} в этой редакции нет.`;

  return (
    <div className="border-y border-neutral-950 py-5">
      <p className="law-text text-lg font-bold">{message}</p>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        {article && !missing.isArticle && article.existsInVersion ? (
          <button className={LINK_CLASS} onClick={() => onOpenArticle(article.stableId)} type="button">
            Открыть статью {article.number}
          </button>
        ) : null}
        <button className={LINK_CLASS} onClick={onShowAll} type="button">
          Показать весь закон
        </button>
      </div>
    </div>
  );
}

const BOTTOM_NAV_CLASS =
  "mt-10 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-neutral-950 pt-3.5";

function ArticleNavigation({
  articleHref,
  neighbours: { next, previous },
}: {
  articleHref: (article: ReaderTocItem) => string;
  neighbours: ReturnType<typeof findNeighbourArticles>;
}) {
  return (
    <nav aria-label="Соседние статьи" className={BOTTOM_NAV_CLASS}>
      {previous ? (
        <a className={LINK_CLASS} href={articleHref(previous)} rel="prev">
          ← Статья {splitArticleTitle(previous.title).number}
        </a>
      ) : null}
      {next ? (
        <a className={`${LINK_CLASS} ml-auto`} href={articleHref(next)} rel="next">
          Статья {splitArticleTitle(next.title).number} →
        </a>
      ) : null}
    </nav>
  );
}

function FeedPagination({
  pageHref,
  pagination,
}: {
  pageHref: (page: number | "all") => string;
  pagination: ReaderPagination | null;
}) {
  if (!pagination || pagination.pageCount <= 1) {
    return null;
  }

  const { page, pageCount, showingAll } = pagination;

  if (showingAll) {
    return (
      <nav aria-label="Постраничная навигация" className={BOTTOM_NAV_CLASS}>
        <span>Показан весь закон на одной странице.</span>
        <a className={LINK_CLASS} href={pageHref(1)}>
          Вернуться к постраничному чтению
        </a>
      </nav>
    );
  }

  return (
    <nav aria-label="Постраничная навигация" className={BOTTOM_NAV_CLASS}>
      <span className="flex flex-wrap items-baseline gap-x-5 gap-y-2">
        {page > 1 ? (
          <a className={LINK_CLASS} href={pageHref(page - 1)} rel="prev">
            ← Назад
          </a>
        ) : null}
        <span>
          Страница {page} из {pageCount}
        </span>
        {page < pageCount ? (
          <a className={LINK_CLASS} href={pageHref(page + 1)} rel="next">
            Дальше →
          </a>
        ) : null}
      </span>
      <a
        className={LINK_CLASS}
        href={pageHref("all")}
        title="Удобно для поиска по странице, но открывается дольше"
      >
        Весь закон одной страницей
      </a>
    </nav>
  );
}

function SearchResults({
  onClear,
  resultHref,
  results,
  searchQuery,
  total,
}: {
  onClear: () => void;
  resultHref: (result: ReaderSearchResult) => string;
  results: ReaderSearchResult[];
  searchQuery: string;
  total: number;
}) {
  const query = searchQuery.trim();
  if (!query) {
    return null;
  }

  return (
    <section
      aria-labelledby="search-results-title"
      className="mb-8 scroll-mt-20 border-b border-neutral-950 pb-5"
      id="search-results"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1">
        <h2 className="law-text wrap-anywhere min-w-0 text-xl font-bold" id="search-results-title">
          Поиск: «{query}»
        </h2>
        <button className={`${LINK_CLASS} text-[15px]`} onClick={onClear} type="button">
          Сбросить поиск
        </button>
      </div>
      <p className="mt-1 text-[15px]" role="status">
        {query.length < 2
          ? "Введите не меньше двух символов."
          : results.length === 0
            ? "Ничего не найдено."
            : formatSearchCount(results.length, total)}
      </p>
      {results.length > 0 ? (
        <ol className="mt-3 max-h-[26rem] overflow-auto pr-3">
          {results.map((result) => (
            <li className="border-t border-neutral-300 py-3" key={result.id}>
              <a className="group block" href={resultHref(result)}>
                <span className="law-text wrap-anywhere block text-[#1c3f75] underline underline-offset-4 group-hover:text-black">
                  {result.fragmentTitle}
                </span>
                <span className="wrap-anywhere mt-1 block text-[15px] leading-normal">
                  {result.excerpt}
                </span>
                {result.kind !== "law-text" ? (
                  <span className="wrap-anywhere mt-1 block text-sm text-neutral-600">
                    {searchKindLabel(result.kind)}: {result.label}
                  </span>
                ) : null}
              </a>
            </li>
          ))}
        </ol>
      ) : null}
    </section>
  );
}

function ChangeFilterPanel({
  filters,
  onUpdate,
  versions,
}: {
  filters: ChangeFilters;
  onUpdate: (name: keyof ChangeFilters, value: string) => void;
  versions: ReaderVersion[];
}) {
  const editions = versions.map((version) => (
    <option key={version.id} value={version.id}>
      {version.label}
    </option>
  ));

  return (
    <details className="mb-8 text-[15px]" open={Object.values(filters).some(Boolean)}>
      <summary className={`${LINK_CLASS} cursor-pointer`}>История изменений закона</summary>
      <div className="mt-3 grid gap-x-5 gap-y-3 border-y border-neutral-400 py-4 sm:grid-cols-2">
        <FilterField label="Статья">
          <input
            className={`${CONTROL_CLASS} px-2.5`}
            onChange={(event) => onUpdate("article", event.target.value.trim())}
            placeholder="18"
            value={filters.article}
          />
        </FilterField>
        <FilterField label="Тип изменения">
          <select
            className={`${CONTROL_CLASS} px-2`}
            onChange={(event) => onUpdate("type", event.target.value)}
            value={filters.type}
          >
            <option value="">Все</option>
            <option value="introduced">Введено</option>
            <option value="changed">Изменено</option>
            <option value="deleted">Удалено</option>
          </select>
        </FilterField>
        <FilterField label="Из редакции">
          <select
            className={`${CONTROL_CLASS} px-2`}
            onChange={(event) => onUpdate("fromVersionId", event.target.value)}
            value={filters.fromVersionId}
          >
            <option value="">Любая</option>
            {editions}
          </select>
        </FilterField>
        <FilterField label="В редакцию">
          <select
            className={`${CONTROL_CLASS} px-2`}
            onChange={(event) => onUpdate("toVersionId", event.target.value)}
            value={filters.toVersionId}
          >
            <option value="">Любая</option>
            {editions}
          </select>
        </FilterField>
        <FilterField label="Пояснение">
          <select
            className={`${CONTROL_CLASS} px-2`}
            onChange={(event) => onUpdate("status", event.target.value)}
            value={filters.status}
          >
            <option value="">Все</option>
            <option value="missing">Нет опубликованного</option>
            <option value="published">Опубликовано</option>
          </select>
        </FilterField>
        <FilterField label="Источники">
          <select
            className={`${CONTROL_CLASS} px-2`}
            onChange={(event) => onUpdate("source", event.target.value)}
            value={filters.source}
          >
            <option value="">Все</option>
            <option value="with">С источниками</option>
            <option value="without">Без источников</option>
          </select>
        </FilterField>
      </div>
    </details>
  );
}

function FilterField({ children, label }: { children: ReactNode; label: string }) {
  return (
    <label className="grid min-w-0 grid-cols-1 gap-1">
      <span>{label}</span>
      {children}
    </label>
  );
}

function formatSearchCount(shown: number, total: number) {
  return total > shown ? `Найдено: ${total}, показаны первые ${shown}` : `Найдено: ${total}`;
}

function searchKindLabel(kind: ReaderSearchResult["kind"]) {
  const labels: Record<ReaderSearchResult["kind"], string> = {
    "change-history": "История изменений",
    editorial: "Редакционный материал",
    "law-text": "Текст закона",
  };
  return labels[kind];
}

function ReaderMetadata({
  changeSummary,
  currentVersion,
  isRequestedVersionMissing,
  newerVersion,
  selectedVersion,
}: {
  changeSummary: ReaderView["changeSummary"];
  currentVersion: ReaderVersion | null;
  isRequestedVersionMissing: boolean;
  /** In force already, while an older edition is still the current one here. */
  newerVersion: ReaderVersion | null;
  selectedVersion: ReaderVersion | null;
}) {
  const isMarkedCurrent = !selectedVersion || selectedVersion.isCurrent;
  const isCurrent = isMarkedCurrent && !newerVersion;
  const isAhead = isAheadOfCurrent(selectedVersion);
  const notYetInForce = Boolean(selectedVersion?.notYetInForce);
  const effectiveDate = formatDate(selectedVersion?.effectiveDate);
  const checkedAt = formatDate(selectedVersion?.sourceRetrievedAt);
  const historyGap = findGapAfterVersion(selectedVersion?.id);
  // The counts are taken from the selected edition towards the current one. For an edition ahead of
  // it the change runs the other way: what the current edition lacks is being introduced,
  // what only the current edition has is being removed.
  const { changed, deleted, introduced, unchanged } = changeSummary;
  const comparison = isAhead
    ? `изменяется ${changed}, вводится ${deleted}, исключается ${introduced}, без изменений ${unchanged}`
    : `изменено ${changed}, введено ${introduced}, удалено ${deleted}, без изменений ${unchanged}`;

  return (
    // An edition that is not the current one must be impossible to miss, hence the reversed strip.
    <div
      className={`border-b border-t-[3px] border-b-neutral-950 text-[15px] leading-normal [border-top-style:double] ${
        isCurrent ? "border-t-neutral-950" : "border-t-white bg-neutral-950 text-white"
      }`}
    >
      <div className="mx-auto max-w-[1180px] px-5 py-2.5 text-center">
        {isRequestedVersionMissing ? (
          <p className="mb-1" role="alert">
            <strong>Редакции из этой ссылки здесь нет.</strong> Показана{" "}
            {isCurrent ? "текущая" : "другая"}.
          </p>
        ) : null}
        <p className="flex flex-wrap justify-center gap-x-7 gap-y-0.5">
          <strong>
            {isCurrent
              ? "Текущая редакция"
              : notYetInForce
                ? "Не вступила в силу"
                : selectedVersion?.awaitsSwitch
                  ? "Вступила в силу"
                  : isMarkedCurrent
                    ? "Предыдущая редакция"
                    : "Историческая редакция"}
          </strong>
          <span>
            {effectiveDate
              ? `${notYetInForce ? "вступает в силу" : isMarkedCurrent && newerVersion ? "действовала с" : "действует с"} ${effectiveDate}`
              : "дата вступления не указана"}
          </span>
          <span className="wrap-anywhere min-w-0">
            источник:{" "}
            {selectedVersion?.sourceLink ? (
              <a
                className={isCurrent ? LINK_CLASS : "underline underline-offset-4"}
                href={selectedVersion.sourceLink.href}
                rel="noreferrer"
                target="_blank"
              >
                {selectedVersion.sourceLink.label}
              </a>
            ) : (
              (selectedVersion?.sourceName ?? "не указан")
            )}
          </span>
          {checkedAt ? <span>проверено {checkedAt}</span> : null}
          <span>сводный текст, не официальная публикация</span>
        </p>
        {newerVersion && newerVersion.id !== selectedVersion?.id ? (
          <p className="wrap-anywhere mt-1" role="alert">
            <strong>С {formatDate(newerVersion.effectiveDate)} действует новая редакция.</strong>{" "}
            <a
              className="underline underline-offset-4"
              href={buildReaderHref("/", new URLSearchParams({ version: newerVersion.id }), "")}
            >
              Открыть её текст
            </a>
          </p>
        ) : null}
        {historyGap ? (
          <p className="wrap-anywhere mt-1">
            До следующей редакции из списка закон меняли ещё несколько раз, этих редакций здесь нет:{" "}
            {historyGap.laws.map((law) => law.replaceAll(" ", "\u00a0")).join(", ")}. На более поздние даты
            этот текст может быть неверным.
          </p>
        ) : null}
        {!isMarkedCurrent && currentVersion ? (
          <p className="wrap-anywhere mt-1">
            {newerVersion ? "Для сравнения" : "Текущая"}: {lowerFirst(currentVersion.label)}.{" "}
            {isAhead ? "Этой редакцией фрагментов" : "С тех пор фрагментов"}: {comparison}.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function TocTreeNode({
  activeStableId,
  expandedStableIds,
  node,
  onSelect,
  onToggle,
  parentTitle,
}: {
  activeStableId: string | null;
  expandedStableIds: Set<string>;
  node: TocNode;
  onSelect: (item: ReaderTocItem) => void;
  onToggle: (stableId: string) => void;
  /** Title of the node above, already spelled out there; null at the top level. */
  parentTitle: string | null;
}) {
  const isExpanded = expandedStableIds.has(node.stableId);
  const hasChildren = node.children.length > 0;
  const isActive =
    activeStableId === node.stableId || Boolean(activeStableId?.startsWith(`${node.stableId}.`));
  const { name, number } = splitArticleTitle(node.title);
  const label = parentTitle ? fragmentPlace(node.title, parentTitle) : name;

  return (
    <li>
      <div className={`flex min-w-0 items-start gap-2.5 ${isActive ? "font-bold" : ""}`}>
        {parentTitle ? null : (
          <span aria-hidden="true" className="w-8 shrink-0 py-[7px] text-right">
            {number ? `${number}.` : ""}
          </span>
        )}
        <button
          aria-current={isActive ? "true" : undefined}
          className={`wrap-anywhere min-w-0 flex-1 py-[7px] text-left underline-offset-4 hover:underline ${isActive ? "underline" : ""}`}
          onClick={() => onSelect(node)}
          title={node.title}
          type="button"
        >
          {label}
        </button>
        {hasChildren ? (
          <button
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? "Свернуть" : "Раскрыть"}: ${parentTitle ? label : node.title}`}
            className="h-9 w-7 shrink-0 text-lg font-normal text-neutral-600 hover:text-black"
            onClick={() => onToggle(node.stableId)}
            type="button"
          >
            {isExpanded ? "−" : "+"}
          </button>
        ) : null}
      </div>
      {hasChildren && isExpanded ? (
        <ul className={parentTitle ? "pl-5" : "pl-[42px]"}>
          {node.children.map((child) => (
            <TocTreeNode
              activeStableId={activeStableId}
              expandedStableIds={expandedStableIds}
              key={child.stableId}
              node={child}
              onSelect={onSelect}
              onToggle={onToggle}
              parentTitle={node.title}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

type FragmentProps = {
  changeHref: (
    fragment: ReaderFragment,
    entry: ReaderFragment["changeHistory"][number],
  ) => string;
  /** The selected edition comes after the current one, so the difference is its own doing. */
  isAheadOfCurrent: boolean;
  /** The reader asked for changes, so they are shown unfolded. */
  openHistory: boolean;
  /** Base-path-prefixed link that opens this node on its feed page, in this edition. */
  permalink: (node: { id: string; stableId: string }) => string;
  selectedChangeId: string;
};

function ArticleSection({
  blocks,
  group,
  ...props
}: FragmentProps & {
  /** What was written about the article as a whole. */
  blocks: ReaderCommentBlock[];
  group: FragmentGroup;
}) {
  const { article, lines } = group;
  // The anchor of an article is its heading, unless the article is a fragment of its own.
  const headingId = lines.some((line) => line.fragment.id === article?.id) ? undefined : article?.id;

  return (
    <article>
      {article ? (
        <div className="group mb-5 scroll-mt-20" id={headingId}>
          <h2 className="law-text wrap-anywhere inline text-[22px] font-bold leading-snug lg:text-2xl">
            {article.title}
          </h2>{" "}
          <AnchorCopyButton
            anchor={article.id}
            label={`Скопировать ссылку: ${article.title}`}
            permalink={props.permalink(article)}
          />
          <Commentary blocks={blocks} />
        </div>
      ) : null}
      <div className="space-y-3">
        {lines.map((line) =>
          line.fragment.type === "law" ? (
            <LawPreamble fragment={line.fragment} key={line.fragment.id} />
          ) : (
            <FragmentText key={line.fragment.id} line={line} {...props} />
          ),
        )}
      </div>
    </article>
  );
}

// The title block already prints these lines of the preamble.
const TITLE_LINES = new Set([
  "6 апреля 2011 г. N 63-ФЗ",
  "РОССИЙСКАЯ ФЕДЕРАЦИЯ",
  "ФЕДЕРАЛЬНЫЙ ЗАКОН",
  "ОБ ЭЛЕКТРОННОЙ ПОДПИСИ",
]);

function LawPreamble({ fragment }: { fragment: ReaderFragment }) {
  const text = fragment.text
    .split("\n")
    .filter((line) => !TITLE_LINES.has(line.trim()))
    .join("\n");

  return (
    <p
      className="law-text wrap-anywhere scroll-mt-20 whitespace-pre-line text-right leading-normal"
      data-stable-id={fragment.stableId}
      id={fragment.id}
    >
      {text}
    </p>
  );
}

function FragmentText({
  changeHref,
  line: { fragment, level, place },
  isAheadOfCurrent,
  openHistory,
  permalink,
  selectedChangeId,
}: FragmentProps & { line: FragmentLine }) {
  const { body, gap, number } = splitFragmentNumber(fragment.text);
  const difference = formatDifference(fragment.changeStatus, isAheadOfCurrent);

  return (
    <div
      className={`group scroll-mt-20 ${level === 0 ? "" : level > 1 ? "pl-8 lg:pl-12" : number ? "pl-4 lg:pl-6" : "pl-8 lg:pl-10"}`}
      data-stable-id={fragment.stableId}
      id={fragment.id}
    >
      {place ? <p className="mb-1 text-sm text-neutral-600">{place}</p> : null}
      <p
        className={`law-text wrap-anywhere whitespace-pre-wrap text-[17px] leading-[1.65] lg:text-lg lg:leading-[1.65] ${number ? "law-line" : ""}`}
      >
        {number ? (
          <>
            <span className="law-line-number">
              {number}
              {gap}
            </span>
          </>
        ) : null}
        {body}{" "}
        <AnchorCopyButton
          anchor={fragment.id}
          label={`Скопировать ссылку: ${fragment.title}`}
          permalink={permalink(fragment)}
        />
      </p>
      <div className={`text-[15px] leading-normal ${number ? "pl-8 lg:pl-10" : ""}`}>
        {difference ? <p className="mt-1.5 font-bold">{difference}</p> : null}
        <LawReferences references={fragment.references} />
        <ChangeHistory
          changeHref={(entry) => changeHref(fragment, entry)}
          entries={fragment.changeHistory}
          isOpen={openHistory}
          selectedChangeId={selectedChangeId}
        />
        <Commentary blocks={fragment.blocks} />
      </div>
    </div>
  );
}

function LawReferences({ references }: { references: LawReference[] }) {
  if (references.length === 0) {
    return null;
  }

  return (
    <p className="wrap-anywhere mt-1.5 text-neutral-700">
      Отсылки: {references.map((reference) => formatLawReferenceLabel(reference)).join("; ")}
    </p>
  );
}

function AnchorCopyButton({
  anchor,
  label,
  permalink,
}: {
  anchor: string;
  label: string;
  permalink: string;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copyLink() {
    const url = `${window.location.origin}${permalink}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.history.replaceState(null, "", `#${anchor}`);
    }
    setCopied(true);
  }

  // `select-none` keeps the sign out of the law text that the reader copies. The sign
  // takes no room in the line, or it would drop to a line of its own under a full one.
  return (
    <button
      aria-label={copied ? "Ссылка скопирована" : label}
      className={`min-w-6 select-none whitespace-nowrap px-1 text-base font-normal leading-6 text-neutral-600 hover:text-black focus-visible:opacity-100 group-hover:opacity-100 lg:opacity-0 ${copied ? "" : "absolute"}`}
      onClick={copyLink}
      title={label}
      type="button"
    >
      {copied ? "Скопировано" : "§"}
    </button>
  );
}

function ChangeHistory({
  changeHref,
  entries,
  isOpen,
  selectedChangeId,
}: {
  changeHref: (entry: ReaderFragment["changeHistory"][number]) => string;
  entries: ReaderFragment["changeHistory"];
  isOpen: boolean;
  selectedChangeId: string;
}) {
  if (entries.length === 0) {
    return null;
  }

  return (
    <details
      className="mt-1.5"
      open={isOpen || entries.some((entry) => entry.changeId === selectedChangeId)}
    >
      <summary className="wrap-anywhere cursor-pointer text-neutral-700 hover:text-black">
        {historySummary(entries)}
        {/* Folded, an explanation would go unnoticed (found 2026-12-23). */}
        {entries.some((entry) => entry.hasPublishedExplanation) ? (
          <strong className="whitespace-nowrap text-neutral-950"> есть пояснение</strong>
        ) : null}
      </summary>
      <div className="mt-2 border-b border-neutral-400">
        {entries.map((entry) => (
          <div
            className={`scroll-mt-20 border-t border-neutral-400 py-3 ${selectedChangeId === entry.changeId ? "bg-neutral-100 outline-2 outline-offset-4 outline-neutral-950" : ""}`}
            id={`change-${entry.changeId}`}
            key={entry.changeId}
          >
            <p className="wrap-anywhere">
              <strong>{historyLabel(entry)}:</strong> {lowerFirst(entry.versionLabel)}{" "}
              <a className={LINK_CLASS} href={changeHref(entry)}>
                Ссылка
              </a>
            </p>
            {entry.amendingLaws.length > 0 ? (
              <p className="wrap-anywhere">
                {entry.amendingLaws.length === 1 ? "Федеральный закон" : "Федеральные законы"}{" "}
                {entry.amendingLaws.map((law) => `от ${law}`).join(", ")}
              </p>
            ) : null}
            {entry.movedWith ? (
              <p className="wrap-anywhere">
                Текст не изменился, изменился номер.{" "}
                {entry.status === "introduced" ? "Раньше" : "Теперь"}: {lowerFirst(entry.movedWith)}
              </p>
            ) : null}
            {entry.previousVersionLabel ? (
              <p className="wrap-anywhere text-neutral-700">
                Предыдущая: {lowerFirst(entry.previousVersionLabel)}
              </p>
            ) : null}
            {findTransitionGap(entry.fromVersionId, entry.toVersionId) ? (
              <p className="wrap-anywhere text-neutral-700">
                Между этими редакциями закон менялся несколько раз, поэтому дата изменения может быть более
                ранней.
              </p>
            ) : null}
            {entry.beforeSnippet ? (
              <p className="wrap-anywhere mt-1.5">
                Было:{" "}
                <DiffSegments fallback={entry.beforeSnippet} segments={entry.beforeSegments} tone="before" />
              </p>
            ) : null}
            {entry.afterSnippet ? (
              <p className="wrap-anywhere mt-1.5">
                Стало:{" "}
                <DiffSegments fallback={entry.afterSnippet} segments={entry.afterSegments} tone="after" />
              </p>
            ) : null}
            <ChangeExplanation entry={entry} />
            <ChangeFeedbackForm entry={entry} />
          </div>
        ))}
      </div>
    </details>
  );
}

function ChangeExplanation({ entry }: { entry: ReaderFragment["changeHistory"][number] }) {
  const filled = [
    ["Причина", entry.reason],
    ["Цель", entry.purpose],
    ["Практический смысл", entry.practicalMeaning],
  ].filter(([, text]) => text);

  return (
    <>
      {filled.map(([label, text]) => (
        <p className="wrap-anywhere mt-1.5 whitespace-pre-line" key={label}>
          <strong>{label}:</strong> {text}
        </p>
      ))}
      {filled.length === 0 ? (
        <p className="mt-1.5 text-neutral-700">Пояснение к изменению пока не опубликовано.</p>
      ) : null}
      {entry.sourceLinks.length > 0 ? (
        <p className="mt-1.5">
          Источники: <SourceLinks links={entry.sourceLinks} />
        </p>
      ) : null}
    </>
  );
}

function DiffSegments({
  fallback,
  segments,
  tone,
}: {
  fallback: string;
  segments: ReaderFragment["changeHistory"][number]["beforeSegments"];
  tone: "before" | "after";
}) {
  if (segments.length === 0) {
    return <>{fallback}</>;
  }

  return (
    <>
      {segments.map((segment, index) => (
        <Fragment key={`${segment.text}-${index}`}>
          {index > 0 ? " " : ""}
          {!segment.changed ? (
            segment.text
          ) : tone === "before" ? (
            <del className="text-neutral-600 decoration-1">{segment.text}</del>
          ) : (
            <ins className="underline underline-offset-[3px]">{segment.text}</ins>
          )}
        </Fragment>
      ))}
    </>
  );
}

const FEEDBACK_RESULT_LABELS: Record<ChangeFeedbackResult, string> = {
  saved: "Спасибо, отзыв учтён.",
  limited: "Слишком много отзывов подряд. Попробуйте позже.",
  failed: "Не удалось сохранить отзыв. Попробуйте ещё раз.",
};

function ChangeFeedbackForm({
  entry,
}: {
  entry: ReaderFragment["changeHistory"][number];
}) {
  const [result, dispatch, isSending] = useActionState(
    async (_previous: ChangeFeedbackResult | null, formData: FormData) => {
      try {
        return await submitChangeFeedback(formData);
      } catch {
        // The request itself failed: no connection, or the page is older than the release.
        return "failed" as const;
      }
    },
    null,
  );

  return (
    <form
      action={dispatch}
      className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1"
    >
      <input name="stableId" type="hidden" value={entry.stableId} />
      <input name="fromVersionId" type="hidden" value={entry.fromVersionId} />
      <input name="toVersionId" type="hidden" value={entry.toVersionId} />
      <span>Оценить:</span>
      <button className={LINK_CLASS} name="kind" type="submit" value="useful">
        Полезно
      </button>
      <button className={LINK_CLASS} name="kind" type="submit" value="unclear">
        Непонятно
      </button>
      <button className={LINK_CLASS} name="kind" type="submit" value="error">
        Ошибка
      </button>
      <span className="font-bold" role="status">
        {isSending ? "Отправляем…" : result ? FEEDBACK_RESULT_LABELS[result] : ""}
      </span>
    </form>
  );
}

function SourceLinks({ links }: { links: ReaderFragment["changeHistory"][number]["sourceLinks"] }) {
  if (links.length === 0) {
    return null;
  }

  return (
    <span className="inline-flex min-w-0 flex-wrap gap-x-2 gap-y-1">
      {links.map((link) => (
        <a
          className={`${LINK_CLASS} wrap-anywhere min-w-0`}
          href={link.href}
          key={link.href}
          rel="noreferrer"
          target="_blank"
        >
          {link.label}
        </a>
      ))}
    </span>
  );
}

/** Not in force yet, or in force and waiting for the operator to make it current. */
function isAheadOfCurrent(version: ReaderVersion | null) {
  return Boolean(version?.notYetInForce || version?.awaitsSwitch);
}

function formatDifference(status: ReaderFragment["changeStatus"], isAhead: boolean) {
  // "deleted" means the current edition lacks the fragment: removed later for a past edition,
  // being introduced for an edition that comes after the current one.
  if (status === "changed") {
    return isAhead ? "Изменяется этой редакцией" : "В текущей редакции изменено";
  }
  if (status === "deleted") {
    return isAhead ? "Вводится этой редакцией" : "В текущей редакции удалено";
  }
  return null;
}

function Commentary({ blocks }: { blocks: ReaderCommentBlock[] }) {
  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 border-y border-neutral-950">
      {blocks.map((block) => (
        <details className="border-t border-neutral-300 py-2.5 first:border-t-0" key={block.title} open>
          <summary className="cursor-pointer font-bold">{block.title}</summary>
          <p className="wrap-anywhere mt-1.5 whitespace-pre-wrap leading-[1.6]">{block.text}</p>
          {block.sourceLinks.length > 0 ? (
            <p className="mt-1.5">
              Источники: <SourceLinks links={block.sourceLinks} />
            </p>
          ) : null}
        </details>
      ))}
    </div>
  );
}

function formatDate(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "UTC",
    year: "numeric",
  }).format(new Date(value));
}

function buildTree(items: ReaderTocItem[]) {
  const nodes = new Map<string, TocNode>();
  const roots: TocNode[] = [];

  for (const item of items) {
    nodes.set(item.stableId, { ...item, children: [] });
  }

  for (const node of nodes.values()) {
    if (node.parentStableId && nodes.has(node.parentStableId)) {
      nodes.get(node.parentStableId)?.children.push(node);
    } else {
      roots.push(node);
    }
  }

  return roots;
}

function getDefaultExpandedStableIds(tree: TocNode[], selectedStableId: string | null) {
  const expanded = new Set<string>();
  const documentNode = tree.find((node) => node.type === "law") ?? tree[0];
  if (documentNode) {
    expanded.add(documentNode.stableId);
  }

  if (selectedStableId) {
    expanded.add(selectedStableId);
  }

  return Array.from(expanded);
}

function getAncestorStableIds(items: ReaderTocItem[], stableId: string | null) {
  if (!stableId) {
    return [];
  }

  const byStableId = new Map(items.map((item) => [item.stableId, item]));
  const ancestors: string[] = [];
  let cursor = byStableId.get(stableId);
  while (cursor?.parentStableId) {
    ancestors.push(cursor.parentStableId);
    cursor = byStableId.get(cursor.parentStableId);
  }
  return ancestors;
}

function modeButtonClass(isActive: boolean) {
  return isActive
    ? "min-h-8 border-b-2 border-neutral-950 font-bold"
    : "min-h-8 border-b-2 border-transparent text-[#1c3f75] hover:border-neutral-400 hover:text-black";
}

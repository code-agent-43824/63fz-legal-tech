# Progress Log

## 2026-12-12. Переход документации на свод правил — план

Решение владельца: проект работает по своду `code-agent-43824/coding-rules` (`AGENTS.md`), всё
пушится прямо в `master`, документация переводится на русский.

Намерение:

- [x] Свод установлен: `AGENTS.md` и импорт `@AGENTS.md` в `CLAUDE.md` (`6cd48f2`).
- [~] Разложить документацию по шести документам §2 (сделано всё, кроме `WORKLOG.md`): `docs/ROADMAP.md`, `docs/PLAN.md`,
  `docs/STATUS.md`, `docs/WORKLOG.md` (бывший `PROGRESS.md`), `docs/JOURNAL.md`, `HANDOFF.md`;
  незавершённое из `docs/HANDOFF-*.md` перенести, сами файлы убрать.
- [ ] Перевести документацию на русский (§10): `README.md`, `docs/*`, README черновиков.
- [ ] Дополнить `CLAUDE.md` разделами из приложения свода: зафиксированные решения, отступления,
  что проверяет владелец, версии; убрать пересказ правил и раскладку файлов.

Код приложения не меняется; все коммиты с пометкой пропуска деплоя.

## 2026-12-03. Continuous Deployment From master

- By owner decision the project deploys like `pdf-signing-demo`: a push to `master` that passes
  every check deploys through the `deploy-production` job in the GitHub Environment `production`,
  unless the head commit carries `[skip deploy]`. Weekly and manual runs repeat the checks only.
- `scripts/deploy-production.sh` runs on the host under `flock`: Node floor check, disk preflight,
  checks of the live unit (`WorkingDirectory`, its Node, HTTP), the database preflight with the
  migration-owner URL, a canary with `.env.production`, an atomic `current` switch, post-switch
  checks of the local and public reader, neighbours and unit, automatic rollback, and pruning.
  Migrations stay manual: a release with an unapplied migration stops before the switch.
- Differences from `pdf-signing-demo`, on purpose: the release is built in CI and shipped as a
  standalone archive (`scripts/assemble-release.sh`, ~44 MB) instead of being built on the host,
  where a full install is ~730 MB on the disk PostgreSQL uses; the deploy does not install the
  systemd unit, whose exact contents are not in the repository; no code tarball backups, since the
  previous release directory is kept as the rollback target.
- Verified locally against a simulated host (disposable PostgreSQL, a stand-in for
  `systemctl --user`, a short-SHA "manual" release as the starting `current`), including the exact
  remote command from the workflow: a successful deploy; an unapplied migration stopping the
  deploy before the switch; a failed public check rolling back to the previous release; pruning
  keeping current, previous and the manual release; a re-run of the current release pruning
  nothing. `tests/deployment-pipeline.test.ts` covers the gates and the storage script.
- The `production` environment got its `PRODUCTION_*` settings from the deploying agent: host and
  user as in `pdf-signing-demo`, a new dedicated key (`restrict`) and the host's own ed25519 key.
- First CI deploy: re-run of run `47135516471` (attempt 2) deployed `af31869` on Node 26.14.0.
  Disk preflight: 1,066,135,552 bytes free, 782,999,552 required. Database preflight PASS with
  7/7 migrations; canary, local and public reader, `/` and `/pdf-signing/` checked; `current`
  switched from the manual release `4fb7e74`, which stays as the rollback target. An external
  check afterwards: reader 200 without `DEMO DATA`, article 13 focus 200, admin and export 307 to
  the login, static asset 200, neighbours 200.
- The disk margin is thin (about 280 MB above the requirement); if the preflight starts failing,
  free space on the host rather than lowering the reserve.

## 2026-12-03. Unpinned Node.js And pnpm

- By owner decision the project follows current Node.js and pnpm releases instead of pinning them.
  Removed `packageManager: pnpm@11.5.0` (pnpm switched itself to that exact version whenever it
  was set) and the Node upper bound: `engines.node` is now `>=26`, still enforced as a floor by
  `engineStrict`. CI installs the latest pnpm and the newest Node release matching `engines`.
- Verified locally with pnpm 12.26.0 (the current `latest`) on Node 26.14.0: frozen install reads
  the existing lockfile without changes, `--lockfile-only` rewrites nothing, and Prisma validation,
  typecheck, lint, audit, 110 tests (DB integration skipped without a database) and the production
  build pass. A frozen install on Node 24 still fails with `ERR_PNPM_UNSUPPORTED_ENGINE`.
- Trade-off: a new pnpm major that changes the lockfile format or a new Node major can break CI or
  the server build without any change in this repository. Fix forward when that happens.

## 2026-12-03. Node.js 26 Requirement And Dependency Advisories

- CI on `master` had been red since `1083d26` (2026-10-26): the production audit reported 20
  advisories, 3 critical, in `next` 16.3.5 (RCE in the image optimizer, `next/og` and `use cache`;
  SSRF; Server Actions DoS), `sharp` 0.35.4 (pinned by our own override), `source-map-js` and the
  `effect` version pinned by `@prisma/config`. The production release runs the same Next.js.
  Updated `next` and `eslint-config-next` to 16.4.6, the `sharp` override to 0.35.6, and added
  exact overrides `source-map-js` 1.3.0 and `effect` 3.22.6. `pnpm audit --prod` is clean.
- The owner reports Node.js 26 on the host. The project now requires `>=26 <27`; `@types/node`
  follows. Tailwind 4.3.0 -> 4.3.5 removes a Node 26 `module.register()` deprecation warning
  (DEP0205) from the build; the generated stylesheet differs only by equivalent simplifications
  (`calc(var(--spacing) * 1)` -> `var(--spacing)`, `var(--x,)` -> `var(--x, )`).
- Found while checking the engine guard: pnpm 11 ignores `engine-strict` in `.npmrc`, so Node 24
  installs went through with a warning since 2026-09-29. Moved it to `engineStrict: true` in
  `pnpm-workspace.yaml`; a frozen install on Node 24 now fails with `ERR_PNPM_UNSUPPORTED_ENGINE`.
- Verified locally on Node 26.14.0 (official archive, SHA-256 checked against `SHASUMS256.txt`):
  frozen install, Prisma validation, typecheck, lint, 111 tests including the DB integration test
  against a disposable PostgreSQL 16, `prisma migrate deploy` (7/7), the CI `db:ops:check`
  preflight (`PASS`), production build, and a standalone preflight: reader 200, admin and export
  307 to login, static asset 200.

Deployment status:

- Not deployed from this session: it has no SSH access to the host. Deploy per
  `docs/OPERATIONS.md` after CI is green on `master`, first confirming that the shared runtime link
  and `/proc/<MainPID>/exe` resolve to Node 26. No migrations.

## 2026-10-26. Shared Node.js runtime

- Removed the user-systemd `node24.conf` override so the existing base unit uses the shared
  `/home/openclaw/runtime/node/bin/node` for both `ExecStart` and `PATH`. The shared link resolves
  to `/opt/nodejs/v24.22.1`; the live process executable matched it and `NRestarts=0`.
- Confirmed `/63fz`, a static JavaScript asset, `/`, and `/pdf-signing/` return 200; unauthenticated
  `/63fz/admin` redirects with 307. The reader contains no `DEMO DATA`.
- Checked unit references, external symlinks, and live executables, then removed only the unused
  app-specific `runtime/node-v24.19.0` tree and the obsolete override backup. Recovered about
  204 MiB on the root filesystem. The current release and database were unchanged.

## 2026-09-29. Node.js 24 Requirement

- Declared Node.js 24 as the supported runtime in `package.json` and enabled strict engine checks
  for pnpm. CI now reads the same Node requirement from `package.json` instead of carrying a
  separate hardcoded version. Updated setup and deployment instructions accordingly.
- Verified locally with Node.js 24.19.0 and pnpm 11.5.0: frozen install, Prisma validation,
  typecheck, 110 passing tests (one database integration test skipped without a local database),
  production build, and production dependency audit. ESLint passed with the ignored generated
  `.import/` directory excluded; the plain local `pnpm run lint` traversed old generated release
  artifacts there and failed, unrelated to tracked source files.
- CI run `36550815316` passed, including disposable-PostgreSQL integration checks. Intermittent
  SSH timeouts delayed but did not block the production work.
- Installed the official Node.js 24.19.0 Linux x64 archive in an app-specific runtime directory
  after validating it against Node's published SHA256SUMS. The shared Node 22 runtime was untouched.
  Candidate release `4fb7e74` matched the local build by rsync checksum comparison and passed
  isolated preflight: reader 200 without `DEMO DATA`, admin redirect 307, static asset 200.
- Before switching, created a non-empty PostgreSQL custom-format backup at
  `/home/openclaw/backups/63fz-legal-tech/20260929T095047Z-before-node24/fz63_legal_tech.dump`
  (1,451,750 bytes, SHA-256
  `7c0631bd61b4c0a248127d79764198b3f262edef52ea5057d9c653d745ec205c`), and validated
  its table-of-contents with `pg_restore --list`. No database schema or data was changed by this
  runtime deployment.
- Switched `current` from `64057b4` to `4fb7e74` and applied a user-systemd drop-in with the
  app-specific Node 24 `ExecStart` and `PATH`. A detached deployment job included automatic code and
  unit rollback on failure; it completed successfully. `/proc/<MainPID>/exe` confirms the process
  runs Node 24.19.0; service active, `NRestarts=0`. Live `/63fz`, focused article 13, `/`, and
  `/pdf-signing/` return 200; admin redirects to login; no `DEMO DATA`. Initial external
  `/pdf-signing/` requests timed out intermittently, but its server-local and subsequent public
  checks returned 200.

## 2026-09-14. Complete Source History And Qualified Fragment Titles

The public history previously started with the edition effective 15.08.2023, so it could not show
when older wording first appeared. Point headings also omitted their parent part even though the
stable fragment hierarchy retained it.

Importer and data changes:

- Point and paragraph headings now derive from their parent part heading. For example,
  `63fz.article_13.part_1.point_1` is displayed as
  `Статья 13. Удостоверяющий центр, часть 1, пункт 1`; stable IDs and parent relationships did not
  change.
- Historical validation now accepts an ordered subset of later inserted decimal-numbered articles
  while still requiring articles 1 through 20 and rejecting missing, unknown, or reordered base
  articles.
- Imported all 15 previously missing editions listed by the consolidated source. Production now
  contains 21 real editions covering 08.04.2011 through 01.03.2026; the current version remains
  `63fz-current-2025-07-31`.
- Direct requests for older Kontur pages returned HTTP 403, so their HTML was retrieved through the
  Jina Reader transport while preserving the canonical Kontur URL as source metadata. A current
  edition fetched through that transport produced byte-identical normalized law text and the same
  SHA-256 as the previously retained direct source. Every imported edition reconstructed exactly
  from its detailed fragments and passed with no parser warnings.
- The requested article 13 history is now visible: the wording with the simple-signature key first
  appears in the transition effective 01.07.2021 to 01.01.2022; the continuation concerning an
  enhanced unqualified signature first appears in the transition effective 01.01.2023 to
  04.08.2023.

Security and verification:

- A newly published production audit found two critical Next.js advisories plus transitive Sharp,
  Browserslist, and baseline-browser-mapping advisories. Updated Next.js and
  `eslint-config-next` to `16.3.5` and the exact Sharp override to `0.35.4`; the production audit is
  clean.
- Local checks passed: frozen install, Prisma validation, typecheck, lint, 111 tests (110 passed,
  one DB integration test skipped locally), production build, and production dependency audit.
- GitHub Actions run `34864127597` passed, including the disposable-DB integration test.
- Before importing, created custom-format backup
  `/home/openclaw/backups/63fz-legal-tech/20260914T154542Z-before-history-import/fz63_legal_tech.dump`
  (546483 bytes, SHA-256
  `7bcfb8bfdc7e969e20146e1aab5ae94b5e41025329d8493e175278010003c5eb`). A restore into an isolated
  database matched counts and deterministic content hashes for all 12 tables. Each of the 21
  importer writes also created its mandatory pre-write SQL backup.

Production deployment:

- Candidate release `64057b4` passed local-port preflight for the reader, admin/export redirects,
  a static asset, production database use, and Next.js `16.3.5` startup.
- Switched `current` from release `8955cd4` to
  `/home/openclaw/services/63fz-legal-tech/releases/64057b4` and restarted the user service.
- Production `/63fz`, focused article 13 points, `/`, and `/pdf-signing/` return HTTP 200; admin and
  export redirect to `/63fz/admin/login`; `DEMO DATA` is absent. The service is active with
  `NRestarts=0`.
- Browser verification showed all 21 edition labels, the full article/part/point heading, both
  requested article 13 transitions, server-side paging, and search-result links that remain under
  `/63fz`.

## 2026-08-31. Dependency Advisories, CI Audit, Documentation Drift

Housekeeping done while waiting for the frontend rework to be deployed.

Production dependency advisories:

- `pnpm run security:audit` existed but CI never ran it, and it was failing with four advisories.
  One was self-inflicted: the `postcss` override pinned `8.5.18` while the advisory required
  `>= 8.5.23`, so the exact pin was holding the tree on a vulnerable version.
- Bumped `postcss` to `8.5.26`, which depends on `nanoid ^3.3.17` and therefore resolves the
  patched `3.3.18`, and added a `deepmerge-ts 8.0.2` override for the advisory reached through
  `@prisma/client`. `pnpm audit --prod` now reports no known vulnerabilities.
- Added the audit to CI as a blocking step, with a note that an unrelated upstream advisory
  blocking an urgent release should be handled by skipping that step for the run rather than by
  shipping an unreviewed override. These are build-time tooling packages, not request-path code,
  so the practical exposure was low — but an audit nobody runs is not a control.
- Verified after the bump: typecheck, lint, 110 tests, production build, and the generated Tailwind
  stylesheet unchanged in size and still carrying the project's own classes.

Documentation drift:

- `CLAUDE.md` still described the admin area as a single password-protected account checked through
  `isAdminAuthenticated()`, untrue since expert accounts shipped. It omitted `EditorialUser` and
  `EditorialAuditLog` from the data model and said nothing about the reviewed editorial workflow,
  leaving the largest subsystem in the app undocumented. The same stale claim sat in the plan's
  Current Baseline. Both corrected.
- Documented the `reader-view.ts` layer and the base-path rule for links, which has now caused a
  bug in each direction, and corrected the list of what CI runs.

Dead code:

- `isAdminAuthenticated()` was called from nowhere and was worse than unused: despite its name it
  returned true for any signed-in actor, experts included, so anyone reaching for it as a role
  check would have written a privilege bug. Removed; every admin surface already resolves the
  caller with `getCurrentEditorialActor()` and checks `role` through `editorial-policy.ts`.

Deployment status:

- Not deployed. No migrations. The dependency bump affects the build toolchain, so the next release
  should be built from a clean `pnpm install --frozen-lockfile`.

## 2026-08-31. Reader Frontend Rework, Steps 1 And 2

Assessment that started this: the public page was 1.61 MB, of which 712 KB was hydration props
that did not shrink when the view did — a focus-mode page showing one article shipped the same
props as the whole law. Everything that decides what is displayed was already in the URL, but the
filtering ran in the browser. Recorded as roadmap point 21 with a measured baseline and four steps.

Step 1 — filtering and search moved to the server:

- Added `src/lib/reader-view.ts`: parses the reader query and narrows a cached snapshot to the
  requested view. `getReaderData()` remains the cached full-snapshot loader, so database work is
  still done once per version.
- The filtering predicates and the search call left `law-reader.tsx` unchanged in behaviour; the
  component lost 139 lines.
- Replaced the hardcoded `63fz.document` comparison with a node-type check.
- Measured on one 352-fragment dataset, before and after on the same machine: focus mode 692 KB to
  302 KB, props 525 KB to 137 KB. The feed was unchanged by design. Search grew about 38 KB because
  its capped 50 results are now serialized instead of scanned in the browser.

Step 2 — the feed is no longer rendered whole:

- The planned step 2 was a server-component split. It was measured first, on a probe rendering the
  same fragments server-side: flight payload 603 KB against 512 KB of its own markup, ratio 1.18,
  versus 0.71 for the same content as client props. The App Router always embeds an RSC payload and
  for rendered markup it serializes every element and class string, so the conversion would have
  made the page heavier. Abandoned and recorded in `docs/PLAN.md`; the plan's step 3 was brought
  forward instead.
- The feed is now paged on the server at article boundaries, about 60 fragments per page, never
  splitting an article. Focus and filtered views stay unpaged. `?page=all` keeps the whole law on
  one page for in-document searching, with a way back.
- Table-of-contents navigation crosses pages via `page=of:<stableId>`, resolved server-side.
- Measured: default feed 1262 KB to 375 KB, props 525 KB to 165 KB, DOM elements 3356 to 1476.

Two base-path defects, both found by verification rather than by review:

- Search results and change permalinks were built as `${pathname}?${query}`. These are raw
  `<a href>` values; Next does not prepend the base path to them and `usePathname()` returns the
  path without it. On production every one of the 93 such links on a search page sent the reader
  out of the application. This predated the refactor. Fixed via `withBasePath()`.
- The opposite mistake then appeared in the new cross-page navigation: `router.push()` was given an
  already-prefixed href and produced `/63fz/63fz`. Router navigation must take the bare pathname.
  Both directions are now documented in `reader-view.ts` and guarded by tests that inspect the
  component source.

Verified locally:

- `pnpm run typecheck`, `pnpm run lint`, `pnpm test` (110 tests: 109 passed, DB integration skipped
  without a database), `pnpm run build`.
- Rendered fragments compared before and after for feed, focus and search views: identical ids in
  identical order. Browser checks: search, navigating from a search result, change filters,
  pagination back and forth, cross-page table-of-contents navigation, `page=all` and the way back,
  the mobile drawer with Escape, zero axe-core violations, no client-side errors.

Deployment status:

- Not deployed as part of this task. No migrations; an ordinary code release.

## 2026-07-29. Cross-References, Editorial Draft Pipeline, Accessibility, Plan Hygiene

Assessment that started the work: the public production reader carries 0 published plain-language
explanations, expert comments, recommendations, issues, or proposed revisions across all 29
articles / 422 fragments; only 12 of 43 change transitions have a published explanation. The
platform is built, the reader-facing editorial content is not.

Point 17, cross-references (v1):

- Added `src/lib/law-references.ts`, extracting references to other federal laws from a fragment's
  official text: number, date, and the act title when the official wording quotes it. Nothing is
  looked up outside the law text; self-references are dropped; duplicates collapse to the
  occurrence carrying the title.
- Wired the result into `ReaderFragment.references` and rendered it inside the official-text block,
  so structure distinguishes it from editorial material.
- Verified against the real production text: 13 unique referenced acts, 8 with official titles.
- Deliberately generates no outbound link: `publication.pravo.gov.ru` does not answer over HTTPS
  from this environment and `makeSafeSourceLink` accepts `https:` only. Recorded in `docs/PLAN.md`
  as an unmet acceptance criterion rather than papered over.

Editorial draft pipeline (point 16 groundwork):

- Added `pnpm law:import:drafts` (`scripts/import-editorial-drafts.ts`). Status `draft` and origin
  `ai_assisted` are hardcoded; the script cannot publish, submit for review, or modify existing
  rows. Dry-run by default, `--write` to apply, validates stableIds against the current version,
  and skips fragments that already carry an ai-assisted draft.
- Added `content/editorial-drafts/63fz-article-13.json` with drafts for the three most overloaded
  article 13 fragments, plus a README stating that these are structural restatements without legal
  interpretation and what the reviewing expert must do.
- Verified on a local database: created once, skipped on re-run, all rows `draft`/`ai_assisted`
  with no author; a freshly started server with an empty snapshot cache serves none of the draft
  text publicly.

Accessibility (point 18, automated part):

- Ran axe-core over the reader at 1440px and 390px and over the admin login. One serious violation:
  table-of-contents type labels used `slate-400`, roughly 2.6:1 against white, below the 4.5:1
  threshold for 11px text. Moved to `slate-500`.
- Escape now closes the mobile navigation drawer, which previously needed a pointer.
- Re-ran the audit: zero violations on all three views; focus outlines verified visible.

Plan hygiene:

- `docs/PLAN.md` gaps had drifted: it still claimed a single shared admin password with no expert
  accounts or audit log (delivered in point 14), claimed no AI-draft-to-publication workflow
  (delivered in point 15), and said five migrations where there are seven. Corrected, and replaced
  two vague gaps with measured facts (editorial coverage, ~1.55 MB page weight).

Verified locally:

- `pnpm run typecheck`, `pnpm run lint`, `pnpm test` (`79` tests: 78 passed, DB integration skipped
  without a database), `pnpm run build`.

Deployment status:

- Deployed runtime release `/home/openclaw/services/63fz-legal-tech/releases/8955cd4` on
  2026-07-29 after GitHub Actions run `30456130943` and the full local validation suite passed.
- Before deployment, production audit found newly published advisories affecting Next.js
  `16.2.10` and transitive Sharp/PostCSS versions. Commit `8955cd4` upgraded the runtime to Next.js
  `16.2.12`, Sharp `0.35.0`, and PostCSS `8.5.18`; the final production audit reports no known
  vulnerabilities.
- Candidate preflight on `127.0.0.1:3926` returned HTTP 200 for `/63fz`, redirected
  unauthenticated admin/export requests to `/63fz/admin/login`, served a sampled static asset,
  showed the official-text cross-reference block, used production data, and exposed none of the
  article 13 draft text.
- Switched `current` from `97ad8aa` to `8955cd4` and restarted
  `63fz-legal-tech.service`. Production `/63fz`, the filtered article 18 URL, `/`, and
  `/pdf-signing/` return HTTP 200; admin/export redirects remain correct; `DEMO DATA` and article
  13 draft text are absent; the service is active with `NRestarts=0`.
- Browser verification at 390px confirmed that the mobile table of contents opens, locks body
  scrolling, and closes on Escape. Loading the article 13 drafts remains a separate, explicit
  operator step and was not performed during this code deployment.

## 2026-07-19. Public Reader UI Refresh, Stage 1

- Replaced the oversized public page header with a compact sticky app bar (brand, DEMO marker,
  law-version selector); removed the "Открыть закон" scroll button; `page.tsx` now renders only
  `LawReader`.
- Made the reader sidebar an off-canvas drawer on mobile widths (overlay, close button, closes on
  TOC/search navigation, body scroll lock); on desktop it remains a sticky column under the app
  bar. Law text now starts immediately under the app bar on phones.
- Typography: official law text and fragment titles use a system serif stack (`.law-text`,
  Georgia/Times), 17px with 1.75 line height and a 70ch measure, separating official text from UI
  chrome and editorial material.
- Replaced printed raw `#63fz.…` anchor links with a hover/focus "§ ссылка" copy-link button
  (clipboard write with hash fallback, "Скопировано" state, stableId in the tooltip). Increased
  fragment/change scroll margins for the sticky bar.
- Collapsed version metadata into a one-line strip: status pill (emerald current / amber
  historical), effective date, source link, source-check date; long notes moved to a small footnote
  line; removed the four-tile metadata grid; the comparison summary now shows in the sidebar only
  for historical versions.
- Semantic change-history colors: `introduced` switched from blue to emerald; diff word highlights
  now use rose for "Было" and emerald for "Стало" instead of uniform yellow.
- Stage 2 (dark theme, Ctrl+K search overlay) is deliberately deferred and recorded in
  `docs/PLAN.md` outside the functional readiness sequence.

Verified locally:

- `pnpm run typecheck`, `pnpm run lint`, `pnpm test` (`65` tests: 64 passed, DB integration test
  skipped without a database), `pnpm run build`.
- Production build served locally with a seeded database; Playwright screenshots at 1440px and
  390px confirm the sticky bar, serif law text, compact metadata strip, and working mobile drawer
  (open/close, overlay). Note: `next dev` with stale chunks broke hydration during checks; the
  production build behaves correctly.

Deployment status:

- Deployed release `/home/openclaw/services/63fz-legal-tech/releases/97ad8aa` on 2026-07-19 after
  GitHub Actions run `29684195795` and the full local validation suite passed.
- Candidate preflight on `127.0.0.1:3925` returned HTTP 200 for `/63fz`, redirected
  unauthenticated admin/export requests to `/63fz/admin/login`, served a sampled static asset, and
  used production data rather than the DEMO fallback.
- Switched `current` from `d993356` to `97ad8aa` and restarted `63fz-legal-tech.service`.
- Production verification: public reader and filtered article 18 URL return HTTP 200, the compact
  app bar/mobile-TOC markup is present, admin redirects to login, `/` and `/pdf-signing/` remain
  HTTP 200, `DEMO DATA` is absent, and the service is active/running with `NRestarts=0`.

## 2026-07-16. Editorial Workflow And AI-Draft Safeguards

- Added explicit `draft`, `in_review`, `published`, and `unpublished` editorial states. Direct
  status selection is removed; every edit resets the material and its prior review to draft.
- Added permanent `human`/`ai_assisted` provenance and reviewed-content SHA-256 values. AI origin
  cannot be downgraded by editing and only `published` rows enter public reader queries.
- Publication is restricted to the responsible named expert after five explicit confirmations:
  factual accuracy, sources, official/editorial scope, law version, and personal responsibility.
- Added practical recommendations as a separate expert contribution type and public reader block.
- Added expert assignment and the same review lifecycle to change explanations; administrators may
  assign, edit, unpublish, or delete but cannot accept responsibility and publish for the expert.
- Added a role-filtered editorial queue, contribution previews, correction/unpublish controls,
  transition audit events, pure workflow tests, and DB-backed assertions that review/unpublished
  content never leaks publicly.
- Verified the complete seven-migration chain, workflow suite, and public-leak assertions against
  CI PostgreSQL in GitHub Actions run `29507642687`.
- Created and restored the pre-migration custom dump
  `/home/openclaw/backups/63fz-legal-tech/20260716T144129Z-before-point15-editorial-workflow/fz63_legal_tech.dump`
  (547561 bytes; SHA-256
  `ca18b1e8f18462daf13860b673ede5cfaeeaaa99a2b91fb90494deb95e177239`); counts and deterministic
  hashes matched across all eleven application tables.
- Applied `20260716150000_add_editorial_review_workflow` using `fz63_migrator`. Production reports
  7/7 migrations, no schema drift, and operations preflight `PASS` for eleven runtime tables.
- Candidate verification used a temporary expert and AI-assisted explanation: creation, preview,
  and submission to `in_review` worked, while both candidate and live public readers excluded it.
  The temporary contribution and expert were removed before release switching.
- Deployed release `/home/openclaw/services/63fz-legal-tech/releases/d993356`; the service is
  active/running with `NRestarts=0`. Public reader, filtered article 18, root, and `/pdf-signing/`
  return 200; unauthenticated editorial routes redirect to login; real admin login reaches admin,
  review queue, change history, and expert management with HTTP 200.

## 2026-07-16. Expert Accounts, Authorship, Roles, And Moderation

- Added invitation-only editorial accounts with the minimal `admin`/`expert` role set, active and
  disabled states, salted scrypt password hashes, and signed sessions.
- Kept the environment-backed administrator as a recovery/bootstrap identity; there is no public
  registration, reader account, recovery email, or public thread feature.
- Bound expert display name/professional title to authored explanations and comments. Profile
  changes synchronize public attribution and invalidate the reader cache; public reader data never
  selects usernames or password hashes.
- Enforced authorization in server actions: experts create/publish/edit only their own explanations
  and comments; administrators retain issues, proposals, change explanations, deletion, export,
  expert management, and moderation.
- Added expert contribution preview, account management, disable/reset controls, and a recent audit
  view. Audit events contain actors, object IDs, and status transitions but no passwords or full
  contribution text.
- Added focused role/password tests and extended the PostgreSQL integration test to prove public
  attribution and private-account-field non-disclosure.
- Fixed successful/error/logout and authorization redirects emitted by server actions to include the
  configured base path; a real progressive-form login had exposed the old `/admin` redirect as a
  404 outside `/63fz`.
- Verified all six migrations from an empty isolated PostgreSQL database; the DB integration suite
  passed 60/60 and `migrate diff` reported no difference. The scratch DB was removed.
- Created and test-restored the pre-migration custom dump
  `/home/openclaw/backups/63fz-legal-tech/20260716T103510Z-before-point14-editorial-accounts/fz63_legal_tech.dump`
  (534819 bytes; SHA-256
  `949c1d74df813727c676bcdacccf2146428d70fe5990b3e6c5c5415e30227c3b`); counts and hashes matched
  all nine pre-existing application tables.
- Applied `20260716120000_add_editorial_accounts` with `fz63_migrator`. Production is at six of six
  migrations with no drift; operations preflight is `PASS` across eleven runtime tables. Existing
  table counts and pre-existing-column hashes remained unchanged.
- Candidate authorization checks proved: environment admin can access users/export; an isolated
  temporary expert can access the editor but is redirected away from users/change administration,
  sees no admin-only issue/proposal/delete controls, and was removed after verification.
- Deployed application commits `0c56e12` and follow-up redirect fix `94854f4`; final production
  release is `/home/openclaw/services/63fz-legal-tech/releases/94854f4`. Real progressive-form admin
  login redirects to `/63fz/admin`, then admin and user-management pages return 200.
- GitHub Actions runs `29491230940` and `29491997179` passed. Final service state is active/running,
  `NRestarts=0`; public reader and filtered article 18 return 200 without demo data, unauthenticated
  admin/users redirect to login, and neighboring `/` and `/pdf-signing/` return 200.

## 2026-07-16. Migration, Backup, And Rollback Hardening

- Audited production PostgreSQL 18.4: all four historical migration schemas were present, but
  `_prisma_migrations` was absent and ownership was split between `postgres` and `fz63_app`.
- Created a full custom-format backup at
  `/home/openclaw/backups/63fz-legal-tech/20260716T094801Z-point13-migration-reconciliation/fz63_legal_tech.dump`
  (545052 bytes; SHA-256
  `07e6db1267f18938124975cbecf87bd887203dfa34cf69d2b631f73fd0299de7`).
- Restored the backup into an isolated scratch database; row counts and deterministic content hashes
  matched for all nine application tables. Removed the scratch database after verification.
- Added dedicated non-superuser/non-createdb/non-createrole login `fz63_migrator`, stored its URL
  only in server-side mode-600 `.env.migrations`, transferred database/schema-object ownership to
  it, and restricted runtime `fz63_app` to schema usage plus table CRUD without schema creation.
- Baseline-recorded the four previously manually applied migrations with `prisma migrate resolve
  --applied`; no historical migration SQL was changed.
- Found two schema-drift-only long index names caused by PostgreSQL 63-byte identifier truncation;
  added and applied `20260716100000_normalize_long_index_names` to rename them to Prisma's expected
  names.
- Verified the complete five-migration chain from an empty isolated database; `prisma migrate
  status` is current and `prisma migrate diff` reports no difference in both scratch and production.
- Added `pnpm run db:ops:check` plus focused tests and CI coverage. Production preflight reports
  five of five migrations, consistent ownership, nine runtime tables, and `PASS`.
- Verified application data hashes remained identical to the pre-change backup record; production
  service stayed active with `NRestarts=0`; public reader and filtered article 18 route returned 200,
  admin redirected to login, and neighboring `/` and `/pdf-signing/` routes returned 200.

## 2026-07-16. Product-Owner Interview And Functional Scope

- Recorded the product-owner interview in `docs/PRODUCT-USE.md`.
- Defined the primary readers as lawyers, electronic-signature specialists, certification-authority
  employees, experts, and commercial staff who need to find and understand 63-FZ rather than merely
  access its text.
- Defined invited experts as a contributor audience whose named explanations and comments must be
  readable without crowding out official law text.
- Ranked the core jobs: find an article plus a short explanation; let experts write explanations;
  let experts comment; combine text/commentary/version history; follow references to other acts.
- Named article 13 as the next editorial pilot because its current certification-authority/e-signature
  wording is especially difficult to read.
- Made attributable expert accounts, moderation, and AI-draft safeguards mandatory readiness work.
- Moved migration/backup/rollback hardening ahead of the expert-account schema change.
- Kept analytics, feedback dashboard, search/payload changes evidence-gated and scheduled amendment
  monitoring last.

## 2026-07-13. Reader Cache Invalidation Verified On The Host

- Ran the read-only PrivateTmp experiment on production (separate operator session):
  - `63fz-legal-tech.service` has `PrivateTmp=no`; unit uses
    `WorkingDirectory=/home/openclaw/services/63fz-legal-tech/current` and
    `EnvironmentFile=/home/openclaw/services/63fz-legal-tech/.env.production`;
  - after a shell `touch` of `/tmp/63fz-legal-tech-reader-cache.invalidate`, the service view
    (`/proc/<MainPID>/root/tmp`) shows the identical mtime.
- Conclusion: CLI imports do invalidate the running server's reader cache; no service restart is
  required after imports for this reason.
- Updated `docs/OPERATIONS.md` and `docs/PLAN.md` to record the verified status and keep the
  re-check instructions for future unit-configuration changes.

## 2026-07-13. Base Path, Integration Tests, And Documentation Hardening

- Made the application base path configurable at build time:
  - added `src/lib/base-path.ts` with validated `NEXT_PUBLIC_BASE_PATH` normalization
    (default `/63fz`, empty or `/` serves from the root, unsafe values fall back to the default);
  - `next.config.ts` `basePath`, admin page links, the markdown-export login redirect, and the
    admin session cookie path now go through the shared helper instead of hardcoded `/63fz`;
  - added `tests/base-path.test.ts`.
- Deduplicated amendment-monitor constants: the script now imports `PUBLIC_LAW_SLUG` and
  `PUBLIC_VERSION_STATUSES` from `src/lib/law-scope.ts` (with an explicit `.ts` extension for
  `node --experimental-strip-types`); enabled `allowImportingTsExtensions` in `tsconfig.json`.
- Added the first DB-backed integration test
  (`tests/reader-publication.integration.test.ts`, opt-in via `INTEGRATION_DATABASE_URL`):
  - seeds a real PostgreSQL database with published/draft versions, editorial content, and change
    explanations for the `63fz` law;
  - asserts the public reader lists only public versions, exposes only published/confirmed/accepted
    editorial content, marks draft change explanations as unpublished, falls back to the current
    version when a draft version is requested, and still serves historical published versions;
  - skips itself when `INTEGRATION_DATABASE_URL` is unset, so plain `pnpm test` needs no database;
  - CI now provisions a disposable PostgreSQL service database, runs `prisma migrate deploy`, and
    executes the suite with the variable set.
- Documentation:
  - added `docs/STABLE-ID.md` — the stable fragment ID format and parser invariants;
  - added `docs/OPERATIONS.md` — deploy/rollback/backup/migration runbook reconstructed from this
    log, including the reader-cache marker systemd `PrivateTmp` caveat (unverified on the host);
  - added `CLAUDE.md` for coding-agent sessions;
  - updated `README.md` and `docs/PLAN.md` (point 16 raised to P1 and gated before any schema
    change; base-path configurability recorded; integration-test layer recorded; PrivateTmp check
    added to point 12; recommendation order adjusted).

Verified locally:

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`51` tests: 50 passed, integration test skipped without a database)
- `INTEGRATION_DATABASE_URL=... pnpm test` against a disposable local PostgreSQL
  (`51` tests passed, including the integration test)
- `pnpm run build`
- `next.config.ts` base path override check: `NEXT_PUBLIC_BASE_PATH=/other/path/` resolves to
  `/other/path`.

Deployment status:

- Not deployed as part of this task; changes are code/CI/documentation only and take effect with
  the next release build.

## 2026-05-24

- Created public GitHub repository `code-agent-43824/63fz-legal-tech`.
- Completed read-only reconnaissance of `mescheryakov.pro` on VDSina.
- Selected isolated deployment approach: separate app service behind Caddy `/63fz` route.
- Added project rules and step plan.

Next safe step: scaffold the Next.js application with `basePath: "/63fz"`.

## Step 1. Application Skeleton

- Added a minimal Next.js, TypeScript, and Tailwind application.
- Configured `next.config.ts` with `basePath: "/63fz"`.
- Added a public scaffold page with clearly marked DEMO DATA, table of contents, stable fragment anchors, and a two-column original/commentary layout.
- Verified:
  - `npm run typecheck`
  - `npm run lint`
  - `npm run build`
  - local dev server responds at `http://127.0.0.1:3630/63fz`
  - generated asset URLs are under `/63fz/_next/...`

Known issue:

- `npm audit` reports a moderate transitive `postcss` advisory through current stable Next.js `16.2.6`. The suggested npm fix downgrades Next to `9.3.3`, so it is not acceptable. Revisit when a stable patched Next.js release is available.

Next safe step: add database, Prisma schema, migrations, and idempotent DEMO DATA seed.

## Step 2. Database And Prisma

- Added Docker Compose definition for local PostgreSQL on `127.0.0.1:5439`.
- Added Prisma 6 schema for:
  - `Law`
  - `LawVersion`
  - `LawFragment`
  - `PlainExplanation`
  - `ExpertComment`
  - `Issue`
  - `ProposedRevision`
- Added generated initial SQL migration.
- Added idempotent seed script with explicit DEMO DATA only.
- Verified:
  - `npx prisma format`
  - `npx prisma generate`
  - `npm run typecheck`
  - `npm run lint`
  - `npm run build`

Local limitation:

- Docker is not installed on the current OpenClaw host, so the PostgreSQL container and migration execution could not be run locally here. The schema was validated and the SQL migration was generated with Prisma. Full migration/seed execution must be verified on the deployment host or another environment with Docker/PostgreSQL.

Next safe step: connect the public reader to seeded database content instead of hard-coded demo fragments.

## Step 3. Public Reader Data Source

- Moved reader content loading into `src/lib/law-data.ts`.
- Added Prisma-backed loading for the current `63fz` law version, including published explanations, expert comments, active issues, and proposed revisions.
- Kept a DEMO DATA fallback when `DATABASE_URL` is absent, so local builds remain deterministic before database provisioning.
- Marked the page as dynamic because production reader data is database-backed.
- Disabled generated typed route imports in `next.config.ts` to prevent `next-env.d.ts` from flipping between dev and build output.
- Verified:
  - `npm run typecheck`
  - `npm run lint`
  - `npm run build`
  - local HTTP check at `/63fz`

Next safe step: implement minimal admin authentication and protected admin shell before adding write forms.

## Step 4. Admin Authentication Shell

- Added password-based admin login at `/63fz/admin/login`.
- Added signed httpOnly cookie session scoped to `/63fz`.
- Added protected `/63fz/admin` shell with fragment list and content counters.
- Added `ADMIN_PASSWORD` guard: login is blocked when the password is unset or left as the example value.
- Did not add write endpoints yet.
- Verified:
  - `npm run typecheck`
  - `npm run lint`
  - `npm run build`
  - unauthenticated `/63fz/admin` redirects to `/63fz/admin/login`

Next safe step: add protected edit pages and CRUD server actions for explanations, expert comments, issues, and proposed revisions.

## Step 4. Fragment CRUD Forms

- Added protected `/63fz/admin/fragments/[id]` page.
- Added read-only original text display for a fragment.
- Added protected server actions for create, update, and delete operations on:
  - plain explanations
  - expert comments
  - issues / disputed places
  - proposed revisions
- Every write action checks admin authentication and refuses to run without `DATABASE_URL`.
- Verified:
  - `npm run typecheck`
  - `npm run lint`
  - `npm run build`
  - unauthenticated fragment edit URL redirects to `/63fz/admin/login`

Next safe step: run the database migration and seed in an environment with PostgreSQL, then verify the full admin create/update/delete flow against real database rows.

## Deployment Constraint

- VDSina host has about 853 MiB free on `/` and no Docker/Podman in PATH.
- Installing Docker plus pulling images is risky on this disk size.
- Existing `/home/openclaw/runtime/node/bin/node` is available, so the first safe deployment path is a Next.js standalone build behind a systemd user service and Caddy `/63fz` proxy.
- This first deployment can expose the public DEMO DATA reader and protected admin shell, but database-backed writes still require PostgreSQL provisioning.

## First Production Deploy

- Built a Next.js standalone artifact from commit `b6ac34c`.
- Deployed it to VDSina under `/home/openclaw/services/63fz-legal-tech/releases/b6ac34c`.
- Added and started user service `63fz-legal-tech.service` on `127.0.0.1:3011`.
- Backed up Caddy config before editing:
  - `/home/openclaw/backups/63fz-legal-tech/20260524T201644Z/mescheryakov.pro.caddy`
  - `/home/openclaw/backups/63fz-legal-tech/20260524T201739Z-fix-63fz-route/mescheryakov.pro.caddy`
- Added Caddy proxy handles for `/63fz` and `/63fz/*`.
- Verified:
  - `https://mescheryakov.pro/63fz` returns 200 and renders the DEMO DATA reader.
  - `/63fz/_next/static/...` assets return 200.
  - unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
  - existing root `https://mescheryakov.pro/` still returns 200 and contains the original site title.
  - existing `https://mescheryakov.pro/pdf-signing/` still returns 200.
  - `63fz-legal-tech.service` is active with `NRestarts=0`.

Remaining deployment gap:

- This is a public scaffold deployment without PostgreSQL connected. Database-backed admin writes, migrations, seed, search, and export are still pending.

## Database Production Connection

- Installed minimal PostgreSQL 18 on VDSina without Docker.
- Created database `fz63_legal_tech` and app role `fz63_app`.
- Applied the initial SQL migration.
- Loaded idempotent DEMO DATA seed into PostgreSQL.
- Stored app secrets in `/home/openclaw/services/63fz-legal-tech/.env.production` with mode `600`.
- Updated `63fz-legal-tech.service` to load `EnvironmentFile=/home/openclaw/services/63fz-legal-tech/.env.production`.
- Granted the app role access to the migrated tables and restarted the service.
- Verified:
  - public `/63fz` reads DEMO DATA from PostgreSQL;
  - `/63fz/admin` login works with the generated admin password;
  - authenticated admin fragment list loads database rows;
  - protected server action created a published plain explanation in the database;
  - service remains active with `NRestarts=0`.

Follow-up fix:

- Updated the public reader to display all published plain explanations for a fragment, not only the first one, so admin-created explanations are visible.
- Redeployed commit `9fea551` to VDSina and restarted `63fz-legal-tech.service`.
- Verified public HTTPS page shows a published explanation created through the admin form.
- Current production state:
  - `https://mescheryakov.pro/63fz` returns 200.
  - `https://mescheryakov.pro/63fz/admin` redirects to login when unauthenticated.
  - existing root site and `/pdf-signing/` still return 200.
  - PostgreSQL is active; current DEMO DATA counts are 3 law fragments and 2 plain explanations.
  - root filesystem is tight at about 94% used after PostgreSQL installation.

## 2026-05-31. Build Hygiene And Status Docs

- Added automatic Prisma Client generation to the package lifecycle:
  - `postinstall` runs `prisma generate`;
  - `build` runs `prisma generate` before `next build`.
- Updated README current status from the initial planning/scaffolding note to the deployed database-backed DEMO DATA scaffold state.

Why:

- A clean dependency install can leave generated Prisma Client types unavailable until `prisma generate` runs.
- The production build should be reproducible from a clean checkout without a hidden manual Prisma step.

Verified:

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run build`

Next safe step: implement the verified current 63-FZ import pipeline with source metadata, stable fragment IDs, checksums, dry-run reporting, and change-match data needed for the future version timeline.

## 2026-05-31. Current 63-FZ Text Import

- Added `scripts/import-63fz.ts` for reproducible import of the current consolidated 63-FZ text from a recorded source.
- Added `pnpm law:import:63fz` command.
- Added source-audit fields to `LawVersion`:
  - `sourceName`
  - `sourceRetrievedAt`
  - `sourceHtmlSha256`
  - `sourceTextSha256`
- Generated and reviewed a dry-run report before writing production data:
  - source: `Контур.Норматив`
  - source URL: `https://normativ.kontur.ru/document?documentId=504436&moduleId=1`
  - revision date: `2025-07-31`
  - effective date: `2026-03-01`
  - normalized law text SHA-256: `d2ff78b2b0d56f835238fd92dfd891fe247d24ca0fc09103f96b855d6cffa291`
  - parsed fragments: 30 total, including preamble and 29 articles
  - article sequence: `1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 16.1, 17, 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 18, 18.1, 18.2, 19, 20`
  - parser warnings: none
- Backed up the production PostgreSQL database before import:
  - `/home/openclaw/backups/63fz-legal-tech/20260531T155524Z/fz63_legal_tech_before_import.sql`
- Applied the source-audit migration on production PostgreSQL.
- Imported the current version into production database as `63fz-current-2025-07-31` and set it as `Law.currentVersionId`.

Verified:

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run build`
- production DB current version has 30 imported fragments and the expected normalized text checksum
- `https://mescheryakov.pro/63fz` returns 200 and renders the imported law text; `DEMO DATA` is no longer present in the public HTML
- existing `https://mescheryakov.pro/` and `https://mescheryakov.pro/pdf-signing/` still return 200
- `63fz-legal-tech.service` remains active/running with `NRestarts=0`

Current limitation:

- The imported production fragments are preamble + article-level fragments. The article text is exact consolidated text from the source after removing editorial amendment notes, but deeper part/point/paragraph splitting remains the next parser refinement before timeline-aware comment inheritance.

## 2026-06-01. Detailed Fragment Import

- Refined `scripts/import-63fz.ts` to parse the current source into a hierarchy:
  - law preamble/root
  - articles
  - numbered parts
  - points
  - unnumbered paragraphs
- The importer now records parent stable IDs, preserves existing fragment rows through upsert where stable IDs match, and deletes only obsolete fragments for the imported version.
- Added dry-run verification that detailed fragments reconstruct exactly the same normalized law text as the article-level import.
- Updated the public reader to hide aggregate article rows when detailed child fragments exist, avoiding duplicated article text on the public page.

Verified dry-run from the recorded source:

- normalized law text SHA-256: `d2ff78b2b0d56f835238fd92dfd891fe247d24ca0fc09103f96b855d6cffa291`
- detailed reconstruction SHA-256: `d2ff78b2b0d56f835238fd92dfd891fe247d24ca0fc09103f96b855d6cffa291`
- detailed reconstruction matches normalized text: yes
- fragment count: 381
- article count: 29
- type counts: law 1, article 29, part 126, point 204, paragraph 21
- warnings: none

Verified locally:

- `pnpm law:import:63fz -- --source-file .import/63fz-current/source.html --dry-run`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run build`

Production update:

- Backed up PostgreSQL before the detailed import:
  - `/home/openclaw/backups/63fz-legal-tech/20260601T094719Z/fz63_legal_tech_before_detailed_import.sql`
- Imported the detailed current version into production with the same normalized text checksum.
- Deployed standalone release `81689a6` to `/home/openclaw/services/63fz-legal-tech/releases/81689a6`.
- Restarted `63fz-legal-tech.service`.

Production verification:

- production DB has 381 fragments for `63fz-current-2025-07-31`
- production type counts: law 1, article 29, part 126, point 204, paragraph 21
- `sourceTextSha256` remains `d2ff78b2b0d56f835238fd92dfd891fe247d24ca0fc09103f96b855d6cffa291`
- sample order is correct: article 1 paragraph at 1001, article 2 paragraph at 2001, article 2 point 1 at 2002
- `https://mescheryakov.pro/63fz` returns HTTP 200, contains detailed fragment anchors, and does not contain `DEMO DATA`
- existing `https://mescheryakov.pro/` and `https://mescheryakov.pro/pdf-signing/` still return HTTP 200
- `63fz-legal-tech.service` is active with `NRestarts=0`

## 2026-06-01. Fragment Navigation And Admin Filters

- Reworked `/63fz/admin` for the detailed 381-fragment import:
  - article filter
  - fragment type filter
  - text/title/stableId search
  - article-grouped list instead of one long flat table
  - indentation by stable fragment depth
  - text snippets for faster editor scanning
- Added per-fragment metadata to admin list loading so the UI can search and group without a schema change.
- Made the public table of contents more compact:
  - sticky/scrollable desktop TOC
  - article-level entries link to the first visible detailed fragment
  - part entries are shown compactly
  - point-level entries are hidden from the TOC to avoid a 381-line navigation wall

Verified:

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run build`
- deployed standalone release `089051d`
- `63fz-legal-tech.service` is active with `NRestarts=0`
- `https://mescheryakov.pro/63fz` returns HTTP 200, keeps detailed anchors, has compact part labels, and does not contain `DEMO DATA`
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`
- existing root site and `/pdf-signing/` still return HTTP 200
- temporary published explanation on `63fz.article_2.point_1` appeared on the public page, then was deleted and verified absent

## 2026-06-01. Tree TOC And Reader Modes

- Replaced the flat public reader navigation with a client-side tree:
  - law root
  - articles
  - parts
  - points
  - paragraphs where present
- Added expand/collapse controls for the public table of contents.
- Added two public reading modes:
  - `Лента`: keeps the full law on one page and scrolls to the selected fragment.
  - `Фокус`: shows only the selected tree node and its descendants.
- Stores focus mode state in the URL through `mode=focus&node=...`, so focused views can be shared by link.
- Extended reader data with `stableId` and `parentStableId` metadata for fragments and TOC items without changing the database schema.

Verified locally:

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run build`
- local `next start` smoke check for `/63fz`, confirming the rendered page includes `Лента`, `Фокус`, `Раскрыть всё`, and the tree reader text.

Production update:

- Deployed standalone release `d21d42e`.
- `63fz-legal-tech.service` is active/running with `NRestarts=0`.
- `https://mescheryakov.pro/63fz` returns HTTP 200, includes the tree reader UI, keeps detailed fragment anchors, and does not contain `DEMO DATA`.
- Focus URL check passed for `https://mescheryakov.pro/63fz?mode=focus&node=63fz.article_2`.
- Browser automation check confirmed:
  - expanding article 2 reveals its child paragraph/point nodes
  - switching to focus mode updates the URL
  - selecting article 2 in focus mode renders only `63fz.article_2...` fragments
- Existing root site and `/pdf-signing/` still return HTTP 200.
- Unauthenticated `/63fz/admin` still redirects to `/63fz/admin/login`.

## 2026-06-11. Version Switcher And Safer TOC Controls

- Started the version-history layer without a schema migration; the existing `Law` and `LawVersion`
  models already support multiple law versions.
- Added a public version selector to the left reader panel.
- Demo versions are filtered out of the public version selector after the real law import.
- The reader can now load a requested version through the `version` URL parameter while preserving
  `mode` and `node`.
- Added fragment comparison against the current version:
  - unchanged fragments can reuse current-version commentary;
  - changed fragments are marked and do not inherit current commentary automatically;
  - fragments missing from the current version are marked as deleted in the current version.
- Added change summary counters for non-current selected versions.
- Reworked the public left panel controls:
  - version choice, reader mode, expand/collapse actions, and the tree are visually separated;
  - expand/collapse buttons have larger hit targets;
  - the expand/collapse button only toggles a branch;
  - the branch label only selects or scrolls to that fragment.
- Extended the importer so old revisions can be imported as separate versions:
  - `--version-id`
  - `--revision-date`
  - `--effective-date`
  - `--no-set-current`
- Dry-run reports now include a comparison summary against the current database version when
  `DATABASE_URL` is available.

Verified locally:

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run build`

Production deployment:

- Deployed commit `679a372` to `/home/openclaw/services/63fz-legal-tech/releases/679a372`.
- Candidate preflight on a temporary loopback port returned HTTP 200 for `/63fz`.
- Switched `/home/openclaw/services/63fz-legal-tech/current` to the new release and restarted the
  user service.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200.
- unauthenticated `https://mescheryakov.pro/63fz/admin/changes?article=18` redirects to
  `/63fz/admin/login`.
- authenticated `/63fz/admin/changes?article=18` renders introduced/deleted labels, including
  `63fz.article_18.part_2.point_8`, and shows the empty "Было" side for an introduced fragment.
- public focus URL for `63fz.article_18.part_2.point_8` renders the introduced history label,
  default introduced-reason placeholder, and the introduced notarial power-of-attorney text.
- an older article 18 focus URL renders the new "Введено" summary count.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-08. 457-FZ Article 18 Granular Explanations

- Replaced the temporary aggregate article 18 draft for Federal Law No. 457-FZ with granular
  published explanations on the introduced fragments.
- Production backup before data writes:
  `/home/openclaw/backups/63fz-legal-tech/20260708T192410Z-before-457-granular-explanations/`.
- Added 3 `published` explanations for the 2023-08-15 to 2023-09-01 transition:
  - `63fz.article_18.part_1.point_ru4`: new identification data for a branch/representative
    office of a foreign legal entity;
  - `63fz.article_18.part_2.point_8`: notarized power of attorney for the head of such branch or
    representative office;
  - `63fz.article_18.part_2_2.point_4`: register extract from the state register of accredited
    branches and representative offices of foreign legal entities.
- Deleted the old draft aggregate record `manual-article18-457-article-20260708` on
  `63fz.article_18`.

Verified:

- article 18 explanations are now `published = 9`, with no article 18 drafts;
- all 3 public focus URLs render `введено`, Federal Law No. 457-FZ, and the official publication
  source link;
- authenticated `/63fz/admin/changes?article=18&q=457` finds exactly the granular stable IDs and
  no aggregate `63fz.article_18` record;
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-08. Complete Article 18 Change Explanations

- Audited article 18 after introduced/deleted transition support was deployed.
- Remaining meaningful granular gaps:
  - `63fz.article_18.part_2.point_6`: 521-FZ technical renumbering of the foreign organization
    tax-registration item from lettered `б)` to numbered item `6)`;
  - `63fz.article_18.part_2.point_ru2`: the old lettered `б)` item removed from the current
    structure because the same requirement is now item `6)`;
  - `63fz.article_18.part_1.paragraph_1`: 94-FZ introduced the state body data item;
  - `63fz.article_18.part_1.point_3`: 94-FZ extended representative identification to state
    bodies from the article 8 part 6 list.
- Added 4 `published` explanations for those transitions.
- Production backup before data writes:
  `/home/openclaw/backups/63fz-legal-tech/20260708T195702Z-before-final-article18-explanations/`.
- Added commit `2047453` to hide aggregate article-level duplicates in `/63fz/admin/changes` when
  the same version pair has child transitions. This keeps article-level transitions available for
  true article-only changes, but removes noisy duplicates such as article 18.
- Deployed commit `2047453` to `/home/openclaw/services/63fz-legal-tech/releases/2047453`.

Verified:

- local `pnpm run typecheck`, `pnpm run lint`, and `pnpm run build` passed before deploy;
- candidate preflight on a temporary loopback port returned HTTP 200 for `/63fz`;
- article 18 now has `published = 13` explanations and no drafts;
- authenticated `/63fz/admin/changes?article=18&status=missing` returns no transitions;
- authenticated article 18 admin search for `521` finds both `point_6` and `point_ru2`;
- public focus URLs for the 4 final granular transitions render the expected 521-FZ/94-FZ
  explanations;
- `https://mescheryakov.pro/63fz` returns HTTP 200;
- `63fz-legal-tech.service` is active with `NRestarts=0`;
- `/home/openclaw/services/63fz-legal-tech/current` points to release `2047453`.
- local production smoke check for `/63fz?mode=focus&node=63fz.article_1&version=test`, confirming
  the page renders the version selector, reader modes, and expand/collapse controls.
- importer dry-run against the saved current source HTML:
  - 381 fragments
  - detailed reconstruction SHA-256 matches the normalized law text SHA-256
  - warnings: none

Note:

- 2026-06-11 follow-up: imported the previous Контур.Норматив revision as a separate non-current
  version:
  - source URL: `https://normativ.kontur.ru/document?moduleId=1&documentId=501137`
  - version id: `63fz-revision-2025-04-21`
  - revision date: `2025-04-21`
  - effective date: `2025-09-01`
  - source HTML SHA-256: `94c2226875581f9559c03e44492cb35f9abb5d87ff55a291829566ec356f24a7`
  - normalized text SHA-256: `71ad9c2c760cf159b6c84c71ce981eab5cbe0f1e90a860fa8be0113129ac9274`
  - fragment count: 381
  - comparison with current: unchanged 375, changed 6, added 0, deleted 0
  - warnings: none
- Backup before production write:
  `/home/openclaw/backups/63fz-legal-tech/20260611T135349Z-before-previous-version-import/fz63_legal_tech_before_previous_version.sql`
- Current version remained `63fz-current-2025-07-31`.
- Public verification after import:
  - version selector shows both real revisions and no `DEMO DATA`;
  - `https://mescheryakov.pro/63fz?version=63fz-revision-2025-04-21` renders the previous revision;
  - visible reader fragments show `без изменений` and `изменено` badges;
  - `63fz-legal-tech.service` did not need a restart for this data-only import.

## 2026-06-11. Fragment Change History Placeholders

- Added computed per-fragment change history across all loaded non-demo law versions.
- The history layer uses stable fragment IDs and compares consecutive version texts in effective-date order.
- For changed transitions, the reader now shows:
  - the previous and new revision labels;
  - short `Было` / `Стало` snippets around the first changed text area;
  - a placeholder for the reason of the change;
  - a placeholder for the purpose and practical meaning of the change.
- Unchanged transitions are not rendered per fragment to keep the 381-fragment feed readable.
- No schema migration was added yet; editor-written change rationale can be modeled later once the
  placeholder wording and workflow are validated.

Verified:

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run build`

## 2026-06-24. Four More Historical Revisions

- Imported four additional Контур.Норматив states as separate non-current `LawVersion` rows:
  - `documentId=485991`, revision `2024-12-28`, effective `2025-01-08`,
    version `63fz-revision-2024-12-28-effective-2025-01-08`, 379 fragments,
    normalized text SHA-256 `c5528c147197e9a5de9a46df3c5b31e916a8fed890a5a8c8c5c0c70fb5b2f62a`;
  - `documentId=474287`, revision `2023-08-04`, effective `2024-08-05`,
    version `63fz-revision-2023-08-04-effective-2024-08-05`, 379 fragments,
    normalized text SHA-256 `bb495144518210ef81a7507d6e5b12c0196884a819c0afb25318bd3ac1daeaea`;
  - `documentId=455153`, revision `2023-08-04`, effective `2023-09-01`,
    version `63fz-revision-2023-08-04-effective-2023-09-01`, 377 fragments,
    normalized text SHA-256 `0ed3a40fe1317122d696bb59d030c6cf3ef759e59480da60d7983f5b4d847064`;
  - `documentId=453947`, revision `2023-08-04`, effective `2023-08-15`,
    version `63fz-revision-2023-08-04-effective-2023-08-15`, 372 fragments,
    normalized text SHA-256 `fec8e4db4ecffd9d695a1e10ebdf54d6e7aac0e4da9d455907503d69553b9e0e`.
- Versions sharing the same revision date use the effective date in their IDs to avoid collisions.
- Fixed importer normalization so HTML entities such as `&quot;` are decoded before checksumming,
  storage, and comparison. Also accepted both `Д. МЕДВЕДЕВ` and `Д.МЕДВЕДЕВ` source formatting in
  the final-signature validation.
- Re-imported the current and already loaded previous revision through the same normalized parser,
  preserving fragment IDs and attached commentary:
  - current text SHA-256:
    `0141476474ffc4249e018aecc61b6c54d9cda64930b8d93bb07e411b97aa646b`;
  - previous `2025-04-21` text SHA-256:
    `779f1c823fd9607d99a0d1d85381a058bc712ca990f148fb21321bf6a0494b6e`.
- Comparison against the normalized current version:
  - effective `2025-01-08`: unchanged 358, changed 21, added 0, deleted 2;
  - effective `2024-08-05`: unchanged 349, changed 29, added 1, deleted 3;
  - effective `2023-09-01`: unchanged 345, changed 31, added 1, deleted 5;
  - effective `2023-08-15`: unchanged 326, changed 45, added 1, deleted 10.
- Production backup before writes:
  `/home/openclaw/backups/63fz-legal-tech/20260624T204857Z-before-four-older-revisions/`.
- Production now contains six real versions; `currentVersionId` remains
  `63fz-current-2025-07-31`.
- Multi-transition history is now exercised by real data. For example, `63fz.article_18` has three
  changed transitions across the imported chronology.

Verified:

- every dry run and write reconstructed the normalized full text exactly and reported no warnings;
- no duplicate version IDs or duplicate `(lawVersionId, stableId)` rows were created;
- existing commentary counts remained unchanged;
- public selector shows all six real states with both revision and effective dates;
- oldest focus URL returns HTTP 200 and renders history blocks and explanation placeholders;
- `/63fz`, `/`, and `/pdf-signing/` return HTTP 200;
- unauthenticated `/63fz/admin` redirects to `/63fz/admin/login`;
- public HTML contains no `DEMO DATA` and no encoded `&quot;` comparison artifacts;
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-06-29. Change Explanation Storage And Admin Editor

- Added `FragmentChangeExplanation` storage for editorial notes about a concrete fragment transition:
  - `stableId`;
  - `fromVersionId`;
  - `toVersionId`;
  - reason, purpose, practical meaning, source links;
  - draft/published status.
- The unique key is `(stableId, fromVersionId, toVersionId)`, so notes survive fragment row
  replacement during future re-imports as long as stable IDs and law version IDs remain unchanged.
- Added protected `/63fz/admin/changes`:
  - filters by article, status, and search query;
  - lists only real changed transitions computed from loaded law versions;
  - shows `Было` / `Стало` snippets;
  - lets an admin create, update, publish, draft, or delete the explanation for a transition.
- Public fragment history now renders published saved fields instead of placeholders and keeps
  placeholders only for empty fields.

Verified locally:

- `pnpm prisma format`
- `pnpm prisma generate`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run build`

Next safe step: apply the new migration on production, deploy the release, and verify the admin
change editor plus public rendering against the live database.

Production deployment:

- Commit `ef71020` deployed to `/home/openclaw/services/63fz-legal-tech/releases/ef71020`.
- Production database backup before migration:
  `/home/openclaw/backups/63fz-legal-tech/20260629T083731Z-before-change-explanations/fz63_legal_tech_before_change_explanations.sql`
- Applied the migration on production. The app role created the table and indexes; PostgreSQL owner
  added the two `LawVersion` foreign keys because the app role does not own `LawVersion`.
- Switched `/home/openclaw/services/63fz-legal-tech/current` to the new release and restarted the
  user service.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200.
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- authenticated `https://mescheryakov.pro/63fz/admin/changes?article=18` returns HTTP 200 and
  contains the new history editor markers.
- `https://mescheryakov.pro/63fz?mode=focus&node=63fz.article_18` returns HTTP 200 and renders the
  public change-history fields.
- `FragmentChangeExplanation` exists and initially contains 0 rows.
- `63fz-legal-tech.service` is active/running with `NRestarts=0`.

## 2026-07-08. Article 18 Change Explanation Pilot

- Filled the first production `FragmentChangeExplanation` records for article 18.
- Production backup before data writes:
  `/home/openclaw/backups/63fz-legal-tech/20260708T060014Z-before-article18-explanations/`.
- Researched and linked the changing laws:
  - Federal Law No. 457-FZ of 2023-08-04: foreign legal entity branch/representative office
    certificate data and verification materials;
  - Federal Law No. 521-FZ of 2024-12-28: replacement of 149-FZ biometric references with the
    special 572-FZ biometric identification framework;
  - Federal Law No. 94-FZ of 2025-04-21: qualified certificates for state bodies listed in the new
    article 8 part 6 information resource.
- Wrote 7 article 18 explanation records:
  - 6 `published` granular records:
    - `63fz.article_18.part_1.point_1` for the 521-FZ biometric reference update;
    - `63fz.article_18.part_1.point_3` for the 521-FZ representative identification update;
    - `63fz.article_18.part_1.point_4` for the 521-FZ cryptographic tools reference update;
    - `63fz.article_18.part_1.point_2` for the 94-FZ state body applicant update;
    - `63fz.article_18.part_1_1.point_2` for the 94-FZ verification resource update;
    - `63fz.article_18.part_3` for the 94-FZ "под расписку или" clarification.
  - 1 `draft` aggregate record on `63fz.article_18` for the 457-FZ change.
- Pilot finding: the current change editor shows the 457-FZ additions only as a changed aggregate
  `article` transition. The newly introduced nested items are not represented as first-class
  "introduced fragment" transitions, so the public reader does not have a good place to show that
  explanation yet.

Verified:

- article 18 explanation count is now `draft = 1`, `published = 6`;
- public focus URL for `63fz.article_18.part_1.point_1` renders the 521-FZ explanation and source
  text, while the 457-FZ draft is not exposed publicly;
- public focus URL for `63fz.article_18.part_3` renders the 94-FZ explanation and source link;
- unauthenticated `/63fz/admin/changes?article=18` still redirects to `/63fz/admin/login`;
- `/63fz` returns HTTP 200;
- `63fz-legal-tech.service` is active with `NRestarts=0`.

Next safe step: add explicit support for introduced/deleted fragment transitions in the change
history model before trying to publish the 457-FZ article 18 explanation.

## 2026-07-08. Introduced And Deleted Change Transitions

- Added computed change transition types for neighboring law versions:
  - `changed` when a stable fragment exists in both versions and normalized text differs;
  - `introduced` when a stable fragment appears in the newer version;
  - `deleted` when a stable fragment disappears in the newer version.
- No database migration was needed. Existing `FragmentChangeExplanation` keys already use
  `stableId + fromVersionId + toVersionId`, which also identifies introduced and deleted
  transitions.
- Updated `/63fz/admin/changes` to label transition type and show empty-side snippets for
  introduced/deleted fragments.
- Updated the public reader history to render introduced/deleted badges and appropriate
  placeholders for reason, purpose, and practical meaning.
- Added an "Введено" count to the non-current version comparison summary.

Verified locally:

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run build`

## 2026-07-10. Security Hardening

- Implemented the first security hardening stage while keeping the current single administrative
  account model.
- Removed the unsafe `AUTH_SECRET` fallback for session signing. Admin session signing now fails
  closed when `AUTH_SECRET` is missing, example-valued, or shorter than the configured minimum.
- Added stronger `ADMIN_PASSWORD` checks: missing, example-valued, and too-short passwords are
  rejected before login can succeed.
- Added in-memory admin login rate limiting for the standalone Node process.
- Added an admin logout server action and visible logout buttons in the admin fragment list,
  fragment editor, and change editor.
- Tightened admin session cookie settings to `httpOnly`, `secure` in production, `sameSite:
  strict`, `/63fz` path, and eight-hour lifetime. Logout clears the cookie on the same path.
- Added basic security headers in `next.config.ts` and disabled `X-Powered-By`.
- Hardened public reader status filtering:
  - plain explanations: `published`;
  - expert comments: `published`;
  - issues: `confirmed`;
  - proposed revisions: `accepted`;
  - change explanations were already filtered to `published`.
- Added server-side validation for admin form enum values, record IDs, stable IDs, field length
  limits, and `https://`-only source-link protocols.
- Added required delete confirmations for fragment editorial records and change explanations.
- Updated `docs/PLAN.md` to mark the single-admin-account security hardening pass complete.
- Code commit: `7c01eab` (`feat: harden admin security`).

Verified locally:

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run build`

Production deployment:

- Verified production secret shape without printing secret values: `ADMIN_PASSWORD` and
  `AUTH_SECRET` are present, long enough, and not example-like.
- Deployed release `7c01eab` to
  `/home/openclaw/services/63fz-legal-tech/releases/7c01eab`.
- Candidate preflight on `127.0.0.1:3911` returned HTTP 200 for `/63fz`; `/63fz/admin/login`
  returned the expected security headers and no `X-Powered-By` header.
- Switched `/home/openclaw/services/63fz-legal-tech/current` to release `7c01eab` and restarted
  `63fz-legal-tech.service`.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200.
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- `https://mescheryakov.pro/63fz/admin/login` returns the configured security headers and no
  `X-Powered-By` header.
- authenticated `/63fz/admin` returns HTTP 200 and renders the logout control plus admin navigation.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-10. Lightweight Tests And CI

- Implemented the lightweight testing and CI stage without adding a heavy browser or PostgreSQL
  test dependency.
- Added `pnpm test` using Node's built-in test runner through `tsx --test`.
- Added `pnpm run prisma:validate` with a dummy `DATABASE_URL`, so schema validation does not need
  a running database.
- Added pure policy/helper modules to make critical behavior easy to test:
  - `src/lib/change-history.ts` for `introduced` / `changed` / `deleted` classification;
  - `src/lib/auth-policy.ts` for admin secret validation;
  - `src/lib/publication-policy.ts` for public reader status rules.
- Refactored existing runtime code to use those helpers without changing the public route shape.
- Exported importer parsing/reconstruction helpers behind a safe direct-run guard so tests can load
  them without running the importer CLI.
- Added 13 fast tests:
  - change-transition classification and whitespace normalization;
  - auth-secret and admin-password policy;
  - public status policy excluding draft/internal states;
  - importer fixture/golden test for stable IDs and reconstruction;
  - no-database smoke fallbacks for public reader and admin fragments.
- Added `.github/workflows/ci.yml` for pushes and pull requests:
  - install with frozen lockfile;
  - Prisma schema validation;
  - typecheck;
  - lint;
  - fast tests;
  - production build.
- Added `packageManager: pnpm@11.5.0` and fixed the workflow setup order so pnpm is installed
  before setup-node enables pnpm caching.
- Updated `README.md` and `docs/PLAN.md` to reflect the now-available test command and completed
  lightweight CI stage.
- Code/test commit: `3c3fb60` (`test: add lightweight ci checks`).
- CI workflow fix commit: `83013c3` (`ci: install pnpm before node cache`).

Verified locally:

- `pnpm install --frozen-lockfile`
- `pnpm run prisma:validate`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`13` tests passed)
- `pnpm run build`

CI verification:

- GitHub Actions run `29086993264` completed successfully on `master` with install, Prisma
  validation, typecheck, lint, fast tests, and production build.

Production deployment:

- Deployed runtime release `3c3fb60` to
  `/home/openclaw/services/63fz-legal-tech/releases/3c3fb60`.
- Candidate preflight on `127.0.0.1:3912` returned HTTP 200 for `/63fz`; `/63fz/admin/login`
  returned the expected security headers and no `X-Powered-By` header.
- Switched `/home/openclaw/services/63fz-legal-tech/current` to release `3c3fb60` and restarted
  `63fz-legal-tech.service`.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200 and contains the expected public marker.
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- `https://mescheryakov.pro/63fz/admin/login` returns security headers and no `X-Powered-By`.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-10. Hide Empty Editorial Sections

- Implemented the public reader cleanup for empty editorial sections.
- Public reader data now returns only editorial blocks with real public content:
  - plain-language explanations only when published rows exist;
  - expert comments only when published rows exist;
  - issue/dispute blocks only when confirmed rows exist;
  - proposed revisions only when an accepted row exists.
- Removed generated "Пока не добавлено" / "Пояснение пока не добавлено" placeholder cards from
  both database-backed reader data and the no-database demo fallback.
- The reader now shows one selected-scope empty state only when the visible selection has no
  supplemental content at all.
- Fragments without change history, commentary notices, or editorial blocks render as a single-column
  law-text row instead of an empty right-hand commentary column.
- Kept change-history rendering intact, so article 18 change explanations still have a right-hand
  side panel where relevant.
- Updated `docs/PLAN.md` to mark the empty editorial sections stage complete.
- Added a smoke assertion that no-database reader fallback returns no placeholder editorial blocks.
- Code commit: `5460da4` (`feat: hide empty editorial sections`).

Verified locally:

- `pnpm run prisma:validate`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`13` tests passed)
- `pnpm run build`

CI verification:

- GitHub Actions run `29095838836` completed successfully on `master`.

Production deployment:

- Deployed release `5460da4` to
  `/home/openclaw/services/63fz-legal-tech/releases/5460da4`.
- Candidate preflight on `127.0.0.1:3913` returned HTTP 200 for `/63fz`; `/63fz/admin/login`
  returned expected security headers and no `X-Powered-By`; public HTML did not contain
  "Пока не добавлено".
- Switched `/home/openclaw/services/63fz-legal-tech/current` to release `5460da4` and restarted
  `63fz-legal-tech.service`.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200 and contains the expected public marker.
- public HTML no longer contains "Пока не добавлено".
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- `https://mescheryakov.pro/63fz/admin/login` returns security headers and no `X-Powered-By`.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-10. Reader Query Optimization And Cacheable Snapshot

- Implemented the first public reader query optimization pass.
- Recorded the pre-change production baseline after the empty-section cleanup:
  - `/63fz` HTML size: `1,334,284` bytes.
  - Approximate HTML tag count: `3,307`.
  - Repeated baseline TTFB: about `1.00-1.11s`.
- Changed public reader data loading so it no longer loads all versions with all fragments and all
  editorial relations on each request:
  - the initial law query now loads current version metadata and version metadata only;
  - the selected version fragments are loaded separately;
  - current version fragments are loaded only when a non-current selected version needs comparison;
  - change history uses minimal fragment fields for stable IDs visible on the selected reader screen;
  - change explanations are filtered by visible stable IDs and published status.
- Added an in-process public reader snapshot keyed by selected version and an explicit marker file.
- Added snapshot invalidation after fragment editorial writes, change explanation writes, and
  `scripts/import-63fz.ts --write`.
- Kept admin pages outside the public reader snapshot cache.
- Added fallback behavior where a temporary database failure after a successful read serves the last
  in-process snapshot for that selected version.
- Added `tests/reader-cache.test.ts` for explicit marker invalidation behavior.
- Code commit: `6566d4c` (`feat: optimize public reader data loading`).

Verified locally:

- `pnpm run prisma:validate`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`14` tests passed)
- `pnpm run build`

CI verification:

- GitHub Actions run `29096724725` completed successfully on `master`.

Production deployment:

- Deployed release `6566d4c` to
  `/home/openclaw/services/63fz-legal-tech/releases/6566d4c`.
- Candidate preflight on `127.0.0.1:3914` returned HTTP 200 for `/63fz`; `/63fz/admin/login`
  returned expected security headers and no `X-Powered-By`; public HTML did not contain
  "Пока не добавлено".
- Switched `/home/openclaw/services/63fz-legal-tech/current` to release `6566d4c` and restarted
  `63fz-legal-tech.service`.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200 and contains the expected public reader output.
- First request after restart: `1,334,284` bytes, TTFB about `1.37s`.
- Warmed snapshot requests: `1,334,284` bytes, TTFB about `0.26-0.37s`.
- public HTML still does not contain "Пока не добавлено".
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- `https://mescheryakov.pro/63fz/admin/login` returns security headers and no `X-Powered-By`.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-10. Search Across Law Text And Change History

- Implemented the lightweight public reader search stage.
- Added `src/lib/reader-search.ts` for pure in-reader search over already-public `ReaderData`.
- Search covers:
  - original law text, titles, and stable IDs;
  - public editorial blocks that are already allowed into the reader data;
  - published change-history explanations;
  - safe source-link labels and URLs.
- Added a sidebar search form using the `q` URL parameter.
- Search results show concise type labels, fragment title, and an excerpt.
- Result links open `mode=focus&node=<stableId>#<fragmentAnchor>` while preserving the selected law
  version.
- Kept this stage intentionally lightweight: no external search service, no new database index, no
  ranking tuning, and no advanced filters/change permalinks yet.
- Added `tests/reader-search.test.ts` covering law text, public editorial blocks, change history,
  short queries, and no-result behavior.
- Code commit: `49a419e` (`feat: add public reader search`).

Verified locally:

- `pnpm run prisma:validate`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`18` tests passed)
- `pnpm run build`

CI verification:

- GitHub Actions run `29099638617` completed successfully on `master`.

Production deployment:

- Deployed release `49a419e` to
  `/home/openclaw/services/63fz-legal-tech/releases/49a419e`.
- Candidate preflight on `127.0.0.1:3916` returned HTTP 200 for `/63fz` and
  `/63fz?q=457-%D0%A4%D0%97`; search HTML contained "Найдено:", "История изменений", "457-ФЗ",
  and `mode=focus` result links.
- Switched `/home/openclaw/services/63fz-legal-tech/current` to release `49a419e` and restarted
  `63fz-legal-tech.service`.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200 and contains the public search UI.
- `https://mescheryakov.pro/63fz?q=457-%D0%A4%D0%97` returns HTTP 200 and contains matching
  change-history results with focus-mode links.
- public HTML still does not contain "Пока не добавлено".
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- `https://mescheryakov.pro/63fz/admin/login` returns security headers and no `X-Powered-By`.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-10. Public Freshness And Source Metadata

- Implemented the public source/freshness metadata pass.
- Extended public reader data with safe selected-version metadata:
  - current vs historical version status;
  - effective date;
  - source name;
  - safe `https:` source link;
  - `sourceRetrievedAt` as the current source-check timestamp.
- Added `src/lib/source-links.ts` to normalize and deduplicate safe `https:` source links.
- Changed public change-history rendering so `FragmentChangeExplanation.sourceLinks` is parsed into
  safe clickable links instead of printing raw source text.
- Marked law text fragments as "Официальный текст" and kept editorial/change-history side panels
  visually separate.
- Displayed consolidated sources, such as `Контур.Норматив`, as consolidated law-text sources; the
  official publication links remain attached to change explanations where editorial cards provide
  official URLs.
- Did not add a migration. A distinct "last checked for newer amendments" timestamp remains future
  monitoring/import work if it must differ from `LawVersion.sourceRetrievedAt`.
- Added `tests/source-links.test.ts` for safe source-link parsing.
- Code commit: `826f34b` (`feat: show reader source metadata`).

Verified locally:

- `pnpm run prisma:validate`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`16` tests passed)
- `pnpm run build`

CI verification:

- GitHub Actions run `29097637969` completed successfully on `master`.

Production deployment:

- Deployed release `826f34b` to
  `/home/openclaw/services/63fz-legal-tech/releases/826f34b`.
- Candidate preflight on `127.0.0.1:3915` returned HTTP 200 for `/63fz`; public HTML contained
  "Дата начала действия", "Источник текста", "Дата проверки источника", "Официальный текст",
  `https://normativ.kontur.ru`, and `publication.pravo.gov.ru`.
- Switched `/home/openclaw/services/63fz-legal-tech/current` to release `826f34b` and restarted
  `63fz-legal-tech.service`.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200.
- public HTML contains source/freshness metadata and official/change-history source links.
- public HTML still does not contain "Пока не добавлено".
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- `https://mescheryakov.pro/63fz/admin/login` returns security headers and no `X-Powered-By`.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-11. Improved Diff View, Filters, Permalinks, And Feedback

- Implemented the v1 improved change-review pass.
- Added shared `src/lib/text-diff.ts` so changed transitions can carry highlighted word ranges
  instead of only broad before/after snippets.
- Public reader change history now has:
  - URL filters for article, version pair, change type, published explanation presence, and source
    presence;
  - stable concrete change links encoded as `stableId..fromVersionId..toVersionId`;
  - selected-change highlighting after a page refresh;
  - cleaner filtered change screens that suppress unrelated editorial cards.
- Added anonymous public feedback buttons for each change: `Полезно`, `Непонятно`, and `Ошибка`.
- Added `ChangeFeedback` storage with a salted client hash, unique per-kind votes, and a short
  in-process rate limit. Raw IP/user-agent values are not stored.
- Extended `/63fz/admin/changes` filters with change type, source presence, and version-pair fields.
- Added `tests/text-diff.test.ts`; fast suite now has `20` tests.

Verified locally:

- `pnpm run prisma:validate`
- `pnpm run prisma:generate`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`20` tests passed)
- `pnpm run build`

Production deployment:

- Code commit `1b8cedd` (`feat: improve change review workflow`) was pushed to `master`.
- Production DB backup before the feedback migration:
  `/home/openclaw/backups/63fz-legal-tech/20260711T053001Z-before-change-feedback/fz63_legal_tech_before_change_feedback.sql`
- Applied migration `20260711052000_add_change_feedback` manually because this production database
  has no `_prisma_migrations` history table from prior manual migrations.
- Deployed release `1b8cedd` to
  `/home/openclaw/services/63fz-legal-tech/releases/1b8cedd`.
- Candidate preflight on `127.0.0.1:3917` returned HTTP 200 for `/63fz` and for
  `/63fz?changeArticle=18&changeType=introduced&changeStatus=published&changeSource=with`; the
  filtered HTML contained history controls, concrete change links, and feedback buttons.
- Switched `/home/openclaw/services/63fz-legal-tech/current` to release `1b8cedd` and restarted
  `63fz-legal-tech.service`.

CI verification:

- GitHub Actions run `29141249965` completed successfully on `master`.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200 and contains the public history filter UI and
  feedback labels.
- `https://mescheryakov.pro/63fz?changeArticle=18&changeType=introduced&changeStatus=published&changeSource=with`
  returns HTTP 200 and contains filtered change-history content, `Ссылка`, and `Полезно`.
- `ChangeFeedback` exists in production.
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- `https://mescheryakov.pro/63fz/admin/login` returns security headers and no `X-Powered-By`.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-11. Amendment Monitoring And Confirmed Import

- Implemented the v1 safe amendment-monitoring and confirmed-import workflow.
- Added `pnpm law:monitor:63fz` through `scripts/monitor-63fz-amendments.ts`.
- The monitor:
  - fetches or reads the consolidated Контур.Норматив source;
  - parses `revisionsJSON` without UTC date shifting;
  - writes `state.json` and `latest-report.md`;
  - records the check timestamp, latest revision/effective date/documentId/source URL, source HTML
    checksum, previous check summary, and DB comparison when `DATABASE_URL` is available;
  - prints the next safe `pnpm law:import:63fz -- --dry-run ...` command;
  - never writes legal text to the database.
- Hardened `scripts/import-63fz.ts`:
  - `currentVersionId` is no longer changed by default;
  - changing current requires `--set-current --confirm-set-current <versionId>`;
  - every `--write` creates a `pg_dump` backup first;
  - the importer refuses to make an older effective version current.
- Added tests:
  - `tests/amendment-monitor.test.ts`;
  - `tests/import-confirmation.test.ts`.

Verified locally:

- `pnpm run prisma:validate`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`25` tests passed)
- `pnpm law:monitor:63fz -- --source-file .import/63fz-current/source.html --output-dir .import/amendment-monitor-test`
- `pnpm law:import:63fz -- --dry-run --source-file .import/63fz-current/source.html --import-dir .import/import-node-test --report-file .import/import-node-test/report.md`
- `pnpm run build`

Production deployment:

- Code commits:
  - `2e221c8` (`feat: add amendment monitor workflow`);
  - `97b2228` (`chore: run monitor without tsx`).
- Deployed release `97b2228` to
  `/home/openclaw/services/63fz-legal-tech/releases/97b2228`.
- Switched `/home/openclaw/services/63fz-legal-tech/current` to release `97b2228` and restarted
  `63fz-legal-tech.service`.

CI verification:

- GitHub Actions run `29141780693` completed successfully on `master`.
- GitHub Actions run `29141859523` completed successfully on `master`.

Production verification:

- Live monitor command on VDSina with production `DATABASE_URL` wrote:
  - `/home/openclaw/services/63fz-legal-tech/imports/amendment-monitor/state.json`;
  - `/home/openclaw/services/63fz-legal-tech/imports/amendment-monitor/latest-report.md`.
- Monitor verdict: no newer revision detected.
- Latest source revision: `2025-07-31`, effective `2026-03-01`, `documentId=504436`.
- Current DB version: `63fz-current-2025-07-31`.
- Latest source revision already imported: yes.
- `https://mescheryakov.pro/63fz` returns HTTP 200.
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-11. Markdown Export

- Implemented the protected Markdown export pass.
- Added `src/lib/markdown-export.ts` for deterministic Markdown generation from filtered export
  data.
- Added admin-only download route `/63fz/admin/export/markdown`.
- Added `pnpm law:export:markdown` through `scripts/export-63fz-markdown.ts` for server-side
  export to a file.
- Export output includes:
  - selected version metadata;
  - source name/link/check date and text checksum;
  - official law text by stable fragment;
  - public plain explanations;
  - public expert comments;
  - confirmed issues;
  - published change explanations with safe source links;
  - accepted proposed revisions in clearly separate blocks.
- Export output intentionally omits a generation timestamp so identical data produces identical
  Markdown.
- Export does not add a public endpoint.
- Added `tests/markdown-export.test.ts`; fast suite now has `26` tests.

Verified locally:

- `pnpm run prisma:validate`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`26` tests passed)
- `pnpm run build`

Production deployment:

- Code commits:
  - `e08df51` (`feat: add protected markdown export`);
  - `08ca7c9` (`fix: use relative export login redirect`).
- Deployed release `08ca7c9` to
  `/home/openclaw/services/63fz-legal-tech/releases/08ca7c9`.
- Candidate preflight on `127.0.0.1:3918` returned HTTP 200 for `/63fz`.
- Candidate unauthenticated `/63fz/admin/export/markdown` redirected to the relative
  `/63fz/admin/login` path.
- Candidate authenticated Markdown export returned HTTP 200 with
  `content-type: text/markdown; charset=utf-8` and attachment filename
  `63fz-63fz-current-2025-07-31.md`.
- Switched `/home/openclaw/services/63fz-legal-tech/current` to release `08ca7c9` and restarted
  `63fz-legal-tech.service`.

CI verification:

- GitHub Actions run `29142642282` completed successfully on `master`.
- GitHub Actions run `29142798924` completed successfully on `master`.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200.
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- unauthenticated `https://mescheryakov.pro/63fz/admin/export/markdown` redirects to
  `/63fz/admin/login`.
- authenticated `https://mescheryakov.pro/63fz/admin/export/markdown` returns HTTP 200 as a
  Markdown attachment named `63fz-63fz-current-2025-07-31.md`.
- A live export artifact was saved for verification at
  `/home/openclaw/services/63fz-legal-tech/imports/63fz-current-export.md`.
- Export size is about `392K` and contains metadata, source checksum, official text sections, and
  published change explanation sections.
- `https://mescheryakov.pro/63fz/admin/login` returns security headers and no `X-Powered-By`.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-11. Responsive Reader And Admin Usability Pass

- Implemented the core responsive overflow-hardening pass for the public reader and admin screens.
- Public reader changes:
  - reduced mobile page padding;
  - changed the desktop sidebar/content grid to `minmax(280px,340px) minmax(0,1fr)`;
  - changed fragment two-column cards to `minmax(0,1fr)` tracks;
  - added `min-w-0` to key grid/flex containers;
  - added `wrap-anywhere` handling for long stable IDs, version labels, source links, snippets,
    titles, and law text;
  - kept desktop reader structure intact.
- Admin changes:
  - reduced mobile page padding on fragment list, fragment editor, and change editor;
  - added wrapping for stable IDs, anchors, titles, version labels, snippets, and original text;
  - added `min-w-0` to form/card containers and form controls.
- Global CSS changes:
  - added `.wrap-anywhere` utility;
  - capped form controls at their container width;
  - clipped document-level horizontal overflow as a final guard.
- No product logic, database schema, import behavior, search behavior, or public data rules changed.

Verified locally:

- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`26` tests passed)
- `pnpm run build`
- OpenClaw browser smoke at `390px` on local `/63fz` demo fallback: `scrollWidth <= clientWidth`.
- OpenClaw browser smoke at `390px` on local `/63fz/admin/login`: `scrollWidth <= clientWidth`.

Production deployment:

- Code commit `4755ade` (`feat: harden responsive reader layouts`) was pushed to `master`.
- Deployed release `4755ade` to
  `/home/openclaw/services/63fz-legal-tech/releases/4755ade`.
- Candidate preflight on `127.0.0.1:3918` returned HTTP 200 for `/63fz`.
- Candidate unauthenticated `/63fz/admin` and `/63fz/admin/export/markdown` redirected to
  `/63fz/admin/login`.
- Switched `/home/openclaw/services/63fz-legal-tech/current` to release `4755ade` and restarted
  `63fz-legal-tech.service`.

CI verification:

- GitHub Actions run `29144142974` completed successfully on `master`.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200.
- Filtered live change URL
  `/63fz?changeArticle=18&changeType=introduced&changeStatus=published&changeSource=with`
  returns HTTP 200 and contains the responsive wrapping classes.
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- OpenClaw browser smoke checks on live production:
  - `390px` filtered public reader URL: document `scrollWidth` equals `clientWidth`, no
    document-level horizontal overflow;
  - `390px` `/63fz/admin/login`: no document-level horizontal overflow;
  - `390px` authenticated `/63fz/admin`: no document-level horizontal overflow;
  - `390px` authenticated `/63fz/admin/changes?article=18`: no document-level horizontal overflow;
  - `1280px` filtered public reader URL: no document-level horizontal overflow.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-12. Residual Correctness And Security Cleanup

- Fixed public reader snapshot caching:
  - normalized requested `version` values to the selected existing public version before cache use;
  - invalid version IDs now share the current-version cache entry instead of creating unbounded
    entries;
  - replaced the raw in-memory `Map` with a bounded LRU-style cache;
  - cache invalidation clears stale in-process entries when the marker changes;
  - fallback to the last successful snapshot remains limited to already-built public reader data.
- Hardened public change feedback:
  - validates feedback kind before write;
  - verifies both versions exist, belong to the same law, are public, and are an adjacent public
    transition;
  - verifies the stable ID exists in at least one side of the pair and that the transition is really
    `changed`, `introduced`, or `deleted`;
  - rejects unchanged, unknown, non-adjacent, and cross-law combinations;
  - bounds and prunes in-memory rate-limit buckets;
  - continues storing only salted client hashes, not raw IP or user-agent data.
- Fixed amendment monitor imported-version detection:
  - compares exact source identity by `moduleId`, `documentId`, `revisionDate`, and
    `effectiveDate`;
  - parses Контур source IDs from URLs so query parameter order does not matter;
  - avoids reporting an already imported exact latest source identity as newly available.
- Updated dependencies/workflow:
  - updated compatible Next.js packages to `16.2.10`;
  - added a focused `postcss` override to a patched `8.5.x`;
  - added `pnpm run security:audit`;
  - added `pretypecheck` so `pnpm run typecheck` regenerates Prisma Client before checking.
- Fixed standalone tracing for the reader cache marker by marking the runtime marker file operations
  as ignored for Turbopack tracing.
- Updated `README.md` and `docs/PLAN.md` for the accepted residual cleanup, v1-complete wording,
  revised future priorities, and current test-placement status.
- Added tests:
  - `tests/change-feedback.test.ts`;
  - additional reader-cache tests in `tests/reader-cache.test.ts`;
  - additional amendment-monitor source identity tests in `tests/amendment-monitor.test.ts`.

Verified locally:

- `pnpm install --frozen-lockfile`
- `pnpm run prisma:generate`
- `pnpm run prisma:validate`
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm test` (`38` tests passed)
- `pnpm run build`
- `pnpm audit --prod` (`No known vulnerabilities found`)
- production build no longer emits `Encountered unexpected file in NFT list`.
- `.next/standalone` does not contain top-level `tests`, `docs`, or `scripts` directories in the
  checked artifact.
- Prisma runtime files are still present in `.next/standalone`.

Production deployment:

- Initially not performed for the cleanup task because deployment was explicitly out of scope.
- On 2026-07-13, after explicit deployment approval, deployed release `b88885a` to
  `/home/openclaw/services/63fz-legal-tech/releases/b88885a`.
- Candidate preflight on `127.0.0.1:3921` returned HTTP 200 for `/63fz`, redirected
  unauthenticated `/63fz/admin` to `/63fz/admin/login`, and served a sampled `_next/static` asset.
- Switched `/home/openclaw/services/63fz-legal-tech/current` from release `4755ade` to `b88885a`
  and restarted `63fz-legal-tech.service`.

CI verification:

- GitHub Actions run `29195626908` completed successfully on `master` at commit `b88885a`.

Production verification:

- `https://mescheryakov.pro/63fz` returns HTTP 200.
- Filtered live change URL
  `/63fz?changeArticle=18&changeType=introduced&changeStatus=published&changeSource=with`
  returns HTTP 200 and contains expected article 18 change-history content.
- unauthenticated `https://mescheryakov.pro/63fz/admin` redirects to `/63fz/admin/login`.
- existing `https://mescheryakov.pro/` and `https://mescheryakov.pro/pdf-signing/` return HTTP 200.
- public `/63fz` does not contain `DEMO DATA`.
- `63fz-legal-tech.service` is active with `NRestarts=0`.

## 2026-07-13. Post-b888 Correctness Fixes

- Fixed reader cache fallback after database errors:
  - removed arbitrary newest-snapshot fallback from `BoundedMemoryCache`;
  - database-error fallback now returns only the exact already selected public version cache entry;
  - if version selection/normalization fails before a trustworthy selected version is known, the
    request fails instead of silently substituting another version.
- Hardened reader cache marker path handling:
  - marker paths are resolved through `node:path`;
  - allowed marker files must be inside `/tmp`, `/var/tmp`, or the current OS temp directory;
  - traversal outside those directories, sibling-prefix paths such as `/tmp-other/...`, and the temp
    directory itself are rejected back to the safe default marker.
- Scoped public change feedback to the public `63fz` law:
  - selected versions now include their law slug;
  - validation rejects transitions for other law slugs even if the version IDs and fragments are
    otherwise well formed.
- Unified public law-version chronology for reader/admin change history and feedback:
  `effectiveDate`, then `createdAt`, then `id`.
- Hardened Kontur source URL parsing:
  - accepts only `https://normativ.kontur.ru`;
  - requires present positive safe-integer `moduleId` and `documentId`;
  - malformed, missing, zero, negative, fractional, oversized, `http:`, foreign-host, and lookalike
    host URLs resolve to `null`.
- Updated `README.md` and `docs/PLAN.md` to match the implemented cache fallback, marker safety,
  feedback scope, shared version chronology, and Kontur URL parsing behavior.
- Release `b88885a` remains recorded as the prior deployed residual-cleanup release.

Verified locally:

- `pnpm install --frozen-lockfile`
- `pnpm run prisma:generate`
- `pnpm run prisma:validate`
- `pnpm run typecheck`
- `pnpm run lint`
- first `pnpm test` (`45` tests passed)
- second `pnpm test` (`45` tests passed)
- `pnpm run build`
- `pnpm audit --prod` (`No known vulnerabilities found`)
- production build did not emit `Encountered unexpected file in NFT list`.
- `.next/standalone` does not contain top-level `tests`, `docs`, or `scripts` directories in the
  checked artifact.

Deployment status:

- This fixing commit was approved for deployment in the same task and deployed after CI passed.

## 2026-07-16. Functional Readiness Roadmap Reordered

- Reworked the future roadmap around actual product readiness rather than amendment-monitoring
  automation.
- Moved scheduled amendment monitoring to the final roadmap point by project-owner decision; until
  then the existing CLI monitor is run manually when the owner reports a law change.
- Excluded hosting, final domain, canonical URL, SEO, and main-site integration from the functional
  readiness sequence.
- Set the new immediate order: intended-use scenarios, editorial coverage expansion, editorial
  quality/publication workflow, then import/migration/backup hardening.
- Kept feedback tooling, accessibility/usability fixes, search/performance work, and multi-user
  administration evidence-gated instead of treating them as automatic feature work.

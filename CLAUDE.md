@AGENTS.md

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

The line above imports the shared rules; nothing from them is restated here. This file holds only
what the rules and the code do not show for this project.

## What this is

Reader and editorial CMS for Russian Federal Law 63-FZ "On Electronic Signature": the official
text in every edition, split into fragments with stable IDs, cross-version change history, and
attributed expert explanations. Next.js 16 (App Router), TypeScript strict, Prisma 6, PostgreSQL,
Tailwind 4, pnpm. UI text is Russian. The product, its stages and the live state are in
`docs/ROADMAP.md`, `docs/PLAN.md` and `docs/STATUS.md`.

## Commands

```bash
pnpm install --frozen-lockfile   # postinstall runs prisma generate
docker compose up -d             # local PostgreSQL on 127.0.0.1:5439

pnpm run dev                     # dev server (page under the base path, /63fz by default)
pnpm run build                   # prisma generate && next build
pnpm run typecheck               # pretypecheck runs prisma generate
pnpm run lint
pnpm test                        # Node test runner via tsx over tests/**/*.test.ts
pnpm exec tsx --test tests/reader-cache.test.ts   # single test file
# DB integration test (opt-in; needs a DISPOSABLE migrated database, see README):
INTEGRATION_DATABASE_URL=postgresql://... pnpm test
pnpm run security:audit          # pnpm audit --prod
pnpm run db:ops:check            # migration state, ownership and privileges (needs DATABASE_URL)

pnpm run prisma:validate         # uses a hardcoded local DATABASE_URL, no DB needed
pnpm run prisma:migrate          # prisma migrate dev
pnpm run prisma:seed             # idempotent DEMO DATA seed

pnpm law:import:63fz -- --dry-run   # importer (always dry-run first)
pnpm law:monitor:63fz               # amendment monitoring, writes .import/ state and report
pnpm law:export:markdown            # deterministic Markdown export of the current version
pnpm law:import:drafts -- --dry-run # stage non-public ai-assisted editorial drafts
```

Done means: `pnpm run typecheck`, `pnpm run lint`, `pnpm test` and `pnpm run build` pass locally,
and the CI run for the pushed commit on `master` is green. CI (`.github/workflows/ci.yml`) runs
prisma:validate, typecheck, lint, security:audit, prisma migrate deploy, test (with the DB
integration test against a disposable database), db:ops:check and build.

## Deployment

- A push to `master` deploys to production (job `deploy-production`) once every check passes,
  unless the head commit message contains `[skip deploy]`. Put the tag in commits that do not
  change the running app (docs, CI-only, comments in scripts the release does not ship). The match
  is a plain substring over the whole message, body included, so never quote the tag in a commit
  that should deploy. There is no staging: a red `master` is a broken deploy.
- Any agent may deploy through CI. Work on the host itself — applying a migration, loading the
  article 13 drafts, systemd or Caddy changes, a manual rollback or a manual deploy — is only for
  the agent that holds the server keys; a cloud session has none.
- Migrations are never applied by the deploy. A release with an unapplied migration stops before
  the switch; the operator applies it by hand (`docs/OPERATIONS.md`) and re-runs the job.
- After a deploy, read the job log (success ends with `deployed <sha>`) and check the public
  reader and the neighbouring sites (`/`, `/pdf-signing/`). Then update `docs/STATUS.md`.
- `tests/deployment-pipeline.test.ts` guards the deploy gates with regexes on the script and the
  workflow source: change both together.

## What the code does not show

- **`stableId` is the identity of a fragment across editions.** Explanations and feedback reference
  it by string, not by foreign key, so a change to ID generation silently corrupts history. Read
  `docs/STABLE-ID.md` before touching the importer's ID generation. Addresses corrected once live on in
  `src/lib/renamed-norms.ts`, because links with them were shared.
- **A misprint of the source is corrected only through `SOURCE_CORRECTIONS`** in the importer, each with
  its basis, and never by editing rows: the next re-import would bring it back.
- **An editorial material belongs to the norm, not to the row its `fragmentId` names.** That row only
  records the wording the author had in view. Read materials through `src/lib/norm-materials.ts`; a
  query by `fragmentId` loses them all when the next edition becomes current.
- **Base-path trap, bitten in both directions.** `router.push()` / `router.replace()` take the
  bare pathname because Next prepends the base path; a raw `<a href>` must go through
  `buildReaderHref()` or it leaves the app. Never hardcode `/63fz`: use `src/lib/base-path.ts`.
  `tests/reader-view.test.ts` guards both directions. A server action redirects only through
  `redirectFromAction()`: Next prefixes the path for a fetch call but not for a plain form post.
- **What the reader shows is decided on the server.** Everything that selects the view is in the
  URL (`mode`, `node`, `q`, `page`, the `change*` filters); `src/lib/reader-view.ts` narrows the
  cached snapshot. Filtering in the client component ships the data a second time as hydration
  props.
- **Public visibility goes only through the constants** in `src/lib/publication-policy.ts` and
  `src/lib/law-scope.ts`. A reader query that filters statuses on its own can leak drafts.
- **Every write endpoint is auth-protected and checks the actor's `role`** through
  `src/lib/editorial-policy.ts`, never merely that someone is signed in. The one exception is the
  anonymous, rate-limited change feedback in `src/app/feedback-actions.ts`.
- **An editorial action never throws at the editor.** Wrap it in `editorialAction()`, render it with
  `ActionForm`, and refuse with a Russian `EditorialInputError`; a plain throw loses the typed text.
- **An editorial write names the content its form was opened with** (`src/lib/editorial-version.ts`,
  `openedVersion` of `ActionForm`) and is refused if the stored content differs. A new editable field
  must be added to `EDITED_FIELDS`, or a parallel edit of it is lost without a word.
- **The admin change list keeps the edition comparison in memory**, keyed by `LawVersion.updatedAt`.
  Fragments changed past the importer, without touching their edition, do not show up there.
- **The logout entry in `EditorialAuditLog` is what revokes the session** (`src/lib/auth.ts`).
- **The reader cache is in-process**, invalidated across processes by a marker file whose mtime the
  server compares on reads. A new write path that changes public reader content must invalidate
  it. Cross-process invalidation depends on the unit's `PrivateTmp=no` (`docs/OPERATIONS.md`).
  A snapshot also expires when the next edition takes effect: "not yet in force" labels and flags
  are computed when it is built (`src/lib/version-label.ts`).
- **Browsers revalidate the reader page by a version tag** (`src/proxy.ts`,
  `src/lib/reader-http-cache.ts`) and get 304 without a render. Anything new that changes the public
  page must change the tag too, and a page that differs between readers must not be tagged at all.
- **A new admin action needs a case in `tests/admin-access.integration.test.ts`**; the test fails on an
  exported action, a `"use server"` file or a route it does not know.
- **An edition takes effect by its date, not by import.** The importer refuses `--set-current` for
  an edition whose effective date is ahead, and such an edition does not become current on its
  own when the date comes: the operator re-runs the importer with `--set-current` then
  (`docs/OPERATIONS.md`, "Новая редакция закона"). Until that run `awaitsSwitch` in
  `src/lib/version-label.ts` makes the reader say that a newer edition is in force. The importer never
  goes back to an older edition: that is one SQL update plus the cache marker.
- **Without `DATABASE_URL` the app serves clearly marked DEMO DATA**, so builds stay deterministic.
  On production, `DEMO DATA` in the page means `DATABASE_URL` is missing or the database holds no
  public 63-FZ version with fragments; a database that does not answer gives an error page instead.
- **The DB integration test destroys and recreates the `63fz` law.** Point
  `INTEGRATION_DATABASE_URL` only at a disposable database.
- **Missing `@prisma/client` types** mean the client was not generated: `pnpm run prisma:generate`.
- `docs/import-63fz-current-report.md` is a saved importer report from 2026-05-31, not
  documentation: do not translate or edit it.

## Settled decisions

Do not reopen these on your own initiative; only the owner reverses them.

- **Push to `master` deploys, with no staging** (owner, 2026-12-03). Hence the green-trunk rule is
  what keeps production up.
- **The release is built in CI and shipped as an archive**, not built on the host: a full install
  is about 730 MB on a disk shared with PostgreSQL. The deploy does not install the systemd unit,
  whose exact contents are not in the repository.
- **Node.js and pnpm are not pinned**, only a Node floor in `engines.node` (owner, 2026-12-03).
  A new major can break CI without a change here; fix forward.
- **Migrations are applied by hand** with the dedicated `fz63_migrator` role, never by the deploy
  and never with the application role, after the backup, scratch restore and preflight that
  `docs/OPERATIONS.md` lists.
- **The importer never makes a version current by itself**: it needs an explicit confirmation flag
  and takes a database backup first. Legal text is never imported or published automatically.
- **Scheduled amendment monitoring is the last roadmap stage** (owner, 2026-07-16); until then the
  monitor is run by hand when the owner reports a change in the law.
- **The `/63fz` placement on `mescheryakov.pro` is a test one.** Hosting, the final domain,
  canonical URLs, SEO and integration with the main site are a separate launch project.
- **No outbound links from cross-references.** `publication.pravo.gov.ru` does not answer over HTTPS
  from the deployment environment and safe links are `https:` only; an unverified link shown as
  official is worse than none (`docs/JOURNAL.md`, 2026-07-29). Do not relax the https rule for it.
- **Server components are not adopted on the payload argument.** Measured, they made the page
  heavier (`docs/JOURNAL.md`, 2026-08-31); they may return only on measured client-side timing.
- **`?page=all` stays**: lawyers search the whole text with Ctrl+F.
- **Positional paragraph IDs are an accepted trade-off** (`docs/STABLE-ID.md`, invariant 3).
- **Reader UI stage 2 (dark theme, Ctrl+K search) is deferred by the owner** (2026-07-19); do not
  start it without an explicit request.
- **No focus trap in the mobile navigation drawer** — a deliberate simplification, to be noted in
  the manual accessibility pass.
- **No reader accounts, public registration, password-recovery email, public discussion threads
  or public export endpoint** (owner interview, `docs/PRODUCT-USE.md`).
- **Search is lightweight in-reader search**, and analytics, feedback tooling and performance work
  are done only when data shows a concrete problem (`docs/ROADMAP.md`, point 19).
- **Change feedback stores only salted client hashes**, never raw IP or user-agent values.
- **The security audit blocks CI.** If an unrelated upstream advisory blocks an urgent release,
  skip that step for the one run rather than ship an unreviewed override.
- **Example secrets are committed on purpose.** `.env.example` holds `change-me` values and the
  `prisma:validate` script a local `postgres:postgres` URL; both are local-development
  placeholders, and `src/lib/auth-policy.ts` rejects the example values at runtime.

## Departures from AGENTS.md

None.

## Version discipline

`package.json` `version` is not maintained. A release is identified by its git commit: the host
keeps it in `releases/<sha>`, and the deploy log ends with `deployed <sha>`. Migrations are named
by timestamp and never edited once recorded. Law editions are `LawVersion` rows whose IDs encode
the revision date (and the effective date where two editions share a revision date); the current
one is `Law.currentVersionId`.

## What the owner reviews

The owner accepts the visual result of the public reader by hand (`docs/ROADMAP.md`, point 18;
`docs/PRODUCT-USE.md`, minimum readiness). After a completed stage that changes how the reader
looks, pause for that review before starting the next stage. No other manual review has been
named.

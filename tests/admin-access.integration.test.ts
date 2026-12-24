import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { setSessionCookie, signSession, TEST_ADMIN_PASSWORD, toFormData } from "./support/admin-request";
import type { EditorialActionState } from "../src/app/admin/editorial-action";
import * as changeActions from "../src/app/admin/changes/actions";
import * as fragmentActions from "../src/app/admin/fragments/[id]/actions";
import * as sessionActions from "../src/app/admin/actions";
import * as userActions from "../src/app/admin/users/actions";
import { GET as exportMarkdown } from "../src/app/admin/export/markdown/route";
import { EDITORIAL_VERSION_FIELD } from "../src/lib/editorial-version-field";
import { formatEditorialVersion } from "../src/lib/editorial-version";
import { EDITORIAL_REVIEW_FIELD_NAMES } from "../src/lib/editorial-workflow";
import { prisma } from "../src/lib/prisma";
import { SESSION_MAX_AGE_SECONDS } from "../src/lib/session-token";

// Who may call which write of the admin area. The actions run for real, against a DISPOSABLE
// database (see README); only the request cookie is supplied by the test. Every form below is one
// that succeeds for the person who may send it, so a refusal is about the rights and nothing else.

const integrationDatabaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (integrationDatabaseUrl) {
  // Read when the first query runs, not on import.
  process.env.DATABASE_URL = integrationDatabaseUrl;
}
const skip = integrationDatabaseUrl
  ? false
  : "set INTEGRATION_DATABASE_URL to a disposable migrated database to run";

const LAW_SLUG = "access-tests";
const USER_PREFIX = "access-tests.";
const SIGNED_OUT = /Сессия закончилась/;

type Action = (state: EditorialActionState, formData: FormData) => Promise<EditorialActionState>;
type Role = "owner" | "stranger" | "admin";
type Fixture = Awaited<ReturnType<typeof createFixture>>;
type Case = {
  name: string;
  action: Action;
  /** Creates what the form is about and returns the form. */
  form: (fixture: Fixture) => Promise<Record<string, string>> | Record<string, string>;
  allowed: Role[];
  refusal?: RegExp;
};

const CHECKLIST = Object.fromEntries(
  Object.values(EDITORIAL_REVIEW_FIELD_NAMES).map((name) => [name, "yes"]),
);
const ISSUE = { type: "other", title: "Заголовок", description: "Описание", severity: "low", status: "hypothesis" };
const REVISION = { originalText: "Было", proposedText: "Стало", rationale: "Обоснование", status: "draft" };

const ONLY_ADMIN_MANAGES_USERS = /Управлять учётными записями может только администратор/;

const CASES: Case[] = [
  ...(["issue", "revision"] as const).flatMap((kind): Case[] => [
    {
      name: `create ${kind}`,
      action: fragmentActions.createContent,
      form: ({ fragmentId }) => ({ fragmentId, kind, ...(kind === "issue" ? ISSUE : REVISION) }),
      allowed: ["admin"],
      refusal: /Недостаточно прав/,
    },
    {
      name: `update ${kind}`,
      action: fragmentActions.updateContent,
      form: async (fixture) => ({
        ...(await createRecord(fixture, kind)),
        ...(kind === "issue" ? { ...ISSUE, title: "Правка" } : { ...REVISION, rationale: "Правка" }),
      }),
      allowed: ["admin"],
      refusal: /только собственные материалы/,
    },
    {
      name: `delete ${kind}`,
      action: fragmentActions.deleteContent,
      form: async (fixture) => ({ ...(await createRecord(fixture, kind)), confirmDelete: "yes" }),
      allowed: ["admin"],
      refusal: /может только администратор/,
    },
  ]),
  ...(["explanation", "comment"] as const).flatMap((kind): Case[] => [
    {
      name: `create ${kind}`,
      action: fragmentActions.createContent,
      form: ({ fragmentId, owner }) => ({ fragmentId, kind, text: "Новый текст", authorId: owner.id }),
      allowed: ["owner", "stranger", "admin"],
    },
    {
      name: `update ${kind}`,
      action: fragmentActions.updateContent,
      form: async (fixture) => ({
        ...(await createContribution(fixture, kind, "published")),
        text: "Правка",
        authorId: fixture.owner.id,
      }),
      allowed: ["owner", "admin"],
      refusal: /только собственные материалы/,
    },
    {
      name: `submit ${kind}`,
      action: fragmentActions.submitContentForReview,
      form: (fixture) => createContribution(fixture, kind, "draft"),
      allowed: ["owner"],
      refusal: /может только ответственный эксперт/,
    },
    {
      name: `publish ${kind}`,
      action: fragmentActions.publishReviewedContent,
      form: async (fixture) => ({ ...(await createContribution(fixture, kind, "in_review")), ...CHECKLIST }),
      allowed: ["owner"],
      refusal: /может только ответственный эксперт/,
    },
    {
      name: `unpublish ${kind}`,
      action: fragmentActions.unpublishContent,
      form: (fixture) => createContribution(fixture, kind, "published"),
      allowed: ["owner", "admin"],
      refusal: /может только его автор или администратор/,
    },
    {
      name: `delete ${kind}`,
      action: fragmentActions.deleteContent,
      form: async (fixture) => ({ ...(await createContribution(fixture, kind, "draft")), confirmDelete: "yes" }),
      allowed: ["admin"],
      refusal: /может только администратор/,
    },
  ]),
  {
    name: "create change explanation",
    action: changeActions.saveChangeExplanation,
    form: ({ owner, transition }) => ({ ...transition, reason: "Причина", reviewerId: owner.id }),
    allowed: ["admin"],
    refusal: /только назначенные вам/,
  },
  {
    name: "update change explanation",
    action: changeActions.saveChangeExplanation,
    form: async (fixture) => ({
      ...(await createChange(fixture, "published")),
      ...fixture.transition,
      reason: "Правка",
      reviewerId: fixture.owner.id,
    }),
    allowed: ["owner", "admin"],
    refusal: /только назначенные вам/,
  },
  {
    name: "submit change explanation",
    action: changeActions.submitChangeForReview,
    form: (fixture) => createChange(fixture, "draft"),
    allowed: ["owner"],
    refusal: /может только ответственный эксперт/,
  },
  {
    name: "publish change explanation",
    action: changeActions.publishReviewedChange,
    form: async (fixture) => ({ ...(await createChange(fixture, "in_review")), ...CHECKLIST }),
    allowed: ["owner"],
    refusal: /может только ответственный эксперт/,
  },
  {
    name: "unpublish change explanation",
    action: changeActions.unpublishChange,
    form: (fixture) => createChange(fixture, "published"),
    allowed: ["owner", "admin"],
    refusal: /может только ответственный эксперт или администратор/,
  },
  {
    name: "delete change explanation",
    action: changeActions.deleteChangeExplanation,
    form: async (fixture) => ({ ...(await createChange(fixture, "draft")), confirmDelete: "yes" }),
    allowed: ["admin"],
    refusal: /может только администратор/,
  },
  {
    name: "create expert",
    action: userActions.createExpert,
    form: () => ({ username: `${USER_PREFIX}new`, displayName: "Новый", password: "a-new-password-123" }),
    allowed: ["admin"],
    refusal: ONLY_ADMIN_MANAGES_USERS,
  },
  {
    name: "update expert",
    action: userActions.updateExpert,
    form: ({ owner }) => ({ id: owner.id, displayName: "Другое имя", status: "active" }),
    allowed: ["admin"],
    refusal: ONLY_ADMIN_MANAGES_USERS,
  },
  {
    name: "reset expert password",
    action: userActions.resetExpertPassword,
    form: ({ owner }) => ({ id: owner.id, password: "a-new-password-123" }),
    allowed: ["admin"],
    refusal: ONLY_ADMIN_MANAGES_USERS,
  },
];

test("every server action and route of the admin area has an access test", () => {
  const covered = new Set<unknown>(CASES.map((item) => item.action));
  // Logging out is open to everybody and has its own test below.
  covered.add(sessionActions.logoutAdmin);
  const modules = {
    "src/app/admin/actions.ts": sessionActions,
    "src/app/admin/changes/actions.ts": changeActions,
    "src/app/admin/fragments/[id]/actions.ts": fragmentActions,
    "src/app/admin/users/actions.ts": userActions,
  };
  for (const [file, actions] of Object.entries(modules)) {
    for (const [name, action] of Object.entries(actions)) {
      assert.ok(covered.has(action), `${file}: ${name} has no access test`);
    }
  }

  const sources = readdirSync("src", { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => path.posix.join("src", file.split(path.sep).join("/")));
  assert.deepEqual(
    sources.filter((file) => /["']use server["']/.test(readFileSync(file, "utf8"))).sort(),
    [
      ...Object.keys(modules),
      // Signing in, and the anonymous, rate-limited feedback of readers.
      "src/app/admin/login/page.tsx",
      "src/app/feedback-actions.ts",
    ].sort(),
    "a new file with server actions needs access tests",
  );
  assert.deepEqual(
    sources.filter((file) => /\/route\.tsx?$/.test(file)),
    ["src/app/admin/export/markdown/route.ts"],
    "a new route needs an access test",
  );
});

test("integration: without a valid session no write goes through", { skip }, async () => {
  await withFixture(async (fixture) => {
    const { disabled, owner, revokedCookie } = fixture;
    const expired = Date.now() - SESSION_MAX_AGE_SECONDS * 1000;
    const adminCookie = signSession({ kind: "env-admin" }, TEST_ADMIN_PASSWORD);
    const [payload, signature] = signSession({ kind: "user", userId: owner.id }, owner.passwordHash).split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), kind: "env-admin" }),
    ).toString("base64url");
    const sessions: Record<string, string | null> = {
      "nobody signed in": null,
      "changed payload with the old signature": `${forgedPayload}.${signature}`,
      "no signature": adminCookie.split(".")[0],
      "expired admin": signSession({ kind: "env-admin" }, TEST_ADMIN_PASSWORD, expired),
      "expired expert": signSession({ kind: "user", userId: owner.id }, owner.passwordHash, expired),
      "admin before a password change": signSession({ kind: "env-admin" }, "the-previous-password"),
      "expert before a password change": signSession({ kind: "user", userId: owner.id }, "previous-hash"),
      "disabled expert": signSession({ kind: "user", userId: disabled.id }, disabled.passwordHash),
      "deleted expert": signSession({ kind: "user", userId: "no-such-user" }, owner.passwordHash),
      "after logging out": revokedCookie,
    };

    for (const item of CASES) {
      await clearRecords(fixture);
      const form = toFormData(await item.form(fixture));
      const before = await snapshot(fixture);
      for (const [session, cookie] of Object.entries(sessions)) {
        setSessionCookie(cookie);
        assertRefused(await item.action({ status: "idle" }, form), SIGNED_OUT, `${item.name}: ${session}`);
      }
      assert.deepEqual(await snapshot(fixture), before, `${item.name}: a refused write changed the database`);
    }

    for (const [session, cookie] of Object.entries(sessions)) {
      setSessionCookie(cookie);
      await assertExportRefused(session);
    }
  });
});

test("integration: a write goes through only for the people who may make it", { skip }, async () => {
  await withFixture(async (fixture) => {
    for (const item of CASES) {
      for (const role of ["owner", "stranger", "admin"] as const) {
        await clearRecords(fixture);
        const form = toFormData(await item.form(fixture));
        const before = await snapshot(fixture);
        setSessionCookie(fixture.cookies[role]);
        const result = await item.action({ status: "idle" }, form);
        const label = `${item.name} by ${role}`;
        if (item.allowed.includes(role)) {
          assert.deepEqual(result, { status: "done" }, label);
          assert.notDeepEqual(await snapshot(fixture), before, `${label}: nothing was written`);
        } else {
          assert.ok(item.refusal, `${label}: the case names no refusal`);
          assertRefused(result, item.refusal, label);
          assert.deepEqual(await snapshot(fixture), before, `${label}: a refused write changed the database`);
        }
      }
    }
  });
});

test("integration: an expert cannot act in another expert's name", { skip }, async () => {
  await withFixture(async (fixture) => {
    const { cookies, fragmentId, owner, stranger, transition } = fixture;
    setSessionCookie(cookies.stranger);

    // The form names somebody else as the author, the server takes the signed-in expert.
    const form = toFormData({ fragmentId, kind: "comment", text: "Чужим именем", authorId: owner.id });
    assert.deepEqual(await fragmentActions.createContent({ status: "idle" }, form), { status: "done" });
    const created = await prisma.expertComment.findFirstOrThrow({ where: { fragmentId } });
    assert.equal(created.authorId, stranger.id);
    assert.equal(created.expertName, stranger.displayName);
    assert.equal(created.status, "draft");

    // Neither can an expert hand their own material over to a colleague.
    setSessionCookie(cookies.owner);
    const change = await createChange(fixture, "draft");
    const handover = toFormData({ ...change, ...transition, reason: "Правка", reviewerId: stranger.id });
    assert.deepEqual(await changeActions.saveChangeExplanation({ status: "idle" }, handover), { status: "done" });
    const stored = await prisma.fragmentChangeExplanation.findUniqueOrThrow({ where: { id: change.id } });
    assert.equal(stored.reviewerId, owner.id);
  });
});

test("integration: a material is edited from any edition of its norm, and from no other norm", { skip }, async () => {
  await withFixture(async (fixture) => {
    const { cookies, fragmentId, transition } = fixture;
    const addFragment = (lawVersionId: string, stableId: string) =>
      prisma.lawFragment.create({
        data: { lawVersionId, stableId, anchor: stableId, type: "article", text: "Прежний текст", order: 1 },
      });
    const older = await addFragment(transition.fromVersionId, transition.stableId);
    const otherNorm = await addFragment(transition.toVersionId, "63fz.article_2");
    setSessionCookie(cookies.owner);

    for (const kind of ["explanation", "comment"] as const) {
      const steps = [
        ["draft", fragmentActions.updateContent, { text: "Правка" }],
        ["in_review", fragmentActions.publishReviewedContent, CHECKLIST],
      ] as const;
      for (const [status, action, fields] of steps) {
        const { fragmentId: writtenFor, ...form } = await createContribution({ ...fixture, fragmentId: older.id }, kind, status);
        const stored = () =>
          kind === "explanation"
            ? prisma.plainExplanation.findUniqueOrThrow({ where: { id: String(form.id) } })
            : prisma.expertComment.findUniqueOrThrow({ where: { id: String(form.id) } });
        assert.equal(writtenFor, older.id);

        const send = (target: string) =>
          action({ status: "idle" }, toFormData({ ...form, ...fields, fragmentId: target }));
        assertRefused(await send(otherNorm.id), /не найден/, `${kind} ${status}: another norm`);
        assert.equal((await stored()).fragmentId, older.id);
        // The author had the current text in view, so from now on the material is about it.
        assert.deepEqual(await send(fragmentId), { status: "done" });
        assert.equal((await stored()).fragmentId, fragmentId);
      }
    }
  });
});

test("integration: only the administrator exports the law", { skip }, async () => {
  await withFixture(async ({ cookies }) => {
    for (const role of ["owner", "stranger"] as const) {
      setSessionCookie(cookies[role]);
      await assertExportRefused(role);
    }
    // An unknown edition gets past the check and is then not found.
    setSessionCookie(cookies.admin);
    const response = await exportMarkdown(new Request("http://localhost/63fz/admin/export/markdown?version=none"));
    assert.equal(response.status, 404);
  });
});

test("integration: logging out ends that session and no other", { skip }, async () => {
  await withFixture(async ({ fragmentId, owner }) => {
    const signIn = () => signSession({ kind: "user", userId: owner.id }, owner.passwordHash);
    const create = () =>
      fragmentActions.createContent(
        { status: "idle" },
        toFormData({ fragmentId, kind: "explanation", text: "Текст" }),
      );
    const [first, second] = [signIn(), signIn()];

    setSessionCookie(first);
    assert.deepEqual(await create(), { status: "done" });
    await assert.rejects(sessionActions.logoutAdmin(), /NEXT_REDIRECT/);
    // The browser forgets the cookie; a stolen copy of it must not work either.
    assertRefused(await create(), SIGNED_OUT, "after logging out");
    setSessionCookie(second);
    assert.deepEqual(await create(), { status: "done" });
  });
});

function assertRefused(result: EditorialActionState, message: RegExp, label: string) {
  assert.equal(result.status, "failed", label);
  assert.match(result.status === "failed" ? result.message : "", message, label);
}

async function assertExportRefused(label: string) {
  const response = await exportMarkdown(new Request("http://localhost/63fz/admin/export/markdown"));
  assert.equal(response.status, 307, label);
  assert.match(response.headers.get("location") ?? "", /\/admin\/login$/, label);
  assert.equal(await response.text(), "", label);
}

async function withFixture(run: (fixture: Fixture) => Promise<void>) {
  await removeFixture();
  try {
    await run(await createFixture());
  } finally {
    setSessionCookie(null);
    await removeFixture();
    await prisma.$disconnect();
  }
}

async function removeFixture() {
  const users = await prisma.editorialUser.findMany({
    where: { username: { startsWith: USER_PREFIX } },
    select: { id: true },
  });
  const ids = users.map((user) => user.id);
  await prisma.editorialAuditLog.deleteMany({
    where: { OR: [{ actorUserId: { in: ids } }, { targetUserId: { in: ids } }] },
  });
  await prisma.law.deleteMany({ where: { slug: LAW_SLUG } });
  await prisma.editorialUser.deleteMany({ where: { id: { in: ids } } });
}

async function createFixture() {
  // The law has its own slug: other test files use the same database at the same time.
  const law = await prisma.law.create({ data: { slug: LAW_SLUG, title: "Тест прав", number: "0" } });
  const [from, to] = await Promise.all(
    ["Первая", "Вторая"].map((title) => prisma.lawVersion.create({ data: { lawId: law.id, title } })),
  );
  const fragment = await prisma.lawFragment.create({
    data: {
      lawVersionId: to.id,
      stableId: "63fz.article_1",
      type: "article",
      text: "Текст",
      order: 1,
      anchor: "63fz.article_1",
    },
  });
  const createUser = (name: string, status: "active" | "disabled" = "active") =>
    prisma.editorialUser.create({
      data: { username: USER_PREFIX + name, displayName: name, passwordHash: `hash-${name}`, status },
    });
  const [owner, stranger, disabled] = await Promise.all([
    createUser("owner"),
    createUser("stranger"),
    createUser("disabled", "disabled"),
  ]);
  const signIn = (user: typeof owner) => signSession({ kind: "user", userId: user.id }, user.passwordHash);

  const revokedCookie = signIn(owner);
  setSessionCookie(revokedCookie);
  await assert.rejects(sessionActions.logoutAdmin(), /NEXT_REDIRECT/);

  return {
    cookies: {
      owner: signIn(owner),
      stranger: signIn(stranger),
      admin: signSession({ kind: "env-admin" }, TEST_ADMIN_PASSWORD),
    } satisfies Record<Role, string>,
    disabled,
    fragmentId: fragment.id,
    owner,
    revokedCookie,
    stranger,
    transition: { stableId: fragment.stableId, fromVersionId: from.id, toVersionId: to.id },
  };
}

/** Back to the state every case starts from: no materials, the experts as they were created. */
async function clearRecords({ fragmentId, owner, transition }: Fixture) {
  await Promise.all([
    prisma.plainExplanation.deleteMany({ where: { fragmentId } }),
    prisma.expertComment.deleteMany({ where: { fragmentId } }),
    prisma.issue.deleteMany({ where: { fragmentId } }),
    prisma.proposedRevision.deleteMany({ where: { fragmentId } }),
    prisma.fragmentChangeExplanation.deleteMany({ where: { toVersionId: transition.toVersionId } }),
    prisma.editorialUser.deleteMany({ where: { username: `${USER_PREFIX}new` } }),
    prisma.editorialUser.update({
      where: { id: owner.id },
      data: { displayName: owner.displayName, passwordHash: owner.passwordHash },
    }),
  ]);
}

/** Everything a case could change, the audit log included. */
async function snapshot({ fragmentId, transition }: Fixture) {
  const orderBy = { id: "asc" } as const;
  const users = await prisma.editorialUser.findMany({
    where: { username: { startsWith: USER_PREFIX } },
    orderBy,
  });
  const ids = users.map((user) => user.id);
  return Promise.all([
    users,
    prisma.plainExplanation.findMany({ where: { fragmentId }, orderBy }),
    prisma.expertComment.findMany({ where: { fragmentId }, orderBy }),
    prisma.issue.findMany({ where: { fragmentId }, orderBy }),
    prisma.proposedRevision.findMany({ where: { fragmentId }, orderBy }),
    prisma.fragmentChangeExplanation.findMany({ where: { toVersionId: transition.toVersionId }, orderBy }),
    prisma.editorialAuditLog.count({
      where: { OR: [{ actorUserId: { in: ids } }, { targetUserId: { in: ids } }] },
    }),
  ]);
}

async function createRecord({ fragmentId }: Fixture, kind: "issue" | "revision") {
  const record =
    kind === "issue"
      ? await prisma.issue.create({ data: { fragmentId, type: "other", title: "Заголовок", description: "Описание" } })
      : await prisma.proposedRevision.create({
          data: { fragmentId, originalText: "Было", proposedText: "Стало", rationale: "Обоснование" },
        });
  return {
    fragmentId,
    kind,
    id: record.id,
    [EDITORIAL_VERSION_FIELD]: formatEditorialVersion(record, { withStatus: true }),
  };
}

async function createContribution(
  { fragmentId, owner }: Fixture,
  kind: "explanation" | "comment",
  status: "draft" | "in_review" | "published",
) {
  const data = { fragmentId, text: "Текст", status, authorId: owner.id };
  const record =
    kind === "explanation"
      ? await prisma.plainExplanation.create({ data: { ...data, authorName: owner.displayName } })
      : await prisma.expertComment.create({ data: { ...data, expertName: owner.displayName } });
  return { fragmentId, kind, id: record.id, [EDITORIAL_VERSION_FIELD]: formatEditorialVersion(record) };
}

async function createChange({ owner, transition }: Fixture, status: "draft" | "in_review" | "published") {
  const record = await prisma.fragmentChangeExplanation.create({
    data: { ...transition, reason: "Причина", status, reviewerId: owner.id },
  });
  return { id: record.id, [EDITORIAL_VERSION_FIELD]: formatEditorialVersion(record) };
}

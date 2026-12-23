import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import {
  createSessionToken,
  isSessionCredentialCurrent,
  readSessionToken,
  SESSION_MAX_AGE_SECONDS,
} from "../src/lib/session-token";

const SECRET = "test-secret-0123456789-0123456789-abc";
const USER = { kind: "user", userId: "expert-1" } as const;

function forge(payload: unknown, secret = SECRET) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encoded}.${createHmac("sha256", secret).update(encoded).digest("base64url")}`;
}

test("a session token carries its subject and a name of its own", () => {
  const first = readSessionToken(createSessionToken(USER, "hash", SECRET), SECRET);
  const second = readSessionToken(createSessionToken(USER, "hash", SECRET), SECRET);

  assert.equal(first?.kind, "user");
  assert.equal(first?.kind === "user" && first.userId, "expert-1");
  assert.ok(first?.id);
  assert.notEqual(first?.id, second?.id);
  assert.equal(readSessionToken(createSessionToken({ kind: "env-admin" }, "p", SECRET), SECRET)?.kind, "env-admin");
});

// Found 2026-12-23: a copied cookie kept working for eight hours after the password was reset.
test("a session ends when the password behind it changes", () => {
  const session = readSessionToken(createSessionToken(USER, "old-hash", SECRET), SECRET);

  assert.ok(session);
  assert.equal(isSessionCredentialCurrent(session, "old-hash", SECRET), true);
  assert.equal(isSessionCredentialCurrent(session, "new-hash", SECRET), false);
  assert.ok(!JSON.stringify(session).includes("old-hash"), "the cookie does not reveal the hash");
});

test("tampered, foreign, expired and incomplete tokens are refused", () => {
  const now = Date.now();
  const valid = createSessionToken(USER, "hash", SECRET, now);
  const adminPayload = createSessionToken({ kind: "env-admin" }, "p", SECRET, now).split(".")[0];
  const complete = { kind: "env-admin", id: "s", credential: "c", createdAt: now };

  assert.ok(readSessionToken(forge(complete), SECRET, now), "the forged shape itself is valid");
  assert.equal(readSessionToken(valid, "another-secret-0123456789-0123456789", now), null);
  assert.equal(readSessionToken(`${adminPayload}.${valid.split(".")[1]}`, SECRET, now), null);
  assert.equal(readSessionToken(valid, SECRET, now + SESSION_MAX_AGE_SECONDS * 1000), null);
  for (const field of Object.keys(complete)) {
    assert.equal(readSessionToken(forge({ ...complete, [field]: undefined }), SECRET, now), null, field);
  }
  for (const value of ["", "abc", "a.b", `${valid.split(".")[0]}.`]) {
    assert.equal(readSessionToken(value, SECRET, now), null, value);
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  hashEditorialPassword,
  UNKNOWN_USER_PASSWORD_HASH,
  verifyEditorialPassword,
} from "../src/lib/editorial-password";

test("editorial passwords use salted scrypt hashes", async () => {
  const password = "correct horse battery staple";
  const first = await hashEditorialPassword(password);
  const second = await hashEditorialPassword(password);
  assert.notEqual(first, second);
  assert.equal(first.includes(password), false);
  assert.equal(await verifyEditorialPassword(password, first), true);
  assert.equal(await verifyEditorialPassword("wrong password", first), false);
});

test("rejects short passwords and malformed hashes", async () => {
  await assert.rejects(() => hashEditorialPassword("too-short"));
  assert.equal(await verifyEditorialPassword("anything", "malformed"), false);
});

test("the stand-in hash for unknown users has the shape of a real one and matches nothing", async () => {
  const real = await hashEditorialPassword("correct horse battery staple");

  assert.deepEqual(
    UNKNOWN_USER_PASSWORD_HASH.split("$").map((part) => part.length),
    real.split("$").map((part) => part.length),
  );
  assert.equal(await verifyEditorialPassword("", UNKNOWN_USER_PASSWORD_HASH), false);
  assert.equal(await verifyEditorialPassword("password-1234", UNKNOWN_USER_PASSWORD_HASH), false);
});

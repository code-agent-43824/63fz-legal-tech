import assert from "node:assert/strict";
import test from "node:test";

import { formatVersionLabel, getNextEffectiveTime, isNotYetInForce } from "../src/lib/version-label";

const title = "Федеральный закон от 06.04.2011 N 63-ФЗ «Об электронной подписи» (ред. от 04.08.2026)";
const effective = new Date("2027-09-01T00:00:00.000Z");

test("an edition is not yet in force until midnight UTC of its effective date", () => {
  assert.equal(isNotYetInForce(effective, new Date("2026-12-12T12:00:00.000Z")), true);
  assert.equal(isNotYetInForce(effective, new Date("2027-08-31T23:59:59.999Z")), true);
  assert.equal(isNotYetInForce(effective, new Date("2027-09-01T00:00:00.000Z")), false);
  assert.equal(isNotYetInForce("2027-09-01T00:00:00.000Z", new Date("2027-09-02T00:00:00.000Z")), false);
  assert.equal(isNotYetInForce(null, new Date("2026-12-12T12:00:00.000Z")), false);
  assert.equal(isNotYetInForce("not a date", new Date("2026-12-12T12:00:00.000Z")), false);
});

test("version label says when an edition takes effect, and since when one is in force", () => {
  assert.equal(
    formatVersionLabel(title, effective, new Date("2026-12-12T12:00:00.000Z")),
    "Ред. от 04.08.2026, вступает в силу 01.09.2027",
  );
  assert.equal(
    formatVersionLabel(title, effective, new Date("2027-09-01T00:00:00.000Z")),
    "Ред. от 04.08.2026, действует с 01.09.2027",
  );
  assert.equal(
    formatVersionLabel("Без даты редакции", null, new Date("2026-12-12T12:00:00.000Z")),
    "Без даты редакции",
  );
});

test("the next effective time is the earliest effective date still ahead", () => {
  const now = new Date("2026-12-12T12:00:00.000Z");

  assert.equal(
    getNextEffectiveTime(
      [
        new Date("2026-03-01T00:00:00.000Z"),
        new Date("2027-09-01T00:00:00.000Z"),
        null,
        "2027-03-01T00:00:00.000Z",
      ],
      now,
    ),
    Date.parse("2027-03-01T00:00:00.000Z"),
  );
  assert.equal(getNextEffectiveTime([new Date("2026-03-01T00:00:00.000Z"), null], now), null);
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  parseCliOptions,
  validateCurrentConfirmation,
} from "../scripts/import-63fz";

test("importer does not set current by default", () => {
  const options = parseCliOptions([]);

  assert.equal(options.setCurrent, false);
});

test("requires exact confirmation before changing current version", () => {
  const options = parseCliOptions(["--set-current"]);

  assert.throws(
    () => validateCurrentConfirmation(options, "63fz-revision-2026-01-01"),
    /requires --confirm-set-current 63fz-revision-2026-01-01/,
  );
});

test("accepts explicit matching current-version confirmation", () => {
  const options = parseCliOptions([
    "--set-current",
    "--confirm-set-current",
    "63fz-revision-2026-01-01",
  ]);

  assert.doesNotThrow(() =>
    validateCurrentConfirmation(options, "63fz-revision-2026-01-01"),
  );
});

test("refuses to make current an edition that has not taken effect yet", () => {
  const options = parseCliOptions([
    "--effective-date",
    "2027-09-01",
    "--set-current",
    "--confirm-set-current",
    "63fz-revision-2026-08-04-effective-2027-09-01",
  ]);

  assert.throws(
    () =>
      validateCurrentConfirmation(
        options,
        "63fz-revision-2026-08-04-effective-2027-09-01",
        new Date("2026-12-12T12:00:00.000Z"),
      ),
    /Refusing to make 63fz-revision-2026-08-04-effective-2027-09-01 current: it takes effect on 2027-09-01/,
  );
  assert.doesNotThrow(() =>
    validateCurrentConfirmation(
      options,
      "63fz-revision-2026-08-04-effective-2027-09-01",
      new Date("2027-09-01T06:00:00.000Z"),
    ),
  );
});

test("rejects an effective date that is not YYYY-MM-DD when changing the current edition", () => {
  const options = parseCliOptions([
    "--effective-date",
    "01.09.2027",
    "--set-current",
    "--confirm-set-current",
    "63fz-revision-2026-08-04",
  ]);

  assert.throws(
    () => validateCurrentConfirmation(options, "63fz-revision-2026-08-04"),
    /Invalid --effective-date 01\.09\.2027: expected YYYY-MM-DD/,
  );
});

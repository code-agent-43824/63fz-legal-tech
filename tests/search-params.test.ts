import assert from "node:assert/strict";
import test from "node:test";
import { takeFirstSearchParams } from "../src/lib/search-params";

// Found 2026-12-23: /admin?q=a&q=b answered 500.
test("a repeated address parameter counts once", () => {
  assert.deepEqual(takeFirstSearchParams({ q: ["a", "b"], article: "17", type: undefined }), {
    q: "a",
    article: "17",
    type: undefined,
  });
});

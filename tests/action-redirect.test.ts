import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { getActionRedirectPath } from "../src/lib/action-redirect";
import { withBasePath } from "../src/lib/base-path";

test("an action redirect gets the base path exactly once", () => {
  // Next prefixes the first itself and sends the second untouched.
  assert.equal(getActionRedirectPath("/admin", true), "/admin");
  assert.equal(getActionRedirectPath("/admin", false), withBasePath("/admin"));
});

// Found 2026-12-23: login and logout led to /63fz/63fz/admin, a 404, in every browser with JavaScript.
test("no redirect passes a prefixed path to Next", () => {
  const root = new URL("../src/app/", import.meta.url);
  for (const file of readdirSync(root, { recursive: true, encoding: "utf8" })) {
    if (/\.tsx?$/.test(file)) {
      const source = readFileSync(new URL(file.split("/").map(encodeURIComponent).join("/"), root), "utf8");
      assert.doesNotMatch(source, /\bredirect\(\s*withBasePath/, file);
    }
  }
});

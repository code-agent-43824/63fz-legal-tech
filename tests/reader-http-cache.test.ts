import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after, before } from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";
import { invalidatePublicReaderCache } from "../src/lib/reader-cache";
import {
  formatReaderEtag,
  getReaderEtag,
  matchesEtag,
  voidReaderEtagsOnFailure,
} from "../src/lib/reader-http-cache";

const base = { marker: 5, now: new Date("2026-12-23T23:59:59.999Z"), processId: "a", variant: "" };

let directory: string;
const env = process.env as Record<string, string | undefined>;
const previousNodeEnv = env.NODE_ENV;

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "63fz-http-cache-"));
  env.READER_SNAPSHOT_MARKER_FILE = path.join(directory, "marker");
  env.NODE_ENV = "production";
});

after(async () => {
  delete env.READER_SNAPSHOT_MARKER_FILE;
  env.NODE_ENV = previousNodeEnv;
  await rm(directory, { force: true, recursive: true });
});

function ask(headers: Record<string, string> = {}, method = "GET") {
  return proxy(new NextRequest("http://localhost/63fz", { headers, method }));
}

test("the tag changes with a write, a new process, a new day and the kind of answer", () => {
  const tag = formatReaderEtag(base);
  assert.equal(formatReaderEtag({ ...base, now: new Date("2026-12-23T00:00:00Z") }), tag);
  for (const change of [
    { marker: 6 },
    { processId: "b" },
    // An edition takes effect at midnight UTC and changes the labels.
    { now: new Date("2026-12-24T00:00:00.000Z") },
    { variant: "1" },
  ]) {
    assert.notEqual(formatReaderEtag({ ...base, ...change }), tag, JSON.stringify(change));
  }
});

test("the tag is weak and matches inside a list", () => {
  const tag = formatReaderEtag(base);
  assert.match(tag, /^W\/"[\w.-]+"$/);
  assert.ok(matchesEtag(tag, tag));
  assert.ok(matchesEtag(`W/"other", ${tag}`, tag));
  assert.ok(!matchesEtag(null, tag));
  assert.ok(!matchesEtag('W/"other"', tag));
});

test("a browser that has the current page gets 304, and the page again after a publication", async () => {
  const first = await ask();
  const etag = first.headers.get("etag") ?? "";
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "private, no-cache");

  const repeat = await ask({ "if-none-match": etag });
  assert.equal(repeat.status, 304);
  assert.equal(repeat.headers.get("etag"), etag);

  await invalidatePublicReaderCache();
  assert.equal((await ask({ "if-none-match": etag })).status, 200);
});

test("the router's request for a part of the page never matches the page", async () => {
  const etag = (await ask()).headers.get("etag") ?? "";
  assert.equal((await ask({ "if-none-match": etag, rsc: "1" })).status, 200);
});

test("change feedback is not answered from the cache", async () => {
  const etag = (await ask()).headers.get("etag") ?? "";
  const response = await ask({ "if-none-match": etag }, "POST");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("etag"), null);
});

test("a failed render voids the tag its error page was sent with", async () => {
  const etag = await getReaderEtag(new Headers());
  assert.equal(await voidReaderEtagsOnFailure(async () => "page"), "page");
  assert.equal(await getReaderEtag(new Headers()), etag);

  await assert.rejects(voidReaderEtagsOnFailure(() => Promise.reject(new Error("no database"))));
  assert.notEqual(await getReaderEtag(new Headers()), etag);
});

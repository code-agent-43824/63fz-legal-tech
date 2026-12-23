// The version tag (ETag) of a public reader page. Every anonymous reader gets the same page, and it
// changes only with a publication or an import, so a browser that already holds the page can be told
// "still the same" without rendering it. The tag never decides how long a page may be reused: the
// browser asks every time.

import { createHash, randomUUID } from "node:crypto";
import { getPublicReaderCacheMarker } from "@/lib/reader-cache";

export const READER_CACHE_CONTROL = "private, no-cache";

// A new process may be a new release, whose pages name other scripts and server actions. It also
// covers a reboot, which empties /tmp and with it the marker file.
const PROCESS_ID = randomUUID().slice(0, 8);
// Shared through `globalThis`: the proxy that writes the tag and the page are separate bundles.
const failures = globalThis as unknown as { readerRenderFailures?: number };
const DAY_MS = 24 * 60 * 60 * 1000;

/** What the router sends to ask for a part of the page: such answers must not share a tag. */
const VARIANT_HEADERS = [
  "rsc",
  "next-router-state-tree",
  "next-router-prefetch",
  "next-router-segment-prefetch",
];

/**
 * The tag goes out before the page is rendered, so an error page carries it too. Counting the
 * failure voids every tag handed out so far; otherwise a browser that kept the error page would be
 * told "still the same" after the database is back.
 */
export async function voidReaderEtagsOnFailure<T>(render: () => Promise<T>) {
  try {
    return await render();
  } catch (error) {
    failures.readerRenderFailures = (failures.readerRenderFailures ?? 0) + 1;
    throw error;
  }
}

export async function getReaderEtag(headers: Headers, now = new Date()) {
  return formatReaderEtag({
    marker: await getPublicReaderCacheMarker(),
    now,
    processId: `${PROCESS_ID}.${failures.readerRenderFailures ?? 0}`,
    variant: VARIANT_HEADERS.map((name) => headers.get(name) ?? "").join("\n").trim(),
  });
}

/**
 * The day is there because an edition takes effect at midnight UTC (`version-label.ts`), which
 * changes the labels without any write. The tag is weak: Caddy rewrites a strong one when it
 * compresses the page.
 */
export function formatReaderEtag({
  marker,
  now,
  processId,
  variant,
}: {
  marker: number;
  now: Date;
  processId: string;
  variant: string;
}) {
  const day = Math.floor(now.getTime() / DAY_MS);
  const suffix = variant ? `-${createHash("sha256").update(variant).digest("base64url").slice(0, 16)}` : "";
  return `W/"${processId}-${marker}-${day}${suffix}"`;
}

export function matchesEtag(ifNoneMatch: string | null, etag: string) {
  return (ifNoneMatch ?? "").split(",").some((candidate) => candidate.trim() === etag);
}

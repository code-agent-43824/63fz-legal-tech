import { NextResponse, type NextRequest } from "next/server";
import { getReaderEtag, matchesEtag, READER_CACHE_CONTROL } from "@/lib/reader-http-cache";

// Only the public reader page. The admin area must never be stored by a browser.
export const config = { matcher: "/" };

/** Lets a browser reuse the reader page it already has, see `src/lib/reader-http-cache.ts`. */
export async function proxy(request: NextRequest) {
  // Change feedback is a POST to the same address. In development the code changes under the tag.
  const isRead = request.method === "GET" || request.method === "HEAD";
  if (!isRead || process.env.NODE_ENV !== "production") {
    return NextResponse.next();
  }

  const etag = await getReaderEtag(request.headers);
  const headers = { "cache-control": READER_CACHE_CONTROL, etag };
  return matchesEtag(request.headers.get("if-none-match"), etag)
    ? new NextResponse(null, { status: 304, headers })
    : NextResponse.next({ headers });
}

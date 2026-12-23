// Server actions and admin pages read the request through `next/headers`, which exists only inside
// Next. This stands in for that one layer; everything behind it — the signed cookie, the session
// check, the database — is the real code. Import it before anything from `src/app`.

import { tmpdir } from "node:os";
import path from "node:path";
import { createSessionToken, type SessionSubject } from "../../src/lib/session-token";

export const TEST_ADMIN_PASSWORD = "access-tests-admin-password";
const AUTH_SECRET = "access-tests-secret-0123456789abcdef0123456789";

// A successful write touches the marker file; keep it away from a server on the same machine.
process.env.READER_SNAPSHOT_MARKER_FILE = path.join(tmpdir(), `63fz-access-tests-${process.pid}`);

let sessionCookie: string | null = null;

const cookieStore = {
  get: (name: string) =>
    name === "admin_session" && sessionCookie ? { name, value: sessionCookie } : undefined,
  set: () => undefined,
};

function replaceModule(id: string, exports: object) {
  const filename = require.resolve(id);
  require.cache[filename] = { exports, filename, id: filename, loaded: true } as NodeJS.Module;
}

replaceModule("next/headers", {
  cookies: async () => cookieStore,
  headers: async () => new Headers(),
});
replaceModule("next/cache", { revalidatePath: () => undefined });

process.env.ADMIN_PASSWORD = TEST_ADMIN_PASSWORD;
process.env.AUTH_SECRET = AUTH_SECRET;

/** Everything until the next call runs with this cookie; null means nobody is signed in. */
export function setSessionCookie(cookie: string | null) {
  sessionCookie = cookie;
}

export function signSession(subject: SessionSubject, credential: string, now?: number) {
  return createSessionToken(subject, credential, AUTH_SECRET, now);
}

export function toFormData(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    formData.set(name, value);
  }
  return formData;
}

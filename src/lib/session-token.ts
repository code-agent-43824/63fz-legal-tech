// The signed value of the admin session cookie. Pure, so that the rules are testable without a
// request: `auth.ts` supplies the secret, the cookie and the database.

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 8;

export type SessionSubject = { kind: "env-admin" } | { kind: "user"; userId: string };

export type SessionPayload = SessionSubject & {
  /** Names this one session, so that logging out can revoke it. */
  id: string;
  createdAt: number;
  /** Fingerprint of the password the session was opened with: a new password ends the session. */
  credential: string;
};

export function createSessionToken(
  subject: SessionSubject,
  credential: string,
  secret: string,
  now = Date.now(),
) {
  const payload: SessionPayload = {
    ...subject,
    id: randomUUID(),
    createdAt: now,
    credential: fingerprintCredential(credential, secret),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${encodedPayload}.${sign(encodedPayload, secret)}`;
}

export function readSessionToken(
  value: string,
  secret: string,
  now = Date.now(),
): SessionPayload | null {
  const [encodedPayload, signature] = value.split(".");
  if (!encodedPayload || !signature || !safeEqual(signature, sign(encodedPayload, secret))) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as {
      createdAt?: unknown;
      credential?: unknown;
      id?: unknown;
      kind?: unknown;
      userId?: unknown;
    };
    const { createdAt, credential, id, kind, userId } = decoded;

    if (
      typeof createdAt !== "number" ||
      !Number.isFinite(createdAt) ||
      now - createdAt >= SESSION_MAX_AGE_SECONDS * 1000
    ) {
      return null;
    }
    if (typeof id !== "string" || !id || typeof credential !== "string" || !credential) {
      return null;
    }
    if (kind === "env-admin") {
      return { kind, id, createdAt, credential };
    }
    if (kind === "user" && typeof userId === "string" && userId) {
      return { kind, userId, id, createdAt, credential };
    }
    return null;
  } catch {
    return null;
  }
}

/** `credential` is the stored password hash of an expert, or the configured administrator password. */
export function isSessionCredentialCurrent(
  payload: SessionPayload,
  credential: string,
  secret: string,
) {
  return safeEqual(payload.credential, fingerprintCredential(credential, secret));
}

export function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
}

function fingerprintCredential(credential: string, secret: string) {
  return sign(`credential\n${credential}`, secret);
}

function sign(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

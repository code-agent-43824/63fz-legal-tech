import { cookies } from "next/headers";
import {
  getAuthConfigurationIssueForValues,
  isValidAdminPassword,
  isValidAuthSecret,
} from "@/lib/auth-policy";
import { getCookieBasePath } from "@/lib/base-path";
import { UNKNOWN_USER_PASSWORD_HASH, verifyEditorialPassword } from "@/lib/editorial-password";
import {
  normalizeEditorialUsername,
  type EditorialActor,
} from "@/lib/editorial-policy";
import { prisma } from "@/lib/prisma";
import {
  createSessionToken,
  isSessionCredentialCurrent,
  readSessionToken,
  safeEqual,
  SESSION_MAX_AGE_SECONDS,
  type SessionPayload,
  type SessionSubject,
} from "@/lib/session-token";

const ADMIN_COOKIE = "admin_session";
const COOKIE_PATH = getCookieBasePath();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_LOCK_MINUTES = 15;
const LOGIN_LOCK_MS = LOGIN_LOCK_MINUTES * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;

type LoginBucket = {
  count: number;
  lockedUntil: number;
  windowStartedAt: number;
};

const loginBuckets = new Map<string, LoginBucket>();

export async function getCurrentEditorialActor(): Promise<EditorialActor | null> {
  return (await getCurrentEditorialSession())?.actor ?? null;
}

export async function getCurrentEditorialSession(): Promise<{
  actor: EditorialActor;
  sessionId: string;
} | null> {
  const cookieStore = await cookies();
  const cookie = cookieStore.get(ADMIN_COOKIE)?.value;
  const secret = getAuthSecret();
  const session = cookie && secret ? readSessionToken(cookie, secret) : null;
  if (!session || !secret || (await isSessionRevoked(session.id))) {
    return null;
  }

  const actor = await getSessionActor(session, secret);
  return actor ? { actor, sessionId: session.id } : null;
}

async function getSessionActor(
  session: SessionPayload,
  secret: string,
): Promise<EditorialActor | null> {
  if (session.kind === "env-admin") {
    const password = process.env.ADMIN_PASSWORD;
    if (!isValidAdminPassword(password) || !isSessionCredentialCurrent(session, password, secret)) {
      return null;
    }
    return {
      kind: "env-admin",
      id: null,
      role: "admin",
      displayName: "Администратор",
      professionalTitle: null,
    };
  }

  const user = await prisma.editorialUser.findUnique({ where: { id: session.userId } });
  if (
    !user ||
    user.status !== "active" ||
    !isSessionCredentialCurrent(session, user.passwordHash, secret)
  ) {
    return null;
  }

  return {
    kind: "user",
    id: user.id,
    role: user.role,
    displayName: user.displayName,
    professionalTitle: user.professionalTitle,
  };
}

// Logging out writes an audit entry that names the session, and that entry is what revokes it: a
// copy of the cookie must not outlive the logout. The log already survives restarts and deploys, so
// no separate session store is needed. Clearing old audit entries is safe once they are older than
// SESSION_MAX_AGE_SECONDS.
async function isSessionRevoked(sessionId: string) {
  if (!process.env.DATABASE_URL) {
    return false;
  }

  const logout = await prisma.editorialAuditLog.findFirst({
    where: { entityType: "session", entityId: sessionId, action: "session.logout" },
    select: { id: true },
  });
  return logout !== null;
}

export async function createAdminSession() {
  await createSession({ kind: "env-admin" }, process.env.ADMIN_PASSWORD ?? "");
}

export async function createEditorialUserSession(user: { id: string; passwordHash: string }) {
  await createSession({ kind: "user", userId: user.id }, user.passwordHash);
}

async function createSession(subject: SessionSubject, credential: string) {
  const secret = getAuthSecret();
  if (!secret) {
    throw new Error("AUTH_SECRET is required for admin sessions.");
  }

  const cookieStore = await cookies();
  const value = createSessionToken(subject, credential, secret);

  cookieStore.set(ADMIN_COOKIE, value, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: COOKIE_PATH,
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function authenticateEditorialUser(username: string, password: string) {
  const normalizedUsername = normalizeEditorialUsername(username);
  if (!normalizedUsername || !process.env.DATABASE_URL) {
    return null;
  }

  const user = await prisma.editorialUser.findUnique({ where: { username: normalizedUsername } });
  // The password is checked even when there is no such account: answering faster for an unknown
  // username would tell an attacker which usernames exist.
  const isPasswordValid = await verifyEditorialPassword(
    password,
    user?.passwordHash ?? UNKNOWN_USER_PASSWORD_HASH,
  );
  if (!user || user.status !== "active" || !isPasswordValid) {
    return null;
  }

  await prisma.editorialUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  return user;
}

export async function clearAdminSession() {
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: COOKIE_PATH,
    maxAge: 0,
  });
}

export function verifyAdminPassword(password: string) {
  const configuredPassword = process.env.ADMIN_PASSWORD;

  if (!isValidAdminPassword(configuredPassword)) {
    return false;
  }

  return safeEqual(password, configuredPassword);
}

export function checkAdminLoginRateLimit(key: string) {
  const normalizedKey = normalizeRateLimitKey(key);
  const now = Date.now();
  const bucket = loginBuckets.get(normalizedKey);

  if (!bucket) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (bucket.lockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((bucket.lockedUntil - now) / 1000),
    };
  }

  if (now - bucket.windowStartedAt > LOGIN_WINDOW_MS) {
    loginBuckets.delete(normalizedKey);
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function recordAdminLoginFailure(key: string) {
  const normalizedKey = normalizeRateLimitKey(key);
  const now = Date.now();
  const current = loginBuckets.get(normalizedKey);
  const bucket =
    current && now - current.windowStartedAt <= LOGIN_WINDOW_MS
      ? current
      : { count: 0, lockedUntil: 0, windowStartedAt: now };

  bucket.count += 1;
  if (bucket.count >= LOGIN_MAX_ATTEMPTS) {
    bucket.lockedUntil = now + LOGIN_LOCK_MS;
  }

  loginBuckets.set(normalizedKey, bucket);
}

export function recordAdminLoginSuccess(key: string) {
  loginBuckets.delete(normalizeRateLimitKey(key));
}

export function getAuthConfigurationIssue() {
  return getAuthConfigurationIssueForValues({
    adminPassword: process.env.ADMIN_PASSWORD,
    authSecret: process.env.AUTH_SECRET,
  });
}

function getAuthSecret() {
  const secret = process.env.AUTH_SECRET;

  if (!isValidAuthSecret(secret)) {
    return null;
  }

  return secret;
}

function normalizeRateLimitKey(key: string) {
  const normalized = key.trim().toLowerCase();
  return normalized || "unknown";
}

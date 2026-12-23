import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { EditorialInputError } from "@/lib/editorial-input-error";

const scrypt = promisify(scryptCallback);
const PASSWORD_PREFIX = "scrypt-v1";
const KEY_LENGTH = 64;
export const MIN_EDITORIAL_PASSWORD_LENGTH = 12;

/** Well-formed, matches no password, and costs as much to check as a real hash. */
export const UNKNOWN_USER_PASSWORD_HASH = [
  PASSWORD_PREFIX,
  Buffer.alloc(16).toString("base64url"),
  Buffer.alloc(KEY_LENGTH).toString("base64url"),
].join("$");

export async function hashEditorialPassword(password: string) {
  assertEditorialPassword(password);
  const salt = randomBytes(16);
  const derivedKey = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
  return `${PASSWORD_PREFIX}$${salt.toString("base64url")}$${derivedKey.toString("base64url")}`;
}

export async function verifyEditorialPassword(password: string, encodedHash: string) {
  const [prefix, saltText, keyText] = encodedHash.split("$");
  if (prefix !== PASSWORD_PREFIX || !saltText || !keyText) {
    return false;
  }

  try {
    const salt = Buffer.from(saltText, "base64url");
    const expectedKey = Buffer.from(keyText, "base64url");
    if (salt.length !== 16 || expectedKey.length !== KEY_LENGTH) {
      return false;
    }
    const actualKey = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
    return timingSafeEqual(actualKey, expectedKey);
  } catch {
    return false;
  }
}

export function assertEditorialPassword(password: string) {
  if (password.length < MIN_EDITORIAL_PASSWORD_LENGTH || password.length > 200) {
    throw new EditorialInputError(`Пароль: от ${MIN_EDITORIAL_PASSWORD_LENGTH} до 200 символов.`);
  }
}

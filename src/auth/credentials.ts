import { createHash, randomBytes } from "node:crypto";
import { argon2id, hash, verify } from "argon2";

export function hashPassword(password: string) {
  // The package generates a new salt and stores it in the encoded hash.
  return hash(password, { type: argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 });
}

export async function matchesPassword(password: string, digest?: string | null) {
  if (digest) return verify(digest, password);
  // Unknown accounts should also pay the password-hashing cost.
  await hashPassword(password);
  return false;
}

export function tokenDigest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function newToken() {
  const raw = randomBytes(32).toString("base64url");
  return { raw, digest: tokenDigest(raw) };
}

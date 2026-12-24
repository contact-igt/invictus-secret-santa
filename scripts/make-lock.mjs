// Makes a new organiser password and its one-way lock.
// Usage: node scripts/make-lock.mjs <file for the password>
import { createHash, randomBytes, scryptSync } from "node:crypto";
import { writeFileSync } from "node:fs";

const sha256 = (v) => createHash("sha256").update(v).digest("hex");

export const masterKey = (password, salt) =>
  scryptSync(password, salt, 32, { N: 32768, maxmem: 64 * 1024 * 1024 });

export function makeLock(password) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${sha256(masterKey(password, salt))}`;
}

/** 20 letters and digits without look-alikes: about 99 bits, far too many to guess. */
export function makePassword() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const out = [];
  while (out.length < 20) for (const b of randomBytes(32)) if (b < 248 && out.length < 20) out.push(abc[b % 31]);
  return out.join("").replace(/(.{5})(?=.)/g, "$1-");
}

if (process.argv[1]?.endsWith("make-lock.mjs")) {
  if (!process.argv[2]) throw new Error("Give a file path for the password");
  const password = makePassword();
  writeFileSync(process.argv[2], `${password}\n`, { mode: 0o600 });
  writeFileSync("lib/organiser-lock.ts", `// One-way check for the organiser's password. It cannot be turned back into the password.
export const ORGANISER_LOCK =
  "${makeLock(password)}";
`);
  console.log("New lock written. The password is only in the file you named.");
}

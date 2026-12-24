import "server-only";
import {
  createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync,
  randomBytes, scrypt, timingSafeEqual,
} from "node:crypto";
import { ORGANISER_LOCK } from "./organiser-lock";

/*
 * Nothing on the server can unlock the draw by itself. There are two kinds of key:
 *  - the master key, worked out from the organiser's password at sign-in. The server only
 *    keeps a one-way check value for it. The key itself lives in the organiser's cookie.
 *  - each person's link token, which the server only knows as a hash.
 */

export const newToken = () => randomBytes(24).toString("hex");
export const newId = () => randomBytes(8).toString("hex");
export const newKey = () => randomBytes(32).toString("base64");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** A key that only the holder of `secret` can work out. */
export const keyFrom = (secret: string, purpose: string) =>
  Buffer.from(hkdfSync("sha256", secret, "invictus-secret-santa", purpose, 32));

function lock() {
  const [salt, check] = (process.env.ORGANISER_LOCK ?? ORGANISER_LOCK).split(":");
  return { salt, check };
}
export const lockId = () => lock().check.slice(0, 16);

/** Returns the master key, or null when the password is wrong. */
export async function unlockMaster(password: string) {
  const key = await new Promise<Buffer>((resolve, reject) =>
    scrypt(password, lock().salt, 32, { N: 32768, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))),
  );
  return isMaster(key) ? key : null;
}
export const isMaster = (key: Buffer) =>
  key.length === 32 && safeEqual(createHash("sha256").update(key).digest("hex"), lock().check);

/** AES-256-GCM. `context` ties a value to its place, so ciphertexts cannot be swapped around. */
export function encrypt(text: string, key: Buffer, context: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

export function decrypt(value: string, key: Buffer, context: string) {
  const b = Buffer.from(value, "base64");
  const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12)).setAAD(Buffer.from(context));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

export function safeEqual(a: string, b: string) {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

/** Four digits are easy to brute-force, so the PIN is keyed with the link token before scrypt. */
function pinDigest(pin: string, token: string, salt: string) {
  const keyed = createHmac("sha256", keyFrom(token, "pin")).update(pin).digest();
  return new Promise<string>((resolve, reject) =>
    scrypt(keyed, salt, 32, (err, out) => (err ? reject(err) : resolve(out.toString("hex")))),
  );
}
export async function hashPin(pin: string, token: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${await pinDigest(pin, token, salt)}`;
}
export async function checkPin(pin: string, token: string, stored: string) {
  const [salt, digest] = stored.split(":");
  return safeEqual(await pinDigest(pin, token, salt), digest);
}

/** Keyed with the link and the stored PIN hash together, so neither alone can forge a session. */
const mac = (token: string, pinHash: string, exp: string | number) =>
  createHmac("sha256", keyFrom(`${token}|${pinHash}`, "session")).update(String(exp)).digest("base64url");

export function signSession(token: string, pinHash: string, seconds: number) {
  const exp = Date.now() + seconds * 1000;
  return `${exp}.${mac(token, pinHash, exp)}`;
}
export function checkSession(session: unknown, token: string, pinHash: string | undefined) {
  if (typeof session !== "string" || !pinHash) return false;
  const [exp, sig] = session.split(".");
  return Number(exp) > Date.now() && safeEqual(sig ?? "", mac(token, pinHash, exp));
}

import "server-only";
import {
  createHash, createHmac, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, type KeyObject,
} from "node:crypto";
import { ApiError } from "./http";
import { decrypt, encrypt } from "./secrets";
import { CUSTOM_MAX, CUSTOM_MIN } from "./tasks";

/**
 * A Santa's own task, sealed so that only the organiser's password can open it for approval.
 * The server keeps just the public half of the key, so it can seal a task but never read one.
 */
const PKCS8 = Buffer.from("302e020100300506032b656e04220420", "hex");
const SIZE = 500; // 160 characters never need more than 480 bytes

const privateKey = (master: Buffer, round: string) =>
  createPrivateKey({
    key: Buffer.concat([PKCS8, createHmac("sha256", master).update(`custom:${round}`).digest()]),
    format: "der", type: "pkcs8",
  });
const exportKey = (key: KeyObject) => key.export({ format: "der", type: "spki" }).toString("base64");
const importKey = (raw: string) => createPublicKey({ key: Buffer.from(raw, "base64"), format: "der", type: "spki" });
const shared = (mine: KeyObject, theirs: KeyObject) =>
  createHash("sha256").update("iss-custom").update(diffieHellman({ privateKey: mine, publicKey: theirs })).digest();

export const approvalKey = (master: Buffer, round: string) => exportKey(createPublicKey(privateKey(master, round)));

export function sealFor(publicKey: string, text: string, label: string) {
  const once = generateKeyPairSync("x25519");
  return `${exportKey(once.publicKey)}.${encrypt(pad(text), shared(once.privateKey, importKey(publicKey)), label)}`;
}
export function openSealed(master: Buffer, round: string, sealed: string, label: string) {
  const [once, body] = sealed.split(".");
  return unpad(decrypt(body, shared(privateKey(master, round), importKey(once)), label));
}

/** One fixed size for every text, so its length gives nothing away. */
export function pad(text: string) {
  const out = Buffer.alloc(SIZE);
  out.writeUInt16BE(out.write(text, 2, "utf8"), 0);
  return out.toString("base64");
}
export function unpad(raw: string) {
  const b = Buffer.from(raw, "base64");
  return b.toString("utf8", 2, 2 + b.readUInt16BE(0));
}

export function cleanText(input: unknown) {
  // Drops control and text-direction characters, and keeps it to one line.
  const text = typeof input === "string" ? input.replace(/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069\s]+/gu, " ").trim() : "";
  if (text.length < CUSTOM_MIN || text.length > CUSTOM_MAX)
    throw new ApiError(400, `Write between ${CUSTOM_MIN} and ${CUSTOM_MAX} characters.`);
  return text;
}

import "server-only";
import { cookies } from "next/headers";
import { ApiError } from "./http";
import { clearTries, takeTry } from "./limit";
import { hashToken, isMaster, lockId, unlockMaster } from "./secrets";

const HOURS = 12;
const cookieName = () => `iss_organiser_${lockId()}`;

/** The master key from the organiser's own browser, or null. It is never stored on the server. */
export async function getMaster() {
  const key = Buffer.from((await cookies()).get(cookieName())?.value ?? "", "base64url");
  return isMaster(key) ? key : null;
}
export async function requireMaster() {
  const master = await getMaster();
  if (!master) throw new ApiError(401, "Please sign in as the organiser.");
  return master;
}

export async function signIn(req: Request, password: unknown) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const key = `iss:admin:${hashToken(ip).slice(0, 16)}`;
  const attempt = await takeTry(key, 8);
  if (!attempt.allowed)
    throw new ApiError(429, `Too many tries. Wait ${Math.ceil(attempt.seconds / 60)} min and try again.`);
  const master = typeof password === "string" ? await unlockMaster(password.trim()) : null;
  if (!master) throw new ApiError(401, "That password is not right.");
  await clearTries(key);
  (await cookies()).set(cookieName(), master.toString("base64url"), {
    httpOnly: true,
    sameSite: "lax",
    secure: Boolean(process.env.VERCEL),
    path: "/",
    maxAge: HOURS * 3600,
  });
  return master;
}
export const signOut = async () => (await cookies()).delete(cookieName());

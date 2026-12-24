import {
  answerTask, askTask, findPlayer, markOpened, pickTasks, replaceTask, pinLimitKey, playerView, saveAddress, saveLikes, storeFirstPin, writeOwnTask,
} from "@/lib/game";
import { ApiError, readBody, respond } from "@/lib/http";
import { clearTries, takeTry } from "@/lib/limit";
import { checkPin, checkSession, hashPin, signSession } from "@/lib/secrets";

const SESSION_SECONDS = 2 * 3600;

export const POST = (req: Request) =>
  respond(async () => {
    const b = await readBody(req);
    const player = await findPlayer(b.token);
    if (!player) throw new ApiError(404, "This link does not work any more.");
    if (b.action === "hello") return { name: player.name, hasPin: Boolean(player.record.pin) };
    const signedIn = async (pinHash: string) => ({
      session: signSession(player.token, pinHash, SESSION_SECONDS),
      view: await playerView(player),
    });

    if (b.action === "setPin" || b.action === "unlock") {
      if (typeof b.pin !== "string" || !/^\d{4}$/.test(b.pin)) throw new ApiError(400, "Enter four digits.");
      if (b.action === "setPin") {
        const pinHash = await hashPin(b.pin, player.token);
        if (player.record.pin || !(await storeFirstPin(player, pinHash)))
          throw new ApiError(409, "This link already has a PIN. Reload the page and enter it.");
        return signedIn(pinHash);
      }
      if (!player.record.pin) throw new ApiError(409, "Set a PIN first. Reload the page.");
      const key = pinLimitKey(player.game.round, player.id);
      const attempt = await takeTry(key, 5);
      if (!attempt.allowed)
        throw new ApiError(429, `Too many wrong tries. Try again in ${Math.ceil(attempt.seconds / 60)} min.`);
      if (!(await checkPin(b.pin, player.token, player.record.pin))) {
        if (attempt.left === 0) throw new ApiError(429, "Too many wrong tries. Try again in 10 min.");
        throw new ApiError(401, `Wrong PIN. ${attempt.left} ${attempt.left === 1 ? "try" : "tries"} left.`);
      }
      await clearTries(key);
      return signedIn(player.record.pin);
    }

    // The session is tied to this link, so another person's session never fits.
    if (!checkSession(b.session, player.token, player.record.pin)) throw new ApiError(401, "Please enter your PIN again.");
    switch (b.action) {
      case "view": break;
      case "open": await markOpened(player); break;
      case "likes": await saveLikes(player, b.likes); break;
      case "pickTasks": await pickTasks(player, b.quick, b.creative); break;
      case "askTask": await askTask(player, b.kind); break;
      case "replaceTask": await replaceTask(player, b.task); break;
      case "ownTask": await writeOwnTask(player, b.kind, b.text); break;
      case "skipTask": await answerTask(player, { skip: true }); break;
      case "doneTask": await answerTask(player, { done: b.done === true }); break;
      case "address": await saveAddress(player, b.address); break;
      default: throw new ApiError(400, "Bad request.");
    }
    return { view: await playerView(player) };
  });

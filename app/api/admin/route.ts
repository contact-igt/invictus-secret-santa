import {
  addPerson, adminView, cancelRound, decideOwnTask, deleteEverything, removePerson, renamePerson,
  resetLink, setRevealOpen, shuffleAndLock,
} from "@/lib/game";
import { ApiError, readBody, respond } from "@/lib/http";
import { requireMaster, signIn, signOut } from "@/lib/organiser";

export const GET = () =>
  respond(async () => {
    return adminView(await requireMaster());
  });

export const POST = (req: Request) =>
  respond(async () => {
    const b = await readBody(req);
    if (b.action === "signIn") {
      return adminView(await signIn(req, b.password));
    }
    const master = await requireMaster();
    switch (b.action) {
      case "signOut": await signOut(); return {};
      case "add": await addPerson(b.name); break;
      case "rename": await renamePerson(b.id, b.name); break;
      case "remove": await removePerson(b.id); break;
      case "shuffle": await shuffleAndLock(master); break;
      case "resetLink": await resetLink(master, b.id); break;
      case "reshuffle":
        if (b.confirm !== "RESHUFFLE") throw new ApiError(400, "Type RESHUFFLE to confirm.");
        await cancelRound();
        if (!b.editFirst) await shuffleAndLock(master);
        break;
      case "decideTask": await decideOwnTask(b.id, b.approve === true); break;
      case "revealOpen": await setRevealOpen(b.open === true); break;
      case "deleteAll":
        if (b.confirm !== "DELETE") throw new ApiError(400, "Type DELETE to confirm.");
        await deleteEverything();
        break;
      default: throw new ApiError(400, "Bad request.");
    }
    return adminView(master);
  });

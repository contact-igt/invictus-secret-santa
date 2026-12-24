import { moveStage, stageView } from "@/lib/game";
import { readBody, respond } from "@/lib/http";
import { requireMaster } from "@/lib/organiser";

export const GET = () =>
  respond(async () => {
    return stageView(await requireMaster());
  });

export const POST = (req: Request) =>
  respond(async () => {
    const master = await requireMaster();
    const b = await readBody(req);
    await moveStage(master, b.action, b.first, b.turn);
    return stageView(master);
  });

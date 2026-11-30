import { withAuth, parse, readJson } from "@/lib/api/http";
import { takeOver, takeOverInput, workView } from "@/lib/services/work";

type P = { id: string };

/** POST /api/v1/work/:id/takeover  { reason }  -> another supervisor takes over running work; the first one is told */
export const POST = withAuth<P>(["supervisor"], async (req, { params }, actor) => workView(await takeOver(params.id, parse(takeOverInput, await readJson(req)), actor)));

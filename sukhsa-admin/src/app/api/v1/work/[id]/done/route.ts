import { withAuth, parse, readJson } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { doneInput, markDone, workView } from "@/lib/services/work";

type P = { id: string };

/** POST /api/v1/work/:id/done  { remark }  -> the supervisor who gave it (or Admin / CEO) marks it done */
export const POST = withAuth<P>(STAFF_READ_ROLES, async (req, { params }, actor) => workView(await markDone(params.id, parse(doneInput, await readJson(req)), actor)));

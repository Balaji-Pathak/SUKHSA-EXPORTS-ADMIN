import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { exitEditInput, updateExit } from "@/lib/services/hr";

/** PATCH { lastDay?, noticeDays?, reason? } -> change an exit while serving notice. */
export const PATCH = withAuth<{ id: string }>(ADMIN_ROLES, async (req, { params }, actor) => updateExit(params.id, parse(exitEditInput, await readJson(req)), actor));

import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { cancelLetter, cancelLetterInput } from "@/lib/services/hr";

/** POST { reason } -> cancel a letter issued by mistake (it stays on the list, marked Cancelled). */
export const POST = withAuth<{ id: string }>(ADMIN_ROLES, async (req, { params }, actor) => cancelLetter(params.id, parse(cancelLetterInput, await readJson(req)), actor));

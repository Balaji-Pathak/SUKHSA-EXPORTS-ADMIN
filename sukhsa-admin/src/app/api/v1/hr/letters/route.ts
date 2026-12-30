import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { createLetter, letterInput, listLetters } from "@/lib/services/hr";

/** GET -> letters.  POST { type, employeeId, date, exitId?, … } -> issue a letter (its text is saved as issued). (CEO and Admin) */
export const GET = withAuth(ADMIN_ROLES, async () => listLetters());
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => createLetter(parse(letterInput, await readJson(req)), actor));

import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { letterInput, previewLetter } from "@/lib/services/hr";

/** POST (same body as issuing) -> the letter's text, without saving it. */
export const POST = withAuth(ADMIN_ROLES, async (req) => previewLetter(parse(letterInput, await readJson(req))));

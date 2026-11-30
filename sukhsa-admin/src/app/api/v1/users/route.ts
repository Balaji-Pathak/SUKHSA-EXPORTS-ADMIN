import { after } from "next/server";
import { withAuth, parse, readJson } from "@/lib/api/http";
import { syncSheetAccess } from "@/lib/sheets/google-sync";
import { addPanelUser, listPanelUsers, userInput } from "@/lib/services/users";

/** GET /api/v1/users  (Super Admin only) */
export const GET = withAuth(["super_admin"], async () => ({ users: await listPanelUsers() }));

/** POST /api/v1/users  { email, role, displayName? }  (Super Admin only) */
export const POST = withAuth(["super_admin"], async (req, _ctx, actor) => {
  const input = parse(userInput, await readJson(req));
  const user = await addPanelUser(input, actor);
  // A new Admin / CEO gets edit access to every Google Sheet straight away.
  if (user.role === "admin" || user.role === "super_admin") after(() => syncSheetAccess(actor));
  return { user };
});

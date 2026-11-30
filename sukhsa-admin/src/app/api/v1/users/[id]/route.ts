import { after } from "next/server";
import { withAuth, parse, readJson } from "@/lib/api/http";
import { syncSheetAccess } from "@/lib/sheets/google-sync";
import { updatePanelUser, userPatch } from "@/lib/services/users";

/** PATCH /api/v1/users/:id  { role?, active?, displayName? }  (Super Admin only) */
export const PATCH = withAuth<{ id: string }>(["super_admin"], async (req, { params }, actor) => {
  const patch = parse(userPatch, await readJson(req));
  const user = await updatePanelUser(decodeURIComponent(params.id), patch, actor);
  // Role or access changed: Google Sheets follow (new Admins / CEO get access, everyone else loses it).
  if (patch.role !== undefined || patch.active !== undefined) after(() => syncSheetAccess(actor));
  return { user };
});

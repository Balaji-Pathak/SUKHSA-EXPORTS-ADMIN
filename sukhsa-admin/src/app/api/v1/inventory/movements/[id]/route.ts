import { withAuth, parse, readJson } from "@/lib/api/http";
import { STOCK_EDIT_ROLES } from "@/lib/access";
import { cancelInput, cancelMovement, movementPatch, updateMovement } from "@/lib/services/inventory";

export const dynamic = "force-dynamic";

/** PATCH /api/v1/inventory/movements/:id  { kind?, qty? }  (the product's stock moves by the difference) */
export const PATCH = withAuth<{ id: string }>(STOCK_EDIT_ROLES, async (req, { params }, actor) => ({
  movement: await updateMovement(params.id, parse(movementPatch, await readJson(req)), actor),
}));

/** DELETE /api/v1/inventory/movements/:id  { reason? }  cancels it: undoes its effect on the stock, keeps it in the history */
export const DELETE = withAuth<{ id: string }>(STOCK_EDIT_ROLES, async (req, { params }, actor) => {
  await cancelMovement(params.id, parse(cancelInput, await req.json().catch(() => ({}))), actor);
  return { ok: true };
});

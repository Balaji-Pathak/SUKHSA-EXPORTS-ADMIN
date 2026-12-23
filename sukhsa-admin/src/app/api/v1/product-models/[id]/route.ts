import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { deleteModel, modelInput, modelView, updateModel } from "@/lib/services/product-models";
import { loadOrderOptions } from "@/lib/services/order-options";

type P = { id: string };

/** PATCH /api/v1/product-models/:id  -> Admin / CEO edit a model */
export const PATCH = withAuth<P>(ADMIN_ROLES, async (req, { params }, actor) => {
  await loadOrderOptions(); // choices added in Product Master
  return modelView(await updateModel(params.id, parse(modelInput, await readJson(req)), actor));
});

/** DELETE /api/v1/product-models/:id  -> Admin / CEO delete a model (past orders keep their details) */
export const DELETE = withAuth<P>(ADMIN_ROLES, async (_req, { params }, actor) => deleteModel(params.id, actor));

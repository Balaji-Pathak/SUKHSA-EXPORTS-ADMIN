import { z } from "zod";
import { withAuth, parse, readJson } from "@/lib/api/http";
import { ORDER_ROLES } from "@/lib/access";
import { createModel, listModels, modelInput, modelView } from "@/lib/services/product-models";
import { loadOrderOptions } from "@/lib/services/order-options";

export const dynamic = "force-dynamic";

/** GET /api/v1/product-models  -> every saved model */
export const GET = withAuth(ORDER_ROLES, async () => ({ models: (await listModels()).map(modelView) }));

const createBody = modelInput.extend({ from: z.enum(["order", "manual"]).default("manual") });

/** POST /api/v1/product-models  { size, plate, variant, specs, from? }  -> save a model ("Save as Model" or the Models page) */
export const POST = withAuth(ORDER_ROLES, async (req, _ctx, actor) => {
  await loadOrderOptions(); // choices added in Product Master
  const { from, ...input } = parse(createBody, await readJson(req));
  return modelView(await createModel(input, actor, from));
});

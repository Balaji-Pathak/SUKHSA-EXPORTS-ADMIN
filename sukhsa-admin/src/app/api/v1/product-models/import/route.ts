import { withAuth } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { importSheetModels } from "@/lib/services/product-models";

/** POST /api/v1/product-models/import  -> add the product sheet's models that aren't saved yet */
export const POST = withAuth(ADMIN_ROLES, async (_req, _ctx, actor) => importSheetModels(actor));

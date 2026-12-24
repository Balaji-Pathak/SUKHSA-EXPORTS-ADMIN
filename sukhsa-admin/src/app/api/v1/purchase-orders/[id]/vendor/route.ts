import { z } from "zod";
import { withAuth, parse, readJson } from "@/lib/api/http";
import { PURCHASE_ROLES } from "@/lib/access";
import { setPoVendor } from "@/lib/services/purchase";

const input = z.object({ vendorId: z.string({ message: "Choose the vendor" }).min(1, "Choose the vendor") });

/** POST /api/v1/purchase-orders/:id/vendor  -> choose the vendor of a PO made without one */
export const POST = withAuth<{ id: string }>(PURCHASE_ROLES, async (req, { params }, actor) => setPoVendor(params.id, parse(input, await readJson(req)).vendorId, actor));

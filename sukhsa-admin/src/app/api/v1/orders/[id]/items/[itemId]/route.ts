import { z } from "zod";
import { withAuth, parse, readJson } from "@/lib/api/http";
import { ORDER_ROLES } from "@/lib/access";
import { orderView, setDelivered } from "@/lib/services/orders";

const body = z.object({ delivered: z.boolean() });

/** PATCH /api/v1/orders/:id/items/:itemId  { delivered }  -> mark one product delivered / not delivered */
export const PATCH = withAuth<{ id: string; itemId: string }>(ORDER_ROLES, async (req, { params }, actor) =>
  orderView(await setDelivered(params.id, params.itemId, parse(body, await readJson(req)).delivered, actor)),
);

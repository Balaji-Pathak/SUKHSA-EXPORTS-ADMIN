import { NextResponse } from "next/server";
import { parse, readJson, toErrorResponse } from "@/lib/api/http";
import { createOrder, hashIp, orderInput } from "@/lib/services/orders";
import { loadOrderOptions } from "@/lib/services/order-options";

export const dynamic = "force-dynamic";

/**
 * POST /api/public/orders  -> the vendor order link (no sign-in, like the Google Form).
 * Spam guards: a hidden "website" field that people never fill, and at most 5 orders per connection per 10 minutes.
 */
export async function POST(req: Request) {
  try {
    const raw = (await readJson(req)) as Record<string, unknown>;
    if (typeof raw?.website === "string" && raw.website.trim()) return NextResponse.json({ ok: true, orderNo: "received" });
    await loadOrderOptions(); // choices added in Product Master
    const input = parse(orderInput, raw);
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
    const order = await createOrder(input, null, hashIp(ip));
    return NextResponse.json({ ok: true, orderNo: order.orderNo });
  } catch (err) {
    return toErrorResponse(err);
  }
}

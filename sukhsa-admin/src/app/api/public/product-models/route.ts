import { NextResponse } from "next/server";
import { toErrorResponse } from "@/lib/api/http";
import { listModels, modelView } from "@/lib/services/product-models";

export const dynamic = "force-dynamic";

/** GET /api/public/product-models  -> the saved models, read-only, for the vendor order form */
export async function GET() {
  try {
    return NextResponse.json({ models: (await listModels()).map(modelView) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return toErrorResponse(err);
  }
}

import { withAuth } from "@/lib/api/http";
import { ORDER_ROLES } from "@/lib/access";
import { getPhoto } from "@/lib/services/order-photos";

export const dynamic = "force-dynamic";

/** GET /api/v1/order-photos/:id  -> the photo (staff only). A photo never changes, so the browser may keep it. */
export const GET = withAuth<{ id: string }>(ORDER_ROLES, async (_req, { params }) => {
  const p = await getPhoto(params.id);
  return new Response(new Uint8Array(p.bytes), {
    headers: { "Content-Type": p.type, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
  });
});

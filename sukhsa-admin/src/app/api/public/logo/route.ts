import { COMPANY } from "@/lib/company";
import { getLogo } from "@/lib/services/settings";

export const dynamic = "force-dynamic";

/**
 * GET /api/public/logo -> the company's logo: the one uploaded on the Settings page, else the built-in one.
 * Public, because the login page and the public order form show it too. Kept by browsers for 5 minutes.
 */
export async function GET(req: Request) {
  const logo = await getLogo().catch(() => null);
  // Built-in logo: a copy of src/assets/brand/<company>-logo.png in public/brand
  if (!logo) return Response.redirect(new URL(`/brand/${COMPANY.id}-logo.png`, req.url), 302);
  return new Response(new Uint8Array(logo.data), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" },
  });
}

import { NextResponse } from "next/server";
import { withAuth, searchParams } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { grantOpenAccess } from "@/lib/sheets/google-sync";

export const dynamic = "force-dynamic";

/** GET /api/v1/sheets/open?url=<one of our Google Sheets>  -> gives the signed-in Admin / CEO edit access, then opens it */
export const GET = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => {
  const url = await grantOpenAccess(searchParams(req).url ?? "", actor);
  return NextResponse.redirect(url, 302);
});

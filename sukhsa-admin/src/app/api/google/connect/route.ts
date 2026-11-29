import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { withAuth } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { GOOGLE_SCOPES } from "@/lib/services/google";

export const dynamic = "force-dynamic";

/**
 * GET /api/google/connect  -> sends you to Google to connect the COMPANY account for Google Sheets.
 * Sign in there as the company account (e.g. sukhsaworking@gmail.com).
 */
export const GET = withAuth(ADMIN_ROLES, async (req) => {
  const origin = new URL(req.url).origin;
  const state = randomBytes(16).toString("hex");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: process.env.AUTH_GOOGLE_ID ?? "",
    redirect_uri: `${origin}/api/google/callback`,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set("g_connect_state", state, { httpOnly: true, sameSite: "lax", secure: origin.startsWith("https"), path: "/api/google", maxAge: 600 });
  return res;
});

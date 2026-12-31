/**
 * Runs before every request to a protected section. Not signed in -> welcome page.
 * Wrong role for the section -> their own dashboard. (Rules: authorized() in src/auth.config.ts)
 */
import type { NextFetchEvent, NextMiddleware, NextRequest } from "next/server";
import NextAuth from "next-auth";
import authConfig from "./auth.config";
import { SIGNED_IN_COOKIE, SIGNED_IN_MAX_AGE } from "@/lib/session-marker";

const checkAuth = NextAuth(authConfig).auth as unknown as NextMiddleware;

export default async function middleware(req: NextRequest, event: NextFetchEvent) {
  const res = await checkAuth(req, event);
  // Let through = signed in: remember it for the "session expired" notice. Page views only, so it never undoes a sign-out (a POST).
  if (res && req.method === "GET" && !res.headers.has("location")) {
    const secure = req.nextUrl.protocol === "https:" ? "; Secure" : "";
    res.headers.append("set-cookie", `${SIGNED_IN_COOKIE}=1; Path=/; Max-Age=${SIGNED_IN_MAX_AGE}; HttpOnly; SameSite=Lax${secure}`);
  }
  return res;
}

export const config = {
  matcher: ["/dashboard/:path*", "/ceo/:path*", "/admin/:path*", "/supervisor/:path*", "/gate/:path*", "/orders/:path*", "/inventory/:path*", "/purchase/:path*", "/store/:path*"],
  // Node.js (not Edge), so it can read Page access from the database (Settings, CEO)
  runtime: "nodejs",
};

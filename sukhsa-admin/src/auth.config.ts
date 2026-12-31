/**
 * Auth.js settings used by middleware (which runs on Node.js). The only database read here is Page access
 * (Settings, kept in memory for a few seconds); the sign-in database checks live in src/auth.ts.
 */
import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";
import { isManaged, pageRule } from "@/lib/page-access";
import { ADMIN_ROLES, CEO_ROLES, GATE_ROLES, INVENTORY_ROLES, ORDER_ROLES, PURCHASE_ROLES, SUPERVISOR_ROLES, homeFor, type AppRole } from "@/lib/access";

export default {
  // Google (Admins / Supervisors). Guard username+password is added in src/auth.ts.
  providers: [Google],
  pages: {
    signIn: "/", // not signed in -> back to the welcome page
    error: "/auth/error",
  },
  // Stay signed in for 3 months (90 days) after the last visit. Removed or switched-off users are still signed
  // out within 5 minutes (see RECHECK_MS in src/auth.ts).
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 90 },
  callbacks: {
    /** Runs in middleware for protected paths: who may open which section. */
    async authorized({ auth, request }) {
      const role = auth?.user?.role as AppRole | undefined;
      const path = request.nextUrl.pathname;
      if (!role) {
        // The Gate Desk has its own login page; everything else goes to the welcome page.
        return path.startsWith("/gate") ? Response.redirect(new URL("/login/guard", request.nextUrl)) : false;
      }
      const allowed =
        path.startsWith("/ceo") ? CEO_ROLES.includes(role) :
        path.startsWith("/admin") ? ADMIN_ROLES.includes(role) :
        path.startsWith("/supervisor") ? SUPERVISOR_ROLES.includes(role) :
        path.startsWith("/gate") ? GATE_ROLES.includes(role) :
        path.startsWith("/orders") ? ORDER_ROLES.includes(role) :
        path.startsWith("/inventory") ? INVENTORY_ROLES.includes(role) :
        path.startsWith("/purchase") ? PURCHASE_ROLES.includes(role) :
        true;
      // Settings › Page access (CEO): a page turned off is closed; a page turned on (Supervisor) is opened
      const rule = isManaged(role) ? pageRule(await (await import("@/lib/services/page-access")).getPageAccess(), role, path) : null;
      const ok = rule === "deny" ? false : rule === "grant" ? true : allowed;
      return ok ? true : Response.redirect(new URL(homeFor(role), request.nextUrl));
    },
    /** What the app can read about the signed-in user. */
    session({ session, token }) {
      if (token.role) session.user.role = token.role;
      if (token.uid) session.user.id = token.uid;
      if (token.username) session.user.username = token.username;
      return session;
    },
  },
} satisfies NextAuthConfig;

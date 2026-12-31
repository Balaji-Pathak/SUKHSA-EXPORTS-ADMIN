import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { homeFor, type AppRole } from "@/lib/access";
import { grantedAny } from "@/lib/page-access";
import { getPageAccess } from "@/lib/services/page-access";

/**
 * Use at the top of every protected page / API.
 * Middleware already blocks the wrong people; this is the second lock on the door.
 */
export async function requireRole(allowed: AppRole[], grantKeys: string[] = []) {
  const session = await auth();
  const role = session?.user?.role;
  if (!session?.user || !role) redirect("/");
  // Not this role's page: only if the CEO turned one of these pages on for them (Settings › Page access)
  if (!allowed.includes(role) && !(grantKeys.length && grantedAny(await getPageAccess(), role, grantKeys))) redirect(homeFor(role));
  return session.user;
}

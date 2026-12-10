"use server";

import { cookies } from "next/headers";
import { auth, signOut } from "@/auth";
import { SIGNED_IN_COOKIE } from "@/lib/session-marker";

/** Sign out from any page. Guards go back to the guard login, everyone else to the welcome page. */
export async function signOutAction() {
  const session = await auth();
  (await cookies()).delete(SIGNED_IN_COOKIE); // signed out on purpose: no "session expired" notice
  await signOut({ redirectTo: session?.user?.role === "guard" ? "/login/guard" : "/" });
}

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { ADMIN_ROLES } from "@/lib/access";
import { saveConnection } from "@/lib/services/google";
import { logChange } from "@/lib/services/audit";

export const dynamic = "force-dynamic";

/** Google sends the person back here after they allow access. Stores the company account's access, then returns to Sheets & Export. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (q: string) => NextResponse.redirect(new URL(`/admin/sheets?${q}`, url.origin));

  const session = await auth();
  const user = session?.user;
  if (!user?.role || !ADMIN_ROLES.includes(user.role)) return NextResponse.redirect(new URL("/", url.origin));

  const jar = await cookies();
  const expected = jar.get("g_connect_state")?.value;
  jar.delete({ name: "g_connect_state", path: "/api/google" });
  if (url.searchParams.get("error")) return back(`google=cancelled`);
  const code = url.searchParams.get("code");
  if (!code || !expected || url.searchParams.get("state") !== expected) return back("google=failed&why=state");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.AUTH_GOOGLE_ID ?? "",
      client_secret: process.env.AUTH_GOOGLE_SECRET ?? "",
      redirect_uri: `${url.origin}/api/google/callback`,
      grant_type: "authorization_code",
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { refresh_token?: string; id_token?: string; scope?: string; error?: string };
  if (!res.ok || !data.refresh_token) return back(`google=failed&why=${encodeURIComponent(data.error ?? "no_refresh_token")}`);
  if (!data.scope?.includes("drive.file")) return back("google=failed&why=permission_not_granted");

  // The id_token comes straight from Google's token endpoint over HTTPS; we only read the email from it.
  let email = "unknown";
  try {
    email = JSON.parse(Buffer.from((data.id_token ?? "").split(".")[1] ?? "", "base64url").toString("utf8")).email ?? email;
  } catch {
    /* keep "unknown" */
  }
  await saveConnection(data.refresh_token, email, data.scope ?? "", user.email ?? user.id);
  await logChange(
    { id: user.id, email: user.email ?? user.id, role: user.role },
    { action: "sheets.connect", entity: "user", entityId: "google", changes: { "Google account": { from: null, to: email } } },
  );
  return back("google=connected");
}

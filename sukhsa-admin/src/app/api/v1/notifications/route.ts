import { NextResponse } from "next/server";
import { z } from "zod";
import { withAuth, parse, readJson, searchParams } from "@/lib/api/http";
import { STAFF_READ_ROLES } from "@/lib/access";
import { clearAll, listNotifications, markRead } from "@/lib/services/notifications";
import { notifyOverdue } from "@/lib/services/work";

export const dynamic = "force-dynamic";

/** GET /api/v1/notifications?limit=20  -> { unread, items }  (the signed-in person's own bell) */
export const GET = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => {
  // The bell polls every few seconds: a cheap moment to send "work is over time" reminders (at most once a minute).
  await notifyOverdue().catch((e) => console.error("[work] overdue check failed:", e));
  const data = await listNotifications(actor.id, actor.role, Number(searchParams(req).limit) || 20);
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
});

const readBody = z.object({ ids: z.array(z.string()).max(200).optional() });

/** POST /api/v1/notifications  { ids?: [...] }  -> mark those (or all, without ids) as read */
export const POST = withAuth(STAFF_READ_ROLES, async (req, _ctx, actor) => {
  const { ids } = parse(readBody, await readJson(req));
  return markRead(actor.id, ids);
});

/** DELETE /api/v1/notifications  -> clear the signed-in person's own bell */
export const DELETE = withAuth(STAFF_READ_ROLES, async (_req, _ctx, actor) => clearAll(actor.id));

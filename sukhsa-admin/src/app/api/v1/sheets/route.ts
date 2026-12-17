import { z } from "zod";
import { MONTH_RE } from "@/lib/dates";
import { withAuth, parse, readJson } from "@/lib/api/http";
import { ADMIN_ROLES } from "@/lib/access";
import { disconnect, googleStatus } from "@/lib/services/google";
import { pullBasics, pullEmployee, pullMonthAttendance, syncMonthSheet, shareAll, sheetsState, syncEmployee, syncMaster } from "@/lib/sheets/google-sync";
import { logChange } from "@/lib/services/audit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/v1/sheets  -> Google connection + every master / individual sheet with its link */
export const GET = withAuth(ADMIN_ROLES, async () => ({ google: await googleStatus(), ...(await sheetsState()) }));

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sync_master"), category: z.enum(["permanent", "temporary"]), force: z.boolean().optional() }),
  z.object({ action: z.literal("pull_basics"), mode: z.enum(["preview", "apply"]) }),
  z.object({ action: z.literal("sync_month"), kind: z.enum(["attendance-permanent", "attendance-temporary", "payroll", "payroll-summary", "theka", "production-cost", "work-log"]), month: z.string().regex(MONTH_RE), force: z.boolean().optional() }),
  z.object({ action: z.literal("pull_month"), category: z.enum(["permanent", "temporary"]), month: z.string().regex(MONTH_RE), mode: z.enum(["preview", "apply"]) }),
  z.object({ action: z.literal("sync_employee"), employeeId: z.string().min(1), force: z.boolean().optional() }),
  z.object({ action: z.literal("pull_employee"), employeeId: z.string().min(1), mode: z.enum(["preview", "apply"]) }),
  z.object({ action: z.literal("share_all") }),
  z.object({ action: z.literal("disconnect") }),
]);

/**
 * POST /api/v1/sheets
 *   { action: "sync_master", category }     create/update that category's master sheet
 *   { action: "sync_employee", employeeId, force? }  create/update one employee's sheet
 *        (if someone edited the Google Sheet and that isn't saved yet: { skipped: true, pending } unless force)
 *   { action: "pull_employee", employeeId, mode }  read edits made in the Google Sheet: preview, or save them
 *   { action: "pull_basics", mode }          read Basic Pay / Father's Name typed into the Permanent master's Employees tab
 *   { action: "sync_month", kind, month, force? }  month sheet: attendance-permanent | attendance-temporary | payroll | payroll-summary | theka | production-cost | work-log
 *   { action: "pull_month", category, month, mode }  read edits typed into a month attendance sheet
 *   { action: "share_all" }                  only active Admins / CEO can open the sheets (adds and removes access)
 *   { action: "disconnect" }                 remove the company Google account connection
 * (The panel syncs everything by calling these one at a time, with a progress bar.)
 */
export const POST = withAuth(ADMIN_ROLES, async (req, _ctx, actor) => {
  const b = parse(body, await readJson(req));
  if (b.action === "sync_master") return syncMaster(b.category, actor, { force: b.force });
  if (b.action === "pull_basics") return pullBasics(b.mode, actor);
  if (b.action === "sync_month") return syncMonthSheet(b.kind, b.month, actor, { force: b.force });
  if (b.action === "pull_month") return pullMonthAttendance(b.month, b.category, b.mode, actor);
  if (b.action === "sync_employee") return syncEmployee(b.employeeId, actor, { force: b.force });
  if (b.action === "pull_employee") return pullEmployee(b.employeeId, b.mode, actor);
  if (b.action === "share_all") return shareAll(actor);
  await disconnect();
  await logChange(actor, { action: "sheets.disconnect", entity: "user", entityId: "google" });
  return { disconnected: true };
});

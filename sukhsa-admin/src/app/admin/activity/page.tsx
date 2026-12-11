import Link from "next/link";
import type { Metadata } from "next";
import { auth } from "@/auth";
import { AUDIT_RETENTION_DAYS, pageAudit } from "@/lib/services/audit";
import { Card, PageHeader, Pagination } from "@/components/ui/ui";
import { ActivityTable, PersonFilter, type ActivityRow } from "@/components/admin/ActivityTable";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Activity log", " Admin") };
export const dynamic = "force-dynamic";

const AREAS = [
  { value: "", label: "Everything" },
  { value: "employee", label: "Employees" },
  { value: "attendance", label: "Attendance & gate" },
  { value: "theka", label: "Theka" },
  { value: "tea", label: "Tea" },
  { value: "advance", label: "Advance" },
  { value: "payroll", label: "Payroll" },
  { value: "work", label: "Work allotment" },
  { value: "order", label: "Orders" },
  { value: "model", label: "Product models" },
  { value: "product", label: "Products" },
  { value: "stock", label: "Stock" },
  { value: "user", label: "Users" },
  { value: "guard", label: "Guards" },
];

const fmtVal = (v: unknown) => {
  if (v === null || v === undefined || v === "") return "—";
  if (v instanceof Date) return v.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  if (typeof v === "object") return Array.isArray(v) ? v.join(", ") : "…";
  return String(v);
};
const NO_CHANGES = new Set(["employee.create", "attendance.create", "user.add"]);

/** Every change made in the panel, newest first, 50 per page. The CEO can delete entries. */
export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ area?: string; who?: string; page?: string }> }) {
  const sp = await searchParams;
  const [data, session] = await Promise.all([pageAudit({ entity: sp.area, actor: sp.who, page: Number(sp.page) || 1 }), auth()]);
  const canDelete = session?.user?.role === "super_admin";
  const rows: ActivityRow[] = data.entries.map((e) => ({
    id: String(e._id),
    action: e.action,
    entityId: e.entityId,
    at: new Date(e.at).toISOString(),
    actor: e.actor.email,
    reason: e.reason ?? null,
    changes: NO_CHANGES.has(e.action)
      ? []
      : Object.entries(e.changes ?? {})
          .filter(([, c]) => typeof c.to !== "object" || c.to === null || c.to instanceof Date)
          .slice(0, 8)
          .map(([key, c]) => ({ key, from: fmtVal(c.from), to: fmtVal(c.to) })),
  }));
  const from = data.total ? (data.page - 1) * data.size + 1 : 0;
  const to = Math.min(data.page * data.size, data.total);
  const params = { area: sp.area || undefined, who: sp.who || undefined };
  const areaHref = (a: string) => {
    const q = new URLSearchParams(Object.entries({ area: a || undefined, who: sp.who || undefined }).filter(([, v]) => v) as [string, string][]);
    return `/admin/activity${q.size ? `?${q}` : ""}`;
  };
  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand" : "border-line bg-surface text-ink-soft hover:border-brand/40"}`;

  return (
    <div className="animate-rise space-y-4">
      <PageHeader
        title="Activity log"
        subtitle={`Every change made in the panel: who, what, when and why. Entries older than ${AUDIT_RETENTION_DAYS} days are removed automatically.`}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {AREAS.map((a) => (
            <Link key={a.value} href={areaHref(a.value)} className={chip((sp.area ?? "") === a.value)}>{a.label}</Link>
          ))}
        </div>
        <PersonFilter actors={data.actors} value={sp.who ?? ""} />
      </div>
      <Card>
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3 text-sm">
          <span className="font-semibold text-ink">{data.total ? `${from}–${to} of ${data.total.toLocaleString("en-IN")}` : "No entries"}</span>
          <span className="text-xs text-ink-faint">Page {data.page} of {data.pages}</span>
        </div>
        <ActivityTable rows={rows} canDelete={canDelete} />
      </Card>
      <Pagination page={data.page} pages={data.pages} basePath="/admin/activity" params={params} />
    </div>
  );
}

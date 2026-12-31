import Link from "next/link";
import type { ReactNode } from "react";
import { AlarmClock, ArrowRight, BadgeCheck, CalendarX, ClipboardCheck, DoorOpen, IndianRupee, Package, PackageX, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { BusinessOverview } from "@/lib/services/business";
import type { ceoOverview } from "@/lib/services/ceo";
import { fmtRupees } from "@/lib/dates";
import { ddmmyyyy } from "@/lib/orders/fields";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { Card } from "@/components/ui/ui";
import { RunStatus } from "@/components/admin/RunStatus";
import { DueBadge } from "@/components/orders/OrderUi";
import { LineChart } from "@/components/ui/BarChart";
import { defaultLayout, type BlockId, type LayoutItem } from "@/lib/dashboard";
import { DashboardGrid } from "./DashboardGrid";

type People = Awaited<ReturnType<typeof ceoOverview>>;

const n = (v: number) => v.toLocaleString("en-IN");
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const compact = (v: number) => (v >= 100000 ? `₹${(v / 100000).toFixed(2)} L` : v >= 1000 ? `₹${(v / 1000).toFixed(1)} K` : `₹${Math.round(v)}`);

/**
 * The overview (CEO and Admin): condensed, one screen, in the sidebar's order
 * (HR Management → Production → Orders → Payroll).
 *   1. One line saying how the day looks
 *   2. Needs attention: only what is wrong right now (hidden when nothing is)
 *   3. Four headline cards, one per area, each with one number, one line of context and a meter
 *   4. Four small panels with just enough detail to act on, each linking to its full page
 * Each person can rearrange, resize and hide these blocks (Customize, src/lib/dashboard.ts).
 * Details live on the pages themselves (drill down), not here.
 */
export function OverviewBoard({
  p,
  b,
  approvals,
  shortShifts = 0,
  layout,
  custom,
  supervisor = false,
}: {
  p: People;
  b: BusinessOverview;
  approvals: boolean;
  shortShifts?: number;
  layout: LayoutItem[];
  custom: boolean;
  /** The Supervisor's overview: no pay figures, and links to the Supervisor's own pages */
  supervisor?: boolean;
}) {
  const pay = !supervisor;
  const to = supervisor
    ? { work: "/supervisor/work", attendance: "/supervisor/attendance", theka: "/supervisor/theka" }
    : { work: "/admin/work", attendance: "/admin/attendance", theka: "/admin/theka" };
  const { orders: o, production: w, products, criticalStock: stock } = b;
  const inside = p.gate.inside + p.gate.paused;
  const pendingTotal = p.pending.reduce((s, r) => s + r.total, 0);
  const month = b.monthLabel.split(" ")[0];

  // ---- 1. The day in one line
  const line = [
    `${n(inside)} of ${n(p.headcount.total)} staff inside`,
    w.works ? `${n(w.works)} work${w.works === 1 ? "" : "s"} today, ${pct(w.finished, w.allotted)}% of pieces done` : "no work allotted today",
    `${n(o.open)} open order${o.open === 1 ? "" : "s"}${o.stats.overdue.orders ? `, ${n(o.stats.overdue.orders)} late` : ", none late"}`,
    pay ? (p.pending.length ? `${fmtRupees(pendingTotal)} payroll waiting approval` : `${month} payroll ${compact(p.thisMonth.total)} so far`) : "",
  ].filter(Boolean);

  // ---- 2. Needs attention (most urgent first)
  const alerts: { href: string; icon: LucideIcon; text: ReactNode; tone: "red" | "amber"; action?: string }[] = [];
  if (pay)
    for (const r of p.pending)
      alerts.push({ href: `/admin/payroll?month=${r.month}`, icon: BadgeCheck, tone: "amber", text: <><b>{r.label}</b> payroll · {fmtRupees(r.total)} · {r.employees} staff {approvals ? "waits for your approval" : "waits for the CEO's approval"}</>, action: approvals ? "Review" : undefined });
  if (o.stats.overdue.orders) alerts.push({ href: "/orders/summary?view=overdue", icon: AlarmClock, tone: "red", text: <><b>{n(o.stats.overdue.orders)}</b> order(s) overdue · {n(o.stats.overdue.pcs)} pcs late</> });
  if (stock.count)
    alerts.push({
      href: "/inventory/stock?status=critical",
      icon: PackageX,
      tone: "red",
      text: (
        <>
          <b>{n(stock.count)}</b> product{stock.count === 1 ? "" : "s"} below critical stock
          <span className="text-ink-faint">
            {": "}
            {stock.items.map((p) => `${p.name} (${n(p.stockQty)} left)`).join(", ")}
            {stock.count > stock.items.length ? ` and ${n(stock.count - stock.items.length)} more` : ""}
          </span>
        </>
      ),
    });
  if (w.earlierOpen) alerts.push({ href: to.work, icon: TriangleAlert, tone: "amber", text: <><b>{n(w.earlierOpen)}</b> work(s) from earlier days not done yet</> });
  if (p.openShifts) alerts.push({ href: supervisor ? to.attendance : "/admin/attendance?status=open", icon: TriangleAlert, tone: "red", text: <><b>{n(p.openShifts)}</b> earlier shift(s) have no Out time</> });
  if (shortShifts) alerts.push({ href: `/admin/attendance?month=${b.month}&status=short_shift`, icon: CalendarX, tone: "amber", text: <><b>{n(shortShifts)}</b> short shift(s) under 8 hours this month</> });

  const blocks: Partial<Record<BlockId, ReactNode>> = {};
  blocks.day = <p className="text-sm text-ink-soft">{line.join(" · ")}</p>;

  if (alerts.length > 0)
    blocks.attention = (
        <Card className="overflow-hidden">
          <div className="border-b border-line px-5 py-2.5 text-xs font-semibold uppercase tracking-wider text-ink-faint">Needs attention · {alerts.length}</div>
          <ul className="divide-y divide-line">
            {alerts.map((a, i) => (
              <li key={i}>
                <Link href={a.href} className="flex items-center gap-3 px-5 py-2.5 text-sm text-ink transition hover:bg-surface-2/50">
                  <a.icon className={`size-4 shrink-0 ${a.tone === "red" ? "text-red-600" : "text-accent"}`} />
                  <span className="min-w-0 flex-1">{a.text}</span>
                  {a.action ? <span className="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-on-brand">{a.action}</span> : <ArrowRight className="size-4 shrink-0 text-ink-faint" />}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
    );

  // ---- 3. One headline card per area, in the sidebar's order
  blocks["kpi-gate"] = <Kpi href="/gate" area="HR Management" icon={DoorOpen} value={n(inside)} label="inside now" hint={`of ${n(p.headcount.total)} active staff · ${n(p.gate.notIn)} not in`} meter={pct(inside, p.headcount.total)} />;
  blocks["kpi-production"] = <Kpi href={to.work} area="Production" icon={ClipboardCheck} value={w.allotted ? `${pct(w.finished, w.allotted)}%` : "—"} label="pieces done today" hint={w.allotted ? `${n(w.finished)} of ${n(w.allotted)} pcs · ${n(w.works)} works` : w.works ? `${n(w.works)} works, no piece totals` : "No work allotted today"} meter={w.allotted ? pct(w.finished, w.allotted) : undefined} />;
  blocks["kpi-orders"] = <Kpi href="/orders" area="Orders" icon={Package} value={n(o.open)} label="open orders" hint={`${n(o.openPcs)} pcs to deliver · ${o.stats.overdue.orders ? `${n(o.stats.overdue.orders)} late` : "none late"}`} tone={o.stats.overdue.orders ? "red" : "brand"} />;
  if (pay) blocks["kpi-payroll"] = <Kpi href={`/admin/payroll?month=${b.month}`} area="HR Management" icon={IndianRupee} value={compact(p.thisMonth.total)} label={`${month} payroll so far`} hint={<span className="inline-flex flex-wrap items-center gap-1.5">{n(p.thisMonth.hours)} h worked · <RunStatus status={p.thisMonth.status} /></span>} />;

  // ---- 4. Just enough detail to act on, same order
  blocks["hr-today"] = (
        <Panel title="HR Management · today" href="/gate" link="Gate Desk">
          <div className="grid grid-cols-4 gap-2 px-5 py-4 text-center">
            {[
              { l: "Inside", v: p.gate.inside, c: "text-brand" },
              { l: "On break", v: p.gate.paused, c: "text-accent" },
              { l: "Left", v: p.gate.done, c: "text-ink" },
              { l: "Not in", v: p.gate.notIn, c: "text-ink-faint" },
            ].map((s) => (
              <div key={s.l} className="rounded-xl border border-line py-2">
                <div className={`text-lg font-extrabold tabular-nums ${s.c}`}>{n(s.v)}</div>
                <div className="text-[11px] text-ink-faint">{s.l}</div>
              </div>
            ))}
          </div>
          <Foot>
            {n(p.headcount.permanent)} permanent · {n(p.headcount.temporary)} temporary ·{" "}
            <Link href={to.attendance} className="font-semibold text-brand hover:underline">{supervisor ? "Build attendance" : "Attendance"}</Link>
          </Foot>
        </Panel>
  );
  blocks["production-today"] = (
        <Panel title="Production · today" href={to.work} link="Work allotment">
          {w.works === 0 ? (
            <p className="px-5 py-4 text-sm text-ink-faint">No work allotted for today yet.</p>
          ) : (
            <div className="space-y-2.5 px-5 py-4">
              <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${w.done} done, ${w.partial} partly done, ${w.not_started} not started`}>
                <span className="bg-brand" style={{ width: `${pct(w.done, w.works)}%` }} />
                <span className="bg-accent" style={{ width: `${pct(w.partial, w.works)}%` }} />
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-soft">
                <Dot c="bg-brand">{n(w.done)} done</Dot>
                <Dot c="bg-accent">{n(w.partial)} partly done</Dot>
                <Dot c="bg-surface-2 ring-1 ring-line">{n(w.not_started)} not started</Dot>
                <span className="text-ink-faint">· {n(w.employees)} employee{w.employees === 1 ? "" : "s"}</span>
              </div>
            </div>
          )}
          <Foot>
            Theka {month}: <b className="text-ink">{fmtRupees(w.theka.amount)}</b> · {n(w.theka.pieces)} pcs ·{" "}
            <Link href={`${to.theka}?month=${b.month}`} className="font-semibold text-brand hover:underline">Theka work</Link>
          </Foot>
        </Panel>
  );
  blocks["orders-next"] = (
        <Panel title="Orders · next deliveries" href="/orders/summary" link="Order summary">
          {o.nextDeliveries.length === 0 ? (
            <p className="px-5 py-4 text-sm text-ink-faint">Nothing to deliver: every order is delivered.</p>
          ) : (
            <ul className="divide-y divide-line">
              {o.nextDeliveries.slice(0, 4).map((d, i) => (
                <li key={`${d.orderNo}-${i}`}>
                  <Link href={`/orders/${d.orderNo}`} className="flex items-center justify-between gap-3 px-5 py-2 text-sm transition hover:bg-surface-2/50">
                    <span className="min-w-0 truncate">
                      <span className="font-semibold text-ink">{d.product}</span> <span className="text-ink-faint">· {n(d.quantity)} pcs · {d.address}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="hidden text-xs tabular-nums text-ink-faint sm:inline">{ddmmyyyy(d.expectedDelivery)}</span>
                      <DueBadge expected={d.expectedDelivery} today={b.today} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Foot>
            {month}: {n(o.receivedThisMonth.orders)} new order{o.receivedThisMonth.orders === 1 ? "" : "s"} ({n(o.receivedThisMonth.pcs)} pcs) · {n(o.deliveredThisMonth.pcs)} pcs delivered
          </Foot>
        </Panel>
  );
  blocks["orders-top"] = (
        <Panel title={`Orders · most ordered, last ${products.days} days`} href={STONE_ORDERS ? "/orders" : "/orders/models"} link={STONE_ORDERS ? "Orders" : "Product models"}>
          {products.topProducts.length === 0 ? (
            <p className="px-5 py-4 text-sm text-ink-faint">No orders in the last {products.days} days.</p>
          ) : (
            <ul className="space-y-2.5 px-5 py-4">
              {(() => {
                const max = Math.max(1, ...products.topProducts.map((t) => t.pcs));
                return products.topProducts.map((t, i) => (
                  <li key={t.name} className="grid grid-cols-[1.25rem_minmax(0,10rem)_1fr_auto] items-center gap-2.5 text-sm">
                    <span className="text-xs font-semibold tabular-nums text-ink-faint">{i + 1}</span>
                    <span className="truncate font-semibold text-ink" title={t.name}>{t.name}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-surface-2">
                      <span className={`block h-full rounded-full ${i === 0 ? "bg-brand" : "bg-brand/60"}`} style={{ width: `${Math.max(4, (t.pcs / max) * 100)}%` }} />
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-ink-soft">{n(t.pcs)} pcs</span>
                  </li>
                ));
              })()}
            </ul>
          )}
          <Foot>
            {products.bySize.length ? <>By size: {products.bySize.map((s) => `${s.name} ${n(s.pcs)}`).join(" · ")} pcs</> : <>{n(products.models)} saved product models</>}
          </Foot>
        </Panel>
  );
  if (pay) blocks["payroll-month"] = (
        <Panel title={`Payroll · ${b.monthLabel} so far`} href={`/admin/payroll?month=${b.month}`} link="Payroll">
          <div className="grid grid-cols-2 gap-2 px-5 py-4 sm:grid-cols-4">
            {[
              { l: "Payable", v: compact(p.thisMonth.total) },
              { l: "Hours worked", v: n(p.thisMonth.hours) },
              { l: "Present days", v: n(p.thisMonth.present) },
              { l: "Staff worked", v: n(p.trend[p.trend.length - 1]?.staff ?? 0) },
            ].map((s) => (
              <div key={s.l} className="rounded-xl border border-line px-2 py-2 text-center">
                <div className="truncate text-lg font-extrabold tabular-nums text-ink">{s.v}</div>
                <div className="text-[11px] text-ink-faint">{s.l}</div>
              </div>
            ))}
          </div>
          <Foot>
            <span className="inline-flex items-center gap-1.5">Status: <RunStatus status={p.thisMonth.status} /></span>
            {p.pending.length ? <> · <b className="text-accent">{fmtRupees(pendingTotal)}</b> waiting approval</> : null}
          </Foot>
        </Panel>
  );
  if (pay) blocks["payroll-6m"] = (
        <Panel title="Payroll, last 6 months" href="/admin/payroll" link="Payroll">
          <div className="flex h-28 items-end gap-2 px-5 pb-2 pt-4" role="img" aria-label="Monthly payroll for the last 6 months">
            {(() => {
              const max = Math.max(1, ...p.trend.map((t) => t.total));
              return p.trend.map((t) => (
                <Link key={t.month} href={`/admin/payroll?month=${t.month}`} className="group flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${t.label}: ${fmtRupees(t.total)}`}>
                  <span
                    className={`w-full max-w-10 rounded-t-md transition group-hover:opacity-80 ${t.status === "paid" || t.status === "approved" ? "bg-brand" : t.status === "submitted" ? "bg-accent" : "bg-brand/30"}`}
                    style={{ height: `${Math.max(4, (t.total / max) * 100)}%` }}
                  />
                  <span className="text-[10px] font-medium text-ink-faint">{t.label.slice(0, 3)}</span>
                </Link>
              ));
            })()}
          </div>
          <Foot>
            {p.lastWithPay ? <>Last: {p.lastWithPay.label} {fmtRupees(p.lastWithPay.total)} · </> : null}
            <Link href="/admin/sheets" className="font-semibold text-brand hover:underline">Sheets & Export</Link>
          </Foot>
        </Panel>
  );
  // Payroll trend: a smooth line over the same months; hover a point for its amount, click to open that month
  if (pay) blocks["payroll-trend"] = (
        <Panel title="Payroll trend" href="/admin/payroll" link="Payroll">
          <div className="px-5 pb-3 pt-9">
            <LineChart
              label="Payroll trend for the last 6 months"
              points={p.trend.map((t, i) => ({
                label: t.label.slice(0, 3),
                value: t.total,
                href: `/admin/payroll?month=${t.month}`,
                title: `${t.label}: ${fmtRupees(t.total)} payable${i === p.trend.length - 1 ? " (so far)" : ""}`,
              }))}
              format={compact}
              height={180}
              lastOpen
            />
          </div>
        </Panel>
  );

  return <DashboardGrid blocks={blocks} layout={layout} custom={custom} defaults={defaultLayout(pay)} />;
}

/** A headline card: area, one big number, one line of context, an optional meter. The whole card opens the area. */
function Kpi({ href, area, icon: Icon, value, label, hint, meter, tone = "brand" }: { href: string; area: string; icon: LucideIcon; value: string; label: string; hint: ReactNode; meter?: number; tone?: "brand" | "red" }) {
  return (
    <Link href={href} className="group block rounded-2xl border border-line bg-surface p-4 shadow-soft transition hover:-translate-y-0.5 hover:border-brand/40">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">{area}</span>
        <Icon className={`size-4 ${tone === "red" ? "text-red-600" : "text-brand"}`} />
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className={`text-2xl font-extrabold tracking-tight tabular-nums ${tone === "red" ? "text-red-600" : "text-ink"}`}>{value}</span>
        <span className="truncate text-xs font-medium text-ink-soft">{label}</span>
      </div>
      {meter !== undefined && (
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, Math.max(2, meter))}%` }} />
        </div>
      )}
      <div className="mt-2 text-xs text-ink-faint">{hint}</div>
    </Link>
  );
}

function Panel({ title, href, link, children, className = "" }: { title: string; href: string; link: string; children: ReactNode; className?: string }) {
  return (
    <Card className={`flex flex-col overflow-hidden ${className}`}>
      <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-2.5">
        <h2 className="text-sm font-bold text-ink">{title}</h2>
        <Link href={href} className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
          {link} <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
    </Card>
  );
}

const Foot = ({ children }: { children: ReactNode }) => <div className="mt-auto truncate border-t border-line px-5 py-2 text-xs text-ink-faint">{children}</div>;
const Dot = ({ c, children }: { c: string; children: ReactNode }) => (
  <span className="inline-flex items-center gap-1.5">
    <span className={`size-2 rounded-full ${c}`} /> {children}
  </span>
);

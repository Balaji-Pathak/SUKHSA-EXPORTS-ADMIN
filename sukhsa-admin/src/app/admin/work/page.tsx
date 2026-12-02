import type { Metadata } from "next";
import { listSupervisors } from "@/lib/services/supervisors";
import { listWork, workView } from "@/lib/services/work";
import { isValidDate, shiftDate, todayIST } from "@/lib/dates";
import { PageHeader } from "@/components/ui/ui";
import { WorkDashboard, type Range, type Stage, type WorkFilters } from "@/components/work/WorkDashboard";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Work allotment") };
export const dynamic = "force-dynamic";

const RANGES = new Set<Range>(["all", "today", "tomorrow", "week", "upcoming", "past", "custom"]);
const STAGES = new Set<Stage>(["upcoming", "today", "overdue", "done"]);
/** How far back the dashboard loads by default; a custom range further back loads more. */
const DAYS_BACK = 120;

type SP = { range?: string; from?: string; to?: string; status?: string; supervisor?: string; employee?: string; date?: string };

/** Admin / CEO: all work (past, today and ahead) with filters. See, edit, mark done or delete any entry. */
export default async function AdminWork({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const today = todayIST();
  // Older links (?date=…) open as a one-day custom range; old ?status=planned|done map to the new statuses.
  const legacyDay = isValidDate(sp.date) ? sp.date : null;
  const initial: WorkFilters = {
    range: legacyDay ? "custom" : RANGES.has(sp.range as Range) ? (sp.range as Range) : "all",
    from: legacyDay ?? (isValidDate(sp.from) ? sp.from : ""),
    to: legacyDay ?? (isValidDate(sp.to) ? sp.to : ""),
    status: STAGES.has(sp.status as Stage) ? (sp.status as Stage) : sp.status === "planned" ? "upcoming" : "",
    sup: sp.supervisor ?? "",
    emp: sp.employee ?? "",
  };
  if (sp.status === "done") initial.status = "done";
  const defaultFrom = shiftDate(today, -DAYS_BACK);
  const loadedFrom = initial.range === "custom" && initial.from && initial.from < defaultFrom ? initial.from : defaultFrom;

  const [sups, rows] = await Promise.all([listSupervisors(), listWork({ from: loadedFrom, order: -1, limit: 5000 })]);

  return (
    <div className="animate-rise space-y-6">
      <PageHeader
        title="Work allotment"
        subtitle="All work given by supervisors: upcoming, today and earlier days. Filter by date, status, supervisor or employee. You can edit, mark done or delete any entry."
      />
      <WorkDashboard items={rows.map(workView)} initial={initial} loadedFrom={loadedFrom} supervisors={sups.map((s) => ({ id: s.id, name: s.name }))} />
    </div>
  );
}

import { notFound } from "next/navigation";
import { currentMonthIST, isValidMonth } from "@/lib/dates";
import { listEmployees } from "@/lib/services/employees";
import { getWork, listWork, workView } from "@/lib/services/work-log";
import { WORK_MANAGEMENT } from "@/lib/work-log";
import { listCycleTimes } from "@/lib/services/cycle-times";
import { loadWorkOptions } from "@/lib/services/work-options";
import { googleStatus } from "@/lib/services/google";
import { monthSheets } from "@/lib/sheets/google-sync";
import type { WorkLog } from "@/lib/schema";
import { ApiError } from "@/lib/api/errors";
import { WorkLogPanel } from "./WorkLogPanel";
import { WorkLogForm } from "./WorkLogForm";

async function people() {
  const employees = await listEmployees({ active: true });
  return employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode, hourlyRate: e.hourlyRate ?? 0 }));
}

/** Server part of the Work Management page (Sukhsa only): Admin / CEO at /admin/work-management. */
export async function WorkLogPage({ basePath, searchParams }: { basePath: string; searchParams: Promise<{ month?: string }> }) {
  if (!WORK_MANAGEMENT) notFound();
  const sp = await searchParams;
  const month = isValidMonth(sp.month) ? sp.month : currentMonthIST();
  const [entries, status, sheets, cycles, workOptions] = await Promise.all([listWork({ month }), googleStatus(), monthSheets(month), listCycleTimes(), loadWorkOptions()]);
  const link = sheets["work-log"];
  const google = { connected: status.connected, link: link ? { url: link.url, syncedAt: new Date(link.syncedAt).toISOString() } : null };
  return <WorkLogPanel month={month} basePath={basePath} entries={entries.map(workView)} google={google} cycles={cycles} workOptions={workOptions} />;
}

/** Add work (no id) or edit one entry, on its own page. */
export async function WorkLogEntryPage({ basePath, id, searchParams }: { basePath: string; id?: string; searchParams: Promise<{ month?: string }> }) {
  if (!WORK_MANAGEMENT) notFound();
  const sp = await searchParams;
  let entry: WorkLog | null = null;
  if (id) {
    try {
      entry = await getWork(id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) notFound();
      throw e;
    }
  }
  const month = entry?.month ?? (isValidMonth(sp.month) ? sp.month : currentMonthIST());
  const [employees, cycles, workOptions] = await Promise.all([people(), listCycleTimes(), loadWorkOptions()]);
  return <WorkLogForm key={id ?? "new"} basePath={basePath} month={month} employees={employees} entry={entry ? workView(entry) : undefined} cycles={cycles} workOptions={workOptions} />;
}

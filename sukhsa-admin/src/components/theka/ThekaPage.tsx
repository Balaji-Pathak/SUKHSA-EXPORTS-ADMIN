import { auth } from "@/auth";
import { currentMonthIST, isValidMonth, monthLabel } from "@/lib/dates";
import { listEmployees } from "@/lib/services/employees";
import { getLock, STATUS_LABEL } from "@/lib/services/locks";
import { entryView, listEntries, listOperations, operationView } from "@/lib/services/theka";
import { googleStatus } from "@/lib/services/google";
import { monthSheets } from "@/lib/sheets/google-sync";
import { ThekaPanel } from "./ThekaPanel";

/** Server part of the Theka work page (Supervisor: /supervisor/theka · Admin / CEO: /admin/theka). */
export async function ThekaPage({ basePath, searchParams }: { basePath: string; searchParams: Promise<{ month?: string; employee?: string }> }) {
  const sp = await searchParams;
  const month = isValidMonth(sp.month) ? sp.month : currentMonthIST();
  const [session, entries, operations, employees, lock] = await Promise.all([auth(), listEntries({ month }), listOperations({ includeInactive: true }), listEmployees({ active: true }), getLock(month)]);
  const role = session?.user?.role;
  const canEditRates = role === "admin" || role === "super_admin";
  // The Google Sheet is for Admin / CEO, like every other sheet.
  const [status, sheets] = canEditRates ? await Promise.all([googleStatus(), monthSheets(month)]) : [null, null];
  const google = status && { connected: status.connected, link: sheets?.theka ? { url: sheets.theka.url, syncedAt: new Date(sheets.theka.syncedAt).toISOString() } : null };
  const locked = lock
    ? `${monthLabel(month)} payroll is ${STATUS_LABEL[lock.status].toLowerCase()}, so its Theka work is locked. ${role === "super_admin" ? "Reopen the payroll month to change it." : "Ask the CEO to reopen the month if something must change."}`
    : null;
  return (
    <ThekaPanel
      month={month}
      basePath={basePath}
      locked={locked}
      entries={entries.map(entryView)}
      operations={operations.map(operationView)}
      employees={employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode }))}
      canEditRates={canEditRates}
      google={google}
      initialEmployee={sp.employee ?? ""}
    />
  );
}

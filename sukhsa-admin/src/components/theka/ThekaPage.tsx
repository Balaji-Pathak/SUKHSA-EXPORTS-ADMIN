import { auth } from "@/auth";
import { currentMonthIST, isValidMonth, monthLabel } from "@/lib/dates";
import { listEmployees } from "@/lib/services/employees";
import { getLock, STATUS_LABEL } from "@/lib/services/locks";
import { entryView, listEntries, listOperations, operationView } from "@/lib/services/theka";
import { ThekaPanel } from "./ThekaPanel";

/** Server part of the Theka work page (Supervisor: /supervisor/theka · Admin / CEO: /admin/theka). */
export async function ThekaPage({ basePath, searchParams }: { basePath: string; searchParams: Promise<{ month?: string; employee?: string }> }) {
  const sp = await searchParams;
  const month = isValidMonth(sp.month) ? sp.month : currentMonthIST();
  const [session, entries, operations, employees, lock] = await Promise.all([auth(), listEntries({ month }), listOperations({ includeInactive: true }), listEmployees({ active: true }), getLock(month)]);
  const role = session?.user?.role;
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
      canEditRates={role === "admin" || role === "super_admin"}
      initialEmployee={sp.employee ?? ""}
    />
  );
}

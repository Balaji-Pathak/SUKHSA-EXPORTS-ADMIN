import type { Metadata } from "next";
import { pageTitle } from "@/lib/company";
import { requireRole } from "@/lib/session";
import { ADMIN_ROLES, STAFF_READ_ROLES } from "@/lib/access";
import { todayIST } from "@/lib/dates";
import { listEmployees } from "@/lib/services/employees";
import { listExits, listLetters } from "@/lib/services/hr";
import { PageHeader } from "@/components/ui/ui";
import { LeavesPage, type LeaveSearch } from "@/components/hr/LeavesPage";
import { HrTabs, type HrTab } from "@/components/hr/HrTabs";
import { ExitsPanel, LettersPanel } from "@/components/hr/HrPanels";

export const metadata: Metadata = { title: pageTitle("Leaves & Letters", " Admin") };
export const dynamic = "force-dynamic";

/** HR › Leaves & Letters: Leaves (as before), Letters and Exits (CEO and Admin). */
export default async function Page({ searchParams }: { searchParams: Promise<LeaveSearch & { tab?: string }> }) {
  const sp = await searchParams;
  const user = await requireRole(STAFF_READ_ROLES);
  const isAdmin = ADMIN_ROLES.includes(user.role);
  const tab: HrTab = isAdmin && (sp.tab === "letters" || sp.tab === "exits") ? sp.tab : "leaves";
  if (!isAdmin) return <LeavesPage sp={sp} base="/admin/leaves" />;
  const exits = await listExits();
  const serving = exits.filter((x) => x.status === "serving").length;
  if (tab === "leaves")
    return (
      <div>
        <HrTabs tab={tab} serving={serving} />
        <LeavesPage sp={sp} base="/admin/leaves" />
      </div>
    );
  const [employees, letters] = await Promise.all([listEmployees(), tab === "letters" ? listLetters() : Promise.resolve([])]);
  const people = employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode, department: e.department, active: e.active })).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="animate-rise">
      <HrTabs tab={tab} serving={serving} />
      {tab === "letters" ? (
        <>
          <PageHeader title="Letters" subtitle="Offer, warning, salary certificate, relieving, experience and termination letters. Each keeps its text as issued; a wrong one can be cancelled, not deleted." />
          <LettersPanel letters={letters} exits={exits} people={people} />
        </>
      ) : (
        <>
          <PageHeader title="Exits" subtitle="Resignations and terminations. The employee works the notice, then is made inactive after the last working day. Old attendance, payroll and letters stay." />
          <ExitsPanel exits={exits} people={people} today={todayIST()} />
        </>
      )}
    </div>
  );
}

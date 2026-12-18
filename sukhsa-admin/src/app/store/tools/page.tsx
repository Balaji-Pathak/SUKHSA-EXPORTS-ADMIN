import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { INVENTORY_ROLES } from "@/lib/access";
import { listEmployees } from "@/lib/services/employees";
import { issueView, listIssues, listTools, toolView } from "@/lib/services/tools";
import { todayIST } from "@/lib/dates";
import { ToolsPanel, type ToolsTab } from "@/components/store/ToolsPanel";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Tools & Equipment") };
export const dynamic = "force-dynamic";

/** Store › Tools & Equipment: the tool list, who has which tool now, and the history of every issue and return. */
export default async function ToolsPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  await requireRole(INVENTORY_ROLES);
  const sp = await searchParams;
  const tab: ToolsTab = sp.view === "tools" ? "tools" : sp.view === "history" ? "history" : "out";
  const [tools, issues, employees] = await Promise.all([
    listTools(),
    listIssues({ open: tab === "out", q: sp.q }),
    listEmployees({ active: true }),
  ]);
  return (
    <ToolsPanel
      tab={tab}
      q={sp.q ?? ""}
      today={todayIST()}
      tools={tools.map(toolView)}
      issues={tab === "tools" ? [] : issues.map(issueView)}
      people={employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode }))}
    />
  );
}

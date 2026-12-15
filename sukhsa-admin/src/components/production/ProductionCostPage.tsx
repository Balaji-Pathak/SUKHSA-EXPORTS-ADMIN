import { notFound } from "next/navigation";
import { currentMonthIST, isValidMonth } from "@/lib/dates";
import { listEmployees } from "@/lib/services/employees";
import { costCatalog, costView, listCosts } from "@/lib/services/production-cost";
import { PRODUCTION_COST } from "@/lib/production-cost";
import { ProductionCostPanel } from "./ProductionCostPanel";

/** Server part of the Production cost page (Sarvottam only): Admin / CEO at /admin/production-cost, Supervisor at /supervisor/production-cost. */
export async function ProductionCostPage({ basePath, searchParams }: { basePath: string; searchParams: Promise<{ month?: string }> }) {
  if (!PRODUCTION_COST) notFound();
  const sp = await searchParams;
  const month = isValidMonth(sp.month) ? sp.month : currentMonthIST();
  const entries = await listCosts({ month });
  // Saved entries may use stones that were switched off since: keep them in the list so they can still be edited.
  const keep = entries.flatMap((e) => [e.fixProductId, e.runnerProductId]).filter((x): x is string => !!x);
  const [catalog, employees] = await Promise.all([costCatalog(keep), listEmployees({ active: true })]);
  return (
    <ProductionCostPanel
      month={month}
      basePath={basePath}
      entries={entries.map(costView)}
      catalog={catalog}
      employees={employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode, hourlyRate: e.hourlyRate ?? 0 }))}
    />
  );
}

import { notFound } from "next/navigation";
import { currentMonthIST, isValidMonth } from "@/lib/dates";
import { listEmployees } from "@/lib/services/employees";
import { costCatalog, costView, getCost, listCosts } from "@/lib/services/production-cost";
import { googleStatus } from "@/lib/services/google";
import { monthSheets } from "@/lib/sheets/google-sync";
import { PRODUCTION_COST } from "@/lib/production-cost";
import { productionItems, type ProductionCost } from "@/lib/schema";
import { ApiError } from "@/lib/api/errors";
import { ProductionCostPanel } from "./ProductionCostPanel";
import { ProductionCostForm } from "./ProductionCostForm";

/** Stones used by saved entries stay choosable even if they were switched off since. */
const usedIds = (entries: ProductionCost[]) => entries.flatMap((e) => productionItems(e).flatMap((i) => [i.fixProductId, i.runnerProductId])).filter((x): x is string => !!x);

async function people() {
  const employees = await listEmployees({ active: true });
  return employees.map((e) => ({ id: e._id, name: e.name, empCode: e.empCode, hourlyRate: e.hourlyRate ?? 0 }));
}

/** Server part of the Production cost page (Sarvottam only): Admin / CEO at /admin/production-cost, Supervisor at /supervisor/production-cost. */
export async function ProductionCostPage({ basePath, searchParams }: { basePath: string; searchParams: Promise<{ month?: string }> }) {
  if (!PRODUCTION_COST) notFound();
  const sp = await searchParams;
  const month = isValidMonth(sp.month) ? sp.month : currentMonthIST();
  const entries = await listCosts({ month });
  const catalog = await costCatalog(usedIds(entries));
  // The Google Sheet button is for Admin / CEO only, as on Theka work (the sheets are shared with them only).
  const [status, sheets] = basePath.startsWith("/admin") ? await Promise.all([googleStatus(), monthSheets(month)]) : [null, null];
  const link = sheets?.["production-cost"];
  const google = status ? { connected: status.connected, link: link ? { url: link.url, syncedAt: new Date(link.syncedAt).toISOString() } : null } : null;
  return <ProductionCostPanel month={month} basePath={basePath} entries={entries.map(costView)} catalog={catalog} employees={await people()} google={google} />;
}

/** Add production (no id) or edit one entry, on its own page. */
export async function ProductionCostEntryPage({ basePath, id, searchParams }: { basePath: string; id?: string; searchParams: Promise<{ month?: string }> }) {
  if (!PRODUCTION_COST) notFound();
  const sp = await searchParams;
  let entry: ProductionCost | null = null;
  if (id) {
    try {
      entry = await getCost(id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) notFound();
      throw e;
    }
  }
  const month = entry?.month ?? (isValidMonth(sp.month) ? sp.month : currentMonthIST());
  const [catalog, employees] = await Promise.all([costCatalog(entry ? usedIds([entry]) : []), people()]);
  return <ProductionCostForm key={id ?? "new"} basePath={basePath} month={month} catalog={catalog} employees={employees} entry={entry ? costView(entry) : undefined} />;
}

"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { btn } from "@/components/ui/ui";
import { toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";

/**
 * Build (or bring up to date) an employee's Google Sheet from the attendance saved in the panel:
 * one spreadsheet per employee with a Summary tab and a tab per month. An existing sheet is reused, never duplicated.
 */
export function BuildEmployeeSheet({ employeeId, label = "Build sheet", compact = true }: { employeeId: string; label?: string; compact?: boolean }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const build = () =>
    run(async () => {
      try {
        const r = await api<{ skipped: boolean; created?: boolean }>("/api/v1/sheets", { method: "POST", body: { action: "sync_employee", employeeId } });
        if (r.skipped) {
          toast("This Google Sheet has edits that aren't in the panel yet. Pull them in Sheets & Export first, then build again.", "info");
          return;
        }
        toast(r.created ? "Google Sheet created" : "Google Sheet updated with the latest attendance, Theka and tea");
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  return (
    <button type="button" disabled={pending} onClick={build} className={compact ? btn.ghost : btn.secondary}>
      <FileSpreadsheet className={compact ? "size-3.5" : "size-4"} /> {pending ? "Updating…" : label}
    </button>
  );
}

"use client";

import { PdfFrame } from "@/components/ui/PdfFrame";
import { useEffect, useState, useTransition } from "react";
import { Download, ExternalLink, Eye, FileDown, Loader2 } from "lucide-react";
import { btn } from "@/components/ui/ui";
import { Modal } from "@/components/ui/Modal";
import { toast } from "@/components/ui/dialogs";
import { pdfLogo } from "@/lib/client/pdf-logo";
import { slipCompany } from "@/lib/client/app-config";
import { salarySlipName, type SalarySlip } from "@/lib/salary-slip";

const icon =
  "grid size-8 place-items-center rounded-lg text-ink-faint transition hover:bg-brand-soft hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:opacity-60";

/** One employee's salary slip: eye = preview in a pop-up, arrow = download. Both use the same PDF, as in Orders. */
export function SalarySlipButtons({ slip }: { slip: SalarySlip }) {
  const [busy, setBusy] = useState<"preview" | "download" | null>(null);
  const [pending, run] = useTransition();
  const [pdf, setPdf] = useState<string | null>(null);
  const name = salarySlipName(slip);
  // Free the in-memory file when the pop-up closes or the page is left.
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf); }, [pdf]);

  const make = (what: "preview" | "download") => {
    setBusy(what);
    run(async () => {
      try {
        const [{ buildSalarySlipPdf }, logo, company] = await Promise.all([import("@/lib/salary-slip-pdf"), pdfLogo(), slipCompany()]);
        const doc = buildSalarySlipPdf(slip, company, logo);
        if (what === "preview") setPdf(URL.createObjectURL(doc.output("blob")));
        else {
          doc.save(name);
          toast(`Downloaded ${name}`);
        }
      } catch (e) {
        toast(`Could not make the PDF: ${(e as Error).message}`, "error");
      }
    });
  };
  const downloadShown = () => {
    if (!pdf) return;
    const a = document.createElement("a");
    a.href = pdf;
    a.download = name;
    a.click();
    toast(`Downloaded ${name}`);
  };

  return (
    <>
      <div className="flex items-center justify-center gap-1">
        <button type="button" disabled={pending} onClick={() => make("preview")} aria-label={`Preview salary slip of ${slip.name}`} title="Preview salary slip" className={icon}>
          {pending && busy === "preview" ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
        </button>
        <button type="button" disabled={pending} onClick={() => make("download")} aria-label={`Download salary slip of ${slip.name}`} title="Download salary slip" className={icon}>
          {pending && busy === "download" ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
        </button>
      </div>
      <Modal open={!!pdf} onClose={() => setPdf(null)} title={`${slip.name} · Salary slip of ${slip.monthLabel}`} subtitle={name} size="xl">
        {pdf && (
          <div className="flex flex-col">
            <PdfFrame url={pdf} title={`Salary slip of ${slip.name}`} />
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-3">
              <a href={pdf} target="_blank" rel="noopener" className={`${btn.ghost} mr-auto`} title="Some phones can't show a PDF inside a pop-up">
                <ExternalLink className="size-3.5" /> Open in new tab
              </a>
              <button type="button" onClick={() => setPdf(null)} className={btn.ghost}>
                Close
              </button>
              <button type="button" onClick={downloadShown} className={btn.primary}>
                <FileDown className="size-4" /> Download PDF
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

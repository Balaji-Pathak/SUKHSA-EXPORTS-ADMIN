"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Eye, FileDown, Loader2 } from "lucide-react";
import { btn } from "@/components/ui/ui";
import { Modal } from "@/components/ui/Modal";
import { PdfFrame } from "@/components/ui/PdfFrame";
import { toast } from "@/components/ui/dialogs";
import { pdfLogo } from "@/lib/client/pdf-logo";
import { rfqPdfName } from "@/lib/purchase/rfq";
import { poPdfName } from "@/lib/purchase/po";
import type { PdfCompany, PdfRfq } from "@/lib/purchase/rfq-pdf";
import type { PdfPo } from "@/lib/purchase/po-pdf";

type Doc = { kind: "rfq"; rfq: PdfRfq } | { kind: "po"; po: PdfPo };

/**
 * An eye button for a list row: shows the PDF in a pop-up, with Download.
 * RFQ: the plain copy (no vendor named). PO: the PO as sent to its vendor.
 */
export function PdfPreviewButton({ doc, company }: { doc: Doc; company: PdfCompany }) {
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<{ url: string; name: string } | null>(null);
  useEffect(() => () => { if (view) URL.revokeObjectURL(view.url); }, [view]);
  const no = doc.kind === "rfq" ? doc.rfq.rfqNo : doc.po.poNo;

  const open = async () => {
    setBusy(true);
    try {
      const logo = await pdfLogo();
      if (doc.kind === "rfq") {
        const { buildRfqPdf } = await import("@/lib/purchase/rfq-pdf");
        setView({ url: URL.createObjectURL(buildRfqPdf(doc.rfq, null, company, logo).output("blob")), name: rfqPdfName(no) });
      } else {
        const { buildPoPdf } = await import("@/lib/purchase/po-pdf");
        setView({ url: URL.createObjectURL(buildPoPdf(doc.po, company, logo).output("blob")), name: poPdfName(no, doc.po.vendor?.name) });
      }
    } catch (e) {
      toast(`Could not make the PDF: ${(e as Error).message}`, "error");
    } finally {
      setBusy(false);
    }
  };
  const download = () => {
    if (!view) return;
    const a = document.createElement("a");
    a.href = view.url;
    a.download = view.name;
    a.click();
  };

  return (
    <>
      <button type="button" onClick={() => void open()} disabled={busy} className={`${btn.ghost} px-2`} title={`Preview ${no}`} aria-label={`Preview ${no}`}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
      </button>
      <Modal open={!!view} onClose={() => setView(null)} title={doc.kind === "rfq" ? `${no} · Plain copy` : `${no} · ${doc.po.vendor?.name ?? "No vendor yet"}`} subtitle={view?.name} size="xl">
        {view && (
          <div className="flex flex-col">
            <PdfFrame url={view.url} title={`PDF preview of ${no}`} />
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-3">
              <a href={view.url} target="_blank" rel="noopener" className={`${btn.ghost} mr-auto`}>
                <ExternalLink className="size-3.5" /> Open in new tab
              </a>
              <button type="button" onClick={download} className={btn.secondary}>
                <FileDown className="size-4" /> Download
              </button>
              <button type="button" onClick={() => setView(null)} className={btn.primary}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

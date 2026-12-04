"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookmarkPlus, Check, ClipboardCopy, ExternalLink, Eye, FileDown, Link2, Loader2, Trash2, Undo2 } from "lucide-react";
import { btn } from "@/components/ui/ui";
import { Modal } from "@/components/ui/Modal";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { codeOfModel } from "@/lib/orders/fields";
import type { PdfLogo, PdfOrder } from "@/lib/orders/order-pdf";
import { COMPANY } from "@/lib/company";
import sukhsaLogo from "@/assets/brand/sukhsa-logo.png";

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast("Couldn't copy. Select the text and copy it by hand.", "error");
  }
}

/** Mark one product delivered, or back to pending. */
export function DeliveredToggle({ orderId, itemId, delivered, label }: { orderId: string; itemId: string; delivered: boolean; label: string }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const toggle = async () => {
    if (delivered && !(await confirmDialog({ title: "Mark as not delivered?", message: `${label} goes back to pending.`, confirmLabel: "Mark not delivered" }))) return;
    run(async () => {
      try {
        await api(`/api/v1/orders/${orderId}/items/${itemId}`, { method: "PATCH", body: { delivered: !delivered } });
        toast(delivered ? `${label}: back to pending` : `${label}: delivered`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return delivered ? (
    <button type="button" disabled={pending} onClick={() => void toggle()} className={`${btn.ghost} whitespace-nowrap`} title="Mark as not delivered">
      <Undo2 className="size-3.5" /> Undo
    </button>
  ) : (
    <button type="button" disabled={pending} onClick={() => void toggle()} className={`${btn.secondary} whitespace-nowrap px-3 py-1.5 text-xs`}>
      <Check className="size-3.5" /> Delivered
    </button>
  );
}

/** Copy the order as text, in the same layout as the response sheet's summary. */
export function CopyOrderText({ text }: { text: string }) {
  return (
    <button type="button" onClick={() => void copy(text, "Order details copied")} className={btn.ghost}>
      <ClipboardCopy className="size-3.5" /> Copy details
    </button>
  );
}

/** Copy the public order-form link to send to vendors. */
export function CopyFormLink() {
  return (
    <button type="button" onClick={() => void copy(`${window.location.origin}/order-form`, "Order form link copied. Send it to vendors.")} className={btn.secondary}>
      <Link2 className="size-4" /> Copy vendor link
    </button>
  );
}

/** Admin / CEO: delete a mistaken or duplicate order. */
/**
 * Export the order as a PDF ("<address>_<order date>.pdf"). The PDF code (jsPDF) is loaded only on the first click,
 * so the order pages stay light.
 */
/** The logo for the order PDF: Sukhsa's logo on Sukhsa's site; other companies have none yet (their name is printed). */
async function pdfLogo(): Promise<PdfLogo | null> {
  if (COMPANY.id !== "sukhsa") return null;
  try {
    const res = await fetch(sukhsaLogo.src);
    if (!res.ok) return null;
    return { data: new Uint8Array(await res.arrayBuffer()), width: sukhsaLogo.width, height: sukhsaLogo.height };
  } catch {
    return null; // no logo is better than no PDF
  }
}

/**
 * Preview the order PDF in a pop-up. It is built by the same code as "Export PDF", and "Download" saves
 * exactly the file shown (the same bytes), so the preview and the download can never differ.
 */
export function PreviewOrderPdf({ order, compact = false }: { order: PdfOrder; /** just the eye icon (order list cards) */ compact?: boolean }) {
  const [pending, run] = useTransition();
  const [pdf, setPdf] = useState<{ url: string; name: string } | null>(null);
  // Free the in-memory file when the pop-up closes or the page is left.
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);

  const open = () =>
    run(async () => {
      try {
        const [{ buildOrderPdf, orderPdfName }, logo] = await Promise.all([import("@/lib/orders/order-pdf"), pdfLogo()]);
        const blob = buildOrderPdf(order, COMPANY.name, logo).output("blob");
        setPdf({ url: URL.createObjectURL(blob), name: orderPdfName(order) });
      } catch (e) {
        toast(`Could not make the PDF: ${(e as Error).message}`, "error");
      }
    });
  const download = () => {
    if (!pdf) return;
    const a = document.createElement("a");
    a.href = pdf.url;
    a.download = pdf.name;
    a.click();
    toast(`Downloaded ${pdf.name}`);
  };

  return (
    <>
      {compact ? (
        <button
          type="button"
          disabled={pending}
          onClick={open}
          aria-label={`Preview PDF of order ${order.orderNo}`}
          title="Preview PDF"
          className="grid size-8 place-items-center rounded-lg text-ink-faint transition hover:bg-brand-soft hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:opacity-60"
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />}
        </button>
      ) : (
        <button type="button" disabled={pending} onClick={open} className={`${btn.ghost} whitespace-nowrap`} title="See the order PDF before downloading">
          <Eye className="size-3.5" /> {pending ? "Preparing…" : "Preview PDF"}
        </button>
      )}
      <Modal open={!!pdf} onClose={() => setPdf(null)} title={`Order ${order.orderNo} · PDF preview`} subtitle={pdf?.name} size="xl">
        {pdf && (
          <div className="flex flex-col">
            <iframe src={`${pdf.url}#view=FitH`} title={`PDF preview of order ${order.orderNo}`} className="h-[72dvh] w-full border-0 bg-surface-2" />
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-3">
              <a href={pdf.url} target="_blank" rel="noopener" className={`${btn.ghost} mr-auto`} title="Some phones can't show a PDF inside a pop-up">
                <ExternalLink className="size-3.5" /> Open in new tab
              </a>
              <button type="button" onClick={() => setPdf(null)} className={btn.ghost}>
                Close
              </button>
              <button type="button" onClick={download} className={btn.primary}>
                <FileDown className="size-4" /> Download PDF
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

export function ExportOrderPdf({ order }: { order: PdfOrder }) {
  const [pending, run] = useTransition();
  const exportPdf = () =>
    run(async () => {
      try {
        const [{ downloadOrderPdf, orderPdfName }, logo] = await Promise.all([import("@/lib/orders/order-pdf"), pdfLogo()]);
        downloadOrderPdf(order, COMPANY.name, logo);
        toast(`Downloaded ${orderPdfName(order)}`);
      } catch (e) {
        toast(`Could not make the PDF: ${(e as Error).message}`, "error");
      }
    });
  return (
    <button type="button" disabled={pending} onClick={exportPdf} className={`${btn.ghost} whitespace-nowrap`} title="Download this order as a PDF">
      <FileDown className="size-3.5" /> {pending ? "Preparing…" : "Export PDF"}
    </button>
  );
}

export function DeleteOrderButton({ orderId, orderNo, redirectTo }: { orderId: string; orderNo: string; redirectTo?: string }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const remove = async () => {
    const ok = await confirmDialog({ title: `Delete order ${orderNo}?`, message: "Use this for mistaken or duplicate orders. The deletion is kept in the activity log.", tone: "danger", confirmLabel: "Delete order" });
    if (!ok) return;
    run(async () => {
      try {
        await api(`/api/v1/orders/${orderId}`, { method: "DELETE" });
        toast(`Order ${orderNo} deleted`);
        if (redirectTo) router.push(redirectTo);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return (
    <button type="button" disabled={pending} onClick={() => void remove()} className={`${btn.ghost} text-red-600`}>
      <Trash2 className="size-3.5" /> Delete
    </button>
  );
}

/**
 * Save one product of an existing order as a reusable model (e.g. to repeat last month's order).
 * Takes the product's Size, Plate, Variant and specifications; never Quantity, Color or Brand.
 */
export function SaveItemAsModel({ item, orderNo, n }: { item: { size: string; plate: string; variant?: string | null; glass?: string | null } & Record<"angle" | "khuta" | "pulley" | "stone" | "belt" | "shaft" | "handi" | "hoper", string>; orderNo: string; n: number }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const bt = /BT$/i.test(item.size.trim());
  const code = codeOfModel({ ...item, shaft: item.shaft });
  const save = async () => {
    const ok = await confirmDialog({
      title: `Save model ${code}?`,
      message: `From ${orderNo}, product ${n}: its Size, Plate, Variant and specifications become a model you can pick in new orders. Quantity, Color and Brand are not saved.`,
      confirmLabel: "Save model",
    });
    if (!ok) return;
    run(async () => {
      try {
        const keys = ["angle", "khuta", "pulley", "stone", "belt", "shaft", "handi", "hoper"] as const;
        await api("/api/v1/product-models", {
          method: "POST",
          // BT models keep no pulley (picked in each order)
          body: { from: "order", size: item.size, plate: item.plate, variant: item.variant ?? "", glass: bt ? (item.glass ?? null) : null, specs: Object.fromEntries(keys.map((k) => [k, bt && k === "pulley" ? [] : [item[k]]])) },
        });
        toast(`Model ${code} saved. Pick it under "Select existing model" in new orders.`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return (
    <button type="button" disabled={pending} onClick={() => void save()} className={`${btn.ghost} whitespace-nowrap`} title="Save this product as a reusable model">
      <BookmarkPlus className="size-3.5" /> {pending ? "Saving…" : "Save as Model"}
    </button>
  );
}

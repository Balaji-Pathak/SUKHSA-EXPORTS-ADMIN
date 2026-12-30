"use client";

import { PdfFrame } from "@/components/ui/PdfFrame";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, BookmarkPlus, Check, CheckCheck, ClipboardCopy, ExternalLink, Eye, FileDown, Link2, Loader2, Trash2, Undo2 } from "lucide-react";
import { btn } from "@/components/ui/ui";
import { Modal } from "@/components/ui/Modal";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { pdfLogo } from "@/lib/client/pdf-logo";
import { codeOfModel, isSimple } from "@/lib/orders/fields";
import { askModelName, sameModel, type ModelOption } from "./OrderForm";
import type { PdfOrder } from "@/lib/orders/order-pdf";
import { COMPANY } from "@/lib/company";

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast("Couldn't copy. Select the text and copy it by hand.", "error");
  }
}

/** Mark one product delivered, or back to pending. */
export function DeliveredToggle({ orderId, itemId, delivered, label, due = 0, closed = 0 }: { orderId: string; itemId: string; delivered: boolean; label: string; /** partly sent: pieces still to send (the button closes them) */ due?: number; /** pieces closed without sending */ closed?: number }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const toggle = async () => {
    if (due && !(await confirmDialog({ title: `Close ${due} due?`, message: `${label}: the remaining ${due} won't be sent, and the product is marked fully delivered. You can open the due again later.`, confirmLabel: "Close due" }))) return;
    if (closed && !(await confirmDialog({ title: "Open the due again?", message: `${label}: ${closed} go back to due.`, confirmLabel: "Open due" }))) return;
    if (delivered && !closed && !(await confirmDialog({ title: "Mark as not delivered?", message: `${label} goes back to pending.`, confirmLabel: "Mark not delivered" }))) return;
    run(async () => {
      try {
        await api(`/api/v1/orders/${orderId}/items/${itemId}`, { method: "PATCH", body: { delivered: !delivered } });
        toast(closed ? `${label}: ${closed} due again` : delivered ? `${label}: back to pending` : due ? `${label}: due closed, fully delivered` : `${label}: delivered`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return delivered ? (
    <button type="button" disabled={pending} onClick={() => void toggle()} className={`${btn.ghost} whitespace-nowrap`} title={closed ? "Open the due again" : "Mark as not delivered"}>
      <Undo2 className="size-3.5" /> {closed ? "Open due" : "Undo"}
    </button>
  ) : (
    <button type="button" disabled={pending} onClick={() => void toggle()} className={`${btn.secondary} whitespace-nowrap px-3 py-1.5 text-xs`}>
      <Check className="size-3.5" /> {due ? "Close due" : "Delivered"}
    </button>
  );
}

/**
 * Mark the whole order delivered in one click. `pending`: products not yet delivered; `due`: pieces still to send
 * on partly sent products (those dues get closed). `compact`: just a tick icon, for the order list cards.
 */
export function MarkOrderDelivered({ orderId, orderNo, pending: left, due = 0, compact = false }: { orderId: string; orderNo: string; pending: number; due?: number; compact?: boolean }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const mark = async () => {
    const ok = await confirmDialog({
      title: `Mark ${orderNo} fully delivered?`,
      message: `${left} product${left === 1 ? "" : "s"} not yet delivered will be marked delivered.${due ? ` ${due} pcs still due on partly sent products won't be sent (their due is closed).` : ""} Each product can still be undone on the order page.`,
      confirmLabel: "Mark fully delivered",
    });
    if (!ok) return;
    run(async () => {
      try {
        await api(`/api/v1/orders/${orderId}/delivered`, { method: "POST" });
        toast(`${orderNo} fully delivered`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return compact ? (
    <button
      type="button"
      disabled={pending}
      onClick={() => void mark()}
      aria-label={`Mark order ${orderNo} fully delivered`}
      title="Mark fully delivered"
      className="grid size-8 place-items-center rounded-lg text-ink-faint transition hover:bg-green-500/10 hover:text-green-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:opacity-60"
    >
      {pending ? <Loader2 className="size-4 animate-spin" /> : <CheckCheck className="size-4" />}
    </button>
  ) : (
    <button type="button" disabled={pending} onClick={() => void mark()} className={`${btn.secondary} whitespace-nowrap`}>
      <CheckCheck className="size-4" /> {pending ? "Saving…" : "Mark fully delivered"}
    </button>
  );
}

/** Admin / CEO: approve an order a Supervisor (or a vendor) entered. Their name goes on the PDF as "Approved by". */
export function ApproveOrder({ orderId, orderNo, preparedBy, compact = false }: { orderId: string; orderNo: string; preparedBy: string; compact?: boolean }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const approve = async () => {
    const ok = await confirmDialog({
      title: `Approve ${orderNo}?`,
      message: `Prepared by ${preparedBy}. Your name goes on the order PDF as "Approved by", and ${preparedBy.replace(/ \(.*\)$/, "")} is told it's approved.`,
      confirmLabel: "Approve order",
    });
    if (!ok) return;
    run(async () => {
      try {
        await api(`/api/v1/orders/${orderId}/approve`, { method: "POST" });
        toast(`${orderNo} approved`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return (
    <button type="button" disabled={pending} onClick={() => void approve()} className={`${compact ? btn.secondary : btn.primary} whitespace-nowrap`}>
      {pending ? <Loader2 className="size-4 animate-spin" /> : <BadgeCheck className="size-4" />} {pending ? "Approving…" : "Approve"}
    </button>
  );
}

/** Undo a send recorded by mistake: the quantities go back to due and the stock goes back up. */
export function UndoDispatchButton({ orderId, dispatchId, vehicleNo }: { orderId: string; dispatchId: string; vehicleNo: string }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const undo = async () => {
    if (!(await confirmDialog({ title: "Undo this dispatch?", message: `Everything sent in ${vehicleNo} goes back to due, and its stock goes back up. Use this only for a wrong entry.`, tone: "danger", confirmLabel: "Undo dispatch" }))) return;
    run(async () => {
      try {
        await api(`/api/v1/orders/${orderId}/dispatch/${dispatchId}`, { method: "DELETE" });
        toast("Dispatch undone");
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return (
    <button type="button" disabled={pending} onClick={() => void undo()} className={`${btn.ghost} whitespace-nowrap`}>
      <Undo2 className="size-3.5" /> {pending ? "Undoing…" : "Undo"}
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
            <PdfFrame url={pdf.url} title={`PDF preview of order ${order.orderNo}`} />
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
export function SaveItemAsModel({ item, orderNo, n }: { item: { size: string; plate: string; variant?: string | null; glass?: string | null; tapa?: string | null; millSize?: string | null } & Record<"angle" | "khuta" | "pulley" | "stone" | "belt" | "shaft" | "handi" | "hoper", string>; orderNo: string; n: number }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const bt = /BT$/i.test(item.size.trim());
  const simple = isSimple(item.size);
  const save = async () => {
    const keys = ["angle", "khuta", "pulley", "stone", "belt", "shaft", "handi", "hoper"] as const;
    // BT models keep no pulley (picked in each order); 3 Leg Mill / Fix Stone / Runner Stone keep only a size in MM
    const model = {
      size: item.size,
      plate: simple ? "" : item.plate,
      variant: simple ? "" : (item.variant ?? ""),
      glass: !simple && bt ? (item.glass ?? null) : null,
      millSize: simple ? item.millSize || null : null,
      tapa: !simple && item.tapa ? [item.tapa] : [],
      specs: Object.fromEntries(keys.map((k) => [k, simple || (bt && k === "pulley") ? [] : [item[k]]])) as ModelOption["specs"],
    };
    const models = await api<{ models: ModelOption[] }>("/api/v1/product-models").then((r) => r.models, () => [] as ModelOption[]);
    const twin = sameModel(models, model);
    if (twin) return toast(`This product is the same as model ${twin.code}. Pick it under "Select existing model" in new orders.`, "error");
    const name = await askModelName(models, codeOfModel({ ...item, shaft: item.shaft }));
    if (!name) return;
    run(async () => {
      try {
        await api("/api/v1/product-models", { method: "POST", body: { from: "order", ...model, name } });
        toast(`Model ${name.toUpperCase()} saved from ${orderNo}, product ${n}. Pick it under "Select existing model" in new orders.`);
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

"use client";

import { PdfFrame } from "@/components/ui/PdfFrame";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Building2, ClipboardList, ExternalLink, Eye, FileDown, Loader2, Lock, LockOpen, MessageCircle, Package } from "lucide-react";
import { Badge, Card, PageHeader, btn, field, table } from "@/components/ui/ui";
import { Modal } from "@/components/ui/Modal";
import { promptDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { pdfLogo } from "@/lib/client/pdf-logo";
import { dateLabel, money, phoneLabel } from "@/lib/purchase/rfq";
import { PO_STATUS_LABEL, poMessage, poPdfName, rupeesInWords } from "@/lib/purchase/po";
import type { PdfCompany } from "@/lib/purchase/rfq-pdf";
import type { PoView, VendorView } from "@/lib/services/purchase";
import { RECEIPT_STATUS_LABEL, RECEIPT_STATUS_TONE, receiptStatus, receivedByItem } from "@/lib/purchase/receipts";
import { ReceiptsList, ReceiveButton, type LinkLists } from "./ReceiveGoods";

const ago = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
const num = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const fmtNum = (n?: number) => (n ? num(n) : "—");

/** One Purchase Order: the vendor, items and totals; share it on WhatsApp, preview or download the PDF, cancel it. */
export function PoDetail({ po, stockIds = [], lists, vendors = [], company, sender }: { po: PoView; stockIds?: string[]; lists?: LinkLists; vendors?: VendorView[]; company: PdfCompany; sender: string | null }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  const live = po.status === "issued";
  const v = po.vendor;
  const got = receivedByItem(po);
  const rStatus = receiptStatus(po);
  const anyPending = [...got.values()].some((x) => x.pending > 0);
  const received = po.receipts.some((r) => !r.cancelled);
  const showGot = live || po.receipts.length > 0;
  const span = showGot ? 8 : 5;
  const setClosed = async (close: boolean) => {
    const reason = close
      ? await promptDialog({ title: `Close ${po.poNo}?`, message: "Use this when the vendor won't send the rest. Nothing more can be received until you reopen it.", label: "Reason", placeholder: "e.g. Vendor sent 95 kg as final", confirmLabel: "Close PO", cancelLabel: "Keep open" })
      : "";
    if (reason === null) return;
    run(async () => {
      try {
        await api(`/api/v1/purchase-orders/${po.id}/close`, close ? { body: { reason } } : { method: "DELETE", body: {} });
        toast(close ? `${po.poNo} closed` : `${po.poNo} reopened`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  const [pick, setPick] = useState("");
  /** A PO made without a vendor: choose one now (it's then printed on the PO). */
  const chooseVendor = () =>
    run(async () => {
      if (!pick) return toast("Choose the vendor first", "error");
      try {
        await api(`/api/v1/purchase-orders/${po.id}/vendor`, { body: { vendorId: pick } });
        toast("Vendor added to the PO");
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });

  const makePdf = async () => {
    const [{ buildPoPdf }, logo] = await Promise.all([import("@/lib/purchase/po-pdf"), pdfLogo()]);
    return { blob: buildPoPdf(po, company, logo).output("blob"), name: poPdfName(po.poNo, v?.name) };
  };
  const saveFile = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const markSent = async () => {
    await api(`/api/v1/purchase-orders/${po.id}/sent`, { method: "POST" });
    router.refresh();
  };
  const fail = (e: unknown) => toast(`Could not make the PDF: ${(e as Error).message}`, "error");

  /** Phone: the share sheet sends the PDF itself. Computer: the PDF downloads and the vendor's chat opens. */
  const share = async () => {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const tab = touch ? null : window.open("about:blank", "_blank");
    setBusy("share");
    try {
      const { blob, name } = await makePdf();
      const text = poMessage({ poNo: po.poNo, total: money(po.total), deliveryBy: po.deliveryBy ? dateLabel(po.deliveryBy) : null, vendorName: v?.name ?? null, contactPerson: v?.contactPerson ?? null, company: company.name, sender });
      const file = new File([blob], name, { type: "application/pdf" });
      if (touch && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text, title: `${po.poNo} · Purchase Order` });
          await markSent();
          toast(v ? `${po.poNo} shared. Choose ${v.name} in WhatsApp if you haven't.` : `${po.poNo} shared.`);
          return;
        } catch (e) {
          if ((e as Error).name === "AbortError") return;
        }
      }
      saveFile(blob, name);
      const chat = `https://wa.me/${v?.phone ?? ""}?text=${encodeURIComponent(text)}`;
      if (tab) tab.location.href = chat;
      else window.open(chat, "_blank");
      await markSent();
      toast(v ? `${name} downloaded. Attach it in the WhatsApp chat with ${v.name} and send.` : `${name} downloaded. In WhatsApp, choose the chat, attach the PDF and send.`, "info");
    } catch (e) {
      tab?.close();
      toast(`Could not share: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  };
  const download = async () => {
    setBusy("pdf");
    try {
      const { blob, name } = await makePdf();
      saveFile(blob, name);
      toast(`Downloaded ${name}`);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };
  const showPreview = async () => {
    setBusy("view");
    try {
      const { blob, name } = await makePdf();
      setPreview({ url: URL.createObjectURL(blob), name });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };
  const cancel = async () => {
    const reason = await promptDialog({ title: `Cancel ${po.poNo}?`, message: `${v ? `Let ${v.name} know the order is cancelled. ` : ""} ${po.rfqNo ? `You can then make a new PO from ${po.rfqNo}. ` : ""}This can't be undone.`, label: "Reason", placeholder: "e.g. Rate changed, order on hold", confirmLabel: "Cancel PO", cancelLabel: "Keep it", tone: "danger" });
    if (reason === null) return;
    run(async () => {
      try {
        await api(`/api/v1/purchase-orders/${po.id}/cancel`, { body: { reason } });
        toast(`${po.poNo} cancelled`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };

  return (
    <div className="animate-rise space-y-5">
      <PageHeader
        title={po.poNo}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={live ? "green" : "red"}>{PO_STATUS_LABEL[po.status]}</Badge>
            {live && <Badge tone={RECEIPT_STATUS_TONE[rStatus]}>{RECEIPT_STATUS_LABEL[rStatus]}</Badge>}
            {v?.name ?? "No vendor yet"} · {money(po.total)}
          </span>
        }
        actions={
          <>
            <Link href="/purchase/orders" className={btn.secondary}>
              All POs
            </Link>
            {po.rfqNo && (
              <Link href={`/purchase/rfq/${po.rfqNo}`} className={btn.secondary}>
                {po.rfqNo}
              </Link>
            )}
            <button type="button" onClick={() => void showPreview()} disabled={!!busy} className={btn.secondary}>
              {busy === "view" ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />} Preview
            </button>
            <button type="button" onClick={() => void download()} disabled={!!busy} className={btn.primary}>
              {busy === "pdf" ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />} PDF
            </button>
          </>
        }
      />

      {po.cancelled && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-ink">
          <Ban className="size-5 text-red-600" /> Cancelled by {po.cancelled.by} on {ago(po.cancelled.at)}
          {po.cancelled.reason ? ` · ${po.cancelled.reason}` : ""}
        </div>
      )}

      {po.closed && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-ink">
          <Lock className="size-5 text-sky-600" /> Closed by {po.closed.by} on {ago(po.closed.at)}
          {po.closed.reason ? ` · ${po.closed.reason}` : ""}
          {live && (
            <button type="button" onClick={() => void setClosed(false)} disabled={pending} className={`${btn.secondary} ml-auto`}>
              <LockOpen className="size-4" /> Reopen
            </button>
          )}
        </div>
      )}

      {/* Share bar */}
      <Card>
        <div className="flex flex-wrap items-center gap-3 px-5 py-4">
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-bold text-ink">{v ? `Send the PO to ${v.name}` : "Share the PO"}</div>
            <div className="text-xs text-ink-soft">
              {v ? `${phoneLabel(v.phone)} · ` : "No vendor chosen: WhatsApp opens for you to pick the chat · "}
              {po.sentAt ? `Sent ${ago(po.sentAt)}${po.sentCount > 1 ? ` (${po.sentCount} times)` : ""}` : "Not sent yet"}
            </div>
          </div>
          {live && (
            <button type="button" onClick={() => void share()} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3.5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:brightness-95 disabled:opacity-60">
              {busy === "share" ? <Loader2 className="size-4 animate-spin" /> : <MessageCircle className="size-4" />}
              {po.sentCount ? "Share again" : "Share on WhatsApp"}
            </button>
          )}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card>
          <div className="flex items-center gap-2 border-b border-line px-5 py-3.5 font-bold text-ink">
            <Building2 className="size-4 text-brand" /> Vendor
          </div>
          {v ? (
            <div className="space-y-1 px-5 py-4 text-sm">
              <div className="text-base font-bold text-ink">{v.name}</div>
              {v.contactPerson && <div className="text-ink-soft">Attn: {v.contactPerson}</div>}
              {(v.address || v.city) && <div className="text-ink-soft">{[v.address, v.city].filter(Boolean).join(", ")}</div>}
              <div className="text-ink-soft">{[phoneLabel(v.phone), v.email].filter(Boolean).join(" · ")}</div>
              {v.gstin && <div className="text-ink-soft">GSTIN {v.gstin}</div>}
            </div>
          ) : (
            <div className="space-y-3 px-5 py-4 text-sm">
              <div className="text-ink-soft">No vendor chosen yet. The PDF has an empty vendor box until you choose one.</div>
              {live && (
                <div className="flex flex-wrap gap-2">
                  <select value={pick} onChange={(e) => setPick(e.target.value)} className={`${field.input} mt-0 min-w-0 flex-1`} aria-label="Vendor">
                    <option value="">Choose vendor…</option>
                    {vendors
                      .filter((x) => x.active)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                          {x.city ? ` · ${x.city}` : ""}
                        </option>
                      ))}
                  </select>
                  <button type="button" onClick={chooseVendor} disabled={pending || !pick} className={btn.primary}>
                    Add vendor
                  </button>
                </div>
              )}
            </div>
          )}
        </Card>
        <Card>
          <div className="flex items-center gap-2 border-b border-line px-5 py-3.5 font-bold text-ink">
            <ClipboardList className="size-4 text-brand" /> Order details
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 py-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-ink-faint">PO date</dt>
              <dd className="font-semibold text-ink">{dateLabel(po.date)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-faint">Deliver by</dt>
              <dd className="font-semibold text-ink">{po.deliveryBy ? dateLabel(po.deliveryBy) : "At the earliest"}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-faint">Payment terms</dt>
              <dd className="font-semibold text-ink">{po.paymentTerms ?? "As agreed"}</dd>
            </div>
            <div className="col-span-2 sm:col-span-3">
              <dt className="text-xs text-ink-faint">Deliver to</dt>
              <dd className="font-semibold text-ink">{po.deliveryPlace}</dd>
            </div>
            {po.terms && (
              <div className="col-span-2 sm:col-span-3">
                <dt className="text-xs text-ink-faint">Other terms</dt>
                <dd className="whitespace-pre-line text-ink">{po.terms}</dd>
              </div>
            )}
            <div className="col-span-2 text-xs text-ink-faint sm:col-span-3">
              Made by {po.preparedBy.name} on {ago(po.createdAt)} · {po.rfqNo ? `from ${po.rfqNo}` : "direct PO (no RFQ)"}
            </div>
          </dl>
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3 font-bold text-ink">
          <Package className="size-4 text-brand" /> Items
          {live && !po.closed && (
            <span className="ml-auto inline-flex flex-wrap gap-2">
              {anyPending && received && (
                <button type="button" onClick={() => void setClosed(true)} disabled={pending} className={btn.secondary}>
                  <Lock className="size-4" /> Close PO
                </button>
              )}
              {anyPending && <ReceiveButton po={po} stockIds={stockIds} lists={lists} />}
            </span>
          )}
        </div>
        <div className={table.wrap}>
          <table className={`w-full ${showGot ? "min-w-[860px]" : "min-w-[640px]"} text-left text-sm`}>
            <thead>
              <tr>
                <th className={table.th}>#</th>
                <th className={table.th}>Item</th>
                <th className={table.th}>Code</th>
                <th className={table.thNum}>Quantity</th>
                {showGot && (
                  <>
                    <th className={table.thNum}>Received</th>
                    <th className={table.thNum}>Rejected</th>
                    <th className={table.thNum}>Pending</th>
                  </>
                )}
                <th className={table.thNum}>Rate</th>
                <th className={table.thNum}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {po.items.map((it, i) => (
                <tr key={it.id}>
                  <td className={table.td}>{i + 1}</td>
                  <td className={`${table.td} whitespace-normal`}>
                    <span className="font-semibold text-ink">{it.name}</span>
                    {it.spec && <span className="block text-xs text-ink-faint">{it.spec}</span>}
                  </td>
                  <td className={`${table.td} text-xs text-ink-faint`}>{it.productCode ?? "—"}</td>
                  <td className={table.num}>
                    {num(it.quantity)} <span className="text-xs text-ink-faint">{it.uom}</span>
                  </td>
                  {showGot && (
                    <>
                      <td className={`${table.num} ${got.get(it.id)?.good ? "text-brand" : "text-ink-faint"}`}>{fmtNum(got.get(it.id)?.good)}</td>
                      <td className={`${table.num} ${got.get(it.id)?.rejected ? "text-red-600" : "text-ink-faint"}`}>{fmtNum(got.get(it.id)?.rejected)}</td>
                      <td className={`${table.num} font-semibold`}>{got.get(it.id)?.pending ? num(got.get(it.id)!.pending) : <span className="text-brand">✓</span>}</td>
                    </>
                  )}
                  <td className={table.num}>{money(it.rate)}</td>
                  <td className={`${table.num} font-semibold`}>{money(Math.round(it.rate * it.quantity * 100) / 100)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="text-sm">
              <tr>
                <td className={table.td} colSpan={span}>
                  Items total
                </td>
                <td className={table.num}>{money(po.subtotal)}</td>
              </tr>
              <tr>
                <td className={table.td} colSpan={span}>
                  Freight + GST ({po.gstPercent}%)
                </td>
                <td className={`${table.num} text-ink-soft`}>
                  {po.freight ? money(po.freight) : "Free"} + {money(po.gst)}
                </td>
              </tr>
              <tr className="bg-brand-soft/50">
                <td className={`${table.tdStrong} whitespace-normal`} colSpan={span}>
                  Total <span className="block text-xs font-normal text-ink-soft">{rupeesInWords(po.total)}</span>
                </td>
                <td className={`${table.num} text-base font-extrabold text-brand`}>{money(po.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>

      <ReceiptsList po={po} canCancel={live} />

      {live && !received && (
        <div className="flex justify-end">
          <button type="button" onClick={() => void cancel()} disabled={pending} className={btn.danger}>
            <Ban className="size-4" /> Cancel PO
          </button>
        </div>
      )}

      <Modal open={!!preview} onClose={() => setPreview(null)} title={`${po.poNo} · ${v?.name ?? "No vendor yet"}`} subtitle={preview?.name} size="xl">
        {preview && (
          <div className="flex flex-col">
            <PdfFrame url={preview.url} title={`PDF preview of ${po.poNo}`} />
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-3">
              <a href={preview.url} target="_blank" rel="noopener" className={`${btn.ghost} mr-auto`}>
                <ExternalLink className="size-3.5" /> Open in new tab
              </a>
              <button type="button" onClick={() => void download()} disabled={!!busy} className={btn.secondary}>
                <FileDown className="size-4" /> Download
              </button>
              <button type="button" onClick={() => setPreview(null)} className={btn.primary}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

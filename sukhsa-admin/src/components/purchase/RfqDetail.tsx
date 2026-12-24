"use client";

import { PdfFrame } from "@/components/ui/PdfFrame";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, CalendarClock, CheckCircle2, Eye, FileCheck2, FileDown, Loader2, MessageCircle, Pencil, Trash2, Trophy, Undo2, ExternalLink, ClipboardList } from "lucide-react";
import { Badge, Card, PageHeader, btn, field, table } from "@/components/ui/ui";
import { FormError, Modal } from "@/components/ui/Modal";
import { confirmDialog, promptDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { pdfLogo } from "@/lib/client/pdf-logo";
import { GST_RATES, STAGE_LABEL, STAGE_TONE, dateLabel, lowestRates, money, phoneLabel, quoteFigures, rankQuotes, rfqMessage, rfqPdfName } from "@/lib/purchase/rfq";
import type { PdfCompany } from "@/lib/purchase/rfq-pdf";
import type { LastPrice, RfqView, VendorView } from "@/lib/services/purchase";

type RV = RfqView["vendors"][number];

const ago = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" });
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const num = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
type Last = Record<string, Record<string, LastPrice>>;

const monthLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });

/**
 * The vendor's last price of the item and the change now: "Dec 2026: ₹25 · ▲ ₹5 (20%)" (red when dearer, green
 * when cheaper), or "No price history" when they never quoted it before.
 */
function LastPriceNote({ last, rate, full }: { last?: LastPrice; rate: number | null | undefined; full?: boolean }) {
  if (!last) return <span className="mt-1 block text-xs italic text-ink-faint">No price history</span>;
  const d = rate == null ? null : Math.round((rate - last.rate) * 100) / 100;
  const pct = d != null && last.rate > 0 ? Math.round((d / last.rate) * 1000) / 10 : null;
  return (
    <span className="mt-1 block text-xs text-ink-faint" title={last.paid ? `Ordered at ${money(last.rate)} on ${dateLabel(last.on)} (${last.rfqNo})` : `Quoted ${money(last.rate)} on ${dateLabel(last.on)} (${last.rfqNo})${last.won ? " · we bought from them" : ""}`}>
      {monthLabel(last.on)}
      {last.paid ? " PO" : ""}: {money(last.rate)}
      {full && ` · ${last.rfqNo}`}
      {d != null &&
        (d === 0 ? (
          <span className="ml-1 font-semibold text-ink-soft">· same</span>
        ) : (
          <span className={`ml-1 font-semibold ${d > 0 ? "text-red-500" : "text-emerald-500"}`}>
            · {d > 0 ? "▲" : "▼"} {money(Math.abs(d))} ({Math.abs(pct ?? 0)}%)
          </span>
        ))}
    </span>
  );
}

/**
 * One RFQ. Vendors: share the RFQ with each on WhatsApp (phone: the share sheet sends the PDF itself; computer: the
 * PDF downloads and the vendor's chat opens with the message ready), download their copy, enter their quote.
 * Comparison: every quote side by side, the lowest rate of each item marked, totals ranked L1, L2, … and
 * "Choose" to pick the vendor.
 */
export function RfqDetail({ rfq, vendors, last, po, today, company, sender }: { rfq: RfqView; vendors: VendorView[]; last: Last; po: { poNo: string; total: number } | null; today: string; company: PdfCompany; sender: string | null }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [quoting, setQuoting] = useState<RV | null>(null);
  const [awarding, setAwarding] = useState<RV | null>(null);
  const [preview, setPreview] = useState<{ url: string; name: string; v: RV | null } | null>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  const open = rfq.status === "open";
  const byId = new Map(vendors.map((v) => [v.id, v]));
  const rank = rankQuotes(rfq.items, rfq.vendors);
  const lows = lowestRates(rfq.items, rfq.vendors);
  const quoted = rfq.vendors.filter((v) => v.quote);
  const ranked = quoted
    .filter((v) => rank.has(v.vendorId))
    .map((v) => ({ v, total: quoteFigures(rfq.items, v.quote!).total }))
    .sort((a, b) => a.total - b.total);
  const [best, next] = ranked;
  const left = daysBetween(today, rfq.dueDate);

  const makePdf = async (v: RV | null) => {
    const [{ buildRfqPdf }, logo] = await Promise.all([import("@/lib/purchase/rfq-pdf"), pdfLogo()]);
    const full = v ? byId.get(v.vendorId) : null;
    const vendor = v ? { name: v.name, phone: v.phone, code: full?.code, contactPerson: full?.contactPerson, email: full?.email, gstin: full?.gstin, address: full?.address, city: full?.city } : null;
    const blob = buildRfqPdf(rfq, vendor, company, logo).output("blob");
    return { blob, name: rfqPdfName(rfq.rfqNo, v?.name) };
  };
  const saveFile = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const markSent = async (v: RV) => {
    await api(`/api/v1/rfqs/${rfq.id}/vendors/${v.vendorId}/sent`, { method: "POST" });
    router.refresh();
  };

  /**
   * Share on WhatsApp: the PDF file through the phone's share sheet, or download + open the chat.
   * v = null: the plain copy (no vendor named), for anyone; WhatsApp opens without a chat chosen.
   */
  const share = async (v: RV | null) => {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    // Pop-ups are allowed only straight after a click, so the chat's tab is opened now and pointed at WhatsApp later.
    const tab = touch ? null : window.open("about:blank", "_blank");
    setBusy(v ? v.vendorId : "plain");
    const sent = () => (v ? markSent(v) : api(`/api/v1/rfqs/${rfq.id}/shared`, { method: "POST" }).then(() => router.refresh()));
    try {
      const { blob, name } = await makePdf(v);
      const full = v ? byId.get(v.vendorId) : undefined;
      const text = rfqMessage({ rfqNo: rfq.rfqNo, items: rfq.items.length, dueDate: rfq.dueDate, vendorName: v?.name ?? null, contactPerson: full?.contactPerson ?? null, company: company.name, sender });
      const file = new File([blob], name, { type: "application/pdf" });
      if (touch && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text, title: `${rfq.rfqNo} · Request for Quotation` });
          await sent();
          toast(v ? `${rfq.rfqNo} shared. Choose ${v.name} in WhatsApp if you haven't.` : `${rfq.rfqNo} shared.`);
          return;
        } catch (e) {
          if ((e as Error).name === "AbortError") return; // closed the share sheet: nothing was sent
        }
      }
      saveFile(blob, name);
      const chat = `https://wa.me/${v ? v.phone : ""}?text=${encodeURIComponent(text)}`;
      if (tab) tab.location.href = chat;
      else window.open(chat, "_blank");
      await sent();
      toast(v ? `${name} downloaded. Attach it in the WhatsApp chat with ${v.name} and send.` : `${name} downloaded. In WhatsApp, choose the chat, attach the PDF and send.`, "info");
    } catch (e) {
      tab?.close();
      toast(`Could not share: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  };
  const download = async (v: RV | null) => {
    setBusy(v ? `pdf:${v.vendorId}` : "pdf");
    try {
      const { blob, name } = await makePdf(v);
      saveFile(blob, name);
      toast(`Downloaded ${name}`);
    } catch (e) {
      toast(`Could not make the PDF: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  };
  const showPreview = async (v: RV | null) => {
    setBusy(v ? `view:${v.vendorId}` : "view");
    try {
      const { blob, name } = await makePdf(v);
      setPreview({ url: URL.createObjectURL(blob), name, v });
    } catch (e) {
      toast(`Could not make the PDF: ${(e as Error).message}`, "error");
    } finally {
      setBusy(null);
    }
  };

  const act = (url: string, method: string, body: unknown, ok: string) =>
    run(async () => {
      try {
        await api(url, { method, body });
        toast(ok);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  const cancel = async () => {
    const reason = await promptDialog({ title: `Cancel ${rfq.rfqNo}?`, message: "It stays in the list as cancelled, with its quotes. This can't be undone.", label: "Reason", placeholder: "e.g. Not needed now", confirmLabel: "Cancel RFQ", cancelLabel: "Keep it", tone: "danger" });
    if (reason === null) return;
    act(`/api/v1/rfqs/${rfq.id}/cancel`, "POST", { reason }, `${rfq.rfqNo} cancelled`);
  };
  const undoAward = async () => {
    if (!(await confirmDialog({ title: "Undo the vendor chosen?", message: `${rfq.award?.name} will no longer be the chosen vendor, and the RFQ opens again.`, confirmLabel: "Undo" }))) return;
    act(`/api/v1/rfqs/${rfq.id}/award`, "DELETE", undefined, "The RFQ is open again");
  };

  return (
    <div className="animate-rise space-y-5">
      <PageHeader
        title={rfq.rfqNo}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={STAGE_TONE[rfq.stage]}>{STAGE_LABEL[rfq.stage]}</Badge>
            {rfq.subject ?? "Request for Quotation"}
          </span>
        }
        actions={
          <>
            <Link href="/purchase/rfq" className={btn.secondary}>
              All RFQs
            </Link>
            <button type="button" onClick={() => void showPreview(null)} disabled={!!busy} className={btn.secondary} title="See the plain copy of the RFQ">
              {busy === "view" ? <Loader2 className="size-4 animate-spin" /> : <Eye className="size-4" />} Preview
            </button>
            {open && (
              <Link href={`/purchase/rfq/${rfq.rfqNo}/edit`} className={btn.primary}>
                <Pencil className="size-4" /> Edit
              </Link>
            )}
          </>
        }
      />

      {rfq.award && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand/30 bg-brand-soft/60 px-4 py-3">
          <Trophy className="size-5 text-brand" />
          <div className="min-w-0 flex-1 text-sm text-ink">
            <b>{rfq.award.name}</b> chosen for {money(rfq.award.total)} by {rfq.award.by} on {ago(rfq.award.at)}
            {rfq.award.note && <span className="block text-ink-soft">Why: {rfq.award.note}</span>}
          </div>
          {po ? (
            <Link href={`/purchase/orders/${po.poNo}`} className={btn.primary}>
              <FileCheck2 className="size-4" /> {po.poNo} · {money(po.total)}
            </Link>
          ) : (
            <>
              <button type="button" onClick={() => void undoAward()} disabled={pending} className={btn.ghost}>
                <Undo2 className="size-3.5" /> Undo
              </button>
              <Link href={`/purchase/orders/new?rfq=${rfq.rfqNo}`} className={btn.primary}>
                <FileCheck2 className="size-4" /> Create purchase order
              </Link>
            </>
          )}
        </div>
      )}
      {rfq.cancelled && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-ink">
          <Ban className="size-5 text-red-600" /> Cancelled by {rfq.cancelled.by} on {ago(rfq.cancelled.at)}
          {rfq.cancelled.reason ? ` · ${rfq.cancelled.reason}` : ""}
        </div>
      )}

      {/* Details: the key dates and terms in one row */}
      <Card>
        <dl className="grid grid-cols-2 divide-line sm:grid-cols-3 lg:grid-cols-6 lg:divide-x">
          {(
            [
              ["RFQ date", dateLabel(rfq.date), null],
              [
                "Quotes wanted by",
                dateLabel(rfq.dueDate),
                open ? (
                  <span className={`text-xs font-semibold ${left < 0 ? "text-red-600" : left <= 1 ? "text-accent" : "text-ink-faint"}`}>
                    {left < 0 ? `${-left} day${left === -1 ? "" : "s"} late` : left === 0 ? "due today" : `in ${left} day${left === 1 ? "" : "s"}`}
                  </span>
                ) : null,
              ],
              ["Goods wanted by", rfq.deliveryBy ? dateLabel(rfq.deliveryBy) : "Earliest", null],
              ["Payment terms", rfq.paymentTerms ?? "Vendor to state", null],
            ] as const
          ).map(([k, v, extra]) => (
            <div key={k} className="px-5 py-4">
              <dt className="text-xs text-ink-faint">{k}</dt>
              <dd className="mt-0.5 font-semibold text-ink">{v}</dd>
              {extra}
            </div>
          ))}
          <div className="col-span-2 px-5 py-4">
            <dt className="text-xs text-ink-faint">Deliver to</dt>
            <dd className="mt-0.5 text-sm font-semibold text-ink">{rfq.deliveryPlace}</dd>
            <span className="text-xs text-ink-faint">Prepared by {rfq.preparedBy.name}</span>
          </div>
        </dl>
        {rfq.terms && (
          <div className="border-t border-line px-5 py-3 text-sm">
            <span className="text-xs text-ink-faint">Other terms</span>
            <p className="whitespace-pre-line text-ink">{rfq.terms}</p>
          </div>
        )}
      </Card>

      {/* Items */}
      <Card>
        <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-3.5">
          <span className="flex items-center gap-2 font-bold text-ink">
            <ClipboardList className="size-4 text-brand" /> Items
          </span>
          <span className="text-xs text-ink-soft">
            {rfq.items.length} item{rfq.items.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className={table.wrap}>
          <table className={`${table.table} min-w-[640px]`}>
            <thead>
              <tr>
                <th className={`${table.th} w-10`}>#</th>
                <th className={table.th}>Item</th>
                <th className={table.th}>Code</th>
                <th className={table.th}>Specification</th>
                <th className={table.thNum}>Quantity</th>
              </tr>
            </thead>
            <tbody>
              {rfq.items.map((it, i) => (
                <tr key={it.id} className={table.row}>
                  <td className={`${table.td} text-ink-faint`}>{i + 1}</td>
                  <td className={`${table.td} whitespace-normal font-semibold text-ink`}>{it.name}</td>
                  <td className={`${table.td} text-xs text-ink-faint`}>{it.productCode ?? "—"}</td>
                  <td className={`${table.td} whitespace-normal text-xs`}>{it.spec ?? <span className="text-ink-faint">—</span>}</td>
                  <td className={table.num}>
                    <span className="font-semibold text-ink">{num(it.quantity)}</span> <span className="text-xs text-ink-faint">{it.uom}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

        {/* Vendors: share, PDF, quote */}
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
            <span className="flex items-center gap-2 font-bold text-ink">
              <MessageCircle className="size-4 text-[#25D366]" /> Vendors
            </span>
            <span className="text-xs text-ink-soft">
              Sent to {rfq.vendors.filter((v) => v.sentCount).length} of {rfq.vendors.length} · {quoted.length} quote{quoted.length === 1 ? "" : "s"} in
            </span>
          </div>
          <ul className="divide-y divide-line">
            {/* Plain copy: no vendor named, for sharing with anyone (works with no vendors on the RFQ) */}
            <li className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-surface-2/40 px-5 py-3.5">
              <div className="min-w-0 flex-1 basis-56">
                <span className="font-semibold text-ink">Plain copy</span>
                <div className="text-xs text-ink-soft">
                  No vendor name on it: share with anyone.{" "}
                  {rfq.shared ? (
                    <span>
                      Shared {ago(rfq.shared.at)}
                      {rfq.shared.count > 1 ? ` (${rfq.shared.count} times)` : ""}
                    </span>
                  ) : (
                    <span className="text-ink-faint">Not shared yet</span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {rfq.status !== "cancelled" && (
                  <button type="button" onClick={() => void share(null)} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:brightness-95 disabled:opacity-60">
                    {busy === "plain" ? <Loader2 className="size-3.5 animate-spin" /> : <MessageCircle className="size-3.5" />}
                    {rfq.shared ? "Share again" : "Share on WhatsApp"}
                  </button>
                )}
                <button type="button" onClick={() => void showPreview(null)} disabled={!!busy} className={btn.ghost} title="See the plain copy of the RFQ">
                  {busy === "view" ? <Loader2 className="size-3.5 animate-spin" /> : <Eye className="size-3.5" />} Preview
                </button>
                <button type="button" onClick={() => void download(null)} disabled={!!busy} className={btn.ghost} title="Download the plain copy of the RFQ">
                  {busy === "pdf" ? <Loader2 className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />} PDF
                </button>
              </div>
            </li>
            {rfq.vendors.map((v) => {
              const f = v.quote ? quoteFigures(rfq.items, v.quote) : null;
              const r = rank.get(v.vendorId);
              const chosen = rfq.award?.vendorId === v.vendorId;
              return (
                <li key={v.vendorId} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 ${chosen ? "bg-brand-soft/40" : ""}`}>
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{v.name}</span>
                      {chosen && <Badge tone="green">Chosen</Badge>}
                      {r && <Badge tone={r === 1 ? "green" : "gray"}>L{r}</Badge>}
                    </div>
                    <div className="text-xs text-ink-soft">
                      {phoneLabel(v.phone)}
                      {" · "}
                      {v.sentAt ? (
                        <span className="text-ink-soft">
                          Sent {ago(v.sentAt)}
                          {v.sentCount > 1 ? ` (${v.sentCount} times)` : ""}
                        </span>
                      ) : (
                        <span className="font-semibold text-accent">Not sent yet</span>
                      )}
                    </div>
                  </div>
                  <div className="min-w-28 text-right">
                    {f ? (
                      <>
                        <div className="font-bold tabular-nums text-ink">{money(f.total)}</div>
                        <div className="text-xs text-ink-faint">{f.complete ? "all items" : `${f.quoted} of ${rfq.items.length} items`}</div>
                      </>
                    ) : (
                      <span className="text-xs text-ink-faint">No quote yet</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {rfq.status !== "cancelled" && (
                      <button type="button" onClick={() => void share(v)} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-2 text-xs font-bold text-white shadow-sm transition hover:brightness-95 disabled:opacity-60">
                        {busy === v.vendorId ? <Loader2 className="size-3.5 animate-spin" /> : <MessageCircle className="size-3.5" />}
                        {v.sentCount ? "Share again" : "Share on WhatsApp"}
                      </button>
                    )}
                    <button type="button" onClick={() => void showPreview(v)} disabled={!!busy} className={btn.ghost} title={`See ${v.name}'s copy of the RFQ`}>
                      {busy === `view:${v.vendorId}` ? <Loader2 className="size-3.5 animate-spin" /> : <Eye className="size-3.5" />} Preview
                    </button>
                    <button type="button" onClick={() => void download(v)} disabled={!!busy} className={btn.ghost} title={`Download ${v.name}'s copy of the RFQ`}>
                      {busy === `pdf:${v.vendorId}` ? <Loader2 className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />} PDF
                    </button>
                    {open && (
                      <button type="button" onClick={() => setQuoting(v)} className={btn.ghost}>
                        <Pencil className="size-3.5" /> {v.quote ? "Edit quote" : "Enter quote"}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>

      {/* Comparison */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
          <span className="flex items-center gap-2 font-bold text-ink">
            <Trophy className="size-4 text-accent" /> Compare quotes
          </span>
          <span className="text-xs text-ink-soft">
            <span className="font-semibold text-brand">Green rate</span> = lowest for that item · L1 = lowest total
          </span>
        </div>
        {!quoted.length ? (
          <div className="px-5 py-10 text-center text-sm text-ink-soft">
            <CalendarClock className="mx-auto mb-2 size-6 text-ink-faint" />
            When vendors reply, use <b>Enter quote</b> next to their name. Their quotes are compared here.
          </div>
        ) : (
          <>
            {best && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line bg-brand/5 px-5 py-3 text-sm text-ink-soft">
                <Trophy className="size-4 text-brand" />
                <span>
                  <b className="text-ink">{best.v.name}</b> is lowest at <b className="text-brand">{money(best.total)}</b>
                  {next && (
                    <>
                      {" "}
                      — {money(Math.round((next.total - best.total) * 100) / 100)} ({Math.round(((next.total - best.total) / next.total) * 1000) / 10}%) less than {next.v.name}
                    </>
                  )}
                </span>
              </div>
            )}
            <div className={table.wrap}>
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr>
                    <th className={`${table.th} align-bottom`}>Item</th>
                    {quoted.map((v) => {
                      const r = rank.get(v.vendorId);
                      return (
                        <th key={v.vendorId} className={`${table.thNum} min-w-44 align-bottom normal-case tracking-normal ${r === 1 ? "bg-brand/10" : ""}`}>
                          <span className="flex items-center justify-end gap-1.5 text-sm font-bold text-ink">
                            {v.name}
                            <Badge tone={r === 1 ? "green" : "gray"}>{r ? `L${r}` : "Part"}</Badge>
                          </span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rfq.items.map((it) => (
                    <tr key={it.id}>
                      <td className={`${table.td} whitespace-normal`}>
                        <span className="font-semibold text-ink">{it.name}</span>
                        <span className="block text-xs text-ink-faint">
                          {num(it.quantity)} {it.uom}
                          {it.spec && ` · ${it.spec}`}
                        </span>
                      </td>
                      {quoted.map((v) => {
                        const rate = v.quote!.rates[it.id];
                        const low = lows.get(it.id)?.vendorIds.includes(v.vendorId);
                        return (
                          <td key={v.vendorId} className={`${table.num} ${rank.get(v.vendorId) === 1 ? "bg-brand/5" : ""}`}>
                            {rate == null ? (
                              <span className="text-xs text-ink-faint">Not quoted</span>
                            ) : (
                              <>
                                <span className={`font-semibold ${low ? "text-brand" : "text-ink"}`}>{money(rate)}</span>
                                <span className="text-xs text-ink-faint"> /{it.uom} = {money(Math.round(rate * it.quantity * 100) / 100)}</span>
                                <LastPriceNote last={last[v.vendorId]?.[it.id]} rate={rate} />
                              </>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="text-sm">
                  <tr>
                    <td className={table.td}>Freight + GST</td>
                    {quoted.map((v) => {
                      const f = quoteFigures(rfq.items, v.quote!);
                      return (
                        <td key={v.vendorId} className={`${table.num} text-ink-soft ${rank.get(v.vendorId) === 1 ? "bg-brand/5" : ""}`}>
                          {v.quote!.freight ? money(v.quote!.freight) : "Free"} + {money(f.gst)} <span className="text-xs text-ink-faint">({v.quote!.gstPercent}%)</span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr className="bg-brand-soft/50">
                    <td className={table.tdStrong}>Total</td>
                    {quoted.map((v) => (
                      <td key={v.vendorId} className={`${table.num} text-base font-extrabold ${rank.get(v.vendorId) === 1 ? "text-brand" : ""}`}>
                        {money(quoteFigures(rfq.items, v.quote!).total)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className={table.td}>Terms</td>
                    {quoted.map((v) => {
                      const q = v.quote!;
                      return (
                        <td key={v.vendorId} className={`${table.num} whitespace-normal text-xs leading-5 text-ink-soft ${rank.get(v.vendorId) === 1 ? "bg-brand/5" : ""}`}>
                          <span className="block">{q.deliveryDays == null ? "Delivery not given" : `Delivery in ${q.deliveryDays} day${q.deliveryDays === 1 ? "" : "s"}`}</span>
                          {q.validTill && <span className="block">Valid till {dateLabel(q.validTill)}</span>}
                          {q.paymentTerms && <span className="block">Payment: {q.paymentTerms}</span>}
                          {q.note && <span className="block italic">{q.note}</span>}
                        </td>
                      );
                    })}
                  </tr>
                  {open && (
                    <tr>
                      <td className={table.td} />
                      {quoted.map((v) => (
                        <td key={v.vendorId} className={`${table.num} ${rank.get(v.vendorId) === 1 ? "bg-brand/5" : ""}`}>
                          <button type="button" onClick={() => setAwarding(v)} className={rank.get(v.vendorId) === 1 ? `${btn.primary} px-3 py-2 text-xs` : `${btn.secondary} px-3 py-2 text-xs`}>
                            <CheckCircle2 className="size-3.5" /> Choose
                          </button>
                        </td>
                      ))}
                    </tr>
                  )}
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Card>

      {open && (
        <div className="flex justify-end">
          <button type="button" onClick={() => void cancel()} disabled={pending} className={btn.danger}>
            <Ban className="size-4" /> Cancel RFQ
          </button>
        </div>
      )}

      <Modal open={!!quoting} onClose={() => setQuoting(null)} title={quoting ? `Quote from ${quoting.name}` : ""} subtitle="Enter the rates from the vendor's reply. Leave an item empty if they didn't quote it." size="xl">
        {quoting && <QuoteForm rfq={rfq} v={quoting} last={last[quoting.vendorId] ?? {}} today={today} onDone={() => setQuoting(null)} />}
      </Modal>
      <Modal open={!!awarding} onClose={() => setAwarding(null)} title={awarding ? `Choose ${awarding.name}?` : ""} subtitle="The RFQ is closed with this vendor. You can undo it later.">
        {awarding && <AwardForm rfq={rfq} v={awarding} rank={rank.get(awarding.vendorId) ?? null} onDone={() => setAwarding(null)} />}
      </Modal>
      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview ? `${rfq.rfqNo} · ${preview.v ? `${preview.v.name}'s copy` : "Plain copy"}` : ""} subtitle={preview?.name} size="xl">
        {preview && (
          <div className="flex flex-col">
            <PdfFrame url={preview.url} title={`PDF preview of ${rfq.rfqNo}`} />
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-6 py-3">
              <a href={preview.url} target="_blank" rel="noopener" className={`${btn.ghost} mr-auto`}>
                <ExternalLink className="size-3.5" /> Open in new tab
              </a>
              <button type="button" onClick={() => void download(preview.v)} disabled={!!busy} className={btn.secondary}>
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

function QuoteForm({ rfq, v, last, today, onDone }: { rfq: RfqView; v: RV; last: Record<string, LastPrice>; today: string; onDone: () => void }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const q = v.quote;
  const [rates, setRates] = useState<Record<string, string>>(() => Object.fromEntries(rfq.items.map((i) => [i.id, q?.rates[i.id] != null ? String(q.rates[i.id]) : ""])));
  const [gst, setGst] = useState(String(q?.gstPercent ?? 18));
  const [freight, setFreight] = useState(q?.freight ? String(q.freight) : "");
  const parsed = Object.fromEntries(Object.entries(rates).map(([k, s]) => [k, s.trim() === "" || Number.isNaN(Number(s)) ? null : Number(s)]));
  const f = quoteFigures(rfq.items, { rates: parsed, gstPercent: Number(gst) || 0, freight: Number(freight) || 0 });

  const send = (method: "PUT" | "DELETE", body?: unknown) =>
    run(async () => {
      setError(null);
      try {
        await api(`/api/v1/rfqs/${rfq.id}/vendors/${v.vendorId}/quote`, { method, body });
        toast(method === "DELETE" ? "Quote removed" : "Quote saved");
        onDone();
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  const opt = <span className="font-normal text-ink-faint">(optional)</span>;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        send("PUT", { rates: parsed, gstPercent: gst, freight: freight || 0, deliveryDays: fd.get("deliveryDays") || null, validTill: fd.get("validTill"), paymentTerms: fd.get("paymentTerms"), note: fd.get("note"), receivedOn: fd.get("receivedOn") });
      }}
      className="space-y-5 px-6 py-5"
    >
      <div className="overflow-x-auto rounded-2xl border border-line">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead>
            <tr>
              <th className={table.th}>Item</th>
              <th className={table.thNum}>Quantity</th>
              <th className={table.thNum}>Rate per unit (₹, before GST)</th>
              <th className={table.thNum}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {rfq.items.map((it, i) => {
              const r = parsed[it.id];
              return (
                <tr key={it.id}>
                  <td className={`${table.td} whitespace-normal`}>
                    <span className="font-semibold text-ink">{it.name}</span>
                    {it.spec && <span className="block text-xs">{it.spec}</span>}
                  </td>
                  <td className={table.num}>
                    {num(it.quantity)} <span className="text-xs text-ink-faint">{it.uom}</span>
                  </td>
                  <td className="border-b border-line px-4 py-2">
                    <input
                      value={rates[it.id]}
                      onChange={(e) => setRates((x) => ({ ...x, [it.id]: e.target.value }))}
                      type="number"
                      min={0}
                      step="any"
                      inputMode="decimal"
                      placeholder="Not quoted"
                      aria-label={`Rate of ${it.name}`}
                      className={`${field.input} ml-auto max-w-40 text-right tabular-nums`}
                      data-autofocus={i === 0 ? true : undefined}
                    />
                    <span className="block text-right">
                      <LastPriceNote last={last[it.id]} rate={r} full />
                    </span>
                  </td>
                  <td className={`${table.num} font-semibold`}>{r == null ? "—" : money(Math.round(r * it.quantity * 100) / 100)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <span className={field.label}>GST %</span>
          <select value={gst} onChange={(e) => setGst(e.target.value)} className={field.input}>
            {[...new Set([...GST_RATES.map(String), gst])].map((g) => (
              <option key={g} value={g}>
                {g === "0" ? "0% (rates include GST / none)" : `${g}%`}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={field.label}>Freight (₹) {opt}</span>
          <input value={freight} onChange={(e) => setFreight(e.target.value)} type="number" min={0} step="any" inputMode="decimal" placeholder="0 = free delivery" className={`${field.input} tabular-nums`} />
        </label>
        <label className="block">
          <span className={field.label}>Delivery in (days) {opt}</span>
          <input name="deliveryDays" type="number" min={0} max={365} defaultValue={q?.deliveryDays ?? ""} className={field.input} />
        </label>
        <label className="block">
          <span className={field.label}>Quote received on</span>
          <input name="receivedOn" type="date" min={rfq.date} max={today} defaultValue={q?.receivedOn ?? today} className={field.input} required />
        </label>
        <label className="block">
          <span className={field.label}>Valid till {opt}</span>
          <input name="validTill" type="date" defaultValue={q?.validTill ?? ""} className={field.input} />
        </label>
        <label className="block sm:col-span-1 lg:col-span-3">
          <span className={field.label}>Payment terms {opt}</span>
          <input name="paymentTerms" defaultValue={q?.paymentTerms ?? ""} maxLength={200} placeholder="e.g. 50% advance, rest on delivery" className={field.input} />
        </label>
        <label className="block sm:col-span-2 lg:col-span-4">
          <span className={field.label}>Note {opt}</span>
          <input name="note" defaultValue={q?.note ?? ""} maxLength={500} placeholder="e.g. Brand Asian Paints, rate firm for 15 days" className={field.input} />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-1 rounded-2xl bg-surface-2/70 px-4 py-3 text-sm tabular-nums">
        <span className="text-ink-soft">Items {money(f.subtotal)}</span>
        <span className="text-ink-soft">Freight {money(f.freight)}</span>
        <span className="text-ink-soft">GST {money(f.gst)}</span>
        <span className="text-base font-extrabold text-ink">Total {money(f.total)}</span>
        <span className="w-full text-right text-xs text-ink-faint">{f.quoted} of {rfq.items.length} items quoted</span>
      </div>

      <FormError message={error} />
      <div className="flex flex-wrap justify-end gap-2">
        {q && (
          <button
            type="button"
            disabled={pending}
            onClick={async () => {
              if (await confirmDialog({ title: `Remove ${v.name}'s quote?`, message: "The rates entered are removed. It stays in the Activity log.", tone: "danger", confirmLabel: "Remove" })) send("DELETE");
            }}
            className={`${btn.danger} mr-auto`}
          >
            <Trash2 className="size-4" /> Remove quote
          </button>
        )}
        <button type="button" onClick={onDone} className={btn.secondary}>
          Cancel
        </button>
        <button type="submit" disabled={pending} className={btn.primary}>
          {pending ? "Saving…" : "Save quote"}
        </button>
      </div>
    </form>
  );
}

function AwardForm({ rfq, v, rank, onDone }: { rfq: RfqView; v: RV; rank: number | null; onDone: () => void }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const f = quoteFigures(rfq.items, v.quote!);
  const notL1 = rank !== 1;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const note = new FormData(e.currentTarget).get("note");
        run(async () => {
          setError(null);
          try {
            await api(`/api/v1/rfqs/${rfq.id}/award`, { body: { vendorId: v.vendorId, note } });
            toast(`${v.name} chosen for ${rfq.rfqNo}`);
            onDone();
            router.refresh();
          } catch (err) {
            setError((err as Error).message);
          }
        });
      }}
    >
      <div className="rounded-2xl bg-surface-2/70 px-4 py-3 text-sm">
        <div className="flex items-center justify-between gap-3">
          <span className="font-semibold text-ink">{v.name}</span>
          <span className="text-lg font-extrabold tabular-nums text-ink">{money(f.total)}</span>
        </div>
        <div className="text-xs text-ink-soft">
          {rank ? `L${rank}` : "Part quote"} · {f.quoted} of {rfq.items.length} items · GST {v.quote!.gstPercent}%{v.quote!.deliveryDays != null ? ` · delivery in ${v.quote!.deliveryDays} days` : ""}
        </div>
      </div>
      {notL1 && <p className="rounded-xl bg-accent-soft px-3 py-2 text-sm text-ink">This is not the lowest full quote (L1). Write why you are choosing them.</p>}
      <label className="block">
        <span className={field.label}>
          {notL1 ? (
            <>
              Reason <span className="text-red-600">*</span>
            </>
          ) : (
            <>
              Note <span className="font-normal text-ink-faint">(optional)</span>
            </>
          )}
        </span>
        <input name="note" maxLength={300} required={notL1} placeholder={notL1 ? "e.g. Faster delivery, better quality" : ""} className={field.input} data-autofocus />
      </label>
      <FormError message={error} />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className={btn.secondary}>
          Cancel
        </button>
        <button type="submit" disabled={pending} className={btn.primary}>
          <CheckCircle2 className="size-4" /> {pending ? "Saving…" : "Choose vendor"}
        </button>
      </div>
    </form>
  );
}

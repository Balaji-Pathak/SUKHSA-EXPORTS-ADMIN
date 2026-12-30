import Link from "next/link";
import { fmtKg, kg, lineWeight } from "@/lib/orders/stone";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, BadgeCheck, CalendarDays, Cog, Hash, Mail, MapPin, Package, Pencil, RefreshCw, StickyNote, Truck, UserRound, Wrench } from "lucide-react";
import { auth } from "@/auth";
import { getOrder, orderView } from "@/lib/services/orders";
import { personLabel, preparedLabel, waitingApproval } from "@/lib/orders/approval";
import { todayIST } from "@/lib/dates";
import { isSimple, orderDescription, spareLabel, variantLabel } from "@/lib/orders/fields";
import type { OrderItem } from "@/lib/schema";
import { itemClosed, itemLeft, itemSent } from "@/lib/orders/order-stats";
import { idProofText } from "@/lib/inventory/dispatch";
import { pageTitle } from "@/lib/company";
import { Badge, Card, btn } from "@/components/ui/ui";
import { DueBadge, OrderStatus, fmtDate, fmtDay, pendingDue } from "@/components/orders/OrderUi";
import { ViewPhotoButton } from "@/components/orders/ReplacementPhoto";
import { ApproveOrder, CopyOrderText, DeleteOrderButton, DeliveredToggle, ExportOrderPdf, MarkOrderDelivered, PreviewOrderPdf, SaveItemAsModel, UndoDispatchButton } from "@/components/orders/OrderActions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ orderNo: string }> }): Promise<Metadata> {
  return { title: pageTitle(`${(await params).orderNo} · Orders`) };
}

/** The specification of a product, in the order the team reads it. */
const SPECS: [keyof OrderItem, string][] = [
  ["millSize", "Size in MM"],
  ["plate", "Plate"],
  ["glass", "Glass"],
  ["variant", "Variant"],
  ["angle", "Angle (Paya)"],
  ["color", "Color"],
  ["khuta", "Khuta"],
  ["pulley", "Pulley"],
  ["belt", "Belt"],
  ["handi", "Handi"],
  ["hoper", "Hoper"],
  ["shaft", "Shaft"],
  ["stone", "Stone"],
  ["tapa", "Tapa"],
];
/** Shown only when given (older orders and 3 Leg Mill / Fix Stone / Runner Stone have none) */
const OPTIONAL_SPECS = new Set<keyof OrderItem>(["glass", "tapa", "millSize"]);
/** Stone orders (Sarvottam): Brand is shown above with Quantity and the date. */
const STONE_SPECS: [keyof OrderItem, string][] = [
  ["stoneType", "Type"],
  ["size", "Size"],
  ["variant", "Variant"],
  ["color", "Color"],
  ["packing", "Packing"],
];

/** One order: the vendor and order information once, then every product in its own card. */
export default async function OrderDetailsPage({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params;
  const [o, session] = await Promise.all([getOrder(orderNo).catch(() => null), auth()]);
  if (!o) notFound();
  const today = todayIST();
  const canDelete = session?.user?.role === "admin" || session?.user?.role === "super_admin";
  const qty = o.items.reduce((s, i) => s + i.quantity, 0);
  // Stone orders: weight of each line (weight per piece × quantity) and of the whole order
  const totalKg = kg(o.items.reduce((s, i) => s + (lineWeight(i.weightEach, i.quantity) ?? 0), 0));
  const delivered = o.items.filter((i) => i.delivered).length;

  const info: { icon: typeof MapPin; label: string; value: React.ReactNode }[] = [
    { icon: MapPin, label: "Name & Address", value: o.address },
    { icon: Mail, label: "Email", value: o.email ? <a href={`mailto:${o.email}`} className="text-brand hover:underline">{o.email}</a> : <span className="font-normal text-ink-faint">Not given</span> },
    { icon: CalendarDays, label: "Order date", value: fmtDay(o.createdAt) },
    { icon: Hash, label: "Products", value: `${o.items.length} · ${qty.toLocaleString("en-IN")} pcs in total${totalKg > 0 ? ` · ${fmtKg(totalKg)}` : ""}` },
    { icon: UserRound, label: o.source === "form" ? "Received via" : "Prepared by", value: preparedLabel(o) },
    ...(o.approval
      ? [{
          icon: BadgeCheck,
          label: "Approved by",
          value: o.approval.status === "approved" ? (
            <>{personLabel(o.approval.by)}{o.approval.at && <span className="block text-xs font-normal text-ink-faint">{fmtDay(o.approval.at)}</span>}</>
          ) : (
            <span className="font-semibold text-amber-600">Waiting for an Admin or the CEO</span>
          ),
        }]
      : []),
  ];

  return (
    <div className="animate-rise mx-auto max-w-6xl space-y-5">
      <Link href="/orders" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-brand">
        <ArrowLeft className="size-4" /> All orders
      </Link>

      {/* Order header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold tracking-wide text-ink-faint">{o.orderNo}</span>
            <OrderStatus o={o} today={today} />
          </div>
          <h1 className="mt-1 truncate text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">{o.address}</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {o.nextDelivery ? <>Next delivery <b className="text-ink">{fmtDate(o.nextDelivery)}</b></> : "Every product has been delivered"}
            {delivered > 0 && o.nextDelivery && <> · {delivered} of {o.items.length} products delivered</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {canDelete && waitingApproval(o) && <ApproveOrder orderId={String(o._id)} orderNo={o.orderNo} preparedBy={preparedLabel(o)} />}
          {o.nextDelivery && <MarkOrderDelivered orderId={String(o._id)} orderNo={o.orderNo} pending={o.items.length - delivered} due={pendingDue(o)} />}
          {/* Everyone who can open orders (CEO, Admin, Supervisor) can edit them; guards never reach /orders */}
          <Link href={`/orders/${o.orderNo}/edit`} className={`${btn.secondary} whitespace-nowrap`}>
            <Pencil className="size-4" /> Edit order
          </Link>
          {canDelete && <DeleteOrderButton orderId={String(o._id)} orderNo={o.orderNo} redirectTo="/orders" />}
          <CopyOrderText text={orderDescription(o)} />
          <PreviewOrderPdf order={orderView(o)} />
          <ExportOrderPdf order={orderView(o)} />
        </div>
      </div>

      {/* Order information (common to all products) */}
      <Card className="p-5">
        <h2 className="mb-4 text-xs font-bold uppercase tracking-wider text-ink-faint">Order details</h2>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {info.map(({ icon: Icon, label, value }) => (
            <div key={label} className="flex min-w-0 gap-3 py-2">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-ink-faint"><Icon className="size-4" /></span>
              <div className="min-w-0">
                <dt className="text-xs text-ink-faint">{label}</dt>
                <dd className="break-words text-sm font-semibold text-ink">{value}</dd>
              </div>
            </div>
          ))}
        </dl>
      </Card>

      {/* Products: one card each */}
      <div className="flex items-center gap-2">
        <Package className="size-4 text-brand" />
        <h2 className="text-sm font-bold text-ink">Products ({o.items.length})</h2>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {o.items.map((it, i) => (
          <section key={it.id} className={`flex flex-col rounded-2xl border bg-surface shadow-soft ${it.delivered ? "border-line opacity-75" : it.expectedDelivery < today ? "border-red-500/40" : "border-line"}`}>
            {/* product header */}
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-lg bg-brand text-sm font-bold text-on-brand">{i + 1}</span>
                <div className="leading-tight">
                  <div className="text-xs text-ink-faint">Product {i + 1}{it.modelCode || it.productName ? "" : " · created new"}</div>
                  <div className="text-lg font-extrabold text-ink">{it.productName ?? it.modelCode ?? [it.size, it.plate.replace(/\s+/g, ""), it.variant].filter(Boolean).join(" ")}</div>
                  {it.modelCode && <div className="mt-0.5"><Badge tone="blue">Saved model</Badge></div>}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1">
                {/* A product already made from a saved model is that model: nothing new to save */}
                {!it.modelCode && !it.productName && <SaveItemAsModel item={it} orderNo={o.orderNo} n={i + 1} />}
                {/* Sent in full: undone from its dispatch below, so the stock comes back too */}
                {!(it.delivered && itemSent(it) >= it.quantity) && (
                  <DeliveredToggle orderId={String(o._id)} itemId={it.id} delivered={it.delivered} label={`${o.orderNo} product ${i + 1}`} due={itemSent(it) ? itemLeft(it) : 0} closed={itemClosed(it)} />
                )}
              </div>
            </div>

            {/* the three things people look for first */}
            <div className="grid grid-cols-3 divide-x divide-line border-b border-line">
              <div className="px-4 py-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Quantity</div>
                <div className="mt-0.5 text-2xl font-extrabold tabular-nums text-ink">{it.quantity.toLocaleString("en-IN")}<span className="ml-1 text-sm font-semibold text-ink-soft">{it.pairProductId ? "pairs" : "pcs"}</span></div>
                {it.pairProductId && <div className="text-xs text-ink-faint">{it.quantity.toLocaleString("en-IN")} Jaam + {it.quantity.toLocaleString("en-IN")} Runner</div>}
              </div>
              <div className="min-w-0 px-4 py-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Brand</div>
                <div className="mt-1"><Badge tone="blue">{it.brand}</Badge></div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">Delivery date</div>
                <div className="mt-0.5 text-base font-bold text-ink">{fmtDate(it.expectedDelivery)}</div>
                <div className="mt-1"><DueBadge expected={it.expectedDelivery} today={today} delivered={it.delivered} /></div>
              </div>
            </div>

            {itemSent(it) > 0 && (
              <div className="border-b border-line px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-ink-soft">
                    Sent <b className="text-ink">{itemSent(it)}</b> of <b className="text-ink">{it.quantity}</b> {it.pairProductId ? "pairs" : "pcs"}
                  </span>
                  {itemLeft(it) > 0 ? <Badge tone="amber">{itemLeft(it)} due</Badge> : itemClosed(it) > 0 ? <Badge>{itemClosed(it)} closed</Badge> : <Badge tone="green">All sent</Badge>}
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <div className={`h-full rounded-full ${itemLeft(it) > 0 ? "bg-amber-500" : "bg-brand"}`} style={{ width: `${Math.min(100, Math.round((itemSent(it) / it.quantity) * 100))}%` }} />
                </div>
              </div>
            )}

            {/* specification */}
            <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-3 px-5 py-4 sm:grid-cols-3">
              {(it.productName ? STONE_SPECS : SPECS.filter(([k]) => it[k] !== "N/A" && (!!it[k] || (!OPTIONAL_SPECS.has(k) && !isSimple(it.size))))).map(([k, label]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-xs text-ink-faint">{label}</dt>
                  <dd className="truncate text-sm font-semibold text-ink" title={String(it[k] ?? "")}>{k === "variant" && !it.productName ? variantLabel(it.variant) || "—" : String(it[k] || "—")}</dd>
                </div>
              ))}
              {it.productName && (
                <>
                  <div className="min-w-0">
                    <dt className="text-xs text-ink-faint">Weight per {it.pairProductId ? "pair" : "piece"}</dt>
                    <dd className="truncate text-sm font-semibold text-ink">{it.weightEach ? fmtKg(it.weightEach) : <span className="font-normal text-ink-faint">No weight saved</span>}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-ink-faint">Total weight</dt>
                    <dd className="truncate text-sm font-semibold text-ink">{it.weightEach ? fmtKg(lineWeight(it.weightEach, it.quantity)!) : "—"}</dd>
                  </div>
                </>
              )}
            </dl>

            {it.specialRequirements && (
              <div className="flex items-start gap-2 border-t border-line bg-accent-soft px-5 py-3 text-sm">
                <Wrench className="mt-0.5 size-4 shrink-0 text-accent" />
                <span><b className="text-ink">Special requirements:</b> <span className="text-ink">{it.specialRequirements}</span></span>
              </div>
            )}
            {!!it.spares?.length && (
              <div className="flex items-start gap-2 border-t border-line px-5 py-3 text-sm">
                <Cog className="mt-0.5 size-4 shrink-0 text-ink-faint" />
                <div className="min-w-0">
                  <b className="text-ink">Spares</b> <span className="text-ink-faint">· loose, with this product</span>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {it.spares.map((s, j) => (
                      <span key={j} className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs font-semibold text-ink">
                        {spareLabel(s)} <span className="text-ink-soft">× {s.qty}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {!!it.replacements?.length && (
              <div className="flex items-start gap-2 border-t border-line bg-amber-50/60 px-5 py-3 text-sm dark:bg-amber-500/10">
                <RefreshCw className="mt-0.5 size-4 shrink-0 text-amber-600" />
                <div className="min-w-0 flex-1">
                  <b className="text-ink">Replacements</b> <span className="text-ink-faint">· parts sent to replace faulty ones</span>
                  <ul className="mt-2 space-y-2">
                    {it.replacements.map((r, j) => (
                      <li key={j} className="flex items-start gap-3 rounded-xl border border-line bg-surface px-3 py-2">
                        {r.photoId ? <ViewPhotoButton thumb photoId={r.photoId} title={`${spareLabel(r)} × ${r.qty}`} reason={r.reason} /> : null}
                        <div className="min-w-0">
                          <div className="font-semibold text-ink">
                            {spareLabel(r)} <span className="text-ink-soft">× {r.qty}</span>
                          </div>
                          <div className={`text-xs ${r.reason ? "text-ink-soft" : "text-ink-faint"}`}>{r.reason ? <>Reason: {r.reason}</> : "No reason given"}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            <div className="flex items-start gap-2 border-t border-line px-5 py-3 text-sm">
              <StickyNote className="mt-0.5 size-4 shrink-0 text-ink-faint" />
              <span className={it.note ? "text-ink" : "text-ink-faint"}>{it.productName && it.note ? <><b>Special note:</b> {it.note}</> : it.note || "No note"}</span>
            </div>
            {it.delivered && it.deliveredAt && (
              <div className="border-t border-line px-5 py-2 text-xs text-ink-faint">
                Delivered {fmtDay(it.deliveredAt)}{it.deliveredBy ? ` · marked by ${it.deliveredBy}` : ""}
              </div>
            )}
          </section>
        ))}
      </div>

      {/* Goods sent so far, newest first */}
      {!!o.dispatches?.length && (
        <Card>
          <h2 className="flex items-center gap-2 border-b border-line px-5 py-3 text-sm font-bold text-ink">
            <Truck className="size-4 text-brand" /> Dispatches ({o.dispatches.length})
          </h2>
          <ul className="divide-y divide-line">
            {[...o.dispatches].reverse().map((d) => {
              const undone = d.lines.every((l) => l.undone);
              return (
                <li key={d.id} className={`flex flex-wrap items-start justify-between gap-3 px-5 py-4 text-sm ${undone ? "opacity-60" : ""}`}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-ink">{d.dispatch.vehicleNo}</b>
                      <span className="text-ink-soft">{[d.dispatch.driverName, d.dispatch.driverMobile].filter(Boolean).join(" · ")}</span>
                      {undone && <Badge>Undone</Badge>}
                    </div>
                    <ul className="mt-1.5 space-y-0.5 text-ink">
                      {d.lines.map((l) => (
                        <li key={l.itemId} className={l.undone ? "text-ink-faint line-through" : ""}>
                          {l.name} <b>× {l.qty}</b>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-1.5 text-xs text-ink-faint">
                      {d.at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} · by {d.by.name || d.by.email}
                      {idProofText(d.dispatch) ? ` · ${idProofText(d.dispatch)}` : ""}
                    </div>
                  </div>
                  {!undone && <UndoDispatchButton orderId={String(o._id)} dispatchId={d.id} vehicleNo={d.dispatch.vehicleNo} />}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

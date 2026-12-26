"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronLeft, ChevronRight, Link2, Pencil, Plus, Puzzle, Trash2, Weight } from "lucide-react";
import { Badge, Card, EmptyState, StatCard, btn, field, table } from "@/components/ui/ui";
import { FormError, Modal } from "@/components/ui/Modal";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { ItemPicker } from "@/components/purchase/ItemPicker";
import { api } from "@/lib/client/api";
import { BOM_PART_STATUS, kg, looksOld, type BomPartStatus } from "@/lib/bom";
import type { BomPartView, BomView } from "@/lib/services/boms";
import type { ProductOption } from "@/lib/services/purchase";

type Near = { id: string; name: string; no: number | null } | null;
type Linked = BomPartView["product"];

const stockText = (p: NonNullable<Linked>) => (p.tracksStock ? `${Number(p.stock.toFixed(3))} ${p.uom ?? ""} in stock` : "no stock kept");

function ProductCell({ p }: { p: Linked }) {
  if (!p) return <span className="text-xs text-ink-faint">Not linked</span>;
  return (
    <Link href={`/inventory/products?q=${encodeURIComponent(p.code)}`} className="group block" title={`${p.code} · ${p.name} (${p.category})`}>
      <span className="block max-w-[14rem] truncate text-sm font-semibold text-ink group-hover:text-brand">
        {p.code} · {p.name}
      </span>
      <span className={`block text-xs ${p.tracksStock && p.stock <= 0 ? "text-red-600" : "text-ink-faint"}`}>
        {stockText(p)}
        {!p.active && " · inactive"}
      </span>
    </Link>
  );
}

/** One BOM: its parts (sub-BOM) with size, qty and weight, and their Inventory products. */
export function BomDetail({ bom, prev, next, products, canEdit }: { bom: BomView; prev: Near; next: Near; products: ProductOption[]; canEdit: boolean }) {
  const router = useRouter();
  const [editBom, setEditBom] = useState(false);
  const [part, setPart] = useState<BomPartView | "new" | null>(null);
  const [showOld, setShowOld] = useState(true);
  const [busy, start] = useTransition();
  const parts = bom.parts.filter((p) => showOld || p.status === "active");

  const removePart = async (p: BomPartView) => {
    if (!(await confirmDialog({ title: `Remove ${p.name}?`, message: `It is taken off ${bom.name}. The change log keeps a record.`, confirmLabel: "Remove part", tone: "danger" }))) return;
    start(async () => {
      try {
        await api(`/api/v1/boms/${bom.id}/parts/${p.id}`, { method: "DELETE" });
        toast(`${p.name} removed`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  const deleteBom = async () => {
    if (
      !(await confirmDialog({
        title: `Delete BOM ${bom.name}?`,
        message: `${bom.code} and its ${bom.parts.length} part${bom.parts.length === 1 ? "" : "s"} are deleted. Inventory products stay. The change log keeps a record.`,
        confirmLabel: "Delete BOM",
        tone: "danger",
      }))
    )
      return;
    start(async () => {
      try {
        await api(`/api/v1/boms/${bom.id}`, { method: "DELETE" });
        toast(`${bom.code} deleted`);
        router.push("/inventory/bom");
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };

  return (
    <div className="animate-rise space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/inventory/bom" className={btn.ghost}>
          <ArrowLeft className="size-3.5" /> All BOMs
        </Link>
        <div className="flex items-center gap-1">
          {prev ? (
            <Link href={`/inventory/bom/${prev.id}`} className={btn.ghost} title={`Previous: ${prev.name}`}>
              <ChevronLeft className="size-3.5" /> <span className="max-w-[10rem] truncate">{prev.name}</span>
            </Link>
          ) : null}
          {next ? (
            <Link href={`/inventory/bom/${next.id}`} className={btn.ghost} title={`Next: ${next.name}`}>
              <span className="max-w-[10rem] truncate">{next.name}</span> <ChevronRight className="size-3.5" />
            </Link>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-soft text-lg font-bold text-brand">{bom.no ?? "–"}</span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-ink">{bom.name}</h1>
            <p className="mt-0.5 text-sm text-ink-faint">
              {bom.code}
              {bom.note ? ` · ${bom.note}` : ""} · BOM of the chakki
            </p>
          </div>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setEditBom(true)} className={btn.secondary}>
              <Pencil className="size-4" /> Edit BOM
            </button>
            <button type="button" disabled={busy} onClick={() => void deleteBom()} className={btn.danger}>
              <Trash2 className="size-4" /> Delete
            </button>
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Puzzle} label="Parts" value={bom.counts.active} hint={bom.counts.old ? `active · ${bom.counts.old} old` : "active"} />
        <StatCard icon={Weight} label="Weight" value={`${kg(bom.weight)} kg`} hint="active parts" tone="ink" />
        <StatCard icon={Link2} label="Linked parts" value={`${bom.counts.linked} of ${bom.parts.length}`} hint="to Inventory products" tone={bom.counts.linked ? "brand" : "ink"} />
        <Card className="p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink-faint">Ready {bom.name.toLowerCase()} in Inventory</p>
          <div className="mt-2">
            <ProductCell p={bom.product} />
          </div>
          {!bom.product && canEdit && (
            <button type="button" onClick={() => setEditBom(true)} className="mt-1 text-xs font-semibold text-brand hover:underline">
              Link a Semi-Finished product
            </button>
          )}
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
          <div>
            <h2 className="font-semibold text-ink">Sub-BOM · parts of {bom.name}</h2>
            <p className="text-xs text-ink-faint">Qty per piece and weight (kg) as in the BOM sheet. Old parts are kept on record but not counted.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {bom.counts.old > 0 && (
              <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-soft">
                <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} className="size-4 accent-[var(--color-brand)]" />
                Show old ({bom.counts.old})
              </label>
            )}
            {canEdit && (
              <button type="button" onClick={() => setPart("new")} className={btn.primary}>
                <Plus className="size-4" /> Add part
              </button>
            )}
          </div>
        </div>

        {bom.parts.length === 0 ? (
          <EmptyState icon={Puzzle} title="No parts yet">
            {canEdit ? "Click Add part to list what this BOM is made of." : "No parts listed yet."}
          </EmptyState>
        ) : (
          <>
            {/* Phone */}
            <ul className="divide-y divide-line md:hidden">
              {parts.map((p, i) => (
                <li key={p.id} className={`p-4 ${p.status === "old" ? "opacity-60" : ""}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink">
                        {i + 1}. {p.name} {p.status === "old" && <Badge>Old</Badge>}
                      </p>
                      <p className="text-xs text-ink-faint">
                        {p.size ?? "No size"} · Qty {p.qty ?? "—"} · {kg(p.weight)} kg
                      </p>
                      {p.note && <p className="mt-0.5 text-xs text-ink-soft">{p.note}</p>}
                      <div className="mt-1.5">
                        <ProductCell p={p.product} />
                      </div>
                    </div>
                    {canEdit && (
                      <div className="flex shrink-0 gap-1">
                        <button type="button" onClick={() => setPart(p)} className={btn.ghost} aria-label={`Edit ${p.name}`}>
                          <Pencil className="size-3.5" />
                        </button>
                        <button type="button" disabled={busy} onClick={() => void removePart(p)} className={`${btn.ghost} text-red-600`} aria-label={`Remove ${p.name}`}>
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {/* Desktop */}
            <div className={`${table.wrap} hidden md:block`}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th className={`${table.th} w-12`}>#</th>
                    <th className={table.th}>Part</th>
                    <th className={table.th}>Size</th>
                    <th className={table.thNum}>Qty / pc</th>
                    <th className={table.thNum}>Weight (kg)</th>
                    <th className={table.th}>Inventory product</th>
                    <th className={table.th}>Note</th>
                    {canEdit && <th className={table.th} aria-label="Actions" />}
                  </tr>
                </thead>
                <tbody>
                  {parts.map((p, i) => (
                    <tr key={p.id} className={`${table.row} ${p.status === "old" ? "opacity-60" : ""}`}>
                      <td className={table.td}>{i + 1}</td>
                      <td className="min-w-56 border-b border-line px-4 py-3">
                        <span className="font-semibold text-ink">{p.name}</span> {p.status === "old" && <Badge>Old</Badge>}
                      </td>
                      <td className={table.td}>{p.size ?? <span className="text-ink-faint">—</span>}</td>
                      <td className={table.num}>{p.qty ?? <span className="text-ink-faint">—</span>}</td>
                      <td className={table.num}>{kg(p.weight)}</td>
                      <td className="border-b border-line px-4 py-3">
                        <ProductCell p={p.product} />
                      </td>
                      <td className="max-w-[14rem] border-b border-line px-4 py-3 text-xs text-ink-soft">{p.note ?? ""}</td>
                      {canEdit && (
                        <td className={`${table.td} text-right`}>
                          <button type="button" onClick={() => setPart(p)} className={btn.ghost}>
                            <Pencil className="size-3.5" /> Edit
                          </button>
                          <button type="button" disabled={busy} onClick={() => void removePart(p)} className={`${btn.ghost} text-red-600 hover:text-red-700`}>
                            <Trash2 className="size-3.5" /> Remove
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-surface-2/40 font-semibold">
                    <td className={table.td} />
                    <td className={table.tdStrong} colSpan={3}>
                      Total · {bom.counts.active} active part{bom.counts.active === 1 ? "" : "s"}
                    </td>
                    <td className={table.num}>{kg(bom.weight)}</td>
                    <td className={table.td} colSpan={canEdit ? 3 : 2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </Card>

      {canEdit && <BomForm open={editBom} onClose={() => setEditBom(false)} bom={bom} products={products} />}
      {canEdit && part && <PartForm key={part === "new" ? "new" : part.id} bomId={bom.id} bomName={bom.name} part={part === "new" ? null : part} products={products} onClose={() => setPart(null)} />}
    </div>
  );
}

/** Picks an Inventory product (optional): search, choose, or clear. */
function ProductLink({ products, value, onChange, label, emptyHint }: { products: ProductOption[]; value: string | null; onChange: (id: string | null) => void; label: string; emptyHint: string }) {
  const [text, setText] = useState("");
  return (
    <ItemPicker
      products={products}
      allProducts={products}
      productId={value}
      text={text}
      onPick={(p) => (onChange(p.id), setText(""))}
      onType={(t) => (setText(t), value && onChange(null))}
      label={label}
      placeholder="Search by code or name (optional)"
      emptyHint={emptyHint}
    />
  );
}

function BomForm({ open, onClose, bom, products }: { open: boolean; onClose: () => void; bom: BomView; products: ProductOption[] }) {
  const router = useRouter();
  const [productId, setProductId] = useState<string | null>(bom.product?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (f: FormData) =>
    start(async () => {
      setError(null);
      try {
        await api(`/api/v1/boms/${bom.id}`, { method: "PUT", body: { no: f.get("no"), name: f.get("name"), note: f.get("note"), productId } });
        toast(`${bom.code} saved`);
        onClose();
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return (
    <Modal open={open} onClose={onClose} title={`Edit ${bom.name}`} subtitle={bom.code}>
      <form action={submit} className="space-y-4">
        <div className="grid grid-cols-[6rem_1fr] gap-3">
          <label>
            <span className={field.label}>No.</span>
            <input name="no" type="number" min={1} defaultValue={bom.no ?? ""} className={field.input} />
          </label>
          <label>
            <span className={field.label}>BOM name</span>
            <input name="name" required minLength={2} maxLength={120} defaultValue={bom.name} className={field.input} />
          </label>
        </div>
        <label className="block">
          <span className={field.label}>Note (optional)</span>
          <input name="note" maxLength={300} defaultValue={bom.note ?? ""} className={field.input} />
        </label>
        <div>
          <span className={field.label}>Ready {bom.name.toLowerCase()} in Inventory (optional)</span>
          <ProductLink products={products.filter((p) => /semi/i.test(p.category))} value={productId} onChange={setProductId} label="Semi-Finished product" emptyHint="Add it in Products & Inventory as Semi-Finished first." />
          <span className={field.hint}>A Semi-Finished product for the ready part, so its stock can be counted in planning later.</span>
        </div>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button disabled={pending} className={btn.primary}>
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function PartForm({ bomId, bomName, part, products, onClose }: { bomId: string; bomName: string; part: BomPartView | null; products: ProductOption[]; onClose: () => void }) {
  const router = useRouter();
  const [status, setStatus] = useState<BomPartStatus>(part?.status ?? "active");
  const [productId, setProductId] = useState<string | null>(part?.product?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const submit = (f: FormData) =>
    start(async () => {
      setError(null);
      const body = { name: f.get("name"), size: f.get("size"), qty: f.get("qty"), weight: f.get("weight"), status, note: f.get("note"), productId };
      try {
        await api(part ? `/api/v1/boms/${bomId}/parts/${part.id}` : `/api/v1/boms/${bomId}/parts`, { method: part ? "PUT" : "POST", body });
        toast(`${String(f.get("name"))} ${part ? "saved" : `added to ${bomName}`}`);
        onClose();
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return (
    <Modal open onClose={onClose} size="lg" title={part ? `Edit ${part.name}` : `Add part to ${bomName}`} subtitle="A part of this BOM's sub-BOM list">
      <form action={submit} className="space-y-4">
        <label className="block">
          <span className={field.label}>Part name</span>
          <input
            name="name"
            required
            maxLength={120}
            autoFocus
            defaultValue={part?.name ?? ""}
            onChange={(e) => !part && looksOld(e.target.value) && setStatus("old")}
            placeholder="e.g. CHANNEL LEG"
            className={field.input}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className={field.label}>Size</span>
            <input name="size" maxLength={60} defaultValue={part?.size ?? ""} placeholder="e.g. 100x50x970" className={field.input} />
          </label>
          <label>
            <span className={field.label}>Qty per piece</span>
            <input name="qty" type="number" min={0} step="any" defaultValue={part?.qty ?? ""} placeholder="e.g. 3" className={field.input} />
          </label>
          <label>
            <span className={field.label}>Weight (kg)</span>
            <input name="weight" type="number" min={0} step="any" defaultValue={part?.weight ?? ""} placeholder="e.g. 23.265" className={field.input} />
          </label>
        </div>
        <div>
          <span className={field.label}>Status</span>
          <div className="flex gap-2">
            {(Object.keys(BOM_PART_STATUS) as BomPartStatus[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${status === s ? "border-brand bg-brand-soft text-brand" : "border-line text-ink-soft hover:border-brand/40"}`}
                aria-pressed={status === s}
              >
                {BOM_PART_STATUS[s].label}
              </button>
            ))}
          </div>
          <span className={field.hint}>Old = an earlier version (e.g. GARD OLD): kept on record, not counted in weight or planning.</span>
        </div>
        <div>
          <span className={field.label}>Inventory product (optional)</span>
          <ProductLink products={products} value={productId} onChange={setProductId} label="Inventory product" emptyHint="Add it in Products & Inventory first, then link it here." />
          <span className={field.hint}>Link the Raw Material or bought part, so stock and buying (RFQ / PO) can be worked out later.</span>
        </div>
        <label className="block">
          <span className={field.label}>Note (optional)</span>
          <input name="note" maxLength={300} defaultValue={part?.note ?? ""} className={field.input} />
        </label>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button disabled={pending} className={btn.primary}>
            {pending ? "Saving…" : part ? "Save part" : "Add part"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

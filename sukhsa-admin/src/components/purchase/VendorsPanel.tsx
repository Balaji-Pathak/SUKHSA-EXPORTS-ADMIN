"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle, Pencil, Plus, Search, Truck } from "lucide-react";
import { Badge, Card, EmptyState, PageHeader, btn, field, table } from "@/components/ui/ui";
import { FormError, Modal } from "@/components/ui/Modal";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { phoneLabel } from "@/lib/purchase/rfq";
import type { VendorView } from "@/lib/services/purchase";

const loose = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Purchase › Vendors: every supplier with contact, WhatsApp number, GSTIN and what they supply. */
export function VendorsPanel({ vendors, showAll }: { vendors: VendorView[]; showAll: boolean }) {
  const [editing, setEditing] = useState<VendorView | "new" | null>(null);
  const [q, setQ] = useState("");
  const words = loose(q).split(" ").filter(Boolean);
  const shown = vendors.filter((v) => words.every((w) => loose(`${v.code} ${v.name} ${v.contactPerson ?? ""} ${v.phone} ${v.city ?? ""} ${v.supplies ?? ""} ${v.gstin ?? ""}`).includes(w)));

  return (
    <div className="animate-rise space-y-5">
      <PageHeader
        title="Vendors"
        subtitle="The suppliers you buy from. Requests for Quotation are shared with them on WhatsApp."
        actions={
          <button type="button" onClick={() => setEditing("new")} className={btn.primary}>
            <Plus className="size-4" /> Add vendor
          </button>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, city, what they supply" className={`${field.input} pl-9`} />
          </div>
          <Link href={showAll ? "/purchase/vendors" : "/purchase/vendors?show=all"} className={btn.ghost}>
            {showAll ? "Hide removed vendors" : "Show removed vendors"}
          </Link>
        </div>
        {!shown.length ? (
          <EmptyState icon={Truck} title={vendors.length ? "No vendor matches the search" : "No vendors yet"}>
            {vendors.length ? "Try another word." : "Add each supplier once with their WhatsApp number. Then send them Requests for Quotation."}
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={`${table.table} min-w-[860px]`}>
              <thead>
                <tr>
                  <th className={table.th}>Vendor</th>
                  <th className={table.th}>Contact</th>
                  <th className={table.th}>WhatsApp</th>
                  <th className={table.th}>City</th>
                  <th className={table.th}>Supplies</th>
                  <th className={table.th}>GSTIN</th>
                  <th className={table.th} />
                </tr>
              </thead>
              <tbody>
                {shown.map((v) => (
                  <tr key={v.id} className={`${table.row} ${v.active ? "" : "opacity-60"}`}>
                    <td className={table.tdStrong}>
                      {v.name} {!v.active && <Badge tone="red">Removed</Badge>}
                      <span className="block text-xs font-normal text-ink-faint">{v.code}</span>
                    </td>
                    <td className={table.td}>{v.contactPerson ?? "—"}</td>
                    <td className={table.td}>
                      <a href={`https://wa.me/${v.phone}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 font-medium text-ink hover:text-brand">
                        <MessageCircle className="size-3.5 text-[#25D366]" /> {phoneLabel(v.phone)}
                      </a>
                    </td>
                    <td className={table.td}>{v.city ?? "—"}</td>
                    <td className={`${table.td} max-w-56 truncate`} title={v.supplies ?? undefined}>{v.supplies ?? "—"}</td>
                    <td className={`${table.td} font-mono text-xs`}>{v.gstin ?? "—"}</td>
                    <td className={`${table.td} text-right`}>
                      <button type="button" onClick={() => setEditing(v)} className={btn.ghost}>
                        <Pencil className="size-3.5" /> Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === "new" ? "Add vendor" : "Edit vendor"} subtitle="The WhatsApp number is where RFQs are shared." size="lg">
        {editing && <VendorForm vendor={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}
      </Modal>
    </div>
  );
}

/** Add or edit a vendor. Also used from the RFQ form ("Add vendor" there): onSaved gets the new vendor's id. */
export function VendorForm({ vendor, onDone, onSaved }: { vendor: VendorView | null; onDone: () => void; onSaved?: (id: string) => void }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const save = (body: unknown, ok: string, url = vendor ? `/api/v1/vendors/${vendor.id}` : "/api/v1/vendors", method = vendor ? "PATCH" : "POST") =>
    run(async () => {
      setError(null);
      try {
        const res = await api<{ id?: string }>(url, { method, body });
        toast(ok);
        if (res.id) onSaved?.(res.id);
        onDone();
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  const remove = async () => {
    if (!vendor) return;
    if (!(await confirmDialog({ title: `Remove ${vendor.name}?`, message: "They leave the vendor list and can't be put on new RFQs. Their past RFQs and quotes stay.", tone: "danger", confirmLabel: "Remove" }))) return;
    save({ active: false }, `${vendor.name} removed`);
  };
  const opt = <span className="font-normal text-ink-faint">(optional)</span>;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const body = Object.fromEntries(["name", "contactPerson", "phone", "email", "gstin", "address", "city", "supplies", "note"].map((k) => [k, String(f.get(k) ?? "")]));
        save(body, vendor ? "Vendor saved" : "Vendor added");
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className={field.label}>Vendor / firm name <span className="text-red-600">*</span></span>
          <input name="name" defaultValue={vendor?.name} maxLength={100} placeholder="e.g. Shree Ganesh Paints" className={field.input} data-autofocus required />
        </label>
        <label className="block">
          <span className={field.label}>Contact person {opt}</span>
          <input name="contactPerson" defaultValue={vendor?.contactPerson ?? ""} maxLength={80} className={field.input} />
        </label>
        <label className="block">
          <span className={field.label}>WhatsApp number <span className="text-red-600">*</span></span>
          <input name="phone" type="tel" inputMode="tel" defaultValue={vendor ? phoneLabel(vendor.phone) : ""} placeholder="98765 43210" className={field.input} required />
          <span className={field.hint}>10-digit mobile number. Other countries: + and the country code.</span>
        </label>
        <label className="block">
          <span className={field.label}>Email {opt}</span>
          <input name="email" type="email" defaultValue={vendor?.email ?? ""} maxLength={120} className={field.input} />
        </label>
        <label className="block">
          <span className={field.label}>GSTIN {opt}</span>
          <input name="gstin" defaultValue={vendor?.gstin ?? ""} maxLength={15} placeholder="08ABCDE1234F1Z5" className={`${field.input} uppercase`} />
        </label>
        <label className="block sm:col-span-2">
          <span className={field.label}>Address {opt}</span>
          <input name="address" defaultValue={vendor?.address ?? ""} maxLength={300} className={field.input} />
        </label>
        <label className="block">
          <span className={field.label}>City {opt}</span>
          <input name="city" defaultValue={vendor?.city ?? ""} maxLength={60} className={field.input} />
        </label>
        <label className="block">
          <span className={field.label}>What they supply {opt}</span>
          <input name="supplies" defaultValue={vendor?.supplies ?? ""} maxLength={200} placeholder="e.g. Paint, thinner" className={field.input} />
        </label>
        <label className="block sm:col-span-2">
          <span className={field.label}>Note {opt}</span>
          <input name="note" defaultValue={vendor?.note ?? ""} maxLength={300} className={field.input} />
        </label>
      </div>
      <FormError message={error} />
      <div className="flex flex-wrap justify-end gap-2 pt-1">
        {vendor?.active && (
          <button type="button" onClick={() => void remove()} disabled={pending} className={`${btn.danger} mr-auto`}>
            Remove vendor
          </button>
        )}
        {vendor && !vendor.active && (
          <button type="button" onClick={() => save({ active: true }, `${vendor.name} is back on the list`)} disabled={pending} className={`${btn.secondary} mr-auto`}>
            Put back on the list
          </button>
        )}
        <button type="button" onClick={onDone} className={btn.secondary}>
          Cancel
        </button>
        <button type="submit" disabled={pending} className={btn.primary}>
          {pending ? "Saving…" : vendor ? "Save" : "Add vendor"}
        </button>
      </div>
    </form>
  );
}

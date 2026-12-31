"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ImageUp, RotateCcw } from "lucide-react";
import { Card, btn, field } from "@/components/ui/ui";
import { FormError } from "@/components/ui/Modal";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { forgetAppConfig } from "@/lib/client/app-config";
import { type AppConfig, type CompanyDetails } from "@/lib/settings";

const small = `${field.input} py-2!`;

/** A card with its own Save / Undo: saves only this card's part of the settings. */
function Section({ title, help, dirty, onUndo, onSave, children }: { title: string; help: string; dirty: boolean; onUndo: () => void; onSave: () => Promise<void>; children: React.ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      try {
        await onSave();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return (
    <Card>
      <div className="border-b border-line px-5 py-3">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <p className="mt-0.5 text-xs text-ink-soft">{help}</p>
      </div>
      <div className="flex flex-col gap-3 px-5 py-4">
        {children}
        {error && <FormError message={error} />}
        <div className="flex items-center justify-end gap-3">
          {dirty && <span className="text-xs font-medium text-accent">Not saved</span>}
          <button type="button" onClick={onUndo} disabled={!dirty || pending} className={btn.secondary}>
            Undo
          </button>
          <button type="button" onClick={save} disabled={!dirty || pending} className={btn.primary}>
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </Card>
  );
}

/** PNG of the logo, at most 1200 px wide, on a white background (transparent parts stay transparent). */
async function logoPng(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image (PNG or JPG)");
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error("This image can't be read here. Use a PNG or JPG.");
  }
  const scale = Math.min(1, 1200 / bmp.width, 600 / bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/png"));
  if (!blob) throw new Error("Could not prepare the image");
  return blob;
}

function LogoCard({ hasCustom }: { hasCustom: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(0);
  const [custom, setCustom] = useState(hasCustom);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const upload = (file: File) =>
    start(async () => {
      setError(null);
      try {
        const form = new FormData();
        form.append("file", await logoPng(file), "logo.png");
        const res = await fetch("/api/v1/settings/logo", { method: "POST", body: form });
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error ?? "Could not upload the logo");
        setCustom(true);
        setVersion((v) => v + 1);
        toast("Logo updated. It shows everywhere within a few minutes.");
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  const reset = async () => {
    if (!(await confirmDialog({ title: "Go back to the built-in logo?", message: "The uploaded logo is removed.", confirmLabel: "Use built-in" }))) return;
    start(async () => {
      try {
        await api("/api/v1/settings/logo", { method: "DELETE" });
        setCustom(false);
        setVersion((v) => v + 1);
        toast("Built-in logo is back");
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };
  return (
    <Card>
      <div className="border-b border-line px-5 py-3">
        <h2 className="text-sm font-semibold text-ink">Logo</h2>
        <p className="mt-0.5 text-xs text-ink-soft">Shown in the top bar, on the login page and the public order form, and on order PDFs, payslips, POs and RFQs.</p>
      </div>
      <div className="flex flex-wrap items-center gap-4 px-5 py-4">
        <span className="inline-block rounded-2xl border border-line bg-white px-3 py-2 shadow-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/public/logo?v=${version}`} alt="Current logo" style={{ width: 160, height: "auto", display: "block" }} />
        </span>
        <div className="flex flex-col gap-2">
          <p className="text-xs text-ink-soft">{custom ? "Uploaded logo" : "Built-in logo"} · PNG or JPG, best on a white or clear background</p>
          <div className="flex flex-wrap gap-2">
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => (e.target.files?.[0] && upload(e.target.files[0]), (e.target.value = ""))} />
            <button type="button" onClick={() => input.current?.click()} disabled={pending} className={btn.primary}>
              <ImageUp className="size-4" /> {pending ? "Uploading…" : "Upload new logo"}
            </button>
            {custom && (
              <button type="button" onClick={reset} disabled={pending} className={btn.secondary}>
                <RotateCcw className="size-4" /> Use built-in
              </button>
            )}
          </div>
          {error && <FormError message={error} />}
        </div>
      </div>
    </Card>
  );
}

const COMPANY_FIELDS: { key: Exclude<keyof CompanyDetails, "address">; label: string; placeholder: string }[] = [
  { key: "phone", label: "Phone", placeholder: "e.g. +91 98290 00000" },
  { key: "email", label: "Email", placeholder: "e.g. accounts@company.in" },
  { key: "gst", label: "GST no.", placeholder: "e.g. 08ABCDE1234F1Z5" },
  { key: "cin", label: "CIN", placeholder: "Company registration no." },
];

/** Settings beyond the switches: logo, company details and Fill attendance times (pick lists: Product Master). */
export type MorePart = "logo" | "company" | "times" | "links";

/** The parts of Settings kept in app config. `show` picks which ones (each Settings tab shows its own). */
export function SettingsMore({
  initial,
  hasLogo,
  stoneOrders,
  productionSetup,
  show = ["logo", "company", "times", "links"],
}: {
  initial: AppConfig;
  hasLogo: boolean;
  stoneOrders: boolean;
  productionSetup: boolean;
  show?: MorePart[];
}) {
  const [saved, setSaved] = useState(initial);
  const [company, setCompany] = useState(initial.company);
  const [times, setTimes] = useState({ defaultIn: initial.defaultIn, defaultOut: initial.defaultOut });

  const put = async (body: Record<string, unknown>) => {
    const res = await api<AppConfig>("/api/v1/settings/config", { method: "PUT", body });
    forgetAppConfig();
    setSaved(res);
    toast("Saved");
    return res;
  };
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const companyDirty = !same({ ...company, address: company.address.filter((l) => l.trim()) }, saved.company);

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {show.includes("logo") && <LogoCard hasCustom={hasLogo} />}

      {show.includes("company") && (
      <Section
        title="Company details"
        help="Printed on payslips (address, email, CIN), and on POs and RFQs (address, phone, GST). Also the default delivery place."
        dirty={companyDirty}
        onUndo={() => setCompany(saved.company)}
        onSave={async () => setCompany((await put({ company: { ...company, address: company.address.filter((l) => l.trim()) } })).company)}
      >
        <div>
          <span className={field.label}>Address (up to 4 lines)</span>
          <div className="flex flex-col gap-1.5">
            {[0, 1, 2, 3].map((i) => (
              <input
                key={i}
                value={company.address[i] ?? ""}
                maxLength={120}
                onChange={(e) => {
                  const a = [...company.address];
                  while (a.length <= i) a.push("");
                  a[i] = e.target.value;
                  setCompany({ ...company, address: a });
                }}
                placeholder={`Line ${i + 1}`}
                className={small}
                aria-label={`Address line ${i + 1}`}
              />
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {COMPANY_FIELDS.map((f) => (
            <label key={f.key} className="block">
              <span className={field.label}>{f.label}</span>
              <input value={company[f.key]} maxLength={f.key === "email" ? 120 : 40} onChange={(e) => setCompany({ ...company, [f.key]: e.target.value })} placeholder={f.placeholder} className={small} />
            </label>
          ))}
        </div>
      </Section>
      )}

      {show.includes("times") && (
      <Section
        title="Fill attendance"
        help="The In and Out times a new day starts with (and that “Apply defaults” uses). Saved days keep their own times."
        dirty={times.defaultIn !== saved.defaultIn || times.defaultOut !== saved.defaultOut}
        onUndo={() => setTimes({ defaultIn: saved.defaultIn, defaultOut: saved.defaultOut })}
        onSave={async () => {
          const r = await put(times);
          setTimes({ defaultIn: r.defaultIn, defaultOut: r.defaultOut });
        }}
      >
        <div className="flex flex-wrap gap-3">
          <label className="block w-40">
            <span className={field.label}>Default In</span>
            <input type="time" value={times.defaultIn} onChange={(e) => setTimes({ ...times, defaultIn: e.target.value })} className={small} required />
          </label>
          <label className="block w-40">
            <span className={field.label}>Default Out</span>
            <input type="time" value={times.defaultOut} onChange={(e) => setTimes({ ...times, defaultOut: e.target.value })} className={small} required />
          </label>
        </div>
      </Section>
      )}

      {show.includes("links") && (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-ink">Pick lists</h2>
            <p className="mt-0.5 text-xs text-ink-soft">{stoneOrders ? "Order brands, colors and packing, and the" : "Order-form choices and the"} reject reasons are in Product Master.</p>
          </div>
          <Link href="/inventory/product-master" className={btn.secondary}>
            Open Product Master
          </Link>
        </div>
      </Card>
      )}

      {show.includes("links") && productionSetup && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-ink">Daily Production parts and operations</h2>
              <p className="mt-0.5 text-xs text-ink-soft">Add, rename or hide Chakki parts (built-in ones too), departments and operations, with their cycle times.</p>
            </div>
            <Link href="/admin/production-setup" className={btn.secondary}>
              Open Production Setup
            </Link>
          </div>
        </Card>
      )}
    </div>
  );
}

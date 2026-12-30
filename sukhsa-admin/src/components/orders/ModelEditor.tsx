"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheet, Pencil, Plus, Trash2 } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { GLASS_OPTIONS, MILL_SIZES, MODEL_SPEC_KEYS, TAPA_OPTIONS, VARIANTS, applyExtraOptions, codeOfModel, isBT, isOpenVariant, isSimple, openSpecs, optionsFor, pulleyAnyInOrder, pulleyPerOrder, singleValueSpec, fieldOf, type ExtraOption, type ModelSpecKey } from "@/lib/orders/fields";

export interface ModelData {
  id?: string;
  size: string;
  plate: string;
  variant: string;
  glass?: string | null;
  specs: Record<ModelSpecKey, string[]>;
  tapa?: string[];
  millSize?: string | null;
  /** The saved name (the model no.) */
  code?: string;
  named?: boolean;
  note?: string | null;
}
const emptySpecs = () => Object.fromEntries(MODEL_SPEC_KEYS.map((k) => [k, []])) as unknown as ModelData["specs"];
const blank = (): ModelData => ({ size: "", plate: "", variant: "", glass: "", specs: emptySpecs(), tapa: [], millSize: "", note: "" });

/** Add or edit a model: Size, Plate, Variant, and the allowed values of each specification (tick one or more). */
export function ModelEditorButton({ model }: { model?: ModelData }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<ModelData>(blank);
  // The model's name: follows Size, Plate, Variant… until typed by hand
  const [name, setName] = useState("");
  const [typedName, setTypedName] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, run] = useTransition();

  const show = async () => {
    // Choices added in Product Master
    await api<{ options: ExtraOption[] }>("/api/v1/order-options").then((r) => applyExtraOptions(r.options), () => undefined);
    setF(model ? { ...model, specs: { ...model.specs }, tapa: model.tapa ?? [], millSize: model.millSize ?? "", note: model.note ?? "" } : blank());
    setName(model?.code ?? "");
    setTypedName(!!model?.named);
    setError(null);
    setOpen(true);
  };
  const toggle = (k: ModelSpecKey, v: string) =>
    setF((x) => ({
      ...x,
      specs: {
        ...x.specs,
        // Belt (and a JT model's shaft): exactly one per model (picking another replaces it)
        [k]: singleValueSpec(k, x.size, x.variant) ? [v] : x.specs[k].includes(v) ? x.specs[k].filter((y) => y !== v) : [...x.specs[k], v],
      },
    }));
  const save = () =>
    run(async () => {
      setError(null);
      try {
        // BT models keep no pulley (picked in each order); 3 Leg Mill / Fix Stone / Runner Stone keep only a size in MM
        const simple = isSimple(f.size);
        const specs = simple ? emptySpecs() : pulleyPerOrder(f.size) ? { ...f.specs, pulley: [] } : f.specs;
        const body = {
          size: f.size,
          plate: simple ? "" : f.plate,
          variant: simple ? "" : f.variant,
          glass: !simple && isBT(f.size) ? f.glass || null : null,
          millSize: simple ? f.millSize || null : null,
          tapa: simple ? [] : (f.tapa ?? []),
          specs,
          name: shownName,
          note: f.note || null,
        };
        if (model?.id) await api(`/api/v1/product-models/${model.id}`, { method: "PATCH", body });
        else await api("/api/v1/product-models", { method: "POST", body: { ...body, from: "manual" } });
        setOpen(false);
        toast(`Model ${shownName.toUpperCase()} saved`);
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  // Frame / Jugaad: no fixed plate or shaft, and no belt
  const openModel = !isBT(f.size) && isOpenVariant(f.variant);
  const simple = isSimple(f.size);
  const made = f.size && (simple || f.plate || openModel) ? codeOfModel(f) : "";
  const shownName = (typedName ? name : made).trim();
  const setSizeVariant = (size: string, variant: string) =>
    setF((x) => (!isBT(size) && isOpenVariant(variant) ? { ...x, size, variant, plate: "", glass: "", specs: openSpecs(size) } : { ...x, size, variant: isBT(size) && isOpenVariant(variant) ? "" : variant, ...(isOpenVariant(x.variant) ? { specs: blank().specs } : {}) }));
  const ready = simple ? !!f.size && !!shownName : f.size && shownName && (openModel || f.plate) && (!isBT(f.size) || f.glass) && MODEL_SPEC_KEYS.every((k) => (k === "pulley" && pulleyPerOrder(f.size)) || f.specs[k].length > 0) && (isBT(f.size) || openModel || f.specs.shaft.length === 1);

  return (
    <>
      {model ? (
        <button type="button" onClick={() => void show()} className={btn.ghost}><Pencil className="size-3.5" /> Edit</button>
      ) : (
        <button type="button" onClick={() => void show()} className={btn.primary}><Plus className="size-4" /> New model</button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={model ? `Edit model ${model.code ?? codeOfModel(model)}` : "New product model"} subtitle="Quantity, Color and Brand are chosen in each order, not saved here." size="xl">
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="max-h-[75dvh] space-y-5 overflow-y-auto px-6 py-5">
          <div className="grid gap-4 sm:grid-cols-5">
            <label className="block">
              <span className={field.label}>Size</span>
              <select value={f.size} onChange={(e) => setSizeVariant(e.target.value, f.variant)} className={field.input} required>
                <option value="">Choose…</option>
                {fieldOf("size").options.map((o) => <option key={o}>{o}</option>)}
              </select>
            </label>
            {simple ? (
              <label className="block sm:col-span-3">
                <span className={field.label}>Size in MM <span className="font-normal text-ink-faint">(optional)</span></span>
                <select value={f.millSize ?? ""} onChange={(e) => setF((x) => ({ ...x, millSize: e.target.value }))} className={field.input}>
                  <option value="">Chosen in each order</option>
                  {MILL_SIZES.map((o) => <option key={o}>{o}</option>)}
                </select>
              </label>
            ) : openModel ? (
              <div>
                <span className={field.label}>Plate</span>
                <div className="rounded-xl border border-dashed border-line bg-surface-2/60 px-3 py-2.5 text-sm text-ink-faint">In each order</div>
              </div>
            ) : (
              <label className="block">
                <span className={field.label}>Plate</span>
                <select value={f.plate} onChange={(e) => setF((x) => ({ ...x, plate: e.target.value }))} className={field.input} required>
                  <option value="">Choose…</option>
                  {fieldOf("plate").options.map((o) => <option key={o}>{o}</option>)}
                </select>
              </label>
            )}
            {!simple && <label className="block">
              <span className={field.label}>Variant</span>
              <select value={f.variant} onChange={(e) => setSizeVariant(f.size, e.target.value)} className={field.input}>
                <option value="">None</option>
                {VARIANTS.filter((v) => !(isBT(f.size) && isOpenVariant(v.code))).map((v) => <option key={v.code} value={v.code}>{v.label}</option>)}
              </select>
            </label>}
            {isBT(f.size) && (
              <label className="block">
                <span className={field.label}>Glass</span>
                <select value={f.glass ?? ""} onChange={(e) => setF((x) => ({ ...x, glass: e.target.value }))} className={field.input} required>
                  <option value="">Choose…</option>
                  {GLASS_OPTIONS.map((g) => <option key={g}>{g}</option>)}
                </select>
              </label>
            )}
            <label className="block">
              <span className={field.label}>Model name</span>
              <input
                value={typedName ? name : made}
                onChange={(e) => { setName(e.target.value); setTypedName(true); }}
                maxLength={60}
                placeholder={made || "—"}
                className={`${field.input} font-bold`}
              />
              {typedName && made && name.trim().toUpperCase() !== made.toUpperCase() && (
                <button type="button" onClick={() => setTypedName(false)} className="mt-1 text-xs font-semibold text-brand hover:underline">Use {made}</button>
              )}
            </label>
          </div>
          {simple ? (
            <p className="text-xs text-ink-faint">{f.size} has no plate, variant or specifications. Quantity, Color and Brand are chosen in each order.</p>
          ) : <>
          <p className="text-xs text-ink-faint">For each specification, tick the allowed value. Tick more than one when the customer picks (e.g. Pulley 8&quot; 2-1 H or L). Belt is always one value: other belts go in the order&apos;s Special requirements. JT models have one shaft, which is part of the model no. (e.g. 14JT 3MM E - 30MM).{pulleyAnyInOrder(f.size) ? " JT models: the pulley ticked here is filled in, but any pulley can be chosen in the order." : ""}{openModel ? " Frame / Jugaad: every option is ticked (all chosen in each order), no plate or shaft is fixed and no belt is given." : ""}</p>
          <div className="grid gap-4 md:grid-cols-2">
            {MODEL_SPEC_KEYS.map((k) => k === "pulley" && pulleyPerOrder(f.size) ? (
              <div key={k} className="rounded-xl border border-dashed border-line p-3 text-sm text-ink-faint">
                <b className="text-ink">Pulley</b> · not saved for BT models: chosen in each order ({optionsFor("pulley", f.size).join(", ")})
              </div>
            ) : (
              <fieldset key={k} className="rounded-xl border border-line p-3">
                <legend className="px-1 text-sm font-semibold text-ink">
                  {fieldOf(k).label} <span className="font-normal text-ink-faint">· {f.specs[k].length ? f.specs[k].join(", ") : "choose at least one"}</span>
                </legend>
                <div className="flex flex-wrap gap-1.5">
                  {optionsFor(k, f.size, f.variant).map((o) => {
                    const on = f.specs[k].includes(o);
                    return (
                      <button key={o} type="button" onClick={() => toggle(k, o)} aria-pressed={on}
                        className={`rounded-lg border px-2 py-1 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand" : "border-line text-ink-soft hover:border-brand/40"}`}>
                        {o}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ))}
            <fieldset className="rounded-xl border border-line p-3">
              <legend className="px-1 text-sm font-semibold text-ink">
                Tapa <span className="font-normal text-ink-faint">· optional · {f.tapa?.length ? f.tapa.join(", ") : "none: chosen in each order"}</span>
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {TAPA_OPTIONS.map((o) => {
                  const on = !!f.tapa?.includes(o);
                  return (
                    <button key={o} type="button" onClick={() => setF((x) => ({ ...x, tapa: on ? (x.tapa ?? []).filter((y) => y !== o) : [...(x.tapa ?? []), o] }))} aria-pressed={on}
                      className={`rounded-lg border px-2 py-1 text-xs font-semibold transition ${on ? "border-brand bg-brand text-on-brand" : "border-line text-ink-soft hover:border-brand/40"}`}>
                      {o}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </div>
          </>}
          <label className="block">
            <span className={field.label}>Note <span className="font-normal text-ink-faint">(optional)</span></span>
            <input value={f.note ?? ""} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} maxLength={300} className={field.input} />
          </label>
          <FormError message={error} />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <button type="submit" disabled={pending || !ready} className={btn.primary}>{pending ? "Saving…" : "Save model"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

export function DeleteModelButton({ id, code }: { id: string; code: string }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const remove = async () => {
    if (!(await confirmDialog({ title: `Delete model ${code}?`, message: "It won't be offered in new orders. Orders already placed keep all their details.", tone: "danger", confirmLabel: "Delete model" }))) return;
    run(async () => {
      try {
        await api(`/api/v1/product-models/${id}`, { method: "DELETE" });
        toast(`Model ${code} deleted`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return (
    <button type="button" disabled={pending} onClick={() => void remove()} className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10" aria-label={`Delete ${code}`}>
      <Trash2 className="size-3.5" />
    </button>
  );
}

/** Add the product sheet's models that aren't saved yet. */
export function ImportSheetModelsButton() {
  const router = useRouter();
  const [pending, run] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        run(async () => {
          try {
            const r = await api<{ added: number; skipped: number }>("/api/v1/product-models/import", { method: "POST" });
            toast(r.added ? `${r.added} model${r.added === 1 ? "" : "s"} added from the product sheet` : "All product sheet models are already saved", r.added ? "success" : "info");
            router.refresh();
          } catch (e) {
            toast((e as Error).message, "error");
          }
        })
      }
      className={btn.secondary}
    >
      <FileSpreadsheet className="size-4" /> {pending ? "Adding…" : "Add models from product sheet"}
    </button>
  );
}

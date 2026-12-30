"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookmarkPlus, Boxes, CheckCircle2, Copy, Lock, PackagePlus, PencilRuler, Plus, Save, Send, Trash2 } from "lucide-react";
import { btn, field } from "@/components/ui/ui";
import { confirmDialog, promptDialog, toast } from "@/components/ui/dialogs";
import { CHOICE_FIELDS, GLASS_OPTIONS, MILL_SIZES, NA, NA_FIELDS, TAPA_OPTIONS, applyExtraOptions, codeOfModel, editableInOrder, isBT, isOpenVariant, isSimple, optionsFor, pulleyPerOrder, MAX_PRODUCTS, MODEL_SPEC_KEYS, QTY_MAX, VARIANTS, ddmmyyyy, fieldOf, variantLabel, type ChoiceKey } from "@/lib/orders/fields";
import { todayIST } from "@/lib/dates";
import { cameFromApp } from "@/lib/client/nav-history";
import { SparesPicker } from "./SparesPicker";
import { CommonDelivery, SharedDateNote, checkSharedDate, itemDateError, sharedDate, withDate } from "./CommonDelivery";
import type { ExtraOption, Replacement, Spare } from "@/lib/orders/fields";

/** A saved product model (same shape as modelView() on the server). */
export interface ModelOption {
  id: string;
  code: string;
  size: string;
  plate: string;
  variant: string;
  glass?: string | null;
  specs: Record<(typeof MODEL_SPEC_KEYS)[number], string[]>;
  /** Optional Tapa options (any Tapa can be chosen in the order) */
  tapa?: string[];
  /** 3 Leg Mill / Fix Stone / Runner Stone models: size in MM */
  millSize?: string | null;
}

/** The same model already saved (same Size, Plate, Variant, Glass, MM size, specs and Tapa), whatever its name. */
export function sameModel(models: ModelOption[], m: Omit<ModelOption, "id" | "code">) {
  const set = (x?: string[]) => [...new Set(x ?? [])].sort().join("|");
  return models.find(
    (x) =>
      x.size === m.size && (x.plate || "") === (m.plate || "") && (x.variant || "") === (m.variant || "") && (x.glass || "") === (m.glass || "") && (x.millSize || "") === (m.millSize || "") && set(x.tapa) === set(m.tapa) && MODEL_SPEC_KEYS.every((k) => set(x.specs[k]) === set(m.specs[k])),
  );
}
/** The name to offer for a new model: made from its parts, with " (2)", " (3)"… when that name is taken. */
export function suggestName(models: ModelOption[], base: string) {
  const taken = new Set(models.map((x) => x.code.toUpperCase()));
  if (!taken.has(base.toUpperCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} (${n})`.toUpperCase())) return `${base} (${n})`;
}
/** Ask for the model's name (blank = the suggested one). Null = cancelled. */
export async function askModelName(models: ModelOption[], made: string) {
  const suggested = suggestName(models, made);
  const typed = await promptDialog({
    title: "Save as model",
    message: `Give the model a name for future orders. Leave it as it is to use ${suggested}. Quantity, Color and Brand are not saved: they're chosen every time.`,
    label: "Model name",
    defaultValue: suggested,
    placeholder: suggested,
    confirmLabel: "Save model",
  });
  if (typed === null) return null;
  return typed.trim().replace(/\s+/g, " ") || suggested;
}

/** A product while being typed. "model" = picked from a saved model, "new" = filled in from scratch. */
type Draft = Record<ChoiceKey, string> & {
  key: number;
  mode: "model" | "new";
  modelId: string;
  variant: string;
  glass: string;
  /** Optional Tapa (chakki products) */
  tapa: string;
  /** 3 Leg Mill / Fix Stone / Runner Stone: optional size in MM */
  millSize: string;
  specialRequirements: string;
  quantity: string;
  expectedDelivery: string;
  note: string;
  spares: Spare[];
  /** Parts sent to replace faulty ones (staff only) */
  replacements: Replacement[];
  /** Editing an order: the saved product's id, its saved delivery date, the model it was made from, delivered or not */
  itemId?: string;
  savedDate?: string;
  savedModelCode?: string | null;
  delivered?: boolean;
};

/**
 * What was typed, for "unsaved changes": the order details and every product's values. Leaves out what the form sets by
 * itself (keys, which tab a product is shown in, saved ids), so opening or loading the form never counts as a change.
 */
const contentOf = (address: string, email: string, items: Draft[]) =>
  JSON.stringify([address.trim(), email.trim(), items.map(({ key: _k, mode: _m, modelId: _id, savedDate: _d, savedModelCode: _c, delivered: _v, ...p }) => p)]);

/** A saved order, as the edit form receives it. */
export interface OrderToEdit {
  id: string;
  orderNo: string;
  address: string;
  email: string;
  items: (Record<ChoiceKey, string> & { id: string; variant?: string | null; glass?: string | null; tapa?: string | null; millSize?: string | null; modelCode?: string | null; specialRequirements?: string | null; quantity: number; expectedDelivery: string; note: string; spares?: Spare[] | null; replacements?: Replacement[] | null; delivered: boolean })[];
}

/** A saved product back into the form (as "Create new product" until the models are loaded). */
const draftOf = (it: OrderToEdit["items"][number], key: number): Draft => ({
  ...blankSpecs(),
  ...Object.fromEntries(CHOICE_FIELDS.map((f) => [f.key, it[f.key] ?? ""])),
  key,
  mode: "new",
  modelId: "",
  variant: it.variant ?? "",
  glass: it.glass ?? "",
  tapa: it.tapa ?? "",
  millSize: it.millSize ?? "",
  specialRequirements: it.specialRequirements ?? "",
  quantity: String(it.quantity),
  expectedDelivery: it.expectedDelivery,
  note: it.note ?? "",
  spares: it.spares ?? [],
  replacements: it.replacements ?? [],
  itemId: it.id,
  savedDate: it.expectedDelivery,
  savedModelCode: it.modelCode ?? null,
  delivered: it.delivered,
});

/**
 * Editing: a product that was made from a saved model goes back to "Select existing model" when that model still
 * exists (also under its new name, e.g. with the shaft added) and the product still matches it; otherwise it stays
 * "Create new product" with every value as saved.
 */
function withModel(p: Draft, models: ModelOption[]): Draft {
  if (!p.savedModelCode) return p;
  const m = models.find((x) => x.code === p.savedModelCode) ?? models.find((x) => x.code === codeOfModel({ ...p, shaft: p.shaft }));
  if (!m) return p;
  if (isSimple(m.size)) return m.size === p.size && (!m.millSize || m.millSize === p.millSize) ? { ...p, mode: "model", modelId: m.id } : p;
  if (m.size !== p.size || (m.plate && m.plate !== p.plate) || (m.variant || "") !== (p.variant || "") || (m.glass || "") !== (isBT(p.size) ? p.glass || "" : "")) return p;
  if (!isBT(m.size) && !MODEL_SPEC_KEYS.every((k) => editableInOrder(k, m.size) || m.specs[k].includes(p[k]))) return p;
  return { ...p, mode: "model", modelId: m.id };
}
type Errors = Record<string, string>;

// Keys for products added in the browser. The first product always uses key 0, so the server-rendered HTML
// and the browser match (a module-level counter keeps counting on the server across page loads).
let nextKey = 1;
const blankSpecs = () => Object.fromEntries(CHOICE_FIELDS.map((f) => [f.key, ""])) as Record<ChoiceKey, string>;
const emptyProduct = (mode: Draft["mode"], key = nextKey++): Draft => ({ key, mode, modelId: "", ...blankSpecs(), variant: "", glass: "", tapa: "", millSize: "", specialRequirements: "", quantity: "", expectedDelivery: "", note: "", spares: [], replacements: [] });

const OTHER = "__other__";
const req = <span className="text-red-600">*</span>;
const Err = ({ msg }: { msg?: string }) => (msg ? <span className="mt-1 block text-xs text-red-600">{msg}</span> : null);

/** A choice field. With allowOther (Brand), "Other" lets the vendor type a value that isn't listed. */
function Choice({ label, options, allowOther = false, value, onChange, error, id, hint }: { label: string; options: string[]; allowOther?: boolean; value: string; onChange: (v: string) => void; error?: string; id: string; hint?: string }) {
  const [other, setOther] = useState(value !== "" && !options.includes(value));
  return (
    <label className="block min-w-0">
      <span className={field.label}>{label} {req}</span>
      <select
        id={id}
        value={other ? OTHER : value}
        onChange={(e) => {
          if (e.target.value === OTHER) {
            setOther(true);
            onChange("");
          } else {
            setOther(false);
            onChange(e.target.value);
          }
        }}
        className={`${field.input} ${error && !other ? "border-red-400" : ""}`}
        aria-invalid={!!error}
      >
        <option value="">Choose…</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
        {allowOther && <option value={OTHER}>Other (type it)</option>}
      </select>
      {other && (
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={`Type the ${label.toLowerCase()}`} maxLength={80} className={`${field.input} mt-1.5 ${error ? "border-red-400" : ""}`} autoFocus />
      )}
      {hint && !error && <span className={field.hint}>{hint}</span>}
      <Err msg={error} />
    </label>
  );
}

/** A value fixed by the chosen model (shown, not editable). */
function Fixed({ label, value, error }: { label: string; value: string; error?: string }) {
  return (
    <div className="min-w-0">
      <span className={field.label}>{label}</span>
      <div className="flex items-center gap-2 rounded-xl border border-dashed border-line bg-surface-2/60 px-3 py-2.5 text-sm font-semibold text-ink">
        <Lock className="size-3.5 shrink-0 text-ink-faint" /> <span className="truncate">{value || "—"}</span>
      </div>
      <Err msg={error} />
    </div>
  );
}

/** 3 Leg Mill / Fix Stone / Runner Stone: optional size in MM. */
function MillSize({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <label className="block min-w-0">
      <span className={field.label}>Size in MM <span className="font-normal text-ink-faint">(optional)</span></span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`${field.input} ${error ? "border-red-400" : ""}`} aria-invalid={!!error}>
        <option value="">Not given</option>
        {MILL_SIZES.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
      <Err msg={error} />
    </label>
  );
}

/** Optional Tapa (chakki products). An old saved value (before thickness was added) stays shown. */
function Tapa({ value, onChange, error, hint }: { value: string; onChange: (v: string) => void; error?: string; hint?: string }) {
  const list = value && !TAPA_OPTIONS.includes(value) ? [value, ...TAPA_OPTIONS] : TAPA_OPTIONS;
  return (
    <label className="block min-w-0">
      <span className={field.label}>Tapa <span className="font-normal text-ink-faint">(optional)</span></span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={`${field.input} ${error ? "border-red-400" : ""}`} aria-invalid={!!error}>
        <option value="">None</option>
        {list.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
      {hint && !error && <span className={field.hint}>{hint}</span>}
      <Err msg={error} />
    </label>
  );
}

/** Check one product the same way the server will (so mistakes show next to the field straight away). */
function checkProduct(p: Draft, i: number, today: string): Errors {
  // (editing: a saved product may keep a delivery date that is now in the past)
  const e: Errors = {};
  if (p.mode === "model" && !p.modelId) e[`items.${i}.modelId`] = "Choose a model";
  if (isBT(p.size) && !p.glass) e[`items.${i}.glass`] = "Choose glass";
  // 3 Leg Mill / Fix Stone / Runner Stone: only Color and Brand (no plate or specifications)
  for (const f of CHOICE_FIELDS) if (!p[f.key].trim() && !(isSimple(p.size) && f.key !== "size" && f.key !== "color" && f.key !== "brand")) e[`items.${i}.${f.key}`] = `Choose ${f.label.toLowerCase()}`;
  const q = Number(p.quantity);
  if (!p.quantity.trim()) e[`items.${i}.quantity`] = "Enter the quantity";
  else if (!Number.isInteger(q) || q < 1) e[`items.${i}.quantity`] = "A whole number, 1 or more";
  else if (q > QTY_MAX) e[`items.${i}.quantity`] = `At most ${QTY_MAX}`;
  if (!p.expectedDelivery) e[`items.${i}.expectedDelivery`] = "Choose the expected delivery date";
  else if (p.expectedDelivery < today && p.expectedDelivery !== p.savedDate) e[`items.${i}.expectedDelivery`] = "Can't be in the past";
  return e;
}

/**
 * The order form: order details once, then any number of products ("Add another product").
 * Each product either comes from a saved model (Size, Plate, Variant and specs filled in) or is filled in from scratch.
 * Quantity, Color and Brand are always chosen per product.
 * `mode`: "public" = the vendor link (no sign-in), "panel" = staff entering an order (can also save models).
 * `edit`: staff editing a saved order: everything is filled in, and saving updates that order.
 */
export function OrderForm({ mode, edit, options }: { mode: "public" | "panel"; edit?: OrderToEdit; options?: ExtraOption[] }) {
  // Choices added in Product Master, merged into the lists before anything reads them
  if (options) applyExtraOptions(options);
  const router = useRouter();
  const today = todayIST();
  const [models, setModels] = useState<ModelOption[]>([]);
  const [address, setAddress] = useState(edit?.address ?? "");
  const [email, setEmail] = useState(edit?.email ?? "");
  const [website, setWebsite] = useState(""); // hidden spam trap
  // (keys: 0 for the first product, so the server-rendered HTML and the browser match; negative for the rest)
  const [items, setItems] = useState<Draft[]>(() => (edit ? edit.items.map((it, i) => draftOf(it, i === 0 ? 0 : -i)) : [emptyProduct("model", 0)]));
  // One delivery date for every product ("Same date for all products"); editing: on when the open products share a date
  const savedShared = edit ? sharedDate(edit.items) : "";
  const [same, setSame] = useState(savedShared !== null);
  const [common, setCommon] = useState(savedShared ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState<number | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const listEnd = useRef<HTMLDivElement>(null);
  // Unsaved changes: what is typed now vs. what the form opened with
  const opened = useRef<string | null>(null);
  opened.current ??= contentOf(address, email, items);
  const dirty = !done && contentOf(address, email, items) !== opened.current;
  // Set once the user chose "Discard": nothing may ask again while the page changes.
  const leaving = useRef(false);

  // Closing the tab, reloading or typing another address with unsaved changes: the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
      e.returnValue = ""; // older browsers need this to show their prompt
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** "Discard?" question, used by Cancel and by any link that would leave the form. */
  const confirmDiscard = () =>
    confirmDialog({
      title: edit ? "Discard your changes?" : "Discard this order?",
      message: edit ? `Your changes to order ${edit.orderNo} haven't been saved. They will be lost.` : "This order hasn't been saved. What you entered will be lost.",
      tone: "danger",
      confirmLabel: edit ? "Discard changes" : "Discard order",
      cancelLabel: "Keep editing",
    });

  /** Cancel (staff only): ask before losing what was typed, then go back to the page before (or the order / Orders list). */
  const cancel = async () => {
    if (dirty && !(await confirmDiscard())) return;
    leaving.current = true;
    // Back only to a page opened inside the app; otherwise straight to the order / Orders list (never out of the app,
    // which would reload the page and make the browser ask "Leave site?" again).
    if (cameFromApp()) router.back();
    else router.push(edit ? `/orders/${edit.orderNo}` : "/orders");
  };

  /**
   * Any link inside the app (sidebar, top bar, logo, notifications…) with unsaved changes: ask first.
   * Listens before React and Next.js do (capture phase on the document), so the page doesn't change unless "Discard" is
   * chosen. Ctrl / Cmd / middle clicks and new-tab links still open a new tab, which loses nothing.
   */
  useEffect(() => {
    if (!dirty) return;
    const onClick = async (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!(await confirmDiscard())) return;
      leaving.current = true;
      router.push(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty]);

  // Saved models (the public form reads them through a read-only link).
  useEffect(() => {
    fetch(mode === "public" ? "/api/public/product-models" : "/api/v1/product-models", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { models: [] }))
      .then((d: { models: ModelOption[] }) => {
        setModels(d.models ?? []);
        // Editing: products made from a model show that model again
        if (edit) return setItems((list) => list.map((p) => withModel(p, d.models ?? [])));
        // No models yet: start every product as "Create new product".
        if (!d.models?.length) setItems((list) => list.map((p) => (p.mode === "model" && !p.modelId ? { ...p, mode: "new" } : p)));
      })
      .catch(() => setItems((list) => list.map((p) => ({ ...p, mode: "new" }))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  const bySize = useMemo(() => {
    const g = new Map<string, ModelOption[]>();
    for (const m of models) g.set(m.size, [...(g.get(m.size) ?? []), m]);
    return [...g.entries()];
  }, [models]);

  const clearErr = (i: number, keys: string[]) =>
    setErrors((e) => {
      const n = { ...e };
      for (const k of keys) delete n[`items.${i}.${k}`];
      return n;
    });
  const setItem = (i: number, k: keyof Draft, v: string) => {
    setFormError(null);
    setItems((list) =>
      list.map((p, j) => {
        if (j !== i) return p;
        const next = { ...p, [k]: v };
        // Frame / Jugaad: no belt is given
        if (k === "variant" && !isBT(next.size)) {
          if (isOpenVariant(v)) next.belt = NA;
          else if (next.belt === NA) next.belt = "";
        }
        if (k === "size") {
          if (isSimple(v)) {
            // 3 Leg Mill / Fix Stone / Runner Stone: no plate, variant, glass, specifications or Tapa
            for (const f of ["plate", ...MODEL_SPEC_KEYS] as ChoiceKey[]) next[f] = "";
            next.variant = "";
            next.glass = "";
            next.tapa = "";
            return next;
          }
          next.millSize = "";
          if (isBT(v)) {
            // BT: no Angle, Khuta or Belt (N/A) and no variant
            for (const f of NA_FIELDS) if (!next[f]) next[f] = NA;
            next.variant = "";
          } else {
            // Glass and "N/A" belong to BT sizes only
            next.glass = "";
            for (const f of NA_FIELDS) if (next[f] === NA && !(f === "belt" && isOpenVariant(next.variant))) next[f] = "";
          }
          if (next.pulley && !optionsFor("pulley", v).includes(next.pulley)) next.pulley = "";
        }
        return next;
      }),
    );
    clearErr(i, [String(k)]);
  };
  const setSpares = (i: number, spares: Spare[]) => {
    setFormError(null);
    setItems((list) => list.map((p, j) => (j === i ? { ...p, spares } : p)));
  };
  const setReplacements = (i: number, replacements: Replacement[]) => {
    setFormError(null);
    setItems((list) => list.map((p, j) => (j === i ? { ...p, replacements } : p)));
  };
  /** Switch a product between "Select existing model" and "Create new product" (Quantity, Color, Brand, date and note stay). */
  const setMode = (i: number, m: Draft["mode"]) => {
    setItems((list) =>
      list.map((p, j) =>
        j !== i || p.mode === m ? p : { ...p, mode: m, modelId: "", size: "", plate: "", variant: "", glass: "", tapa: "", millSize: "", ...Object.fromEntries(MODEL_SPEC_KEYS.map((k) => [k, ""])) },
      ),
    );
    setErrors({});
  };
  /** Pick a model: Size, Plate, Variant and every spec with a single value are filled in; the rest are chosen from the model's options. */
  const pickModel = (i: number, id: string) => {
    const m = models.find((x) => x.id === id);
    setItems((list) =>
      list.map((p, j) =>
        j !== i
          ? p
          : {
              ...p,
              modelId: id,
              size: m?.size ?? "",
              plate: m?.plate ?? "",
              variant: m?.variant ?? "",
              glass: m?.glass ?? "",
              tapa: m?.tapa?.length === 1 ? m.tapa[0] : "",
              millSize: m?.millSize ?? "",
              ...Object.fromEntries(MODEL_SPEC_KEYS.map((k) => [k, m && m.specs[k].length === 1 ? m.specs[k][0] : ""])),
            },
      ),
    );
    clearErr(i, ["modelId", "size", "plate", "variant", "millSize", "tapa", ...MODEL_SPEC_KEYS]);
  };
  /** The shared date: every product that isn't delivered gets it. */
  const dropDateErrors = () => setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== "commonDate" && !/^items\.\d+\.expectedDelivery$/.test(k))));
  const setSharedDate = (d: string) => {
    setFormError(null);
    setCommon(d);
    setItems((list) => withDate(list, d));
    dropDateErrors();
  };
  /** Ticked: every product takes one date (the one already picked, else the first product's). Unticked: each keeps that date and can change it. */
  const toggleSame = (on: boolean) => {
    setSame(on);
    if (on) setSharedDate(common || items.find((p) => !p.delivered)?.expectedDelivery || "");
    else dropDateErrors();
  };
  const add = (copyOf?: number) => {
    if (items.length >= MAX_PRODUCTS) return toast(`At most ${MAX_PRODUCTS} products in one order`, "error");
    setItems((list) => {
      const p = copyOf === undefined ? emptyProduct(models.length ? "model" : "new") : { ...list[copyOf], key: nextKey++, itemId: undefined, savedDate: undefined, delivered: false };
      return [...list, same ? { ...p, expectedDelivery: common } : p];
    });
    setTimeout(() => listEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" }), 50);
  };
  const remove = async (i: number) => {
    const p = items[i];
    const filled = p.modelId || CHOICE_FIELDS.some((f) => p[f.key]) || p.quantity || p.expectedDelivery || p.note || p.spares.length || p.replacements.length;
    if (filled && !(await confirmDialog({ title: `Remove product ${i + 1}?`, message: "What you entered for this product will be cleared.", tone: "danger", confirmLabel: "Remove" }))) return;
    setItems((list) => list.filter((_, j) => j !== i));
    setErrors({});
  };

  /** Staff: save this product's Size, Plate, Variant and specs as a model (never Quantity, Color or Brand). */
  const saveAsModel = async (i: number) => {
    const p = items[i];
    const simple = isSimple(p.size);
    const need = (simple ? ["size"] : ["size", "plate", ...MODEL_SPEC_KEYS]) as ChoiceKey[];
    const missing = need.filter((k) => !p[k]);
    if (missing.length) {
      setErrors((e) => ({ ...e, ...Object.fromEntries(missing.map((k) => [`items.${i}.${k}`, `Choose ${fieldOf(k).label.toLowerCase()} first`])) }));
      return toast(simple || !p.size ? "Choose the size first" : "Fill in Size, Plate and the specifications first", "error");
    }
    const model = {
      size: p.size,
      plate: simple ? "" : p.plate,
      variant: simple ? "" : p.variant,
      glass: !simple && isBT(p.size) ? p.glass || null : null,
      millSize: simple ? p.millSize || null : null,
      tapa: !simple && p.tapa ? [p.tapa] : [],
      specs: Object.fromEntries(MODEL_SPEC_KEYS.map((k) => [k, simple || (k === "pulley" && pulleyPerOrder(p.size)) ? [] : [p[k]]])) as ModelOption["specs"],
    };
    // Exactly the same as a saved model: use that one
    const twin = sameModel(models, model);
    if (twin) return toast(`This is the same as model ${twin.code}. Pick it under "Select existing model".`, "error");
    const name = await askModelName(models, codeOfModel(p));
    if (!name) return;
    setSaving(i);
    try {
      const res = await fetch("/api/v1/product-models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: "order", ...model, name }),
      });
      const data = (await res.json().catch(() => ({}))) as ModelOption & { error?: string };
      if (!res.ok) return toast(data.error ?? "Could not save the model", "error");
      setModels((list) => [...list, data].sort((a, b) => a.code.localeCompare(b.code)));
      setItems((list) => list.map((x, j) => (j === i ? { ...x, mode: "model", modelId: data.id } : x)));
      toast(`Model ${data.code} saved`);
    } finally {
      setSaving(null);
    }
  };

  const submit = async () => {
    setFormError(null);
    const e: Errors = {};
    if (address.trim().length < 2) e.address = "Enter the name and address";
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = "Enter a valid email address";
    items.forEach((p, i) => Object.assign(e, checkProduct(p, i, today)));
    if (same) {
      // one date for all: check it once, at the top
      for (const k of Object.keys(e)) if (/^items\.\d+\.expectedDelivery$/.test(k)) delete e[k];
      const d = items.some((p) => !p.delivered) ? checkSharedDate(common, today, savedShared ?? "") : undefined;
      if (d) e.commonDate = d;
    }
    setErrors(e);
    if (Object.keys(e).length) {
      setFormError("Please fix the highlighted fields.");
      setTimeout(() => document.querySelector("[aria-invalid='true'], .field-error")?.scrollIntoView({ behavior: "smooth", block: "center" }), 30);
      return;
    }
    setBusy(true);
    try {
      const body = {
        address: address.trim(),
        email: email.trim(),
        website,
        items: items.map(({ key: _k, mode: m, modelId, specialRequirements, quantity, note, itemId, savedDate: _d, savedModelCode: _c, delivered: _v, ...p }) => ({
          ...p,
          ...(edit ? { id: itemId ?? null } : {}),
          modelId: m === "model" ? modelId : null,
          specialRequirements: m === "model" ? specialRequirements.trim() || null : null,
          glass: isBT(p.size) ? p.glass : null,
          quantity: Number(quantity),
          note: note.trim(),
        })),
      };
      const res = await fetch(edit ? `/api/v1/orders/${edit.id}` : mode === "public" ? "/api/public/orders" : "/api/v1/orders", { method: edit ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as { error?: string; details?: { field: string; message: string }[]; orderNo?: string };
      if (!res.ok) {
        if (Array.isArray(data.details)) setErrors(Object.fromEntries(data.details.map((d) => [d.field, d.message])));
        setFormError(data.error ?? "Could not send the order. Please try again.");
        return;
      }
      if (edit) {
        toast(`Order ${edit.orderNo} updated`);
        router.push(`/orders/${edit.orderNo}`);
        router.refresh();
      } else if (mode === "panel") {
        toast(`Order ${data.orderNo} saved`);
        router.push(`/orders/${data.orderNo}`);
        router.refresh();
      } else {
        setDone(data.orderNo ?? "received");
      }
    } catch {
      setFormError("No connection. Check the internet and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-8 py-4 text-center shadow-soft">
        <CheckCircle2 className="mx-auto size-12 text-brand" />
        <h2 className="mt-3 text-xl font-bold text-ink">Order received</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Your order number is <b className="text-ink">{done}</b>. Thank you.{email.trim() ? ` We will contact you at ${email.trim()}.` : ""}
        </p>
        <button
          type="button"
          onClick={() => {
            const fresh = [emptyProduct(models.length ? "model" : "new")];
            opened.current = contentOf(address, email, fresh); // the kept name/address and email aren't "unsaved changes"
            setDone(null);
            setItems(fresh);
            setSame(true);
            setCommon("");
            setErrors({});
          }}
          className={`${btn.secondary} mt-5`}
        >
          Send another order
        </button>
      </div>
    );
  }

  const totalQty = items.reduce((s, p) => s + (Number(p.quantity) > 0 ? Number(p.quantity) : 0), 0);
  const err = (k: string) => errors[k];
  const seg = (on: boolean) => `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${on ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`;

  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate className="space-y-5">
      {/* Order details (once per order) */}
      <section className="rounded-2xl border border-line bg-surface shadow-soft">
        <div className="border-b border-line px-5 py-3.5"><h2 className="text-sm font-bold text-ink">Order details</h2></div>
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <label className="block sm:col-span-1">
            <span className={field.label}>Name &amp; Address {req}</span>
            <textarea value={address} onChange={(e) => { setAddress(e.target.value); setFormError(null); setErrors((x) => ({ ...x, address: "" })); }} rows={2} maxLength={300} placeholder="e.g. Sharma Traders, Bagru, Jaipur" className={`${field.input} ${err("address") ? "border-red-400" : ""}`} aria-invalid={!!err("address")} />
            <Err msg={err("address")} />
          </label>
          <label className="block">
            <span className={field.label}>Email address <span className="font-normal text-ink-faint">(optional)</span></span>
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setFormError(null); setErrors((x) => ({ ...x, email: "" })); }} maxLength={120} placeholder="name@example.com" autoComplete="email" className={`${field.input} ${err("email") ? "border-red-400" : ""}`} aria-invalid={!!err("email")} />
            <Err msg={err("email")} />
          </label>
          <CommonDelivery same={same} date={common} min={savedShared && savedShared < today ? savedShared : today} error={same ? err("commonDate") ?? itemDateError(errors) : undefined} onSame={toggleSame} onDate={setSharedDate} />
          {/* Spam trap: hidden from people, bots fill it */}
          <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
        </div>
      </section>

      {/* Products: one card each */}
      {items.map((p, i) => {
        const m = p.mode === "model" ? models.find((x) => x.id === p.modelId) : undefined;
        const perItem = (
          <>
            <label className="block">
              <span className={field.label}>Quantity {req}</span>
              <input type="number" inputMode="numeric" min={1} max={QTY_MAX} step={1} value={p.quantity} onChange={(e) => setItem(i, "quantity", e.target.value)} placeholder="e.g. 25" className={`${field.input} ${err(`items.${i}.quantity`) ? "border-red-400" : ""}`} aria-invalid={!!err(`items.${i}.quantity`)} />
              <Err msg={err(`items.${i}.quantity`)} />
            </label>
            <Choice id={`p${p.key}-color`} label="Color" options={fieldOf("color").options} value={p.color} onChange={(v) => setItem(i, "color", v)} error={err(`items.${i}.color`)} />
            <Choice key={`brand-${p.key}`} id={`p${p.key}-brand`} label="Brand" options={fieldOf("brand").options} allowOther value={p.brand} onChange={(v) => setItem(i, "brand", v)} error={err(`items.${i}.brand`)} />
          </>
        );
        const dateAndNote = (
          <>
            <label className="block sm:col-span-2">
              <span className={field.label}>Note <span className="font-normal text-ink-faint">(optional)</span></span>
              <textarea value={p.note} onChange={(e) => setItem(i, "note", e.target.value)} rows={2} maxLength={500} placeholder="Anything special about this product" className={field.input} />
            </label>
            <div>
              {same && !p.delivered ? <SharedDateNote date={common} /> : <label className="block">
                <span className={field.label}>Expected delivery date {req}</span>
                <input type="date" min={p.savedDate && p.savedDate < today ? p.savedDate : today} value={p.expectedDelivery} onChange={(e) => setItem(i, "expectedDelivery", e.target.value)} className={`${field.input} ${err(`items.${i}.expectedDelivery`) ? "border-red-400" : ""}`} aria-invalid={!!err(`items.${i}.expectedDelivery`)} />
                {p.expectedDelivery && !err(`items.${i}.expectedDelivery`) && <span className={field.hint}>{ddmmyyyy(p.expectedDelivery)}</span>}
                <Err msg={err(`items.${i}.expectedDelivery`)} />
              </label>}
              {mode === "panel" && p.mode === "new" && (
                <button type="button" disabled={saving === i} onClick={() => void saveAsModel(i)} className={`${btn.secondary} mt-2 w-full px-3 py-2 text-xs`} title="Save Size, Plate, Variant and specifications for future orders (not Quantity, Color or Brand)">
                  <BookmarkPlus className="size-3.5" /> {saving === i ? "Saving…" : "Save as Model"}
                </button>
              )}
            </div>
          </>
        );
        const named = `product ${i + 1}${m ? ` · ${m.code}` : p.size ? ` · ${p.size}` : ""}`;
        const sparesBlock = (
          <>
            <SparesPicker spares={p.spares} productSize={p.size} onChange={(v) => setSpares(i, v)} title={`Spares for ${named}`} />
            {/* Replacements (with photos) are for staff; the public order link doesn't show them */}
            {mode === "panel" && <SparesPicker kind="replacements" spares={p.replacements} productSize={p.size} onChange={(v) => setReplacements(i, v)} title={`Replacements for ${named}`} />}
          </>
        );
        return (
          <section key={p.key} className="rounded-2xl border border-line bg-surface shadow-soft">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-sm font-bold text-ink">Product {i + 1}</h2>
                {p.delivered && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">Delivered</span>}
                <div className="inline-flex gap-1 rounded-xl border border-line bg-surface p-1" role="tablist" aria-label={`Product ${i + 1}: how to add it`}>
                  <button type="button" role="tab" aria-selected={p.mode === "model"} disabled={!models.length} onClick={() => setMode(i, "model")} className={seg(p.mode === "model")} title={models.length ? undefined : "No saved models yet"}>
                    <Boxes className="size-3.5" /> Select existing model
                  </button>
                  <button type="button" role="tab" aria-selected={p.mode === "new"} onClick={() => setMode(i, "new")} className={seg(p.mode === "new")}>
                    <PencilRuler className="size-3.5" /> Create new product
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => add(i)} className={btn.ghost} title="Add a copy of this product, then change what's different">
                  <Copy className="size-3.5" /> Duplicate
                </button>
                {items.length > 1 && (
                  <button type="button" onClick={() => void remove(i)} className={`${btn.ghost} text-red-600`}>
                    <Trash2 className="size-3.5" /> Remove
                  </button>
                )}
              </div>
            </div>

            {p.mode === "model" ? (
              <div className="space-y-4 p-5">
                <label className="block">
                  <span className={field.label}>Model {req}</span>
                  <select value={p.modelId} onChange={(e) => pickModel(i, e.target.value)} className={`${field.input} ${err(`items.${i}.modelId`) ? "border-red-400" : ""}`} aria-invalid={!!err(`items.${i}.modelId`)}>
                    <option value="">Choose a model…</option>
                    {bySize.map(([size, list]) => (
                      <optgroup key={size} label={size}>
                        {list.map((x) => <option key={x.id} value={x.id}>{x.code}</option>)}
                      </optgroup>
                    ))}
                  </select>
                  <Err msg={err(`items.${i}.modelId`)} />
                </label>
                {m && isSimple(m.size) && (
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <Fixed label="Size" value={m.size} error={err(`items.${i}.size`)} />
                    {m.millSize ? (
                      <Fixed label="Size in MM" value={m.millSize} error={err(`items.${i}.millSize`)} />
                    ) : (
                      <MillSize value={p.millSize} onChange={(v) => setItem(i, "millSize", v)} error={err(`items.${i}.millSize`)} />
                    )}
                  </div>
                )}
                {m && !isSimple(m.size) && (
                  <>
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <Fixed label="Size" value={m.size} error={err(`items.${i}.size`)} />
                      {m.plate ? (
                        <Fixed label="Plate" value={m.plate} error={err(`items.${i}.plate`)} />
                      ) : (
                        <Choice key={`plate-${p.key}-${m.id}`} id={`p${p.key}-plate`} label="Plate" options={fieldOf("plate").options} value={p.plate} onChange={(v) => setItem(i, "plate", v)} error={err(`items.${i}.plate`)} />
                      )}
                      {m.variant && <Fixed label="Variant" value={variantLabel(m.variant)} error={err(`items.${i}.variant`)} />}
                      {m.glass && <Fixed label="Glass" value={m.glass} error={err(`items.${i}.glass`)} />}
                    </div>
                    <div className="rounded-xl border border-line bg-surface-2/40 p-4">
                      <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-faint">Specifications from {m.code}</div>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        {isBT(m.size) ? (
                          // BT (chakki): every applicable specification can be chosen; the model's values are pre-filled.
                          MODEL_SPEC_KEYS.filter((k) => !(m.specs[k].length === 1 && m.specs[k][0] === NA)).map((k) => (
                            <Choice
                              key={`${p.key}-${m.id}-${k}`}
                              id={`p${p.key}-${k}`}
                              label={fieldOf(k).label}
                              options={optionsFor(k, m.size).filter((o) => o !== NA)}
                              value={p[k]}
                              onChange={(v) => setItem(i, k, v)}
                              error={err(`items.${i}.${k}`)}
                              hint={m.specs[k].length ? `Model: ${m.specs[k].join(" / ")}` : undefined}
                            />
                          ))
                        ) : MODEL_SPEC_KEYS.filter((k) => !(m.specs[k].length === 1 && m.specs[k][0] === NA) || (k === "belt" && isOpenVariant(m.variant))).map((k) =>
                          k === "belt" && isOpenVariant(m.variant) ? (
                            // Frame / Jugaad: no belt is given
                            <Fixed key={k} label="Belt" value="N/A · no belt" error={err(`items.${i}.belt`)} />
                          ) : editableInOrder(k, m.size) ? (
                            // Belt and pulley (JT models): the model's value is filled in, but any listed value can be chosen
                            <Choice key={`${p.key}-${m.id}-${k}`} id={`p${p.key}-${k}`} label={fieldOf(k).label} options={optionsFor(k, m.size)} value={p[k]} onChange={(v) => setItem(i, k, v)} error={err(`items.${i}.${k}`)} hint={isOpenVariant(m.variant) ? "Choose for this order" : `Model: ${m.specs[k].join(" / ")} · ${k === "pulley" ? "any pulley can be chosen" : "can be changed"}`} />
                          ) : m.specs[k].length === 1 ? (
                            <Fixed key={k} label={fieldOf(k).label} value={m.specs[k][0]} error={err(`items.${i}.${k}`)} />
                          ) : (
                            <Choice key={`${p.key}-${m.id}-${k}`} id={`p${p.key}-${k}`} label={fieldOf(k).label} options={m.specs[k]} value={p[k]} onChange={(v) => setItem(i, k, v)} error={err(`items.${i}.${k}`)} hint={isOpenVariant(m.variant) ? "Choose for this order" : `${m.specs[k].length} options for this model`} />
                          ),
                        )}
                        <Tapa value={p.tapa} onChange={(v) => setItem(i, "tapa", v)} error={err(`items.${i}.tapa`)} hint={m.tapa?.length ? `Model: ${m.tapa.join(" / ")}` : undefined} />
                      </div>
                    </div>
                    <label className="block">
                      <span className={field.label}>Special requirements / corrections <span className="font-normal text-ink-faint">(optional)</span></span>
                      <textarea
                        value={p.specialRequirements}
                        onChange={(e) => setItem(i, "specialRequirements", e.target.value)}
                        rows={2}
                        maxLength={500}
                        placeholder={m.specs.belt[0] && m.specs.belt[0] !== NA ? `Any change to ${m.code}, e.g. "B46 FENNER instead of ${m.specs.belt[0]}"` : `Any change to ${m.code}`}
                        className={field.input}
                      />
                      <Err msg={err(`items.${i}.specialRequirements`)} />
                    </label>
                  </>
                )}
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {perItem}
                  {dateAndNote}

                  {sparesBlock}
                </div>
              </div>
            ) : (
              <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
                <Choice key={`size-${p.key}`} id={`p${p.key}-size`} label="Size" options={fieldOf("size").options} value={p.size} onChange={(v) => setItem(i, "size", v)} error={err(`items.${i}.size`)} />
                {isSimple(p.size) ? (
                  <>
                    <MillSize value={p.millSize} onChange={(v) => setItem(i, "millSize", v)} error={err(`items.${i}.millSize`)} />
                    {perItem}
                  </>
                ) : (
                  <>
                {!isBT(p.size) && (
                  <label className="block">
                    <span className={field.label}>Variant <span className="font-normal text-ink-faint">(optional)</span></span>
                    <select value={p.variant} onChange={(e) => setItem(i, "variant", e.target.value)} className={field.input}>
                      <option value="">None</option>
                      {VARIANTS.map((v) => <option key={v.code} value={v.code}>{v.label}</option>)}
                    </select>
                    <Err msg={err(`items.${i}.variant`)} />
                  </label>
                )}
                <Choice key={`plate-${p.key}`} id={`p${p.key}-plate`} label="Plate" options={fieldOf("plate").options} value={p.plate} onChange={(v) => setItem(i, "plate", v)} error={err(`items.${i}.plate`)} />
                {isBT(p.size) && (
                  <Choice key={`glass-${p.key}`} id={`p${p.key}-glass`} label="Glass" options={GLASS_OPTIONS} value={p.glass} onChange={(v) => setItem(i, "glass", v)} error={err(`items.${i}.glass`)} hint="BT sizes only" />
                )}
                {perItem}
                {MODEL_SPEC_KEYS.map((k) => (
                  <Choice key={`${k}-${p.key}-${isBT(p.size) ? "bt" : "jt"}`} id={`p${p.key}-${k}`} label={fieldOf(k).label} options={optionsFor(k, p.size, p.variant)} value={p[k]} onChange={(v) => setItem(i, k, v)} error={err(`items.${i}.${k}`)} hint={k === "belt" && isOpenVariant(p.variant) ? "No belt with Frame / Jugaad" : undefined} />
                ))}
                <Tapa value={p.tapa} onChange={(v) => setItem(i, "tapa", v)} error={err(`items.${i}.tapa`)} />
                  </>
                )}
                {dateAndNote}

                {sparesBlock}
              </div>
            )}
          </section>
        );
      })}
      <div ref={listEnd} />

      <button type="button" onClick={() => add()} className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line px-4 py-4 text-sm font-semibold text-ink-soft transition hover:border-brand/50 hover:text-brand">
        <PackagePlus className="size-5" /> Add another product
      </button>

      {/* Submit bar */}
      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface/95 px-5 py-3 shadow-soft backdrop-blur">
        <div className="text-sm text-ink-soft">
          <b className="text-ink">{items.length}</b> product{items.length === 1 ? "" : "s"} · <b className="text-ink">{totalQty}</b> pcs
          {formError && <span className="ml-2 font-medium text-red-600">{formError}</span>}
        </div>
        <div className="flex items-center gap-2">
          {mode === "panel" && (
            <button type="button" disabled={busy} onClick={() => void cancel()} className={btn.secondary} title={dirty ? "Leave without saving (you'll be asked first)" : "Go back"}>
              Cancel
            </button>
          )}
          <button type="submit" disabled={busy} className={btn.primary}>
            {edit ? <Save className="size-4" /> : mode === "public" ? <Send className="size-4" /> : <Plus className="size-4" />} {busy ? (edit ? "Saving…" : "Sending…") : edit ? "Save changes" : mode === "public" ? "Submit order" : "Save order"}
          </button>
        </div>
      </div>
    </form>
  );
}

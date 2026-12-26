"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { field } from "@/components/ui/ui";
import type { ProductOption } from "@/lib/services/purchase";

const loose = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const MAX = 60;

/**
 * Pick an Inventory product for an RFQ item: type part of its code or name and choose it from the list below
 * (only products, nothing typed is kept). `products` = what can be searched (the chosen categories).
 */
export function ItemPicker({
  products,
  allProducts,
  productId,
  text,
  onPick,
  onType,
  label,
  placeholder,
  emptyHint = "Not in Inventory? Use Create new product.",
}: {
  products: ProductOption[];
  /** Every product, to show the one already chosen (it may be outside the current filter) */
  allProducts: ProductOption[];
  productId: string | null;
  text: string;
  onPick: (p: ProductOption) => void;
  onType: (text: string) => void;
  label: string;
  placeholder: string;
  /** Said after "No product matches …" */
  emptyHint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const chosen = productId ? allProducts.find((p) => p.id === productId) : undefined;
  const q = chosen ? "" : text;
  const matches = useMemo(() => {
    const words = loose(q).split(" ").filter(Boolean);
    return products.filter((p) => words.every((w) => loose(`${p.code} ${p.name}`).includes(w))).slice(0, MAX);
  }, [products, q]);

  useEffect(() => setHi(0), [q, products]);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${hi}"]`)?.scrollIntoView({ block: "nearest" });
  }, [hi]);
  // Click outside: close
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [open]);

  const choose = (i: number) => {
    const p = matches[i];
    if (p) onPick(p);
    setOpen(false);
  };

  return (
    <div ref={box} className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
        <input
          value={chosen ? `${chosen.code} · ${chosen.name}` : text}
          onChange={(e) => {
            onType(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") (e.preventDefault(), setOpen(true), setHi((h) => Math.min(h + 1, matches.length - 1)));
            else if (e.key === "ArrowUp") (e.preventDefault(), setHi((h) => Math.max(h - 1, 0)));
            else if (e.key === "Enter" && open && matches.length) (e.preventDefault(), choose(hi));
            else if (e.key === "Escape") setOpen(false);
          }}
          readOnly={!!chosen}
          placeholder={placeholder}
          className={`${field.input} pl-9 ${chosen ? "pr-9 font-semibold" : ""}`}
          maxLength={150}
          role="combobox"
          aria-expanded={open && !chosen}
          aria-label={label}
          autoComplete="off"
        />
        {chosen && (
          <button type="button" onClick={() => (onType(""), setOpen(true))} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-faint hover:bg-surface-2 hover:text-ink" aria-label="Change product" title="Change product">
            <X className="size-4" />
          </button>
        )}
      </div>
      {open && !chosen && (
        <ul ref={list} role="listbox" className="absolute left-0 right-0 z-30 mt-1 max-h-80 overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-xl md:min-w-[26rem]">
          {matches.map((p, i) => (
            <li
              key={p.id}
              data-i={i}
              role="option"
              aria-selected={hi === i}
              onMouseDown={(e) => (e.preventDefault(), choose(i))}
              onMouseEnter={() => setHi(i)}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 ${hi === i ? "bg-brand-soft" : ""}`}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-ink">{p.name}</span>
                <span className="block truncate text-xs text-ink-faint">
                  {p.code} · {p.category}
                </span>
              </span>
              <span className="shrink-0 rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-semibold text-ink-soft">{p.uom}</span>
            </li>
          ))}
          {!matches.length && <li className="px-3 py-2 text-sm text-ink-faint">{q.trim() ? `No product matches "${q.trim()}". ${emptyHint}` : "No products here"}</li>}
        </ul>
      )}
    </div>
  );
}

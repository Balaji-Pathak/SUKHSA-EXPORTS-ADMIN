"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Check, Filter, Search } from "lucide-react";
import { field } from "@/components/ui/ui";

export interface FilterOption {
  value: string;
  label: string;
}
interface TextBox {
  param: string;
  label: string;
  placeholder?: string;
  type?: "text" | "number";
}

/**
 * The funnel button in a table header. Opens a small list: tick any number of values (applied at once), or type in
 * a box (Code, Name, price range). Ticked values go in the URL as a comma list, e.g. ?uom=KGS,PCS.
 * `defaults` = what counts as "no filter" (e.g. Status: Active), shown ticked when the URL has nothing.
 */
export function ColumnFilter({
  title,
  param,
  options = [],
  defaults = [],
  boxes = [],
}: {
  title: string;
  param?: string;
  options?: FilterOption[];
  defaults?: string[];
  boxes?: TextBox[];
}) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [find, setFind] = useState("");
  const btnRef = useRef<HTMLButtonElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const raw = param ? sp.get(param) : null;
  const selected = raw ? raw.split(",").filter(Boolean) : defaults;
  const textOn = boxes.some((b) => sp.get(b.param));
  const sameAsDefault =
    selected.length === defaults.length &&
    selected.every((v) => defaults.includes(v));
  const on = (!!raw && !sameAsDefault) || textOn;

  const push = (patch: Record<string, string>) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) q.set(k, v);
      else q.delete(k);
    }
    q.delete("page");
    router.replace(q.size ? `${path}?${q}` : path, { scroll: false });
  };
  const setList = (next: string[]) => {
    if (!param) return;
    const isDefault =
      next.length === 0 ||
      (next.length === defaults.length &&
        next.every((v) => defaults.includes(v)));
    // Keep the options' order in the URL so the same choice always gives the same link.
    push({
      [param]: isDefault
        ? ""
        : options
            .map((o) => o.value)
            .filter((v) => next.includes(v))
            .join(","),
    });
  };

  // Drawn in document.body with position: fixed: the table scrolls sideways (it would be cut off), and the
  // page's entry animation leaves a transform that would shift a fixed box inside it.
  // It stays open while you tick (the list refreshes behind it) and follows the button when the page scrolls.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!btnRef.current) return;
      const r = btnRef.current.getBoundingClientRect();
      const width = 256;
      setPos({
        top: r.bottom + 6,
        left: Math.max(8, Math.min(r.left - 8, window.innerWidth - width - 8)),
      });
    };
    place();
    const away = (e: PointerEvent) => {
      if (
        !boxRef.current?.contains(e.target as Node) &&
        !btnRef.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (!boxRef.current?.contains(e.target as Node)) place();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const shown = find
    ? options.filter((o) => o.label.toLowerCase().includes(find.toLowerCase()))
    : options;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => {
          setFind("");
          setOpen((o) => !o);
        }}
        aria-label={`Filter ${title}`}
        aria-expanded={open}
        className={`relative inline-flex size-7 items-center justify-center rounded-lg transition ${open || on ? "bg-surface-2 text-ink" : "text-ink-faint hover:bg-surface-2 hover:text-ink"}`}
      >
        <Filter className="size-3.5" />
        {on && (
          <span className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-brand ring-2 ring-surface" />
        )}
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={boxRef}
            role="dialog"
            aria-label={`Filter ${title}`}
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-50 w-64 rounded-xl border border-line bg-surface p-2 text-left text-sm font-normal normal-case tracking-normal text-ink shadow-xl"
          >
            {boxes.map((b) => (
              <TextFilter
                key={b.param}
                box={b}
                value={sp.get(b.param) ?? ""}
                onChange={(v) => push({ [b.param]: v })}
              />
            ))}
            {options.length > 0 && (
              <>
                {options.length > 8 && (
                  <div className="relative mb-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-faint" />
                    <input
                      value={find}
                      onChange={(e) => setFind(e.target.value)}
                      placeholder="Find…"
                      className={`${field.input} py-1.5 pl-8 text-xs`}
                      autoFocus
                    />
                  </div>
                )}
                <div className="flex items-center justify-between px-2 pb-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setList(options.map((o) => o.value))}
                    className="font-semibold text-brand hover:underline"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setList([])}
                    className="font-semibold text-ink-soft hover:text-ink"
                  >
                    {defaults.length ? "Reset" : "Clear"}
                  </button>
                </div>
                <ul className="max-h-72 overflow-y-auto">
                  {shown.map((o) => {
                    const ticked = selected.includes(o.value);
                    return (
                      <li key={o.value}>
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={ticked}
                          onClick={() =>
                            setList(
                              ticked
                                ? selected.filter((v) => v !== o.value)
                                : [...selected, o.value],
                            )
                          }
                          className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-surface-2"
                        >
                          <span
                            className={`flex size-4 shrink-0 items-center justify-center rounded border ${ticked ? "border-brand bg-brand text-white" : "border-ink-faint"}`}
                          >
                            {ticked && (
                              <Check className="size-3" strokeWidth={3} />
                            )}
                          </span>
                          <span className="truncate">{o.label}</span>
                        </button>
                      </li>
                    );
                  })}
                  {!shown.length && (
                    <li className="px-2 py-2 text-xs text-ink-faint">
                      Nothing matches
                    </li>
                  )}
                </ul>
              </>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

/** A box inside the popup: applies after a short pause while typing. */
function TextFilter({
  box,
  value,
  onChange,
}: {
  box: TextBox;
  value: string;
  onChange: (v: string) => void;
}) {
  const [v, setV] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => setV(value), [value]);
  useEffect(
    () => () => void (timer.current && clearTimeout(timer.current)),
    [],
  );
  return (
    <label className="mb-1.5 block px-1">
      <span className="mb-1 block text-xs font-semibold text-ink-soft">
        {box.label}
      </span>
      <input
        type={box.type ?? "text"}
        inputMode={box.type === "number" ? "decimal" : undefined}
        min={box.type === "number" ? 0 : undefined}
        value={v}
        placeholder={box.placeholder}
        autoFocus={!value}
        onChange={(e) => {
          const next = e.target.value;
          setV(next);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => onChange(next.trim()), 400);
        }}
        className={`${field.input} py-1.5 text-xs`}
      />
    </label>
  );
}

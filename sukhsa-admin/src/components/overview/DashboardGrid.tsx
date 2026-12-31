"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, EyeOff, GripVertical, LayoutDashboard, Plus, RotateCcw } from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { btn } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { SIZE_CLASS, SIZE_LABEL, blockInfo, sameLayout, type BlockId, type BlockSize, type LayoutItem } from "@/lib/dashboard";

const GRID = "grid gap-4 sm:grid-cols-2 xl:grid-cols-4";

/**
 * The overview's blocks in this person's order and sizes. "Customize" lets them drag blocks by the ⋮⋮ handle
 * (or use ↑ ↓), change a block's width, hide it, add hidden ones back, and save. Saved for them only.
 * `blocks` holds each block's content (made on the server); a block with no content (e.g. nothing needs attention) is left out.
 */
export function DashboardGrid({ blocks, layout, custom, defaults }: { blocks: Partial<Record<BlockId, ReactNode>>; layout: LayoutItem[]; custom: boolean; defaults: LayoutItem[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [items, setItems] = useState(layout);
  const [saved, setSaved] = useState(layout);
  const [isCustom, setIsCustom] = useState(custom);
  const [busy, start] = useTransition();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const shown = items.filter((x) => !x.hidden);
  const hidden = items.filter((x) => x.hidden);
  const changed = !sameLayout(items, saved);

  const update = (id: BlockId, patch: Partial<LayoutItem>) => setItems((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  /** Move among the shown blocks (hidden ones keep their place in the list). */
  const move = (id: BlockId, by: -1 | 1) =>
    setItems((list) => {
      const vis = list.filter((x) => !x.hidden);
      const i = vis.findIndex((x) => x.id === id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= vis.length) return list;
      return arrayMove(list, list.indexOf(vis[i]), list.indexOf(vis[j]));
    });
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setItems((list) => arrayMove(list, list.findIndex((x) => x.id === active.id), list.findIndex((x) => x.id === over.id)));
  };
  /** A block put back goes to the end, where it's easy to see. */
  const addBack = (id: BlockId) => setItems((list) => [...list.filter((x) => x.id !== id), { ...list.find((x) => x.id === id)!, hidden: false }]);

  function cancel() {
    setItems(saved);
    setEditing(false);
  }
  function save() {
    start(async () => {
      try {
        const r = await api<{ items: LayoutItem[]; custom: boolean }>("/api/v1/dashboard-layout", { method: "PUT", body: { items } });
        setItems(r.items);
        setSaved(r.items);
        setIsCustom(r.custom);
        setEditing(false);
        toast("Dashboard saved");
        router.refresh();
      } catch (e) {
        toast(e instanceof Error ? e.message : "Couldn't save the dashboard", "error");
      }
    });
  }
  async function reset() {
    if (!(await confirmDialog({ title: "Reset dashboard?", message: "Every block goes back to its usual place and size, and hidden blocks come back.", confirmLabel: "Reset" }))) return;
    start(async () => {
      try {
        const r = await api<{ items: LayoutItem[]; custom: boolean }>("/api/v1/dashboard-layout", { method: "DELETE" });
        setItems(r.items);
        setSaved(r.items);
        setIsCustom(false);
        setEditing(false);
        toast("Dashboard is back to the default");
        router.refresh();
      } catch (e) {
        toast(e instanceof Error ? e.message : "Couldn't reset the dashboard", "error");
      }
    });
  }

  if (!editing) {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">
          <button type="button" className={btn.ghost} onClick={() => setEditing(true)}>
            <LayoutDashboard className="size-3.5" /> Customize
          </button>
        </div>
        <div className={GRID}>
          {shown.map((it) =>
            blocks[it.id] ? (
              <div key={it.id} className={`grid ${SIZE_CLASS[it.size]}`}>
                {blocks[it.id]}
              </div>
            ) : null,
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-24">
      <div className="rounded-xl border border-brand/30 bg-brand/5 px-4 py-2.5 text-sm text-ink-soft">
        <b className="text-ink">Customizing your dashboard.</b> Drag a block by <GripVertical className="inline size-4 align-text-bottom" /> (or use ↑ ↓), pick its width, or hide it. Only you see your layout.
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={shown.map((x) => x.id)} strategy={rectSortingStrategy}>
          <div className={GRID}>
            {shown.map((it, i) => (
              <EditBlock key={it.id} item={it} first={i === 0} last={i === shown.length - 1} onMove={move} onSize={(size) => update(it.id, { size })} onHide={() => update(it.id, { hidden: true })}>
                {blocks[it.id] ?? <p className="rounded-2xl border border-dashed border-line px-5 py-6 text-center text-sm text-ink-faint">Nothing to show right now. It appears here when there is.</p>}
              </EditBlock>
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {hidden.length > 0 && (
        <div className="rounded-2xl border border-dashed border-line p-4">
          <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-ink-faint">Hidden blocks · {hidden.length}</div>
          <div className="flex flex-wrap gap-2">
            {hidden.map((it) => (
              <button key={it.id} type="button" className={btn.secondary + " !px-3 !py-1.5 !text-xs"} onClick={() => addBack(it.id)}>
                <Plus className="size-3.5" /> {blockInfo(it.id).title}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-end gap-2">
          <button type="button" className={btn.ghost + " mr-auto"} onClick={reset} disabled={busy || (!isCustom && sameLayout(items, defaults))}>
            <RotateCcw className="size-3.5" /> Reset to default
          </button>
          <button type="button" className={btn.secondary} onClick={cancel} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={btn.primary} onClick={save} disabled={busy || !changed}>
            {busy ? "Saving…" : "Save dashboard"}
          </button>
        </div>
      </div>
    </div>
  );
}

function EditBlock({
  item,
  first,
  last,
  onMove,
  onSize,
  onHide,
  children,
}: {
  item: LayoutItem;
  first: boolean;
  last: boolean;
  onMove: (id: BlockId, by: -1 | 1) => void;
  onSize: (s: BlockSize) => void;
  onHide: () => void;
  children: ReactNode;
}) {
  const info = blockInfo(item.id);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`flex flex-col gap-1.5 rounded-2xl ${SIZE_CLASS[item.size]} ${isDragging ? "relative z-20 opacity-80 shadow-lg ring-2 ring-brand" : ""}`}
    >
      <div className="flex items-center gap-1 rounded-xl border border-line bg-surface-2/60 px-1.5 py-1">
        <button
          ref={setActivatorNodeRef}
          type="button"
          className="cursor-grab touch-none rounded-md p-1 text-ink-faint hover:bg-surface hover:text-ink active:cursor-grabbing"
          aria-label={`Drag ${info.title}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" />
        </button>
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink">{info.title}</span>
        <div className="flex shrink-0 overflow-hidden rounded-lg border border-line" role="group" aria-label="Width">
          {info.sizes.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onSize(s)}
              aria-pressed={item.size === s}
              className={`px-2 py-0.5 text-[11px] font-semibold ${item.size === s ? "bg-brand text-on-brand" : "bg-surface text-ink-soft hover:text-ink"}`}
            >
              {SIZE_LABEL[s]}
            </button>
          ))}
        </div>
        <button type="button" className="rounded-md p-1 text-ink-faint hover:bg-surface hover:text-ink disabled:opacity-30" onClick={() => onMove(item.id, -1)} disabled={first} aria-label="Move up">
          <ArrowUp className="size-3.5" />
        </button>
        <button type="button" className="rounded-md p-1 text-ink-faint hover:bg-surface hover:text-ink disabled:opacity-30" onClick={() => onMove(item.id, 1)} disabled={last} aria-label="Move down">
          <ArrowDown className="size-3.5" />
        </button>
        <button type="button" className="rounded-md p-1 text-ink-faint hover:bg-surface hover:text-red-600" onClick={onHide} aria-label={`Hide ${info.title}`} title="Hide">
          <EyeOff className="size-3.5" />
        </button>
      </div>
      {/* Links inside don't open while arranging */}
      <div inert className="grid flex-1 select-none">
        {children}
      </div>
    </div>
  );
}

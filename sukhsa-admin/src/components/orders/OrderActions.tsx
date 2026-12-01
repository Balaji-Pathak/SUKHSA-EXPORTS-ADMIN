"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookmarkPlus, Check, ClipboardCopy, Link2, Trash2, Undo2 } from "lucide-react";
import { btn } from "@/components/ui/ui";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast("Couldn't copy. Select the text and copy it by hand.", "error");
  }
}

/** Mark one product delivered, or back to pending. */
export function DeliveredToggle({ orderId, itemId, delivered, label }: { orderId: string; itemId: string; delivered: boolean; label: string }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const toggle = async () => {
    if (delivered && !(await confirmDialog({ title: "Mark as not delivered?", message: `${label} goes back to pending.`, confirmLabel: "Mark not delivered" }))) return;
    run(async () => {
      try {
        await api(`/api/v1/orders/${orderId}/items/${itemId}`, { method: "PATCH", body: { delivered: !delivered } });
        toast(delivered ? `${label}: back to pending` : `${label}: delivered`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return delivered ? (
    <button type="button" disabled={pending} onClick={() => void toggle()} className={`${btn.ghost} whitespace-nowrap`} title="Mark as not delivered">
      <Undo2 className="size-3.5" /> Undo
    </button>
  ) : (
    <button type="button" disabled={pending} onClick={() => void toggle()} className={`${btn.secondary} whitespace-nowrap px-3 py-1.5 text-xs`}>
      <Check className="size-3.5" /> Delivered
    </button>
  );
}

/** Copy the order as text, in the same layout as the response sheet's summary. */
export function CopyOrderText({ text }: { text: string }) {
  return (
    <button type="button" onClick={() => void copy(text, "Order details copied")} className={btn.ghost}>
      <ClipboardCopy className="size-3.5" /> Copy details
    </button>
  );
}

/** Copy the public order-form link to send to vendors. */
export function CopyFormLink() {
  return (
    <button type="button" onClick={() => void copy(`${window.location.origin}/order-form`, "Order form link copied. Send it to vendors.")} className={btn.secondary}>
      <Link2 className="size-4" /> Copy vendor link
    </button>
  );
}

/** Admin / CEO: delete a mistaken or duplicate order. */
export function DeleteOrderButton({ orderId, orderNo, redirectTo }: { orderId: string; orderNo: string; redirectTo?: string }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const remove = async () => {
    const ok = await confirmDialog({ title: `Delete order ${orderNo}?`, message: "Use this for mistaken or duplicate orders. The deletion is kept in the activity log.", tone: "danger", confirmLabel: "Delete order" });
    if (!ok) return;
    run(async () => {
      try {
        await api(`/api/v1/orders/${orderId}`, { method: "DELETE" });
        toast(`Order ${orderNo} deleted`);
        if (redirectTo) router.push(redirectTo);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return (
    <button type="button" disabled={pending} onClick={() => void remove()} className={`${btn.ghost} text-red-600`}>
      <Trash2 className="size-3.5" /> Delete
    </button>
  );
}

/**
 * Save one product of an existing order as a reusable model (e.g. to repeat last month's order).
 * Takes the product's Size, Plate, Variant and specifications; never Quantity, Color or Brand.
 */
export function SaveItemAsModel({ item, orderNo, n }: { item: { size: string; plate: string; variant?: string | null; glass?: string | null } & Record<"angle" | "khuta" | "pulley" | "stone" | "belt" | "shaft" | "handi" | "hoper", string>; orderNo: string; n: number }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const bt = /BT$/i.test(item.size.trim());
  const code = [item.size, item.plate.replace(/\s+/g, ""), item.variant, bt && item.glass ? `GLASS ${item.glass}` : ""].filter(Boolean).join(" ").toUpperCase();
  const save = async () => {
    const ok = await confirmDialog({
      title: `Save model ${code}?`,
      message: `From ${orderNo}, product ${n}: its Size, Plate, Variant and specifications become a model you can pick in new orders. Quantity, Color and Brand are not saved.`,
      confirmLabel: "Save model",
    });
    if (!ok) return;
    run(async () => {
      try {
        const keys = ["angle", "khuta", "pulley", "stone", "belt", "shaft", "handi", "hoper"] as const;
        await api("/api/v1/product-models", {
          method: "POST",
          // BT models keep no pulley (picked in each order)
          body: { from: "order", size: item.size, plate: item.plate, variant: item.variant ?? "", glass: bt ? (item.glass ?? null) : null, specs: Object.fromEntries(keys.map((k) => [k, bt && k === "pulley" ? [] : [item[k]]])) },
        });
        toast(`Model ${code} saved. Pick it under "Select existing model" in new orders.`);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  return (
    <button type="button" disabled={pending} onClick={() => void save()} className={`${btn.ghost} whitespace-nowrap`} title="Save this product as a reusable model">
      <BookmarkPlus className="size-3.5" /> {pending ? "Saving…" : "Save as Model"}
    </button>
  );
}

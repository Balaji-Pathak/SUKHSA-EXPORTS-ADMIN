"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ClipboardCopy, Link2, Trash2, Undo2 } from "lucide-react";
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
    <button type="button" onClick={() => void copy(`${window.location.origin}/order`, "Order form link copied. Send it to vendors.")} className={btn.secondary}>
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

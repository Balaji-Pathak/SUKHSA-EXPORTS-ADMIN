"use client";

import { useRef, useState } from "react";
import { Camera, ExternalLink, ImageIcon, Loader2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { btn } from "@/components/ui/ui";
import { shrinkPhoto } from "@/lib/client/shrink-photo";

export const photoUrl = (id: string) => `/api/v1/order-photos/${id}`;

/**
 * The optional photo on a replacement line (the faulty part). Picking a photo shrinks it in the browser and uploads it
 * at once; the line keeps only the photo's id. `onBusy` tells the pop-up an upload is running (so it isn't saved half-way).
 */
export function ReplacementPhoto({ photoId, onChange, onBusy, label }: { photoId: string; onChange: (id: string) => void; onBusy: (busy: boolean) => void; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const upload = async (file: File | undefined) => {
    if (input.current) input.current.value = "";
    if (!file) return;
    setBusy(true);
    onBusy(true);
    setError("");
    try {
      const small = await shrinkPhoto(file);
      const body = new FormData();
      body.append("file", small, "photo.jpg");
      const res = await fetch("/api/v1/order-photos", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !data.id) throw new Error(data.error ?? "Could not upload the photo");
      onChange(data.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not upload the photo");
    } finally {
      setBusy(false);
      onBusy(false);
    }
  };

  return (
    <div className="min-w-0">
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} aria-hidden tabIndex={-1} />
      {busy ? (
        <span className="inline-flex h-10 items-center gap-2 text-xs font-semibold text-ink-soft">
          <Loader2 className="size-4 animate-spin" /> Uploading photo…
        </span>
      ) : photoId ? (
        <div className="flex items-center gap-2">
          <a href={photoUrl(photoId)} target="_blank" rel="noreferrer" className="shrink-0" title="Open the photo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photoUrl(photoId)} alt={`${label} photo`} className="size-10 rounded-lg border border-line object-cover" />
          </a>
          <div className="flex flex-col text-xs font-semibold leading-5">
            <button type="button" onClick={() => input.current?.click()} className="text-left text-brand hover:underline">
              Change
            </button>
            <button type="button" onClick={() => onChange("")} className="text-left text-red-600 hover:underline">
              Remove
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} className={`${btn.secondary} w-full px-3 py-2 text-xs`} aria-label={`Add a photo to ${label.toLowerCase()}`}>
          <Camera className="size-3.5" /> Add photo
        </button>
      )}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </div>
  );
}

/**
 * "View photo": opens the replacement's photo in a pop-up (with its reason), from the chips on the order form and the
 * order page. `thumb` shows a small picture instead of the words.
 */
export function ViewPhotoButton({ photoId, title, reason, thumb = false }: { photoId: string; title: string; reason?: string; thumb?: boolean }) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  return (
    <>
      {thumb ? (
        <button type="button" onClick={() => setOpen(true)} className="shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40" title="View photo" aria-label={`View photo: ${title}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photoUrl(photoId)} alt="" className="size-14 rounded-lg border border-line object-cover" loading="lazy" />
        </button>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-bold underline-offset-2 hover:bg-black/5 hover:underline dark:hover:bg-white/10" aria-label={`View photo: ${title}`}>
          <ImageIcon className="size-3" /> View photo
        </button>
      )}
      <Modal open={open} onClose={() => { setOpen(false); setBroken(false); }} title={title} subtitle={reason ? `Reason: ${reason}` : "No reason given"} size="lg">
        {open && (
          <div className="space-y-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {broken ? (
              <p className="rounded-xl border border-line px-4 py-10 text-center text-sm text-ink-faint">The photo could not be loaded. Check the connection, or sign in again.</p>
            ) : (
              <img src={photoUrl(photoId)} alt={`Photo: ${title}`} onError={() => setBroken(true)} className="mx-auto max-h-[65dvh] w-auto rounded-xl border border-line object-contain" />
            )}
            <div className="flex justify-end gap-2">
              <a href={photoUrl(photoId)} target="_blank" rel="noreferrer" className={btn.secondary}>
                <ExternalLink className="size-4" /> Open full size
              </a>
              <button type="button" onClick={() => setOpen(false)} className={btn.primary}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";

/** iPhone / iPad (iPadOS says it is a Mac, but has a touch screen). */
function isAppleTouch() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

/** Pages in a PDF made by jsPDF (each page is a "/Type /Page" object). */
async function countPages(url: string) {
  try {
    const text = await (await fetch(url)).text();
    return Math.max(1, (text.match(/\/Type\s*\/Page(?!s)/g) ?? []).length);
  } catch {
    return 1;
  }
}

/**
 * A PDF inside a pop-up. Computers scroll it as usual. iPhone / iPad Safari draw a PDF in a frame as one tall picture
 * that the frame itself can't scroll, so only page 1 shows: there the frame is made as tall as every page together
 * and put in a box that scrolls, and "Open full PDF" opens Safari's own viewer as a fallback.
 */
export function PdfFrame({ url, title }: { url: string; title: string }) {
  const [apple, setApple] = useState(false);
  const [pages, setPages] = useState(1);
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isAppleTouch()) return;
    setApple(true);
    void countPages(url).then(setPages);
  }, [url]);
  useEffect(() => {
    if (!apple || !box.current) return;
    const el = box.current;
    const read = () => setWidth(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [apple]);

  if (!apple) return <iframe src={`${url}#view=FitH`} title={title} className="h-[72dvh] w-full border-0 bg-surface-2" />;

  // A4 is 1.414 times as tall as it is wide; a little extra for the gap Safari leaves between pages.
  const height = Math.ceil(pages * (width || 600) * 1.42 + pages * 12);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-2 px-4 py-2 text-xs text-ink-soft">
        <span>
          {pages} page{pages === 1 ? "" : "s"} · scroll inside the box to see {pages === 1 ? "it" : "them all"}
        </span>
        <a href={url} target="_blank" rel="noopener" className="inline-flex items-center gap-1 font-semibold text-brand">
          <ExternalLink className="size-3.5" /> Open full PDF
        </a>
      </div>
      <div ref={box} className="h-[68dvh] w-full overflow-y-auto bg-surface-2" style={{ WebkitOverflowScrolling: "touch" }}>
        <iframe src={url} title={title} scrolling="no" className="block w-full border-0" style={{ height }} />
      </div>
    </div>
  );
}

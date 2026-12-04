"use client";

import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import { btn } from "@/components/ui/ui";
import { toast } from "@/components/ui/dialogs";

const IST = "Asia/Kolkata";
const timeFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
const dateFmt = new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "long", day: "numeric", month: "long", year: "numeric" });

/**
 * Live Gate Clock: India time, ticking every second, so the gate marks In / Out against the same clock everyone sees.
 * Rendered as placeholders on the server and filled in the browser (the server's time would be stale).
 * Each tick is lined up with the start of the next second, so the seconds never drift or skip.
 */
export function LiveClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      timer = setTimeout(tick, 1000 - (Date.now() % 1000));
    };
    tick();
    return () => clearTimeout(timer);
  }, []);

  // "03:53:04 pm" -> time "03:53:04" and "PM" (shown smaller, like a clock face)
  const [hms, ampm] = now ? timeFmt.format(now).toUpperCase().split(/\s+/) : ["--:--:--", "--"];
  return (
    <div role="timer" aria-live="off" aria-label={now ? `India time ${hms} ${ampm}` : "India time"}>
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex size-2 rounded-full bg-brand" />
        </span>
        Live · India time
      </div>
      <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums text-ink" suppressHydrationWarning>
        <span className="text-4xl font-bold tracking-tight sm:text-5xl">{hms}</span>
        <span className="text-lg font-bold text-ink-soft sm:text-xl">{ampm}</span>
      </div>
      <div className="mt-1 text-sm text-ink-soft" suppressHydrationWarning>
        {now ? dateFmt.format(now) : " "}
      </div>
    </div>
  );
}

/** Copy the guards' sign-in link (to send to a new guard or open on the gate's phone). */
export function CopyGuardLink() {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/login/guard`);
      toast("Guard login link copied");
    } catch {
      toast("Couldn't copy. The link is /login/guard on this site.", "error");
    }
  };
  return (
    <button type="button" onClick={() => void copy()} className={btn.secondary}>
      <Link2 className="size-4" /> Copy guard login link
    </button>
  );
}

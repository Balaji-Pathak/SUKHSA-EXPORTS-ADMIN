import Link from "next/link";
import { CalendarOff, FileText, UserMinus } from "lucide-react";

export type HrTab = "leaves" | "letters" | "exits";
const TABS: { id: HrTab; label: string; icon: typeof FileText; href: string }[] = [
  { id: "leaves", label: "Leaves", icon: CalendarOff, href: "/admin/leaves" },
  { id: "letters", label: "Letters", icon: FileText, href: "/admin/leaves?tab=letters" },
  { id: "exits", label: "Exits", icon: UserMinus, href: "/admin/leaves?tab=exits" },
];

/** HR › Leaves & Letters: Leaves | Letters | Exits (Letters and Exits: CEO and Admin). */
export function HrTabs({ tab, serving }: { tab: HrTab; serving?: number }) {
  return (
    <nav className="mb-5 flex flex-wrap gap-1 rounded-2xl border border-line bg-surface p-1 shadow-sm sm:w-fit" aria-label="Leaves & Letters">
      {TABS.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={tab === t.id ? "page" : undefined}
          className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition sm:flex-none ${tab === t.id ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`}
        >
          <t.icon className="size-4" /> {t.label}
          {t.id === "exits" && !!serving && <span className={`rounded-full px-1.5 text-xs ${tab === t.id ? "bg-white/20" : "bg-accent-soft text-accent"}`}>{serving}</span>}
        </Link>
      ))}
    </nav>
  );
}

"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Boxes, Hammer, History, Pencil, Plus, Search, Trash2, Undo2, UserRound, Wrench } from "lucide-react";
import { Badge, Card, EmptyState, PageHeader, StatCard, btn, field, table } from "@/components/ui/ui";
import { FormError, Modal } from "@/components/ui/Modal";
import { confirmDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import type { IssueView, ToolView } from "@/lib/services/tools";

export type ToolsTab = "out" | "tools" | "history";
type Person = { id: string; name: string; empCode: string };

const TABS: { key: ToolsTab; label: string; icon: typeof Wrench }[] = [
  { key: "out", label: "With employees", icon: UserRound },
  { key: "tools", label: "Tool list", icon: Wrench },
  { key: "history", label: "History", icon: History },
];
const CONDITION: Record<"ok" | "damaged" | "lost", { label: string; tone: "green" | "amber" | "red" }> = {
  ok: { label: "OK", tone: "green" },
  damaged: { label: "Damaged", tone: "amber" },
  lost: { label: "Lost", tone: "red" },
};
const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const daysSince = (d: string, today: string) => Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000);
const label = (p: Person) => `${p.name} (${p.empCode})`;

/**
 * Store › Tools & Equipment. Tabs: who has which tool now (with a Return button), the tool list (add / edit), and the
 * history of every issue and return. "Issue tool" gives pieces of a tool to an employee for some work.
 */
export function ToolsPanel({ tab, q, today, tools, issues, people }: { tab: ToolsTab; q: string; today: string; tools: ToolView[]; issues: IssueView[]; people: Person[] }) {
  const [issuing, setIssuing] = useState(false);
  const [editing, setEditing] = useState<ToolView | "new" | null>(null);
  const [returning, setReturning] = useState<IssueView | null>(null);
  const total = tools.reduce((s, t) => s + t.totalQty, 0);
  const out = tools.reduce((s, t) => s + t.out, 0);
  const href = (k: ToolsTab) => `/store/tools?${new URLSearchParams(Object.entries({ view: k === "out" ? "" : k, q }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <div className="animate-rise space-y-5">
      <PageHeader
        title="Tools & Equipment"
        subtitle="Which tools the factory has, who has each one now and for what work, and the history of every issue and return."
        actions={
          <>
            <button type="button" onClick={() => setEditing("new")} className={btn.secondary}><Plus className="size-4" /> Add tool</button>
            <button type="button" onClick={() => setIssuing(true)} className={btn.primary} disabled={!tools.length} title={tools.length ? undefined : "Add a tool first"}>
              <ArrowRightLeft className="size-4" /> Issue tool
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard icon={Wrench} label="Tools" value={tools.length} hint="kinds of tools in the list" />
        <StatCard icon={Boxes} label="Pieces" value={total} hint="all pieces the factory has" tone="ink" />
        <StatCard icon={UserRound} label="With employees" value={out} hint="pieces out now" tone="accent" />
        <StatCard icon={Hammer} label="Available" value={total - out} hint="pieces in the store" />
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <nav aria-label="Tools" className="inline-flex gap-1 rounded-2xl border border-line bg-surface p-1">
            {TABS.map((t) => (
              <Link key={t.key} href={href(t.key)} aria-current={tab === t.key ? "page" : undefined} className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-semibold transition ${tab === t.key ? "bg-brand text-on-brand shadow-sm" : "text-ink-soft hover:bg-surface-2 hover:text-ink"}`}>
                <t.icon className="size-4" /> {t.label}
              </Link>
            ))}
          </nav>
          {tab !== "tools" && (
            <form action="/store/tools" className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
              {tab !== "out" && <input type="hidden" name="view" value={tab} />}
              <input name="q" defaultValue={q} placeholder="Search tool, employee, work" className={`${field.input} pl-9`} />
            </form>
          )}
        </div>

        {tab === "tools" ? (
          <ToolTable tools={tools} onEdit={setEditing} />
        ) : (
          <IssueTable issues={issues} tab={tab} today={today} q={q} onReturn={setReturning} />
        )}
      </Card>

      <Modal open={issuing} onClose={() => setIssuing(false)} title="Issue tool" subtitle="Give a tool to an employee for some work. Take it back later with Return.">
        <IssueForm tools={tools} people={people} today={today} onDone={() => setIssuing(false)} />
      </Modal>
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === "new" ? "Add tool" : "Edit tool"} subtitle="One line per kind of tool, with how many pieces the factory has.">
        {editing && <ToolForm tool={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}
      </Modal>
      <Modal open={!!returning} onClose={() => setReturning(null)} title="Return tool" subtitle={returning ? `${returning.qty} × ${returning.toolName} from ${returning.employeeName}` : undefined}>
        {returning && <ReturnForm issue={returning} today={today} onDone={() => setReturning(null)} />}
      </Modal>
    </div>
  );
}

function ToolTable({ tools, onEdit }: { tools: ToolView[]; onEdit: (t: ToolView) => void }) {
  if (!tools.length)
    return <EmptyState icon={Wrench} title="No tools yet">Add each kind of tool once (e.g. &quot;Grinder 4 inch&quot;, 3 pieces). Then issue them to employees.</EmptyState>;
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <thead>
          <tr>
            <th className={table.th}>Tool</th>
            <th className={table.th}>Code</th>
            <th className={table.thNum}>Pieces</th>
            <th className={table.thNum}>With employees</th>
            <th className={table.thNum}>Available</th>
            <th className={table.th}>Note</th>
            <th className={table.th} />
          </tr>
        </thead>
        <tbody>
          {tools.map((t) => (
            <tr key={t.id} className={table.row}>
              <td className={table.tdStrong}>{t.name}</td>
              <td className={table.td}>{t.code || "—"}</td>
              <td className={table.num}>{t.totalQty}</td>
              <td className={table.num}>{t.out || "—"}</td>
              <td className={`${table.num} font-bold ${t.available > 0 ? "text-brand" : "text-red-600"}`}>{t.available}</td>
              <td className={`${table.td} max-w-64 truncate`}>{t.note ?? ""}</td>
              <td className={`${table.td} text-right`}>
                <span className="inline-flex gap-1">
                  <Link href={`/store/tools?view=history&q=${encodeURIComponent(t.name)}`} className={btn.ghost}><History className="size-3.5" /> History</Link>
                  <button type="button" onClick={() => onEdit(t)} className={btn.ghost}><Pencil className="size-3.5" /> Edit</button>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function IssueTable({ issues, tab, today, q, onReturn }: { issues: IssueView[]; tab: ToolsTab; today: string; q: string; onReturn: (i: IssueView) => void }) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const remove = async (i: IssueView) => {
    if (!(await confirmDialog({ title: "Delete this issue?", message: `${i.qty} × ${i.toolName} to ${i.employeeName} on ${fmt(i.date)}. Use this only for a wrong entry; it stays in the Activity log.`, tone: "danger", confirmLabel: "Delete" }))) return;
    run(async () => {
      try {
        await api(`/api/v1/tools/issues/${i.id}`, { method: "DELETE" });
        toast("Issue deleted");
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  };
  if (!issues.length)
    return (
      <EmptyState icon={tab === "out" ? UserRound : History} title={q ? "Nothing matches the search" : tab === "out" ? "No tools are out with employees" : "No history yet"}>
        {tab === "out" ? "When you issue a tool, it shows here until it is returned." : "Every issue and return is kept here."}
      </EmptyState>
    );
  return (
    <div className={table.wrap}>
      <table className={`${table.table} min-w-[900px]`}>
        <thead>
          <tr>
            <th className={table.th}>Issued</th>
            <th className={table.th}>Tool</th>
            <th className={table.thNum}>Qty</th>
            <th className={table.th}>Employee</th>
            <th className={table.th}>For work</th>
            <th className={table.th}>{tab === "out" ? "Out for" : "Returned"}</th>
            <th className={table.th} />
          </tr>
        </thead>
        <tbody>
          {issues.map((i) => {
            const days = daysSince(i.date, today);
            return (
              <tr key={i.id} className={table.row}>
                <td className={table.td}>
                  {fmt(i.date)}
                  <span className="block text-xs text-ink-faint">by {i.issuedBy}</span>
                </td>
                <td className={table.tdStrong}>{i.toolName}</td>
                <td className={table.num}>{i.qty}</td>
                <td className={table.td}>
                  <span className="font-semibold text-ink">{i.employeeName}</span> <span className="text-xs text-ink-faint">{i.empCode}</span>
                </td>
                <td className={`${table.td} max-w-72 whitespace-normal`}>
                  {i.purpose}
                  {i.note && <span className="block text-xs text-ink-faint">{i.note}</span>}
                </td>
                <td className={table.td}>
                  {i.returned ? (
                    <>
                      {fmt(i.returned.date)} <Badge tone={CONDITION[i.returned.condition].tone}>{CONDITION[i.returned.condition].label}</Badge>
                      {i.returned.note && <span className="block max-w-56 truncate text-xs text-ink-faint">{i.returned.note}</span>}
                    </>
                  ) : (
                    <span className={days > 30 ? "font-semibold text-amber-600" : ""}>{days === 0 ? "Today" : `${days} day${days === 1 ? "" : "s"}`}{tab === "history" && <Badge tone="amber">Not returned</Badge>}</span>
                  )}
                </td>
                <td className={`${table.td} text-right`}>
                  {!i.returned && (
                    <span className="inline-flex gap-1">
                      <button type="button" onClick={() => onReturn(i)} className={btn.ghost}><Undo2 className="size-3.5" /> Return</button>
                      <button type="button" disabled={pending} onClick={() => void remove(i)} className={`${btn.ghost} hover:text-red-600`} aria-label={`Delete issue of ${i.toolName} to ${i.employeeName}`}><Trash2 className="size-3.5" /></button>
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Shared bits of the three small forms: saving, the error line and the buttons. */
function useSave(onDone: () => void) {
  const router = useRouter();
  const [pending, run] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const save = (url: string, method: string, body: unknown, ok: string) =>
    run(async () => {
      setError(null);
      try {
        await api(url, { method, body });
        toast(ok);
        onDone();
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  return { pending, error, save };
}
const Buttons = ({ pending, label, onCancel }: { pending: boolean; label: string; onCancel: () => void }) => (
  <div className="flex justify-end gap-2 pt-1">
    <button type="button" onClick={onCancel} className={btn.secondary}>Cancel</button>
    <button type="submit" disabled={pending} className={btn.primary}>{pending ? "Saving…" : label}</button>
  </div>
);

function IssueForm({ tools, people, today, onDone }: { tools: ToolView[]; people: Person[]; today: string; onDone: () => void }) {
  const { pending, error, save } = useSave(onDone);
  const [toolId, setToolId] = useState("");
  const [who, setWho] = useState("");
  const byLabel = useMemo(() => new Map(people.map((p) => [label(p).toLowerCase(), p])), [people]);
  const person = byLabel.get(who.trim().toLowerCase());
  const tool = tools.find((t) => t.id === toolId);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        save("/api/v1/tools/issues", "POST", { toolId, employeeId: person?.id ?? "", qty: f.get("qty"), date: f.get("date"), purpose: f.get("purpose"), note: f.get("note") }, "Tool issued");
      }}
    >
      <label className="block">
        <span className={field.label}>Tool <span className="text-red-600">*</span></span>
        <select value={toolId} onChange={(e) => setToolId(e.target.value)} className={field.input} data-autofocus required>
          <option value="">Choose…</option>
          {tools.map((t) => (
            <option key={t.id} value={t.id} disabled={t.available <= 0}>
              {t.name}{t.code ? ` · ${t.code}` : ""} — {t.available > 0 ? `${t.available} available` : "none available"}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className={field.label}>Employee <span className="text-red-600">*</span></span>
        <input list="tool-people" value={who} onChange={(e) => setWho(e.target.value)} placeholder="Search employee…" className={`${field.input} ${who.trim() && !person ? "border-red-500!" : ""}`} required />
        <datalist id="tool-people">{people.map((p) => <option key={p.id} value={label(p)} />)}</datalist>
        {who.trim() && !person && <span className="mt-1 block text-xs font-semibold text-red-600">Pick the employee from the list</span>}
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={field.label}>Quantity <span className="text-red-600">*</span></span>
          <input name="qty" type="number" min={1} max={tool?.available ?? undefined} defaultValue={1} className={field.input} required />
          {tool && <span className={field.hint}>{tool.available} available</span>}
        </label>
        <label className="block">
          <span className={field.label}>Date <span className="text-red-600">*</span></span>
          <input name="date" type="date" max={today} defaultValue={today} className={field.input} required />
        </label>
      </div>
      <label className="block">
        <span className={field.label}>For what work <span className="text-red-600">*</span></span>
        <input name="purpose" maxLength={200} placeholder="e.g. Welding 16 JT frames" className={field.input} required />
      </label>
      <label className="block">
        <span className={field.label}>Note <span className="font-normal text-ink-faint">(optional)</span></span>
        <input name="note" maxLength={300} className={field.input} />
      </label>
      <FormError message={error} />
      <Buttons pending={pending} label="Issue tool" onCancel={onDone} />
    </form>
  );
}

function ToolForm({ tool, onDone }: { tool: ToolView | null; onDone: () => void }) {
  const { pending, error, save } = useSave(onDone);
  const remove = async () => {
    if (!tool) return;
    if (!(await confirmDialog({ title: `Remove ${tool.name}?`, message: "It leaves the tool list; its history stays. Tools out with employees must be returned first.", tone: "danger", confirmLabel: "Remove" }))) return;
    save(`/api/v1/tools/${tool.id}`, "PATCH", { active: false }, `${tool.name} removed`);
  };
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const body = { name: f.get("name"), code: f.get("code"), totalQty: f.get("totalQty"), note: f.get("note") };
        if (tool) save(`/api/v1/tools/${tool.id}`, "PATCH", body, "Tool saved");
        else save("/api/v1/tools", "POST", body, "Tool added");
      }}
    >
      <label className="block">
        <span className={field.label}>Tool name <span className="text-red-600">*</span></span>
        <input name="name" defaultValue={tool?.name} maxLength={80} placeholder="e.g. Grinder 4 inch" className={field.input} data-autofocus required />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={field.label}>Code <span className="font-normal text-ink-faint">(optional)</span></span>
          <input name="code" defaultValue={tool?.code} maxLength={30} placeholder="e.g. GR-01" className={field.input} />
        </label>
        <label className="block">
          <span className={field.label}>Pieces <span className="text-red-600">*</span></span>
          <input name="totalQty" type="number" min={Math.max(1, tool?.out ?? 1)} defaultValue={tool?.totalQty ?? 1} className={field.input} required />
          {tool && tool.out > 0 && <span className={field.hint}>{tool.out} out with employees</span>}
        </label>
      </div>
      <label className="block">
        <span className={field.label}>Note <span className="font-normal text-ink-faint">(optional)</span></span>
        <input name="note" defaultValue={tool?.note ?? ""} maxLength={300} placeholder="e.g. Bosch, bought Dec 2026" className={field.input} />
      </label>
      <FormError message={error} />
      <div className="flex items-center justify-between gap-2">
        {tool ? <button type="button" onClick={() => void remove()} className={btn.ghost}><Trash2 className="size-3.5" /> Remove tool</button> : <span />}
        <Buttons pending={pending} label={tool ? "Save" : "Add tool"} onCancel={onDone} />
      </div>
    </form>
  );
}

function ReturnForm({ issue, today, onDone }: { issue: IssueView; today: string; onDone: () => void }) {
  const { pending, error, save } = useSave(onDone);
  const [condition, setCondition] = useState<"ok" | "damaged" | "lost">("ok");
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        save(`/api/v1/tools/issues/${issue.id}`, "POST", { date: f.get("date"), condition, note: f.get("note") }, "Tool returned");
      }}
    >
      <p className="text-sm text-ink-soft">Issued on {fmt(issue.date)} for: <b className="text-ink">{issue.purpose}</b></p>
      <label className="block">
        <span className={field.label}>Return date <span className="text-red-600">*</span></span>
        <input name="date" type="date" min={issue.date} max={today} defaultValue={today} className={field.input} required />
      </label>
      <div>
        <span className={field.label}>Condition <span className="text-red-600">*</span></span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Condition">
          {(Object.keys(CONDITION) as (keyof typeof CONDITION)[]).map((c) => (
            <button key={c} type="button" role="radio" aria-checked={condition === c} onClick={() => setCondition(c)} className={`rounded-xl border px-4 py-2 text-sm font-semibold transition ${condition === c ? (c === "ok" ? "border-brand bg-brand text-on-brand" : c === "damaged" ? "border-amber-500 bg-amber-500 text-white" : "border-red-600 bg-red-600 text-white") : "border-line text-ink-soft hover:border-brand/40"}`}>
              {CONDITION[c].label}
            </button>
          ))}
        </div>
        {condition === "lost" && <span className="mt-1 block text-xs font-semibold text-red-600">{issue.qty} piece{issue.qty === 1 ? "" : "s"} will come off the tool&apos;s total.</span>}
      </div>
      <label className="block">
        <span className={field.label}>Note <span className="font-normal text-ink-faint">(optional)</span></span>
        <input name="note" maxLength={300} placeholder={condition === "ok" ? "" : "What happened?"} className={field.input} />
      </label>
      <FormError message={error} />
      <Buttons pending={pending} label="Return tool" onCancel={onDone} />
    </form>
  );
}

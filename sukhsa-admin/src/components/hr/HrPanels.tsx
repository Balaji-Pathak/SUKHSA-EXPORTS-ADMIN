"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, CalendarClock, FilePlus2, FileText, Receipt, Search, Undo2, UserMinus } from "lucide-react";
import { Badge, Card, EmptyState, btn, field, table } from "@/components/ui/ui";
import { confirmDialog, promptDialog, toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { EXIT_STATUS, EXIT_TYPES, LETTER_TYPES, longDate, type ExitStatus, type LetterType } from "@/lib/hr/letters";
import type { ExitView, LetterView } from "@/lib/services/hr";
import { ExitForm, LetterForm, LetterPdfButton, SettlementModal, daysLeftText, type HrPerson } from "./hr-ui";

const chip = (on: boolean) => `rounded-full border px-3 py-1 text-xs font-semibold transition ${on ? "border-brand bg-brand-soft text-brand" : "border-line text-ink-soft hover:border-brand/40"}`;
const STATUS_TONE: Record<ExitStatus, "amber" | "gray" | "green"> = { serving: "amber", left: "gray", withdrawn: "green" };

/** Actions on one exit: change the last day, withdraw / undo, full & final, and its letters. */
function useExitActions() {
  const router = useRouter();
  const [, start] = useTransition();
  const call = (url: string, body: unknown, done: string) =>
    start(async () => {
      try {
        await api(url, { method: url.endsWith("/withdraw") || url.endsWith("/undo") ? "POST" : "PATCH", body });
        toast(done);
        router.refresh();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    });
  return {
    changeDay: async (x: ExitView) => {
      const v = await promptDialog({ title: `Last working day of ${x.employeeName}`, label: "Date (YYYY-MM-DD)", defaultValue: x.lastDay, required: true });
      if (v && v !== x.lastDay) call(`/api/v1/hr/exits/${x.id}`, { lastDay: v.trim() }, "Last working day changed");
    },
    withdraw: async (x: ExitView) => {
      const note = await promptDialog({ title: `Withdraw ${x.exitNo}?`, message: `${x.employeeName} stays an active employee.`, label: "Note (optional)", confirmLabel: "Withdraw" });
      if (note !== null) call(`/api/v1/hr/exits/${x.id}/withdraw`, { note }, `${x.exitNo} withdrawn`);
    },
    undo: async (x: ExitView) => {
      if (!(await confirmDialog({ title: `Undo ${x.exitNo}?`, message: `Only for an exit entered by mistake. ${x.employeeName} is made active again. Letters already issued stay on the list.`, confirmLabel: "Undo exit", tone: "danger" }))) return;
      call(`/api/v1/hr/exits/${x.id}/undo`, {}, `${x.exitNo} undone`);
    },
  };
}

function ExitRowActions({ x, onSettle, onLetter }: { x: ExitView; onSettle: (x: ExitView) => void; onLetter: (x: ExitView, t: LetterType) => void }) {
  const a = useExitActions();
  return (
    <div className="flex min-w-[19rem] flex-wrap justify-end gap-1">
      {x.status !== "withdrawn" && (
        <button type="button" onClick={() => onSettle(x)} className={btn.ghost}>
          <Receipt className="size-3.5" /> Full &amp; final
        </button>
      )}
      {x.status !== "withdrawn" &&
        (x.type === "termination" ? (["termination", "relieving", "experience"] as LetterType[]) : (["relieving", "experience"] as LetterType[])).map((t) => (
          <button key={t} type="button" onClick={() => onLetter(x, t)} className={btn.ghost} title={LETTER_TYPES[t]}>
            <FileText className="size-3.5" /> {t === "termination" ? "Termination" : t === "relieving" ? "Relieving" : "Experience"}
          </button>
        ))}
      {x.status === "serving" && (
        <>
          <button type="button" onClick={() => a.changeDay(x)} className={btn.ghost}>
            <CalendarClock className="size-3.5" /> Last day
          </button>
          <button type="button" onClick={() => a.withdraw(x)} className={btn.ghost}>
            <Undo2 className="size-3.5" /> Withdraw
          </button>
        </>
      )}
      {x.status === "left" && (
        <button type="button" onClick={() => a.undo(x)} className={`${btn.ghost} hover:text-red-600`}>
          <Undo2 className="size-3.5" /> Undo
        </button>
      )}
    </div>
  );
}

export function ExitsPanel({ exits, people, today }: { exits: ExitView[]; people: HrPerson[]; today: string }) {
  const [show, setShow] = useState<"" | ExitStatus>("serving");
  const [creating, setCreating] = useState(false);
  const [settle, setSettle] = useState<ExitView | null>(null);
  const [letter, setLetter] = useState<{ x: ExitView; type: LetterType } | null>(null);
  const shown = show ? exits.filter((x) => x.status === show) : exits;
  const count = (s: ExitStatus) => exits.filter((x) => x.status === s).length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
          {(["serving", "left", "withdrawn"] as ExitStatus[]).map((s) => (
            <button key={s} type="button" onClick={() => setShow(s)} className={chip(show === s)}>
              {EXIT_STATUS[s]} ({count(s)})
            </button>
          ))}
          <button type="button" onClick={() => setShow("")} className={chip(show === "")}>
            All ({exits.length})
          </button>
        </div>
        <button type="button" onClick={() => setCreating(true)} className={btn.primary}>
          <UserMinus className="size-4" /> New exit
        </button>
      </div>
      <Card>
        {shown.length === 0 ? (
          <EmptyState icon={UserMinus} title={show === "serving" ? "No one is serving notice" : "Nothing here"}>
            Record a resignation or termination with New exit.
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Exit</th>
                  <th className={table.th}>Employee</th>
                  <th className={table.th}>Type</th>
                  <th className={table.th}>Given</th>
                  <th className={table.th}>Last working day</th>
                  <th className={table.th}>Status</th>
                  <th className={table.th} />
                </tr>
              </thead>
              <tbody>
                {shown.map((x) => (
                  <tr key={x.id} className={table.row}>
                    <td className={table.tdStrong}>{x.exitNo}</td>
                    <td className={table.td}>
                      <Link href={`/admin/employees/${x.employeeId}`} className="font-semibold text-ink hover:text-brand">
                        {x.employeeName}
                      </Link>
                      <span className="block text-xs text-ink-faint">
                        {x.empCode} · {x.department}
                      </span>
                    </td>
                    <td className={table.td}>
                      {EXIT_TYPES[x.type]}
                      {x.reason && <span className="block max-w-56 truncate text-xs text-ink-faint" title={x.reason}>{x.reason}</span>}
                    </td>
                    <td className={table.td}>
                      {longDate(x.noticeDate)}
                      <span className="block text-xs text-ink-faint">{x.noticeDays} days' notice</span>
                    </td>
                    <td className={table.td}>
                      {longDate(x.lastDay)}
                      {x.status === "serving" && <span className="block text-xs font-semibold text-accent">{daysLeftText(x.lastDay, today)}</span>}
                    </td>
                    <td className={table.td}>
                      <Badge tone={STATUS_TONE[x.status]}>{x.closed?.how === "undone" ? "Undone" : EXIT_STATUS[x.status]}</Badge>
                    </td>
                    <td className={table.td}>
                      <ExitRowActions x={x} onSettle={setSettle} onLetter={(x, type) => setLetter({ x, type })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {creating && <ExitForm open onClose={() => setCreating(false)} people={people} />}
      <SettlementModal exit={settle} onClose={() => setSettle(null)} />
      {letter && <LetterForm open onClose={() => setLetter(null)} people={people} exits={exits} employeeId={letter.x.employeeId} type={letter.type} exitId={letter.x.id} />}
    </div>
  );
}

function CancelLetter({ l }: { l: LetterView }) {
  const router = useRouter();
  const [, start] = useTransition();
  return (
    <button
      type="button"
      onClick={async () => {
        const reason = await promptDialog({ title: `Cancel ${l.letterNo}?`, message: "It stays on the list, marked Cancelled. Its PDF shows CANCELLED.", label: "Why", required: true, confirmLabel: "Cancel letter", cancelLabel: "Keep it", tone: "danger" });
        if (!reason) return;
        start(async () => {
          try {
            await api(`/api/v1/hr/letters/${l.id}/cancel`, { body: { reason } });
            toast(`${l.letterNo} cancelled`);
            router.refresh();
          } catch (e) {
            toast((e as Error).message, "error");
          }
        });
      }}
      className={`${btn.ghost} hover:text-red-600`}
    >
      <Ban className="size-3.5" /> Cancel
    </button>
  );
}

function LettersTable({ letters, showEmployee = true }: { letters: LetterView[]; showEmployee?: boolean }) {
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <thead>
          <tr>
            <th className={table.th}>Letter</th>
            <th className={table.th}>Date</th>
            {showEmployee && <th className={table.th}>Employee</th>}
            <th className={table.th}>Type</th>
            <th className={table.th}>Made by</th>
            <th className={table.th} />
          </tr>
        </thead>
        <tbody>
          {letters.map((l) => (
            <tr key={l.id} className={`${table.row} ${l.cancelled ? "opacity-60" : ""}`}>
              <td className={table.tdStrong}>
                {l.letterNo}
                {l.cancelled && (
                  <span className="ml-2" title={l.cancelled.reason}>
                    <Badge tone="red">Cancelled</Badge>
                  </span>
                )}
              </td>
              <td className={table.td}>{longDate(l.date)}</td>
              {showEmployee && (
                <td className={table.td}>
                  <Link href={`/admin/employees/${l.employeeId}`} className="font-semibold text-ink hover:text-brand">
                    {l.employeeName}
                  </Link>
                  <span className="block text-xs text-ink-faint">{l.empCode}</span>
                </td>
              )}
              <td className={table.td}>{l.typeLabel}</td>
              <td className={table.td}>{l.createdByName}</td>
              <td className={table.td}>
                <div className="flex justify-end gap-1">
                  <LetterPdfButton letter={l} />
                  {!l.cancelled && <CancelLetter l={l} />}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LettersPanel({ letters, exits, people }: { letters: LetterView[]; exits: ExitView[]; people: HrPerson[] }) {
  const [q, setQ] = useState("");
  const [type, setType] = useState<"" | LetterType>("");
  const [creating, setCreating] = useState(false);
  const shown = useMemo(() => {
    const w = q.trim().toLowerCase();
    return letters.filter((l) => (!type || l.type === type) && (!w || `${l.letterNo} ${l.employeeName} ${l.empCode}`.toLowerCase().includes(w)));
  }, [letters, q, type]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-56 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, code or letter no." className={`${field.input} py-2! pl-9!`} aria-label="Search letters" />
        </label>
        <select value={type} onChange={(e) => setType(e.target.value as LetterType | "")} className={`${field.input} w-auto! py-2!`} aria-label="Letter type">
          <option value="">All letters ({letters.length})</option>
          {(Object.keys(LETTER_TYPES) as LetterType[]).map((k) => (
            <option key={k} value={k}>
              {LETTER_TYPES[k]} ({letters.filter((l) => l.type === k).length})
            </option>
          ))}
        </select>
        <span className="flex-1" />
        <button type="button" onClick={() => setCreating(true)} className={btn.primary}>
          <FilePlus2 className="size-4" /> New letter
        </button>
      </div>
      <Card>
        {shown.length === 0 ? (
          <EmptyState icon={FileText} title={letters.length ? "Nothing matches" : "No letters yet"}>
            {letters.length ? "Try another search or type." : "Issue an offer letter, warning, salary certificate or exit letter with New letter."}
          </EmptyState>
        ) : (
          <LettersTable letters={shown} />
        )}
      </Card>
      {creating && <LetterForm open onClose={() => setCreating(false)} people={people} exits={exits} />}
    </div>
  );
}

/** Employee page: their letters and exit, with New letter and Resign / Terminate. */
export function EmployeeHr({ person, letters, exits, today }: { person: HrPerson; letters: LetterView[]; exits: ExitView[]; today: string }) {
  const [creating, setCreating] = useState<"" | "letter" | "exit">("");
  const [settle, setSettle] = useState<ExitView | null>(null);
  const [letter, setLetter] = useState<{ x: ExitView; type: LetterType } | null>(null);
  const open = exits.find((x) => x.status !== "withdrawn");
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Letters &amp; exit</h2>
          <p className="text-xs text-ink-soft">Offer, warning and salary letters, and resignation or termination. CEO and Admin only.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {person.active && (
            <button type="button" onClick={() => setCreating("letter")} className={btn.secondary}>
              <FilePlus2 className="size-4" /> New letter
            </button>
          )}
          {person.active && !open && (
            <button type="button" onClick={() => setCreating("exit")} className={btn.secondary}>
              <UserMinus className="size-4" /> Resign / Terminate
            </button>
          )}
        </div>
      </div>
      {open && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-amber-500/5 px-5 py-3 text-sm">
          <p className="text-ink">
            <span className="font-semibold">{open.exitNo}</span> · {EXIT_TYPES[open.type]} given {longDate(open.noticeDate)} · last working day <span className="font-semibold">{longDate(open.lastDay)}</span>{" "}
            <Badge tone={STATUS_TONE[open.status]}>{EXIT_STATUS[open.status]}</Badge>
            {open.status === "serving" && <span className="ml-2 text-xs font-semibold text-accent">{daysLeftText(open.lastDay, today)}</span>}
          </p>
          <ExitRowActions x={open} onSettle={setSettle} onLetter={(x, type) => setLetter({ x, type })} />
        </div>
      )}
      {letters.length ? <LettersTable letters={letters} showEmployee={false} /> : <p className="px-5 py-4 text-sm text-ink-faint">No letters yet.</p>}
      {creating === "letter" && <LetterForm open onClose={() => setCreating("")} people={[person]} exits={exits} employeeId={person.id} type="offer" />}
      {creating === "exit" && <ExitForm open onClose={() => setCreating("")} people={[person]} employeeId={person.id} />}
      <SettlementModal exit={settle} onClose={() => setSettle(null)} />
      {letter && <LetterForm open onClose={() => setLetter(null)} people={[person]} exits={exits} employeeId={person.id} type={letter.type} exitId={letter.x.id} />}
    </Card>
  );
}


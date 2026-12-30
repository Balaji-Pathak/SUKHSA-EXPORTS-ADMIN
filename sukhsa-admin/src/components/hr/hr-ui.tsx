"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, FileDown, Loader2 } from "lucide-react";
import { Modal, FormError } from "@/components/ui/Modal";
import { btn, field } from "@/components/ui/ui";
import { toast } from "@/components/ui/dialogs";
import { api } from "@/lib/client/api";
import { pdfCompany } from "@/lib/client/app-config";
import { pdfLogo } from "@/lib/client/pdf-logo";
import { shiftDate } from "@/lib/dates";
import { DEFAULT_NOTICE_DAYS, EXIT_LETTERS, EXIT_TYPES, LETTER_TYPES, MAX_NOTICE_DAYS, WARNING_LEVELS, daysBetween, longDate, rs, type ExitType, type LetterText, type LetterType, type WarningLevel } from "@/lib/hr/letters";
import type { ExitSettlement, ExitView, LetterView } from "@/lib/services/hr";

export type HrPerson = { id: string; name: string; empCode: string; department: string; active: boolean };
const small = `${field.input} py-2!`;
const Err = ({ msg }: { msg?: string | null }) => (msg ? <span className="mt-1 block text-xs text-red-600">{msg}</span> : null);
const req = <span className="text-red-500">*</span>;

/** Download a letter (or a summary) as a PDF. */
export async function downloadPdf(p: { no: string; date: string; text: LetterText; employeeSigns?: boolean; cancelled?: string | null }, fileName: string) {
  const [{ buildLetterPdf }, company, logo] = await Promise.all([import("@/lib/hr/letter-pdf"), pdfCompany(), pdfLogo()]);
  buildLetterPdf(p, company, logo).save(fileName);
}
export const letterFile = (l: Pick<LetterView, "letterNo" | "typeLabel" | "employeeName">) => `${l.letterNo} ${l.typeLabel} - ${l.employeeName}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
export const signs = (t: LetterType) => t === "offer" || t === "warning";

export function LetterPdfButton({ letter }: { letter: LetterView }) {
  const [busy, start] = useTransition();
  return (
    <button
      type="button"
      onClick={() =>
        start(async () => {
          try {
            await downloadPdf({ no: letter.letterNo, date: letter.date, text: letter.text, employeeSigns: signs(letter.type), cancelled: letter.cancelled?.reason ?? null }, letterFile(letter));
          } catch (e) {
            toast(`Could not make the PDF: ${(e as Error).message}`, "error");
          }
        })
      }
      className={btn.ghost}
      aria-label={`Download ${letter.letterNo}`}
    >
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <FileDown className="size-3.5" />} PDF
    </button>
  );
}

// ---------- New exit ----------

export function ExitForm({ open, onClose, people, employeeId }: { open: boolean; onClose: () => void; people: HrPerson[]; employeeId?: string }) {
  const router = useRouter();
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const [emp, setEmp] = useState(employeeId ?? "");
  const [type, setType] = useState<ExitType>("resignation");
  const [noticeDate, setNoticeDate] = useState(today);
  const [days, setDays] = useState(String(DEFAULT_NOTICE_DAYS));
  const [lastDay, setLastDay] = useState(shiftDate(today, DEFAULT_NOTICE_DAYS));
  const [lastTouched, setLastTouched] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // The last day follows the notice until it is changed by hand
  useEffect(() => {
    const n = Number(days);
    if (!lastTouched && Number.isInteger(n) && n >= 0 && n <= MAX_NOTICE_DAYS && noticeDate) setLastDay(shiftDate(noticeDate, n));
  }, [days, noticeDate, lastTouched]);
  const active = people.filter((p) => p.active);
  const save = () =>
    start(async () => {
      setError(null);
      try {
        const x = await api<ExitView>("/api/v1/hr/exits", { body: { employeeId: emp, type, noticeDate, noticeDays: Number(days), lastDay, reason: reason.trim() || null } });
        toast(`${x.exitNo} saved: ${x.employeeName}, last day ${longDate(x.lastDay)}`);
        onClose();
        router.refresh();
      } catch (e) {
        setError((e as Error).message);
      }
    });
  const past = lastDay && lastDay < today;
  return (
    <Modal open={open} onClose={onClose} title="New exit" subtitle="A resignation or termination. The employee is made inactive after the last working day.">
      <div className="flex flex-col gap-3 p-5">
        {!employeeId && (
          <label className="block">
            <span className={field.label}>Employee {req}</span>
            <select value={emp} onChange={(e) => setEmp(e.target.value)} className={small}>
              <option value="">Choose…</option>
              {active.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.empCode}) · {p.department}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex gap-2" role="radiogroup" aria-label="Type">
          {(Object.keys(EXIT_TYPES) as ExitType[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={type === k} onClick={() => setType(k)} className={`flex-1 rounded-xl border px-3 py-2 text-sm font-semibold ${type === k ? "border-brand bg-brand-soft text-brand" : "border-line text-ink-soft"}`}>
              {EXIT_TYPES[k]}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className={field.label}>{type === "resignation" ? "Resignation given" : "Notice given"} {req}</span>
            <input type="date" value={noticeDate} max={today} onChange={(e) => setNoticeDate(e.target.value)} className={small} />
          </label>
          <label className="block">
            <span className={field.label}>Notice (days)</span>
            <input type="number" min={0} max={MAX_NOTICE_DAYS} value={days} onChange={(e) => (setDays(e.target.value), setLastTouched(false))} className={small} />
          </label>
          <label className="block">
            <span className={field.label}>Last working day {req}</span>
            <input type="date" value={lastDay} min={noticeDate} onChange={(e) => (setLastDay(e.target.value), setLastTouched(true))} className={small} />
          </label>
        </div>
        {past && <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">The last working day has passed: the employee is marked Left and made inactive as soon as you save.</p>}
        <label className="block">
          <span className={field.label}>Reason {type === "termination" ? req : <span className="font-normal text-ink-faint">(optional)</span>}</span>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} placeholder={type === "termination" ? "e.g. Repeated absence without notice after a final warning" : "e.g. Moving to his home town"} className={field.input} />
        </label>
        <FormError message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={pending || !emp || !lastDay || !noticeDate} className={btn.primary}>
            {pending ? "Saving…" : "Save exit"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- New letter ----------

type Fields = { designation: string; workingHours: string; probationMonths: string; reason: string; incidentDate: string; level: WarningLevel; purpose: string; remarks: string };
const EMPTY: Fields = { designation: "", workingHours: "9:00 AM to 5:30 PM, Monday to Saturday", probationMonths: "3", reason: "", incidentDate: "", level: "first", purpose: "", remarks: "" };

export function LetterForm({ open, onClose, people, exits, employeeId, type: startType, exitId: startExit }: { open: boolean; onClose: () => void; people: HrPerson[]; exits: ExitView[]; employeeId?: string; type?: LetterType; exitId?: string }) {
  const router = useRouter();
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const [emp, setEmp] = useState(employeeId ?? "");
  const [type, setType] = useState<LetterType>(startType ?? "offer");
  const [date, setDate] = useState(today);
  const [f, setF] = useState<Fields>(EMPTY);
  const [preview, setPreview] = useState<LetterText | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fromExit = EXIT_LETTERS.includes(type);
  const empExits = useMemo(() => exits.filter((x) => x.employeeId === emp && x.status !== "withdrawn" && (type !== "termination" || x.type === "termination")), [exits, emp, type]);
  const exitId = fromExit ? (startExit && empExits.some((x) => x.id === startExit) ? startExit : empExits[0]?.id) : undefined;
  // Exit letters are for people with an exit (active or not); the others for active staff
  const choices = fromExit ? people.filter((p) => exits.some((x) => x.employeeId === p.id && x.status !== "withdrawn")) : people.filter((p) => p.active);
  const set = (patch: Partial<Fields>) => (setF((v) => ({ ...v, ...patch })), setPreview(null));
  const body = () => ({
    type,
    employeeId: emp,
    date,
    exitId,
    ...(type === "offer" ? { designation: f.designation, workingHours: f.workingHours, probationMonths: f.probationMonths === "" ? undefined : Number(f.probationMonths) } : {}),
    ...(type === "warning" ? { reason: f.reason, incidentDate: f.incidentDate, level: f.level } : {}),
    ...(type === "salary" ? { purpose: f.purpose } : {}),
    ...(type === "experience" ? { designation: f.designation, remarks: f.remarks } : {}),
  });
  const run = (what: "preview" | "issue") =>
    start(async () => {
      setError(null);
      try {
        if (what === "preview") setPreview(await api<LetterText>("/api/v1/hr/letters/preview", { body: body() }));
        else {
          const l = await api<LetterView>("/api/v1/hr/letters", { body: body() });
          toast(`${l.letterNo} issued`);
          await downloadPdf({ no: l.letterNo, date: l.date, text: l.text, employeeSigns: signs(l.type) }, letterFile(l)).catch(() => toast("Saved, but the PDF could not be made. Use the PDF button on the list.", "error"));
          onClose();
          router.refresh();
        }
      } catch (e) {
        setError((e as Error).message);
      }
    });
  const input = (k: keyof Fields, label: string, o: { placeholder?: string; required?: boolean; type?: string; max?: number } = {}) => (
    <label className="block">
      <span className={field.label}>
        {label} {o.required ? req : <span className="font-normal text-ink-faint">(optional)</span>}
      </span>
      <input type={o.type ?? "text"} value={f[k]} maxLength={o.max ?? 120} onChange={(e) => set({ [k]: e.target.value } as Partial<Fields>)} placeholder={o.placeholder} className={small} />
    </label>
  );
  return (
    <Modal open={open} onClose={onClose} title="New letter" subtitle="Standard wording with your logo and company details. Check the preview, then issue it." size="lg">
      <div className="flex flex-col gap-3 p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className={field.label}>Letter {req}</span>
            <select value={type} onChange={(e) => (setType(e.target.value as LetterType), setPreview(null))} className={small}>
              {(Object.keys(LETTER_TYPES) as LetterType[]).map((k) => (
                <option key={k} value={k}>
                  {LETTER_TYPES[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={field.label}>Letter date {req}</span>
            <input type="date" value={date} max={today} onChange={(e) => (setDate(e.target.value), setPreview(null))} className={small} />
          </label>
        </div>
        {!employeeId && (
          <label className="block">
            <span className={field.label}>Employee {req}</span>
            <select value={emp} onChange={(e) => (setEmp(e.target.value), setPreview(null))} className={small}>
              <option value="">{choices.length ? "Choose…" : fromExit ? "No one has an exit yet" : "No active employees"}</option>
              {choices.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.empCode}){p.active ? "" : " · left"}
                </option>
              ))}
            </select>
          </label>
        )}
        {fromExit && emp && !exitId && <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{type === "termination" ? "This employee has no termination exit." : "Record the exit first (Exits tab)."} This letter is made from the exit.</p>}
        {fromExit && exitId && (
          <p className="text-xs text-ink-soft">
            From {empExits.find((x) => x.id === exitId)!.exitNo}: {EXIT_TYPES[empExits.find((x) => x.id === exitId)!.type]}, last working day {longDate(empExits.find((x) => x.id === exitId)!.lastDay)}.
          </p>
        )}
        {type === "offer" && (
          <div className="grid gap-3 sm:grid-cols-2">
            {input("designation", "Designation", { required: true, placeholder: "e.g. Welder", max: 60 })}
            {input("probationMonths", "Probation (months)", { type: "number", placeholder: "0 = none" })}
            <div className="sm:col-span-2">{input("workingHours", "Working hours", { placeholder: "e.g. 9:00 AM to 5:30 PM, Monday to Saturday", max: 80 })}</div>
          </div>
        )}
        {type === "warning" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={field.label}>Level {req}</span>
              <select value={f.level} onChange={(e) => set({ level: e.target.value as WarningLevel })} className={small}>
                {(Object.keys(WARNING_LEVELS) as WarningLevel[]).map((k) => (
                  <option key={k} value={k}>
                    {WARNING_LEVELS[k]}
                  </option>
                ))}
              </select>
            </label>
            {input("incidentDate", "Date of the incident", { type: "date" })}
            <label className="block sm:col-span-2">
              <span className={field.label}>What it is for {req}</span>
              <textarea value={f.reason} maxLength={500} rows={2} onChange={(e) => set({ reason: e.target.value })} placeholder="e.g. coming late to work on 5 days this month without informing the supervisor" className={field.input} />
            </label>
          </div>
        )}
        {type === "salary" && input("purpose", "Purpose", { placeholder: "e.g. a bank loan" })}
        {type === "experience" && (
          <div className="grid gap-3">
            {input("designation", "Designation", { placeholder: "e.g. Welder", max: 60 })}
            <label className="block">
              <span className={field.label}>
                A line about their work <span className="font-normal text-ink-faint">(optional)</span>
              </span>
              <textarea value={f.remarks} maxLength={500} rows={2} onChange={(e) => set({ remarks: e.target.value })} placeholder="Left empty: “During this period, we found … sincere and hardworking.”" className={field.input} />
            </label>
          </div>
        )}
        {preview && (
          <div className="max-h-72 overflow-y-auto rounded-xl border border-line bg-surface-2/40 p-4 text-sm text-ink">
            {preview.to.length > 0 && <p className="mb-2 whitespace-pre-line text-xs text-ink-soft">To,{"\n"}{preview.to.join("\n")}</p>}
            <p className="mb-2 font-semibold">Subject: {preview.subject}</p>
            <p className="mb-2">{preview.greeting}</p>
            {preview.paragraphs.map((p, i) => (
              <p key={i} className="mb-2">
                {p}
              </p>
            ))}
            {preview.table && (
              <table className="mt-1 w-full text-xs">
                <tbody>
                  {preview.table.map(([a, b], i) => (
                    <tr key={i} className={i === preview.table!.length - 1 ? "font-semibold" : ""}>
                      <td className="border-b border-line py-1">{a}</td>
                      <td className="border-b border-line py-1 text-right">{b}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        <FormError message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className={btn.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => run("preview")} disabled={pending || !emp || (fromExit && !exitId)} className={btn.secondary}>
            <Eye className="size-4" /> Preview
          </button>
          <button type="button" onClick={() => run("issue")} disabled={pending || !emp || !preview} title={preview ? undefined : "Preview it first"} className={btn.primary}>
            {pending ? "Working…" : "Issue letter"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------- Full & final ----------

export function settlementText(s: ExitSettlement): LetterText {
  const x = s.exit;
  return {
    subject: `Full and final summary · ${x.exitNo}`,
    to: [`${x.employeeName} (${x.empCode})`, `Department: ${x.department || "-"}`],
    greeting: `${EXIT_TYPES[x.type]} given on ${longDate(x.noticeDate)}, last working day ${longDate(x.lastDay)}.`,
    paragraphs: [
      `Pay for ${s.monthLabel} (the last month) as worked out by payroll so far${s.runStatus === "draft" ? ", not yet submitted" : ""}: ${s.presentDays} present days, ${s.workingHours} hours worked.`,
      s.advanceDue > 0 ? `Advance still due: ${rs(s.advanceDue)}. Recover it from the final pay or settle it separately.` : "No advance is due.",
      ...(s.plOn ? [`PL / holiday days taken in ${s.year}: ${s.plDays}.`] : []),
      "This is a summary for the records. Nothing is paid by it.",
    ],
    table: [
      ["Payable this month", rs(s.payable)],
      ["PF", `- ${rs(s.pf)}`],
      ["ESI", `- ${rs(s.esi)}`],
      ["Tea", `- ${rs(s.tea)}`],
      ["Advance cut this month", `- ${rs(s.advanceCut)}`],
      ["Advance still due after this month", rs(s.advanceDue)],
      ["In hand for " + s.monthLabel, rs(s.inHand)],
    ],
  };
}

export function SettlementModal({ exit, onClose }: { exit: ExitView | null; onClose: () => void }) {
  const [s, setS] = useState<ExitSettlement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  useEffect(() => {
    if (!exit) return;
    setS(null);
    setError(null);
    api<ExitSettlement>(`/api/v1/hr/exits/${exit.id}/settlement`).then(setS, (e) => setError((e as Error).message));
  }, [exit]);
  const text = s ? settlementText(s) : null;
  return (
    <Modal open={!!exit} onClose={onClose} title={exit ? `Full & final · ${exit.employeeName}` : ""} subtitle="From payroll and the Advance box. A summary only: nothing is paid by it.">
      <div className="flex flex-col gap-3 p-5 text-sm">
        {!s && !error && (
          <p className="flex items-center gap-2 text-ink-soft">
            <Loader2 className="size-4 animate-spin" /> Working it out…
          </p>
        )}
        <FormError message={error} />
        {text && (
          <>
            <p className="text-ink-soft">{text.greeting}</p>
            {text.paragraphs.slice(0, -1).map((p, i) => (
              <p key={i} className="text-ink">
                {p}
              </p>
            ))}
            <table className="w-full text-sm">
              <tbody>
                {text.table!.map(([a, b], i) => (
                  <tr key={i} className={i === text.table!.length - 1 ? "font-semibold text-ink" : "text-ink-soft"}>
                    <td className="border-b border-line py-1.5">{a}</td>
                    <td className="border-b border-line py-1.5 text-right tabular-nums">{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className={btn.secondary}>
                Close
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => start(() => downloadPdf({ no: exit!.exitNo, date: new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10), text }, `${exit!.exitNo} Full and final - ${exit!.employeeName}.pdf`).catch((e) => toast((e as Error).message, "error")))}
                className={btn.primary}
              >
                <FileDown className="size-4" /> PDF
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** "12 days left" / "Last day today" / "Left 3 days ago" */
export function daysLeftText(lastDay: string, today: string) {
  const n = daysBetween(today, lastDay);
  return n > 0 ? `${n} day${n === 1 ? "" : "s"} left` : n === 0 ? "Last day today" : `${-n} day${n === -1 ? "" : "s"} ago`;
}

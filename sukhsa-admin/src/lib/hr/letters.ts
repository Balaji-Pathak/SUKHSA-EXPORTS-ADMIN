/**
 * HR letters and exits (Leaves & Letters page, CEO and Admin): types, labels and the standard English wording.
 * Client-safe: the forms show a live preview with the same text the server saves.
 */

// ---------- exits ----------

export const EXIT_TYPES = { resignation: "Resignation", termination: "Termination" } as const;
export type ExitType = keyof typeof EXIT_TYPES;
/** serving: working the notice period · left: gone (employee inactive) · withdrawn: resignation taken back */
export const EXIT_STATUS = { serving: "Serving notice", left: "Left", withdrawn: "Withdrawn" } as const;
export type ExitStatus = keyof typeof EXIT_STATUS;
export const DEFAULT_NOTICE_DAYS = 30;
export const MAX_NOTICE_DAYS = 180;
export const EXIT_REASON_MAX = 500;

// ---------- letters ----------

export const LETTER_TYPES = {
  offer: "Offer / appointment letter",
  warning: "Warning letter",
  salary: "Salary certificate",
  relieving: "Relieving letter",
  experience: "Experience letter",
  termination: "Termination letter",
} as const;
export type LetterType = keyof typeof LETTER_TYPES;
/** Letters made from an exit (they need one) */
export const EXIT_LETTERS: LetterType[] = ["relieving", "experience", "termination"];
export const WARNING_LEVELS = { first: "First warning", second: "Second warning", final: "Final warning" } as const;
export type WarningLevel = keyof typeof WARNING_LEVELS;

/** What a letter is made from: the employee's details (read on the server) and what was typed. */
export interface LetterData {
  company: string;
  name: string;
  empCode: string;
  department: string;
  fatherName?: string;
  /** "YYYY-MM-DD" or "" */
  joiningDate: string;
  /** Monthly basic pay (permanent staff) */
  basicPay?: number;
  hourlyRate?: number;
  /** Typed: offer / experience */
  designation?: string;
  workingHours?: string;
  probationMonths?: number;
  /** Typed: warning */
  reason?: string;
  incidentDate?: string;
  level?: WarningLevel;
  /** Typed: salary certificate */
  purpose?: string;
  /** Last 3 months' payroll: label + in-hand pay */
  salaryMonths?: { label: string; amount: number }[];
  /** Typed: experience (optional) */
  remarks?: string;
  /** From the exit */
  exitType?: ExitType;
  lastDay?: string;
  noticeDate?: string;
  exitReason?: string;
}

/** A letter as saved: its exact text, so downloading it again later gives the same letter. */
export interface LetterText {
  subject: string;
  /** "To" block lines */
  to: string[];
  greeting: string;
  paragraphs: string[];
  /** Small table (salary certificate): rows of [label, value] */
  table?: [string, string][];
}

const MON = "January February March April May June July August September October November December".split(" ");
/** "2026-12-30" -> "30 December 2026" */
export function longDate(d: string | undefined | null) {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return "-";
  const [y, m, day] = d.split("-").map(Number);
  return `${day} ${MON[m! - 1]} ${y}`;
}
/** Rs. 12,000.00 (the PDF fonts have no rupee sign) */
export const rs = (n: number) => `Rs. ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const toLines = (d: LetterData) => [`${d.name} (${d.empCode})`, ...(d.fatherName ? [`S/o / D/o ${d.fatherName}`] : []), `Department: ${d.department || "-"}`];

/** The standard English wording of each letter. */
export function letterText(type: LetterType, d: LetterData): LetterText {
  const to = toLines(d);
  const greeting = `Dear ${d.name},`;
  const since = d.joiningDate ? longDate(d.joiningDate) : "the date of joining";
  switch (type) {
    case "offer": {
      const pay = d.basicPay ? `a monthly basic pay of ${rs(d.basicPay)}` : d.hourlyRate ? `an hourly rate of ${rs(d.hourlyRate)}` : "pay as agreed";
      const prob = d.probationMonths ? `You will be on probation for ${d.probationMonths} month${d.probationMonths === 1 ? "" : "s"} from your date of joining. On completing it to our satisfaction, your appointment will be confirmed.` : "";
      return {
        subject: `Offer and appointment as ${d.designation || "-"}`,
        to,
        greeting,
        paragraphs: [
          `We are pleased to appoint you as ${d.designation || "-"} in the ${d.department || "-"} department of ${d.company}, with effect from ${since}.`,
          `You will be paid ${pay}. Statutory deductions such as PF and ESI will be made as applicable under the law.`,
          `Your working hours will be ${d.workingHours || "as per the company's shift timings"}. Attendance is recorded at the gate, and overtime, if any, is paid as per company rules.`,
          ...(prob ? [prob] : []),
          `Either side may end this appointment by giving ${DEFAULT_NOTICE_DAYS} days' notice in writing. You are expected to follow the company's rules, safety instructions and discipline at all times.`,
          `Please sign a copy of this letter as your acceptance. We welcome you to ${d.company} and wish you a long and successful association with us.`,
        ],
      };
    }
    case "warning": {
      const level = WARNING_LEVELS[d.level ?? "first"];
      return {
        subject: `${level}`,
        to,
        greeting,
        paragraphs: [
          `This letter is a ${level.toLowerCase()} regarding the following${d.incidentDate ? `, on ${longDate(d.incidentDate)}` : ""}: ${d.reason || "-"}.`,
          `This conduct is against the company's rules and is not acceptable. You are advised to correct it immediately and to ensure it does not happen again.`,
          d.level === "final"
            ? `Please note that this is a final warning. Any repetition will lead to strict disciplinary action, which may include termination of your employment without further notice.`
            : `Any repetition may lead to stricter disciplinary action as per company rules.`,
          `Please sign a copy of this letter to confirm that you have received it.`,
        ],
      };
    }
    case "salary": {
      const months = d.salaryMonths ?? [];
      return {
        subject: "Salary certificate",
        to: [],
        greeting: "To whom it may concern,",
        paragraphs: [
          `This is to certify that ${d.name} (Employee code ${d.empCode})${d.fatherName ? `, son / daughter of ${d.fatherName},` : ""} is working with ${d.company} in the ${d.department || "-"} department since ${since}.`,
          months.length ? `The net salary paid for the last ${months.length === 1 ? "month" : `${months.length} months`} is given below.` : "No salary has been paid in the last three months.",
          `This certificate is issued on the employee's request${d.purpose ? ` for ${d.purpose}` : ""}, without any liability on the part of the company.`,
        ],
        table: months.length ? [...months.map((m): [string, string] => [m.label, rs(m.amount)]), ["Average per month", rs(Math.round((months.reduce((s, m) => s + m.amount, 0) / months.length) * 100) / 100)]] : undefined,
      };
    }
    case "relieving":
      return {
        subject: "Relieving letter",
        to,
        greeting,
        paragraphs: [
          d.exitType === "termination"
            ? `This is to confirm that your employment with ${d.company} has ended, and you are relieved from your duties with effect from the close of working hours on ${longDate(d.lastDay)}.`
            : `With reference to your resignation dated ${longDate(d.noticeDate)}, we confirm that it has been accepted and you are relieved from your duties with effect from the close of working hours on ${longDate(d.lastDay)}.`,
          `You worked with us in the ${d.department || "-"} department from ${since} to ${longDate(d.lastDay)}.`,
          `Your full and final settlement will be made as per company rules. We thank you for your services and wish you success in the future.`,
        ],
      };
    case "experience":
      return {
        subject: "Experience certificate",
        to: [],
        greeting: "To whom it may concern,",
        paragraphs: [
          `This is to certify that ${d.name} (Employee code ${d.empCode}) worked with ${d.company}${d.designation ? ` as ${d.designation}` : ""} in the ${d.department || "-"} department from ${since} to ${longDate(d.lastDay)}.`,
          d.remarks?.trim() || `During this period, we found ${d.name} sincere and hardworking.`,
          `We wish ${d.name} success in all future endeavours.`,
        ],
      };
    case "termination":
      return {
        subject: "Termination of employment",
        to,
        greeting,
        paragraphs: [
          `This is to inform you that your employment with ${d.company} is terminated with effect from ${longDate(d.lastDay)}, for the following reason: ${d.exitReason || "-"}.`,
          `You are requested to return all company property in your possession, including tools, ID card and any documents, on or before your last working day.`,
          `Your dues up to ${longDate(d.lastDay)}, after adjusting any advance outstanding, will be settled as per company rules.`,
        ],
      };
  }
}

/** Number of days between two dates (to - from), "YYYY-MM-DD". */
export function daysBetween(from: string, to: string) {
  return Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / 86_400_000);
}

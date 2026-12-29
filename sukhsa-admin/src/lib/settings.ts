import { COMPANY } from "@/lib/company";

/** On / off switches of the Settings page (one set per company database). */
export interface AppSettings {
  /** Deduct PF (12 %) from permanent staff in payroll */
  pf: boolean;
  /** Deduct ESI (0.75 %) from permanent staff in payroll */
  esi: boolean;
  /** PL / holiday days: ticked in Fill attendance, paid one day of minimum wages */
  pl: boolean;
  /** Fill attendance has an Overtime (OT) hours field per day, apart from In / Out */
  overtime: boolean;
}
/** The switches that change a payroll month's money; frozen with the month when it is submitted. */
export type PayrollSwitches = Pick<AppSettings, "pf" | "esi" | "pl">;

export const SETTING_KEYS = ["pf", "esi", "pl", "overtime"] as const;

export const SETTING_INFO: Record<keyof AppSettings, { label: string; help: string }> = {
  pf: { label: "PF deduction", help: "Deduct PF 12% of the PF / ESI amount from permanent staff in payroll, payslips and sheets." },
  esi: { label: "ESI deduction", help: "Deduct ESI 0.75% of the PF / ESI amount from permanent staff in payroll, payslips and sheets." },
  pl: { label: "PL / holiday days", help: "Tick PL days in Fill attendance. Each is paid one day of minimum wages (permanent staff)." },
  overtime: { label: "Overtime (OT) hours field", help: "Fill attendance gets an OT hours field per day. OT hours are paid at the hourly rate and go into H, but never make a day Present or a PF / ESI day." },
};

/** Values used until someone changes them on the Settings page. */
export const DEFAULT_SETTINGS: AppSettings = {
  pf: COMPANY.settingsDefaults?.pf ?? true,
  esi: COMPANY.settingsDefaults?.esi ?? true,
  pl: COMPANY.settingsDefaults?.pl ?? false,
  overtime: COMPANY.settingsDefaults?.overtime ?? false,
};

// ---------- Lists, default times and company details (safe to change: saved entries keep what they saved) ----------

/** Lists people pick from. "Other" is always added to the reject reasons (it asks what was wrong). */
export interface AppLists {
  /** Sarvottam orders: Brand (anything else can still be typed under "Other") */
  stoneBrands: string[];
  stoneColors: string[];
  stonePacking: string[];
  /** Why stock was rejected (Record Stock, Receive goods) */
  rejectReasons: string[];
}
export const LIST_KEYS = ["stoneBrands", "stoneColors", "stonePacking", "rejectReasons"] as const;
export const LIST_INFO: Record<keyof AppLists, { label: string; help: string; stoneOnly?: boolean }> = {
  stoneBrands: { label: "Order brands", help: "Brand choices on stone orders. Any other brand can still be typed under “Other”.", stoneOnly: true },
  stoneColors: { label: "Order colors", help: "Color choices on stone orders, spares and replacements.", stoneOnly: true },
  stonePacking: { label: "Order packing", help: "Packing choices on stone orders, spares and replacements.", stoneOnly: true },
  rejectReasons: { label: "Reject reasons", help: "Why stock was rejected (Record Stock and Receive goods). “Other” is always there and asks what was wrong." },
};

/** Company details printed on payslips, purchase orders and RFQs. */
export interface CompanyDetails {
  /** Address lines, e.g. ["E-110, RIICO Industrial Area", "Bagru, Rajasthan 303007"] */
  address: string[];
  email: string;
  phone: string;
  cin: string;
  gst: string;
}

export interface AppConfig {
  lists: AppLists;
  /** Fill attendance: the In / Out times a new day starts with ("HH:MM") */
  defaultIn: string;
  defaultOut: string;
  company: CompanyDetails;
}

const STONE_BRANDS = ["Grind Max", "Sarvottam", "Rupak", "Sukhsa", "Rasika", "Suhani"];
const STONE_COLORS = ["Blue", "White", "Grey", "Dark Blue", "Half", "Satin Blue", "Olive Blue", "Oxford Blue", "Mint Green", "Phirozi", "Yellow"];
const STONE_PACKING = ["Loose", "Carton", "Top Cover"];
const REJECT_REASONS = ["Damaged", "Defective / poor quality", "Wrong size or specification", "Wrong item", "Rusted / expired"];

/** Values used until someone changes them on the Settings page. */
export const DEFAULT_CONFIG: AppConfig = {
  lists: { stoneBrands: STONE_BRANDS, stoneColors: STONE_COLORS, stonePacking: STONE_PACKING, rejectReasons: REJECT_REASONS },
  defaultIn: "09:00",
  defaultOut: "17:30",
  company: { address: COMPANY.slip?.address ?? [], email: COMPANY.slip?.email ?? "", phone: "", cin: COMPANY.slip?.cin ?? "", gst: "" },
};

/** The reject reasons to show: the list, then "Other". */
export const rejectChoices = (lists: Pick<AppLists, "rejectReasons">) => [...lists.rejectReasons.filter((r) => r.toLowerCase() !== "other"), "Other"];

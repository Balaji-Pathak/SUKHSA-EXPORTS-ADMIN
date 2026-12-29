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

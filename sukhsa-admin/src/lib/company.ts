/**
 * Which company this deployment serves. ONE codebase runs as one deployment per company (same code, same
 * features); each deployment has its own database, sign-in secret and Google Sheets connection.
 *
 * Chosen by NEXT_PUBLIC_COMPANY_ID (set per Vercel project; built into the app, so it is the same on the
 * server and in the browser). Not set = "sukhsa", so the existing Sukhsa deployment works unchanged.
 *
 * Only names and wording live here: everything else that differs per company (database, secrets, Google
 * account, users, employees, rates) is in that company's own environment variables and database.
 */

export type CompanyId = "sukhsa" | "sarvottam";

export interface Company {
  id: CompanyId;
  /** Full name shown in titles, headers, sheets and files: "Sukhsa Exports" */
  name: string;
  /** Short name for file names: "Sukhsa" */
  shortName: string;
  /** Shorter name for the top-bar badge; not set = the full name */
  badge?: string;
  /** Employee category names, as on the company's own sheets */
  category: { permanent: string; temporary: string };
  /** This deployment's address, without https:// */
  domain: string;
  /** Printed at the top of salary slips; anything missing shows as "-" */
  slip?: { address?: string[]; email?: string; cin?: string };
  /** Example company Google account shown on the Sheets page (optional) */
  googleAccountHint?: string;
  /** The older attendance app whose guard passwords were carried over (Sukhsa only) */
  legacyAttendanceApp?: string;
  /** Products have Size (text, e.g. "2615*50*2.5") and Weight, and the unit may be left blank (Sarvottam) */
  productSizeWeight?: boolean;
  /** Orders are stone products from the inventory (Type, Size, Variant, Brand, Color, Packing): no models or spares (Sarvottam) */
  stoneOrders?: boolean;
  /** Production cost: stones made (kg, from product weights) and the workers' hours x hourly rate (Sarvottam) */
  productionCost?: boolean;
  /** PL / holiday days of permanent staff are paid one day of minimum wages: round(basic pay ÷ days without Sundays) (Sarvottam) */
  plHalfDay?: boolean;
  /** ESI is not deducted from this month ("YYYY-MM") on; earlier months keep their ESI (Sarvottam) */
  esiOffFrom?: string;
  /** Work Management: daily work per department (Welding, Colour, Fitting, Spares), employee, quantity and hours (Sukhsa) */
  workManagement?: boolean;
}

export const COMPANIES: Record<CompanyId, Company> = {
  sukhsa: {
    id: "sukhsa",
    name: "Sukhsa Exports",
    shortName: "Sukhsa",
    category: { permanent: "Sukhsa Export Permanent", temporary: "Sukhsa Export Temporary" },
    domain: "admin.sukhsa.in",
    slip: { address: ["E-110,111, RIICO Industrial Area, Extn-2", "Bagru, Rajasthan 303007"] },
    googleAccountHint: "sukhsaworking@gmail.com",
    legacyAttendanceApp: "attendance.sukhsa.in",
    workManagement: true,
  },
  sarvottam: {
    id: "sarvottam",
    name: "Sarvottam Emery Stones",
    shortName: "Sarvottam",
    badge: "Sarvottam",
    category: { permanent: "Sarvottam Permanent", temporary: "Sarvottam Temporary" },
    domain: "ses-admin.sukhsa.in",
    slip: { address: ["Near Biyani Petrol Pump, Kuchaman Road", "Nawa City, Rajasthan"] },
    productSizeWeight: true,
    stoneOrders: true,
    productionCost: true,
    plHalfDay: true,
    esiOffFrom: "2026-12",
  },
};

/** The company named by NEXT_PUBLIC_COMPANY_ID (read now; scripts call this after loading .env.local). */
export function resolveCompany(raw = process.env.NEXT_PUBLIC_COMPANY_ID): Company {
  const id = (raw || "sukhsa").trim().toLowerCase();
  const c = COMPANIES[id as CompanyId];
  if (!c) throw new Error(`NEXT_PUBLIC_COMPANY_ID="${id}" is not a known company (${Object.keys(COMPANIES).join(", ")}).`);
  return c;
}

/** The company this deployment serves. */
export const COMPANY: Company = resolveCompany();

/** The other companies (for the CEO's "Switch company" links). */
export const OTHER_COMPANIES: Company[] = Object.values(COMPANIES).filter((c) => c.id !== COMPANY.id);

/** "Employees" -> "Employees · Sukhsa Exports" (browser tab titles). */
export const pageTitle = (page: string, suffix = "") => `${page} · ${COMPANY.name}${suffix}`;

/**
 * Safety lock: a deployment may only open its own company's databases ("sukhsa_central", "sukhsa_test", …),
 * so a copy-paste mistake in the hosting settings can never point one company's site at the other's data.
 */
export function assertCompanyDatabase(dbName: string, company: Company = COMPANY) {
  if (!dbName.startsWith(`${company.id}_`)) {
    throw new Error(
      `Refusing to open database "${dbName}": this is set up for ${company.name} (NEXT_PUBLIC_COMPANY_ID=${company.id}), ` +
        `so its database name must start with "${company.id}_". Check MONGODB_DB and NEXT_PUBLIC_COMPANY_ID.`,
    );
  }
}

import { api } from "@/lib/client/api";
import { DEFAULT_CONFIG, type AppConfig } from "@/lib/settings";
import { COMPANY, type Company } from "@/lib/company";

let cached: { at: number; p: Promise<AppConfig> } | null = null;
/** Lists, default In / Out and company details from the Settings page (read once a minute; the defaults if it fails). */
export function appConfig(): Promise<AppConfig> {
  if (!cached || Date.now() - cached.at > 60_000) cached = { at: Date.now(), p: api<AppConfig>("/api/v1/settings/config").catch(() => DEFAULT_CONFIG) };
  return cached.p;
}
/** Forget the copy (after the Settings page saves). */
export const forgetAppConfig = () => {
  cached = null;
};

/** The company for a salary slip, with the Settings page's address, email and CIN. */
export async function slipCompany(): Promise<Company> {
  const { company } = await appConfig();
  return { ...COMPANY, slip: { ...COMPANY.slip, address: company.address, email: company.email, cin: company.cin } };
}

/** Company name and address lines for letter / PO / RFQ PDFs, with phone and GST (same as companyInfo on the server). */
export async function pdfCompany(): Promise<{ name: string; address: string[] }> {
  const { company } = await appConfig();
  const extra = [company.phone && `Phone: ${company.phone}`, company.gst && `GST: ${company.gst}`, company.email && `Email: ${company.email}`].filter(Boolean) as string[];
  return { name: COMPANY.name, address: [...company.address, ...extra] };
}

import type { PdfLogo } from "@/lib/orders/order-pdf";
import { COMPANY } from "@/lib/company";
import sukhsaLogo from "@/assets/brand/sukhsa-logo.png";

/** The logo for PDFs (orders, salary slips): Sukhsa's logo on Sukhsa's site; other companies have none yet (their name is printed). */
export async function pdfLogo(): Promise<PdfLogo | null> {
  if (COMPANY.id !== "sukhsa") return null;
  try {
    const res = await fetch(sukhsaLogo.src);
    if (!res.ok) return null;
    return { data: new Uint8Array(await res.arrayBuffer()), width: sukhsaLogo.width, height: sukhsaLogo.height };
  } catch {
    return null; // no logo is better than no PDF
  }
}

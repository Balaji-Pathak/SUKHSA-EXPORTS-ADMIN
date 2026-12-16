import type { PdfLogo } from "@/lib/orders/order-pdf";
import { BRAND } from "@/lib/brand";

/** The company's logo for PDFs (orders, salary slips). */
export async function pdfLogo(): Promise<PdfLogo | null> {
  try {
    const res = await fetch(BRAND.logo.src);
    if (!res.ok) return null;
    return { data: new Uint8Array(await res.arrayBuffer()), width: BRAND.logo.width, height: BRAND.logo.height };
  } catch {
    return null; // no logo is better than no PDF
  }
}

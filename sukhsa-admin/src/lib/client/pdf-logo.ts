import type { PdfLogo } from "@/lib/orders/order-pdf";

/** The company's logo for PDFs (orders, salary slips, POs): the one set on the Settings page, else the built-in one. */
export async function pdfLogo(): Promise<PdfLogo | null> {
  try {
    const res = await fetch("/api/public/logo");
    if (!res.ok) return null;
    const data = new Uint8Array(await res.arrayBuffer());
    // Width and height from the PNG header
    if (data.length < 24 || data[0] !== 0x89 || data[1] !== 0x50) return null;
    const v = new DataView(data.buffer, data.byteOffset);
    return { data, width: v.getUint32(16), height: v.getUint32(20) };
  } catch {
    return null; // no logo is better than no PDF
  }
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { PURCHASE_ROLES } from "@/lib/access";
import { getPo, listVendors, poView, vendorView } from "@/lib/services/purchase";
import { PoDetail } from "@/components/purchase/PoDetail";
import { COMPANY, pageTitle } from "@/lib/company";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ poNo: string }> }): Promise<Metadata> {
  return { title: pageTitle((await params).poNo.toUpperCase()) };
}

/** One Purchase Order: share it with the vendor, preview or download the PDF, cancel it. */
export default async function PoPage({ params }: { params: Promise<{ poNo: string }> }) {
  const user = await requireRole(PURCHASE_ROLES);
  const p = await getPo((await params).poNo);
  if (!p) notFound();
  // A PO without a vendor gets the vendor list, to choose one
  const vendors = p.vendor ? [] : (await listVendors()).map(vendorView);
  return <PoDetail po={poView(p)} vendors={vendors} company={{ name: COMPANY.name, address: COMPANY.slip?.address ?? [] }} sender={user.name ?? null} />;
}

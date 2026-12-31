import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { PURCHASE_PAGES } from "@/lib/page-access";
import { PURCHASE_ROLES } from "@/lib/access";
import { ObjectId } from "mongodb";
import { getDb } from "@/lib/mongodb";
import { COLLECTIONS, type Product } from "@/lib/schema";
import { getPo, listVendors, poView, productOptions, vendorView } from "@/lib/services/purchase";
import { listCategories } from "@/lib/services/inventory";
import { PoDetail } from "@/components/purchase/PoDetail";
import { pageTitle } from "@/lib/company";
import { companyInfo } from "@/lib/services/settings";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ poNo: string }> }): Promise<Metadata> {
  return { title: pageTitle((await params).poNo.toUpperCase()) };
}

/** One Purchase Order: share it with the vendor, preview or download the PDF, cancel it. */
export default async function PoPage({ params }: { params: Promise<{ poNo: string }> }) {
  const user = await requireRole(PURCHASE_ROLES, PURCHASE_PAGES);
  const p = await getPo((await params).poNo);
  if (!p) notFound();
  // A PO without a vendor gets the vendor list, to choose one
  const vendors = p.vendor ? [] : (await listVendors()).map(vendorView);
  // Items whose product keeps stock: receiving them makes a stock IN (the rest are only recorded on the PO)
  const ids = p.items.map((i) => i.productId).filter((x): x is string => !!x && ObjectId.isValid(x));
  const tracked = new Set((await (await getDb()).collection<Product>(COLLECTIONS.products).find({ _id: { $in: ids.map((x) => new ObjectId(x)) }, tracksStock: true }, { projection: { _id: 1 } }).toArray()).map((x) => String(x._id)));
  const stockIds = p.items.filter((i) => i.productId && tracked.has(i.productId)).map((i) => i.id);
  // Lines typed by hand can be added to Inventory from the Receive form
  const typed = p.status === "issued" && p.items.some((i) => !i.productId);
  const lists = typed ? { categories: (await listCategories()).filter((c) => c.active).map((c) => ({ id: c._id, name: c.name, tracksStock: c.tracksStock })), products: await productOptions() } : undefined;
  const info = await companyInfo();
  return <PoDetail po={poView(p)} stockIds={stockIds} lists={lists} vendors={vendors} company={{ name: info.name, address: info.address }} sender={user.name ?? null} />;
}

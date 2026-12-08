import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, Download } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { PageHeader, btn } from "@/components/ui/ui";
import { ImportProducts } from "@/components/inventory/ImportProducts";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Import Products") };

export default async function ImportProductsPage() {
  await requireRole(INVENTORY_MANAGE_ROLES);
  return (
    <div className="animate-rise">
      <Link href="/inventory/products" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> All Products
      </Link>
      <PageHeader
        title="Import Products"
        subtitle="Add new products and update existing ones from Excel. You see everything before it is saved."
        actions={
          <a href="/api/v1/inventory/export" className={btn.secondary}>
            <Download className="size-4" /> Download current list
          </a>
        }
      />
      <ImportProducts />
    </div>
  );
}

import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, FileUp } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES } from "@/lib/access";
import { listCategories } from "@/lib/services/inventory";
import { Card, PageHeader, btn } from "@/components/ui/ui";
import { NewProductForm } from "@/components/inventory/ProductForm";
import { COMPANY, pageTitle } from "@/lib/company";
import { loadOrderOptions } from "@/lib/services/order-options";

export const metadata: Metadata = { title: pageTitle("Add Product") };

export default async function NewProductPage() {
  await requireRole(INVENTORY_MANAGE_ROLES);
  const [categories, options] = await Promise.all([listCategories(), COMPANY.stoneOrders ? Promise.resolve(undefined) : loadOrderOptions()]);
  return (
    <div className="animate-rise mx-auto max-w-2xl">
      <Link href="/inventory/products" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Products
      </Link>
      <PageHeader
        title="Add Product"
        subtitle={COMPANY.stoneOrders ? "One product at a time. For many at once, import an Excel file." : "Any kind of product: raw material, semi-finished, paint or a finished chakki (with its chakki details). For many at once, import an Excel file."}
        actions={
          <Link href="/inventory/import" className={btn.secondary}>
            <FileUp className="size-4" /> Import from Excel
          </Link>
        }
      />
      <Card className="p-5 sm:p-6">
        <NewProductForm options={options} categories={categories.map((c) => ({ _id: c._id, name: c.name, tracksStock: c.tracksStock, active: c.active }))} />
      </Card>
    </div>
  );
}

import Link from "next/link";
import type { Metadata } from "next";
import { Layers } from "lucide-react";
import { requireRole } from "@/lib/session";
import { INVENTORY_MANAGE_ROLES, INVENTORY_ROLES } from "@/lib/access";
import { listCategories } from "@/lib/services/inventory";
import { TYPE_LABEL, TYPE_TONE } from "@/lib/inventory/catalog";
import { Badge, Card, EmptyState, PageHeader, table } from "@/components/ui/ui";
import { CategoryActions, CategoryDialog } from "@/components/inventory/InventoryActions";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Product Categories") };

export default async function CategoriesPage() {
  const user = await requireRole(INVENTORY_ROLES);
  const canManage = INVENTORY_MANAGE_ROLES.includes(user.role);
  const categories = await listCategories();
  return (
    <div className="animate-rise">
      <PageHeader
        title="Categories"
        subtitle="Groups of products. Each has a default type, filled in when you add a product to it."
        actions={canManage ? <CategoryDialog /> : undefined}
      />
      <Card>
        {categories.length === 0 ? (
          <EmptyState icon={Layers} title="No categories yet">
            Add one here, or import the product sheet: its categories are added for you.
          </EmptyState>
        ) : (
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>Category</th>
                  <th className={table.th}>Default type</th>
                  <th className={table.thNum}>Products</th>
                  <th className={table.th}>Status</th>
                  {canManage && <th className={table.th} aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {categories.map((c) => (
                  <tr key={c._id} className={table.row}>
                    <td className={table.tdStrong}>
                      <Link href={`/inventory/products?category=${c._id}&status=all`} className="hover:text-brand">
                        {c.name}
                      </Link>
                      {c.description && <div className="max-w-md truncate text-xs font-normal text-ink-faint">{c.description}</div>}
                    </td>
                    <td className={table.td}>
                      <Badge tone={TYPE_TONE[c.defaultType]}>{TYPE_LABEL[c.defaultType]}</Badge>
                    </td>
                    <td className={table.num}>
                      {c.activeProducts}
                      {c.products !== c.activeProducts && <span className="text-ink-faint"> (+{c.products - c.activeProducts} off)</span>}
                    </td>
                    <td className={table.td}>{c.active ? <Badge tone="green">Active</Badge> : <Badge>Off</Badge>}</td>
                    {canManage && (
                      <td className={`${table.td} text-right`}>
                        <span className="inline-flex items-center gap-1">
                          <CategoryDialog category={c} />
                          <CategoryActions category={c} />
                        </span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

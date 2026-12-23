import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/session";
import { ADMIN_ROLES, ORDER_ROLES } from "@/lib/access";
import { pageTitle } from "@/lib/company";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { CHOICE_FIELDS, VARIANTS, isBuiltInOption } from "@/lib/orders/fields";
import { OPTION_FIELDS, listOrderOptions, loadOrderOptions } from "@/lib/services/order-options";
import { PageHeader } from "@/components/ui/ui";
import { ProductMaster, type MasterList } from "@/components/inventory/ProductMaster";

export const metadata: Metadata = { title: pageTitle("Product Master") };
export const dynamic = "force-dynamic";

/**
 * Product Master: every choice in the order form and product models (Size, Variant, Plate, Shaft, Pulley, Brand, …).
 * Add a new one here and it can be picked in new orders and models straight away. Built-in choices always stay.
 */
export default async function ProductMasterPage() {
  // Stone orders (Sarvottam) pick inventory products: no order-form choices to manage.
  if (STONE_ORDERS) redirect("/inventory/products");
  const user = await requireRole(ORDER_ROLES);
  await loadOrderOptions();
  const added = await listOrderOptions();
  const lists: MasterList[] = OPTION_FIELDS.map((f) => {
    const values = f.field === "variant" ? VARIANTS.map((v) => ({ value: v.code, label: v.label })) : CHOICE_FIELDS.find((c) => c.key === f.field)!.options.map((o) => ({ value: o, label: o }));
    return {
      field: f.field,
      label: f.label,
      hint: f.hint,
      values: values.map((v) => {
        const mine = added.find((a) => a.field === f.field && a.value === v.value);
        return { ...v, builtIn: isBuiltInOption(f.field, v.value), id: mine?.id ?? null, addedBy: mine?.createdBy ?? null };
      }),
    };
  });
  return (
    <div className="animate-rise">
      <PageHeader title="Product Master" subtitle="Every choice in the order form and product models. Add a new size, plate, shaft, pulley, brand… and it can be picked in new orders straight away." />
      <ProductMaster lists={lists} canRemove={ADMIN_ROLES.includes(user.role)} />
    </div>
  );
}

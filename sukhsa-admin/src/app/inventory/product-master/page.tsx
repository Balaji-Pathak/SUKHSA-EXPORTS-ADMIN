import type { Metadata } from "next";
import { requireRole } from "@/lib/session";
import { ADMIN_ROLES, ORDER_ROLES } from "@/lib/access";
import { pageTitle } from "@/lib/company";
import { STONE_ORDERS } from "@/lib/orders/stone";
import { CHOICE_FIELDS, SPARE_PARTS, VARIANTS, isBuiltInOption, sparePartTakesOptions } from "@/lib/orders/fields";
import { OPTION_FIELDS, SPARE_FIELDS, listOrderOptions, loadOrderOptions } from "@/lib/services/order-options";
import { PageHeader } from "@/components/ui/ui";
import { ProductMaster, type MasterList } from "@/components/inventory/ProductMaster";
import { PickLists } from "@/components/inventory/PickLists";
import { getConfig } from "@/lib/services/settings";

export const metadata: Metadata = { title: pageTitle("Product Master") };
export const dynamic = "force-dynamic";

/**
 * Product Master: every choice in the order form and product models (Size, Variant, Plate, Shaft, Pulley, Brand, …).
 * Add a new one here and it can be picked in new orders and models straight away. Built-in choices always stay.
 */
export default async function ProductMasterPage() {
  const user = await requireRole(ORDER_ROLES);
  const canEdit = ADMIN_ROLES.includes(user.role);
  const { lists: pick } = await getConfig();
  // Stone orders (Sarvottam) pick inventory products: Product Master has the order's Brand, Color and Packing lists.
  if (STONE_ORDERS)
    return (
      <div className="animate-rise space-y-6">
        <PageHeader title="Product Master" subtitle="The choices on stone orders (brand, color, packing) and the reject reasons for stock. Stones themselves are products in Products." />
        <PickLists initial={pick} keys={["stoneBrands", "stoneColors", "stonePacking"]} title="Order choices" canEdit={canEdit} />
        <PickLists initial={pick} keys={["rejectReasons"]} title="Stock" canEdit={canEdit} />
      </div>
    );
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
  // Spare parts (Spares and Replacements): the parts, then the options of Tapa and of each part added here
  const mark = (field: "sparePart" | "spareOption", part: string | null, value: string) => {
    const mine = added.find((a) => a.field === field && a.value === value && (field === "sparePart" || a.part === part));
    return { value, label: value, builtIn: isBuiltInOption(field, value, part), id: mine?.id ?? null, addedBy: mine?.createdBy ?? null };
  };
  const spareLists: MasterList[] = [
    { field: "sparePart", label: "Spare parts", hint: SPARE_FIELDS[0].hint, values: SPARE_PARTS.map((p) => mark("sparePart", null, p.label)) },
    ...SPARE_PARTS.filter((p) => sparePartTakesOptions(p.key)).map((p) => ({
      field: "spareOption",
      part: p.key,
      label: `${p.label} options`,
      hint: p.key === "tapa" ? "Also offered as Tapa on chakki products and models." : "Leave it empty if this part has no options.",
      values: p.options.map((o) => mark("spareOption", p.key, o)),
    })),
  ];
  return (
    <div className="animate-rise">
      <PageHeader title="Product Master" subtitle="Every choice in the order form and product models. Add a new size, plate, shaft, pulley, brand… and it can be picked in new orders straight away." />
      <ProductMaster lists={lists} canRemove={canEdit} />
      <div className="mt-8">
        <ProductMaster lists={spareLists} canRemove={canEdit} title="Spare parts (Spares and Replacements)" />
      </div>
      <div className="mt-6">
        <PickLists initial={pick} keys={["rejectReasons"]} title="Stock" canEdit={canEdit} />
      </div>
    </div>
  );
}

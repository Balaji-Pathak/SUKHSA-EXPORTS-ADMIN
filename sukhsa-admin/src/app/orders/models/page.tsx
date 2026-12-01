import type { Metadata } from "next";
import { Boxes } from "lucide-react";
import { auth } from "@/auth";
import { listModels } from "@/lib/services/product-models";
import { MODEL_SPEC_KEYS, fieldOf, variantLabel } from "@/lib/orders/fields";
import type { ProductModel } from "@/lib/schema";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/ui";
import { OrdersTabs } from "@/components/orders/OrderUi";
import { DeleteModelButton, ImportSheetModelsButton, ModelEditorButton } from "@/components/orders/ModelEditor";

export const metadata: Metadata = { title: "Product models · Sukhsa Exports" };
export const dynamic = "force-dynamic";

const SOURCE = { sheet: "Product sheet", order: "Saved from an order", manual: "Added here" } as const;

/** Saved product models (templates), grouped by size. Admin / CEO add, edit and delete them. */
export default async function ProductModelsPage() {
  const [models, session] = await Promise.all([listModels(), auth()]);
  const canManage = session?.user?.role === "admin" || session?.user?.role === "super_admin";
  const bySize = new Map<string, ProductModel[]>();
  for (const m of models) bySize.set(m.size, [...(bySize.get(m.size) ?? []), m]);

  return (
    <div className="animate-rise space-y-5">
      <PageHeader
        title="Orders"
        subtitle="Product models make ordering faster: pick a model, then only Quantity, Color, Brand and the date are left to fill in."
        actions={canManage ? <><ImportSheetModelsButton /><ModelEditorButton /></> : undefined}
      />
      <OrdersTabs active="models" />

      {models.length === 0 ? (
        <Card>
          <EmptyState icon={Boxes} title="No product models yet">
            {canManage ? "Add the models from the product sheet with one click, create one here, or use Save as Model in the order form." : "Admin or the CEO can add models. Staff can also use Save as Model in the order form."}
          </EmptyState>
        </Card>
      ) : (
        [...bySize.entries()].map(([size, list]) => (
          <section key={size} className="space-y-3">
            <h2 className="text-sm font-bold text-ink">{size} <span className="font-normal text-ink-faint">· {list.length} model{list.length === 1 ? "" : "s"}</span></h2>
            <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
              {list.map((m) => (
                <Card key={m.code} className="flex flex-col">
                  <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3">
                    <div className="min-w-0">
                      <div className="text-lg font-extrabold tracking-tight text-ink">{m.code}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-faint">
                        <span>Size {m.size}</span>·<span>Plate {m.plate}</span>
                        {m.variant && <Badge tone="blue">{variantLabel(m.variant)}</Badge>}
                        {m.glass && <><span>·</span><span>Glass {m.glass}</span></>}
                      </div>
                    </div>
                    {canManage && (
                      <div className="flex shrink-0 items-center gap-1">
                        <ModelEditorButton model={{ id: String(m._id), size: m.size, plate: m.plate, variant: m.variant, glass: m.glass ?? null, specs: m.specs, note: m.note }} />
                        <DeleteModelButton id={String(m._id)} code={m.code} />
                      </div>
                    )}
                  </div>
                  <dl className="grid flex-1 grid-cols-2 gap-x-5 gap-y-2.5 px-5 py-4">
                    {MODEL_SPEC_KEYS.map((k) => (
                      <div key={k} className="min-w-0">
                        <dt className="text-xs text-ink-faint">{fieldOf(k).label}</dt>
                        <dd className="text-sm font-semibold text-ink">
                          {m.specs[k].length === 0 ? <span className="font-normal text-ink-faint">Chosen in each order</span> : m.specs[k].length === 1 ? m.specs[k][0] : <span className="text-brand">{m.specs[k].join(" / ")}</span>}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <div className="border-t border-line px-5 py-2.5 text-xs text-ink-faint">
                    {SOURCE[m.source]}{m.note ? ` · ${m.note}` : ""}
                  </div>
                </Card>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

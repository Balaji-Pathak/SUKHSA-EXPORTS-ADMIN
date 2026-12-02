import type { Metadata } from "next";
import Link from "next/link";
import { Boxes, Search, X } from "lucide-react";
import { auth } from "@/auth";
import { listModels } from "@/lib/services/product-models";
import { MODEL_SPEC_KEYS, fieldOf, variantLabel } from "@/lib/orders/fields";
import type { ProductModel } from "@/lib/schema";
import { Badge, Card, EmptyState, PageHeader, field } from "@/components/ui/ui";
import { OrdersTabs } from "@/components/orders/OrderUi";
import { DeleteModelButton, ImportSheetModelsButton, ModelEditorButton } from "@/components/orders/ModelEditor";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Product models") };
export const dynamic = "force-dynamic";

const SOURCE = { sheet: "Product sheet", order: "Saved from an order", manual: "Added here" } as const;

/** Saved product models (templates), grouped by size. Admin / CEO add, edit and delete them. */
export default async function ProductModelsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? "").trim();
  const [all, session] = await Promise.all([listModels(), auth()]);
  // Search by model name: spaces and case don't matter ("16bt 8mm", "14JT6MM", "glass 60"); every word must match.
  const squash = (t: string) => t.toUpperCase().replace(/\s+/g, "");
  const words = q.split(/\s+/).filter(Boolean).map(squash);
  const models = words.length ? all.filter((m) => words.every((w) => squash(`${m.code} ${m.size} ${m.plate} ${m.glass ?? ""}`).includes(w))) : all;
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

      <div className="flex flex-wrap items-center gap-3">
        <form className="relative w-full max-w-sm" action="/orders/models">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <input name="q" defaultValue={q} placeholder="Search model, e.g. 16BT 8MM or 14JT 6MM H" className={`${field.input} pl-9`} autoComplete="off" />
        </form>
        <span className="text-xs text-ink-faint">{q ? `${models.length} of ${all.length} models` : `${all.length} models`}</span>
        {q && (
          <Link href="/orders/models" className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
            <X className="size-3.5" /> Clear search
          </Link>
        )}
      </div>

      {q && models.length === 0 ? (
        <Card>
          <EmptyState icon={Search} title={`No model matches "${q}"`}>Try fewer words, e.g. just the size (16BT) or size and plate (16BT 8MM).</EmptyState>
        </Card>
      ) : models.length === 0 ? (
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

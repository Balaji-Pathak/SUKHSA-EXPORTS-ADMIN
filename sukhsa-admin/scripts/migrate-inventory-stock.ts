/**
 * One-time update for the Products & Inventory change "category decides stock" (no more product type).
 *   Categories: defaultType -> tracksStock (Services / Non-Inventory = false, everything else = true).
 *   Products:   type -> tracksStock, copied from the product's category (so a category is never mixed).
 * Safe to run more than once: rows that already have tracksStock are left alone.
 * Stops without changing anything if a product with stock would land in a no-stock category.
 *   npm run central:inventory-stock            (shows what it would change)
 *   npm run central:inventory-stock -- --apply (saves it)
 */
import { openCentral } from "./lib/common";

const NO_STOCK_TYPES = ["service", "non_inventory"];

async function main() {
  const apply = process.argv.includes("--apply");
  const { client, db } = await openCentral();
  const cats = db.collection("product_categories");
  const products = db.collection("products");

  const todoCats = await cats.find({ tracksStock: { $exists: false } }).toArray();
  const stockOf = new Map<string, boolean>();
  for (const c of await cats.find({}).toArray()) {
    stockOf.set(String(c._id), typeof c.tracksStock === "boolean" ? c.tracksStock : !NO_STOCK_TYPES.includes(String(c.defaultType)));
  }

  const todoProducts = await products.find({ tracksStock: { $exists: false } }).toArray();
  const blocked = todoProducts.filter((p) => stockOf.get(String(p.categoryId)) === false && Number(p.stockQty) !== 0);
  console.log(`Database ${db.databaseName}`);
  console.log(`Categories to update: ${todoCats.length}`);
  for (const c of todoCats) console.log(`  ${c.name}: ${stockOf.get(String(c._id)) ? "Keeps stock" : "No stock"}`);
  const noStock = todoProducts.filter((p) => stockOf.get(String(p.categoryId)) === false);
  console.log(`Products to update: ${todoProducts.length} (${todoProducts.length - noStock.length} keep stock, ${noStock.length} no stock)`);
  const orphans = todoProducts.filter((p) => !stockOf.has(String(p.categoryId)));
  if (orphans.length) console.log(`  ${orphans.length} product(s) point to a missing category: set to keep stock.`);
  if (blocked.length) {
    console.log("Stopped: these have stock but their category keeps no stock. Bring their stock to 0 first:");
    for (const p of blocked) console.log(`  ${p.code} ${p.name}: ${p.stockQty} ${p.uom}`);
    await client.close();
    process.exit(1);
  }
  if (!apply) {
    console.log("Nothing saved. Run again with --apply to save.");
    await client.close();
    return;
  }

  for (const c of todoCats) await cats.updateOne({ _id: c._id }, { $set: { tracksStock: stockOf.get(String(c._id)) }, $unset: { defaultType: "" } });
  let n = 0;
  for (const p of todoProducts) {
    const keeps = stockOf.get(String(p.categoryId)) ?? true;
    await products.updateOne({ _id: p._id }, { $set: { tracksStock: keeps, ...(keeps ? {} : { reorderLevel: null }) }, $unset: { type: "" } });
    n++;
  }
  // The old list index used "type"; the app creates the new ones itself.
  await products.dropIndex("type_list").catch(() => undefined);
  console.log(`Saved: ${todoCats.length} categories, ${n} products.`);
  await client.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});

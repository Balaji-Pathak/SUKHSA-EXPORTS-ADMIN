import type { Filter } from "mongodb";
import type { Product } from "@/lib/schema";

/**
 * The stock level rules as database filters (the same rules as stockStatus() in catalog.ts), so every list,
 * count, badge and alert agrees. Only active products that keep stock are counted.
 */
const counted: Filter<Product> = { tracksStock: true, active: true };

export const CRITICAL: Filter<Product> = { ...counted, criticalStock: { $ne: null }, $expr: { $lt: ["$stockQty", "$criticalStock"] } };
export const BELOW_MIN: Filter<Product> = { ...counted, minStock: { $ne: null }, $expr: { $lt: ["$stockQty", "$minStock"] } };
export const ABOVE_MAX: Filter<Product> = { ...counted, maxStock: { $ne: null }, $expr: { $gt: ["$stockQty", "$maxStock"] } };

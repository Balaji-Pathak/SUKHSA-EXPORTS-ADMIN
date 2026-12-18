import type { Metadata } from "next";
import RecordStockPage from "../../inventory/record/page";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Record Stock") };
export const dynamic = "force-dynamic";

/** Store › Record Stock: the same page as Products & Inventory › Record Stock. */
export default RecordStockPage;

import { redirect } from "next/navigation";

/** /purchase opens the RFQ list. */
export default function PurchasePage() {
  redirect("/purchase/rfq");
}

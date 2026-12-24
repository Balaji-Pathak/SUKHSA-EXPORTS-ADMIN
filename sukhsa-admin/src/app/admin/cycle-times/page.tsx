import { redirect } from "next/navigation";

/** Old address: Cycle Times is now part of Production Setup. */
export default function Page() {
  redirect("/admin/production-setup");
}

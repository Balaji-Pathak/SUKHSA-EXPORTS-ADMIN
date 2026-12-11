import type { Metadata } from "next";
import { EmployeePage } from "@/components/admin/EmployeePage";
import { pageTitle } from "@/lib/company";

export const metadata: Metadata = { title: pageTitle("Employee", " Admin") };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ month?: string }> }) {
  const [{ id }, { month }] = await Promise.all([params, searchParams]);
  return <EmployeePage id={id} month={month} viewer="admin" />;
}

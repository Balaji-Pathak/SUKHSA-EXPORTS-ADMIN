import { PageSkeleton } from "@/components/ui/PageSkeleton";

/** Shown at once while this page loads (the sidebar and top bar stay). */
export default function Loading() {
  return <PageSkeleton variant="dashboard" />;
}

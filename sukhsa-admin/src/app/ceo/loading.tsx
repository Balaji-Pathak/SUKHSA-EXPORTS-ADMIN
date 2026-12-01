import { PageSkeleton } from "@/components/ui/PageSkeleton";

/** Shown at once on navigation (inside the sidebar layout) while the page's data loads. */
export default function Loading() {
  return <PageSkeleton />;
}

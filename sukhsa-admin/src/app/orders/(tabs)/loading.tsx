import { PageSkeleton } from "@/components/ui/PageSkeleton";

/** Shown at once while the list loads (the Orders header, cards and tabs stay). */
export default function Loading() {
  return <PageSkeleton variant="cards" header={false} />;
}

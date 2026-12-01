/**
 * Shown instantly while a page loads (via each section's loading.tsx). The sidebar and top bar stay;
 * only the page area shows this placeholder, so a click responds immediately.
 */
export function PageSkeleton() {
  const bar = "animate-pulse rounded-xl bg-surface-2";
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-6">
      <div className="space-y-2">
        <div className={`${bar} h-8 w-56`} />
        <div className={`${bar} h-4 w-80 max-w-full`} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${bar} h-24`} />
        ))}
      </div>
      <div className={`${bar} h-72`} />
    </div>
  );
}

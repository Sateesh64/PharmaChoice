/** Grey bars in the shape of the content that is loading. */
export function Skeleton({ lines = 2, label = 'Loading' }: { lines?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-3">
      {Array.from({ length: lines }, (_, index) => (
        <div key={index} className="h-12 rounded-xl bg-line motion-safe:animate-pulse" />
      ))}
    </div>
  );
}

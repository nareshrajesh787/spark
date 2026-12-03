import { cx } from "@/components/ui/cx";

const MINUTE_MS = 60_000;

/** A bar of one block per minute of `totalMs`, filling as time passes. */
export function TimeBlocks({
  elapsedMs,
  totalMs,
}: {
  elapsedMs: number;
  totalMs: number;
}) {
  const count = Math.ceil(totalMs / MINUTE_MS);
  return (
    <div
      // The timer says the same in words.
      aria-hidden="true"
      className={cx("flex w-full", count > 10 ? "gap-0.5" : "gap-1.5")}
    >
      {Array.from({ length: count }, (_, i) => {
        const start = i * MINUTE_MS;
        const length = Math.min(MINUTE_MS, totalMs - start);
        const filled = Math.min(1, Math.max(0, (elapsedMs - start) / length));
        return (
          <span
            key={i}
            // A short last minute gets a short block.
            style={{ flexGrow: length }}
            className="h-3.5 basis-0 overflow-hidden rounded-sm bg-line"
          >
            <span
              data-fill
              style={{ width: `${filled * 100}%` }}
              className="block h-full bg-ink"
            />
          </span>
        );
      })}
    </div>
  );
}

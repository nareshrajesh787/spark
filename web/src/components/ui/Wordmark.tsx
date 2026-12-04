import { Bloom } from "./Bloom";

export function Wordmark() {
  return (
    <p className="group/mark flex w-fit items-center gap-2 font-display text-2xl font-extrabold tracking-tighter">
      {/* Spins into place once each time the pointer arrives, or on a tap. */}
      <span className="flex motion-safe:group-hover/mark:animate-spin-in">
        <Bloom weight="mark" size={36} />
      </span>
      spark
    </p>
  );
}

import { Bloom } from "./Bloom";

export function Wordmark() {
  return (
    <p className="group/mark flex w-fit items-center gap-2 font-display text-2xl font-extrabold tracking-tighter">
      <span className="flex motion-safe:group-hover/mark:animate-spin motion-safe:group-hover/mark:[animation-duration:2.4s]">
        <Bloom weight="mark" size={36} />
      </span>
      spark
    </p>
  );
}

import { Bloom } from "./Bloom";

export function Wordmark() {
  return (
    <p className="flex items-center gap-2 font-display text-2xl font-extrabold tracking-tighter">
      <Bloom weight="mark" size={36} />
      spark
    </p>
  );
}

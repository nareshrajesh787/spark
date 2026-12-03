import { SparkMark } from "./icons";

export function Wordmark() {
  return (
    <p className="flex items-center gap-2.5 font-display text-2xl font-extrabold tracking-tighter">
      <SparkMark size={38} />
      spark
    </p>
  );
}

import type { ByteRange } from "./storage";

/**
 * What a `Range` header asks of a file of `size` bytes (RFC 9110 §14). Null
 * means "send the whole file": no header, or one we don't serve (malformed,
 * another unit, several ranges), which a server may ignore.
 */
export function parseRange(
  header: string | null,
  size: number,
): ByteRange | "unsatisfiable" | null {
  const match = header?.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return null;
  const [, from, to] = match as unknown as [string, string, string];
  const last = size - 1;

  if (from === "") {
    if (to === "") return null;
    // `-n` is the last n bytes.
    const length = Math.min(Number(to), size);
    return length === 0 ? "unsatisfiable" : { start: size - length, end: last };
  }
  const start = Number(from);
  const end = to === "" ? Infinity : Number(to);
  if (end < start) return null;
  if (start > last) return "unsatisfiable";
  return { start, end: Math.min(end, last) };
}

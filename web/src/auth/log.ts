// What auth is allowed to write to the console. Database errors carry the query
// and its parameters: session tokens, password hashes, emails, birth dates.

type Level = "debug" | "info" | "warn" | "error";

/** An error reduced to its name and, for database errors, the SQLSTATE code. */
function describeError(error: Error) {
  const cause = error.cause as { code?: unknown } | undefined;
  return { name: error.name, code: cause?.code };
}

function redact(value: unknown, depth = 0): unknown {
  if (value instanceof Error) return describeError(value);
  if (typeof value !== "object" || value === null) return value;
  if (depth > 3) return "[nested]";
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, redact(item, depth + 1)]),
  );
}

export function logSafely(level: Level, message: string, ...args: unknown[]) {
  // Some callers pass an error's message instead of the error.
  const text = message.includes("Failed query")
    ? "Database query failed"
    : message;
  console[level](`[auth] ${text}`, ...args.map((arg) => redact(arg)));
}

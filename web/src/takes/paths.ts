// Where a user's audio lives in the blob store. Safe to import from client code.
import { isTakeMimeType, TAKE_EXTENSIONS } from "./limits";

/** Lower case only, so a pathname and the row's id can't differ in spelling. */
const TAKE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Nothing that could change which folder a pathname names. */
const USER_ID = /^[A-Za-z0-9_-]+$/;

export const isTakeId = (value: string) => TAKE_ID.test(value);

/** The folder holding everything a user has stored. */
export function userPrefix(userId: string): string {
  if (!USER_ID.test(userId)) throw new Error("Unusable user id");
  return `users/${userId}/`;
}

export function takePathname(
  userId: string,
  takeId: string,
  mimeType: string,
): string {
  if (!isTakeId(takeId)) throw new Error("Take id must be a lower-case UUID");
  if (!isTakeMimeType(mimeType)) throw new Error("Unsupported audio type");
  return `${userPrefix(userId)}takes/${takeId}.${TAKE_EXTENSIONS[mimeType]}`;
}

/**
 * Whether a pathname is inside the user's folder as written. Rejects dot
 * segments, empty segments, backslashes and percent-encoding, any of which a
 * URL could resolve to somewhere else. Spark's own pathnames use none of them.
 */
export function isUnderUserPrefix(userId: string, pathname: string): boolean {
  const prefix = userPrefix(userId);
  if (!pathname.startsWith(prefix) || /[\\%]/.test(pathname)) return false;
  return pathname
    .slice(prefix.length)
    .split("/")
    .every((segment) => !["", ".", ".."].includes(segment));
}

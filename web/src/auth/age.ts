import { z } from "zod";

/** The model Spark uses to judge talks requires adults. */
export const MIN_AGE = 18;
export const UNDERAGE_MESSAGE = `Spark is for people ${MIN_AGE} and older.`;
export const INVALID_BIRTH_DATE_MESSAGE = "Enter a valid date of birth.";

const EARLIEST_BIRTH_DATE = "1900-01-01";

/**
 * Whether someone born on `birthDate` has had their `minAge`th birthday by
 * `today`. Both are read as UTC calendar dates. A 29 February birthday falls on
 * 1 March in other years.
 */
export function isOldEnough(
  birthDate: Date,
  today: Date,
  minAge = MIN_AGE,
): boolean {
  const months = today.getUTCMonth() - birthDate.getUTCMonth();
  const beforeBirthday =
    months < 0 || (months === 0 && today.getUTCDate() < birthDate.getUTCDate());
  const age =
    today.getUTCFullYear() -
    birthDate.getUTCFullYear() -
    (beforeBirthday ? 1 : 0);
  return age >= minAge;
}

/**
 * Untrusted input to a birth date: a real `YYYY-MM-DD` date from 1900 up to
 * `today`, otherwise null.
 */
export function parseBirthDate(value: unknown, today: Date): Date | null {
  const parsed = z.iso.date().safeParse(value);
  if (!parsed.success || parsed.data < EARLIEST_BIRTH_DATE) return null;
  const date = new Date(`${parsed.data}T00:00:00Z`);
  return date > today ? null : date;
}

/**
 * Where an account's stored birth date leaves it: not yet asked for, old
 * enough, or refused. Anything unreadable is refused.
 */
export function ageStanding(
  stored: string | null | undefined,
  today: Date,
): "unchecked" | "allowed" | "refused" {
  if (!stored) return "unchecked";
  const birthDate = parseBirthDate(stored, today);
  return birthDate && isOldEnough(birthDate, today) ? "allowed" : "refused";
}

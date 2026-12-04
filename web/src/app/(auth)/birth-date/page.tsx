import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { INVALID_BIRTH_DATE_MESSAGE, UNDERAGE_MESSAGE } from "@/auth/age";
import { readSession } from "@/auth/session";
import { Field } from "@/components/ui/Field";
import { AuthShell } from "../AuthShell";
import { saveBirthDate } from "./actions";
import { ContinueButton } from "./ContinueButton";

export const metadata: Metadata = { title: "Your date of birth · Spark" };

export default async function BirthDatePage({
  searchParams,
}: PageProps<"/birth-date">) {
  const requestHeaders = await headers();
  const session = await readSession(requestHeaders);
  if (!session) redirect("/sign-in");
  if (session.user.birthDate) redirect("/dashboard");
  const invalid = (await searchParams).error === "invalid";

  return (
    <AuthShell title="Your date of birth">
      <form action={saveBirthDate} className="flex flex-col gap-4">
        <Field
          label="Date of birth"
          hint={`${UNDERAGE_MESSAGE} We ask once.`}
          error={invalid && INVALID_BIRTH_DATE_MESSAGE}
        >
          <input
            // A new element when refused, so it takes focus.
            key={invalid ? "refused" : "first"}
            type="date"
            name="birthDate"
            autoComplete="bday"
            autoFocus={invalid}
            required
          />
        </Field>
        <ContinueButton />
      </form>
    </AuthShell>
  );
}

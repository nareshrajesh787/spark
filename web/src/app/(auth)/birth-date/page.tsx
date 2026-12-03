import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { INVALID_BIRTH_DATE_MESSAGE } from "@/auth/age";
import { readSession } from "@/auth/session";
import { Field } from "@/components/ui/Field";
import { AuthShell } from "../AuthShell";
import { fieldAlert } from "../field-alert";
import { saveBirthDate } from "./actions";
import { ContinueButton } from "./ContinueButton";

export const metadata: Metadata = { title: "Your date of birth · Spark" };

export default async function BirthDatePage({
  searchParams,
}: PageProps<"/birth-date">) {
  const requestHeaders = await headers();
  const session = await readSession(requestHeaders);
  if (!session) redirect("/sign-in");
  if (session.user.birthDate) redirect("/talks");
  const invalid = (await searchParams).error === "invalid";

  return (
    <AuthShell title="Your date of birth">
      <form action={saveBirthDate} className="flex flex-col gap-4">
        <Field
          label="Date of birth"
          hint="Spark is for people 13 and older. We ask once."
          error={fieldAlert(invalid ? INVALID_BIRTH_DATE_MESSAGE : null)}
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

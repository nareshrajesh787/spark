import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { INVALID_BIRTH_DATE_MESSAGE } from "@/auth/age";
import { getAuth } from "@/auth/auth";
import { saveBirthDate } from "./actions";

export default async function BirthDatePage({
  searchParams,
}: PageProps<"/birth-date">) {
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) redirect("/sign-in");
  if (session.user.birthDate) redirect("/talks");
  const { error } = await searchParams;

  return (
    <main>
      <h1>Your date of birth</h1>
      {error === "invalid" && <p role="alert">{INVALID_BIRTH_DATE_MESSAGE}</p>}
      <form action={saveBirthDate}>
        <label>
          Date of birth
          <input type="date" name="birthDate" autoComplete="bday" required />
        </label>
        <button type="submit">Continue</button>
      </form>
    </main>
  );
}

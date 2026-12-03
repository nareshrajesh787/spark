import Link from "next/link";
import { connection } from "next/server";
import { UNDERAGE_MESSAGE } from "@/auth/age";
import { googleCredentials } from "@/auth/auth";
import { GoogleButton } from "../GoogleButton";
import { SignUpForm } from "./SignUpForm";

export default async function SignUpPage({
  searchParams,
}: PageProps<"/sign-up">) {
  // Read the environment per request, not once at build time.
  await connection();
  const { error } = await searchParams;

  return (
    <main>
      <h1>Sign up</h1>
      {error === "underage" && <p role="alert">{UNDERAGE_MESSAGE}</p>}
      <SignUpForm />
      {googleCredentials(process.env) && <GoogleButton />}
      <p>
        Already have an account? <Link href="/sign-in">Sign in</Link>
      </p>
    </main>
  );
}

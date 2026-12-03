import Link from "next/link";
import { connection } from "next/server";
import { googleCredentials } from "@/auth/auth";
import { GoogleButton } from "../GoogleButton";
import { SignInForm } from "./SignInForm";

export default async function SignInPage({
  searchParams,
}: PageProps<"/sign-in">) {
  // Read the environment per request, not once at build time.
  await connection();
  // Set by Better Auth when it sends a failed Google sign-in back here.
  const { error, deleted } = await searchParams;

  return (
    <main>
      <h1>Sign in</h1>
      {deleted === "account" && (
        <p role="status">Your account and recordings have been deleted.</p>
      )}
      {error && (
        <p role="alert">
          Google sign-in didn&apos;t work. Try again, or use your email and
          password.
        </p>
      )}
      <SignInForm />
      {googleCredentials(process.env) && <GoogleButton />}
      <p>
        New to Spark? <Link href="/sign-up">Sign up</Link>
      </p>
    </main>
  );
}

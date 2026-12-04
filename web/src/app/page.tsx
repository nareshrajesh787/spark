import { redirect } from "next/navigation";

/** Signed-out visitors go on from `/dashboard` to sign-in. */
export default function Home() {
  redirect("/dashboard");
}

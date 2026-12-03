import { redirect } from "next/navigation";

/** Signed-out visitors go on from `/talks` to sign-in. */
export default function Home() {
  redirect("/talks");
}

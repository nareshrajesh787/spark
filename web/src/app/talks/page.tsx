import { requireUser } from "@/auth/session";

// Placeholder so sign-in has somewhere to land; the talks list replaces it.
export default async function TalksPage() {
  const user = await requireUser();
  return (
    <main>
      <h1>Your talks</h1>
      <p>Signed in as {user.name}.</p>
    </main>
  );
}

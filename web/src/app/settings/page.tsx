import { requireUser } from "@/auth/session";

// Placeholder: account settings and deletion come later.
export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <main>
      <h1>Settings</h1>
      <p>{user.email}</p>
    </main>
  );
}

import { AppShell } from "@/components/shell/AppShell";

export default function SettingsLayout({ children }: LayoutProps<"/settings">) {
  return <AppShell>{children}</AppShell>;
}

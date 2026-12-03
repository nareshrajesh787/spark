import { AppShell } from "@/components/shell/AppShell";

export default function TalksLayout({ children }: LayoutProps<"/talks">) {
  return <AppShell>{children}</AppShell>;
}

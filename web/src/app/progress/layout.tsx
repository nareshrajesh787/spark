import { AppShell } from "@/components/shell/AppShell";

export default function ProgressLayout({ children }: LayoutProps<"/progress">) {
  return <AppShell>{children}</AppShell>;
}

import { cx } from "@/components/ui/cx";

export function PrivacyNote({ className }: { className?: string }) {
  return (
    <p className={cx("text-xs", className)}>
      Your recordings are private to you and never used to train AI. You can
      delete them anytime.
    </p>
  );
}

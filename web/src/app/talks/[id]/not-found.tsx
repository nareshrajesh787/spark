import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import { Bloom } from "@/components/ui/Bloom";

export default function TalkNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 p-gutter text-center">
      <Bloom weight="mark" size={48} />
      <h1 className="text-2xl">Talk not found</h1>
      <p className="text-muted">
        It may have been deleted, or the link may be wrong.
      </p>
      <Link href="/talks" className={buttonClasses()}>
        Back to your talks
      </Link>
    </main>
  );
}

"use client";

import { useState } from "react";
import { rateFix } from "@/analysis/ratings-actions";
import { Button } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";
import type { AnalysisData } from "./types";

type Rating = AnalysisData["fixRatings"][number];

const CHOICES: [Rating, string][] = [
  ["helpful", "Helpful"],
  ["not-right", "Not right"],
];

/** Asks whether one fix was right. The answer can be changed. */
export function FixRating({
  takeId,
  index,
  title,
  saved,
}: {
  takeId: string;
  index: number;
  title: string;
  saved?: Rating;
}) {
  /** Chosen here; what was saved before shows until then. */
  const [chosen, setChosen] = useState<Rating | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const shown = chosen ?? saved;

  async function rate(rating: Rating) {
    if (pending || rating === shown) return;
    const before = chosen;
    setChosen(rating);
    setPending(true);
    setError("");
    let problem: string | undefined;
    try {
      problem = (await rateFix(takeId, index, rating)).error;
    } catch {
      problem = "We couldn’t save that. Try again.";
    }
    if (problem) {
      setChosen(before);
      setError(problem);
    }
    setPending(false);
  }

  return (
    <div
      role="group"
      aria-label={`Was this right? ${title}`}
      className="flex flex-wrap items-center gap-2"
    >
      <span aria-hidden="true" className="w-full text-sm font-semibold">
        Was this right?
      </span>
      {CHOICES.map(([rating, label]) => (
        <Button
          key={rating}
          size="sm"
          variant={shown === rating ? "secondary" : "ghost"}
          aria-pressed={shown === rating}
          onClick={() => rate(rating)}
        >
          {shown === rating && <CheckIcon />}
          {label}
        </Button>
      ))}
      {error && (
        <p role="alert" className="w-full text-sm font-semibold">
          {error}
        </p>
      )}
    </div>
  );
}

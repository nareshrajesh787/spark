"use client";

// The product's own report, on the made-up take: no player, rating or coach
// chat, so nothing here reaches the server.
import { CoachNote } from "@/app/talks/[id]/analysis/CoachNote";
import { Delivery } from "@/app/talks/[id]/analysis/Delivery";
import { Levels } from "@/app/talks/[id]/analysis/Levels";
import { StillMoments } from "@/app/talks/[id]/analysis/moments";
import { ScriptCoverage } from "@/app/talks/[id]/analysis/ScriptCoverage";
import { Transcript } from "@/app/talks/[id]/analysis/Transcript";
import { sample } from "./report";

export function SampleReport() {
  const { talk, coaching, judgment, measures, alignment, transcript } = sample;
  return (
    <StillMoments>
      {/* Wide: delivery beside the rest, as on a talk's own screen. */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start lg:gap-5">
        <div className="@container min-w-0 lg:col-start-1">
          <CoachNote coaching={coaching!} />
        </div>
        <div className="min-w-0 lg:col-start-1">
          <Levels judgment={judgment!} />
        </div>
        <div className="min-w-0 lg:col-start-2 lg:row-span-4 lg:row-start-1">
          <Delivery
            measures={measures!}
            type={talk.type}
            limitMinSec={talk.timeLimitMinSec}
            limitMaxSec={talk.timeLimitMaxSec}
          />
        </div>
        <div className="min-w-0 lg:col-start-1">
          <ScriptCoverage alignment={alignment!} />
        </div>
        <div className="min-w-0 lg:col-start-1">
          <Transcript
            words={transcript!.words}
            type={talk.type}
            measures={measures}
            coaching={coaching}
          />
        </div>
      </div>
    </StillMoments>
  );
}

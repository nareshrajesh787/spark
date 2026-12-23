"use client";

// How it was said, as measured: pace, time, fillers and pauses.
import { useState, type ReactNode } from "react";
import { PRESETS } from "@/analysis/rubrics";
import type { Measures, Span } from "@/analysis/types";
import { cx } from "@/components/ui/cx";
import type { TalkType } from "@/talks/schema";
import { clockMs, countFillers, timeVerdict } from "./format";
import { MomentChip, useMoments } from "./moments";

/** Marks what is outside the comfortable range, without relying on colour. */
const STRIPES =
  "bg-[repeating-linear-gradient(135deg,var(--ink)_0_3px,transparent_3px_6px)] ring-2 ring-ink ring-inset";

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

export function Delivery({
  measures,
  type,
  limitMinSec,
  limitMaxSec,
}: {
  measures: Measures;
  type: TalkType;
  limitMinSec: number | null;
  limitMaxSec: number | null;
}) {
  return (
    <section className="flex flex-col gap-5 rounded-lg bg-surf p-5">
      <h3 className="text-xl">Delivery</h3>
      <Pace measures={measures} type={type} />
      <TimeUsed
        durationMs={measures.durationMs}
        min={limitMinSec}
        max={limitMaxSec}
      />
      <Fillers measures={measures} type={type} />
      <Pauses pauses={measures.pauses} />
    </section>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5 border-t-2 border-line pt-4 first-of-type:border-t-0 first-of-type:pt-0">
      <h4 className="text-base">{title}</h4>
      {children}
    </div>
  );
}

function Figure({ value, unit }: { value: string; unit: string }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      <span className="font-display text-4xl font-extrabold tabular-nums">
        {value}
      </span>{" "}
      <span className="font-semibold">{unit}</span>
    </p>
  );
}

function Pace({ measures, type }: { measures: Measures; type: TalkType }) {
  const { playing, silenced, still, toggle } = useMoments();
  const [slowest, fastest] = PRESETS[type].norms.paceWpm;
  const { paceWindows } = measures;
  const top = Math.max(fastest * 1.2, ...paceWindows.map((w) => w.wpm));
  const percent = (wpm: number) => `${(wpm / top) * 100}%`;
  const against = (wpm: number) =>
    wpm > fastest ? "fast" : wpm < slowest ? "slow" : null;
  return (
    <Part title="Pace">
      <Figure
        value={String(Math.round(measures.speakingWpm))}
        unit="words a minute"
      />
      <p className="text-sm text-muted">
        Comfortable for this kind of talk: {slowest} to {fastest}, the shaded
        band. Striped bars fall outside it.
        {still ? "" : " Tap a bar to hear it."}
      </p>
      {paceWindows.length > 0 && (
        <ul
          aria-label="Pace through the take"
          className="flex overflow-x-auto py-1"
        >
          {paceWindows.map((window) => {
            const wpm = Math.round(window.wpm);
            const out = against(window.wpm);
            const on = playing === `${window.startMs}-${window.endMs}`;
            const bars = (
              <>
                <span className="font-bold">{wpm}</span>
                <span className="relative block h-28">
                  <span
                    className="absolute inset-x-0 bg-ink/12"
                    style={{
                      bottom: percent(slowest),
                      height: percent(fastest - slowest),
                    }}
                  />
                  <span
                    className={cx(
                      "level-bar absolute inset-x-1.5 bottom-0 rounded-t-sm",
                      out ? STRIPES : "bg-ink",
                    )}
                    style={{ height: percent(window.wpm) }}
                  />
                </span>
                <span className="border-t-2 border-control pt-0.5">
                  {clockMs(window.startMs)}
                </span>
              </>
            );
            return (
              <li key={window.startMs} className="flex min-w-11 flex-1">
                {still ? (
                  <p className="flex w-full flex-col items-stretch text-center text-xs tabular-nums">
                    <span className="sr-only">
                      {clockMs(window.startMs)} to {clockMs(window.endMs)}:{" "}
                      {wpm} words a minute{out ? `, ${out}` : ""}
                    </span>
                    <span aria-hidden="true" className="contents">
                      {bars}
                    </span>
                  </p>
                ) : (
                  <button
                    type="button"
                    aria-label={`${on ? "Stop" : "Play"} ${clockMs(window.startMs)} to ${clockMs(window.endMs)}: ${wpm} words a minute${out ? `, ${out}` : ""}`}
                    aria-disabled={silenced || undefined}
                    onClick={() => toggle(window)}
                    className={cx(
                      "flex w-full cursor-pointer flex-col items-stretch rounded-sm text-center text-xs tabular-nums -outline-offset-3 aria-disabled:cursor-not-allowed",
                      on && "bg-coral text-oncoral",
                    )}
                  >
                    {bars}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Part>
  );
}

function TimeUsed({
  durationMs,
  min,
  max,
}: {
  durationMs: number;
  min: number | null;
  max: number | null;
}) {
  const verdict = timeVerdict(durationMs, min, max);
  const whole = Math.max(durationMs, (max ?? 0) * 1000, (min ?? 0) * 1000);
  const percent = (ms: number) => `${(ms / whole) * 100}%`;
  return (
    <Part title="Time">
      <Figure value={clockMs(durationMs)} unit="long" />
      {(min !== null || max !== null) && (
        <div aria-hidden="true" className="relative h-4 rounded-sm bg-line">
          <span
            className={cx(
              "absolute inset-y-0 left-0 rounded-sm",
              verdict.within ? "bg-ink" : STRIPES,
            )}
            style={{ width: percent(durationMs) }}
          />
          {[min, max].map(
            (limit, i) =>
              limit !== null && (
                <span
                  key={i}
                  className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded-sm bg-ink outline-2 outline-surf"
                  style={{
                    left: `clamp(2px, ${percent(limit * 1000)}, calc(100% - 2px))`,
                  }}
                />
              ),
          )}
        </div>
      )}
      <p className={cx("font-semibold", !verdict.within && "text-danger")}>
        {verdict.text}
      </p>
    </Part>
  );
}

const SHOWN = 6;

/** A row of moments, the rest of a long one folded behind a button. */
function Chips({ items }: { items: { moment: Span; detail?: string }[] }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const hidden = items.length - SHOWN;
  return (
    <div className="flex flex-wrap gap-2">
      {(all ? items : items.slice(0, SHOWN)).map((item, i) => (
        <MomentChip key={i} {...item} />
      ))}
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="inline-flex min-h-control-sm cursor-pointer items-center rounded-full px-3 text-sm font-semibold underline underline-offset-4"
        >
          {all ? "Show fewer" : `Show ${hidden} more`}
        </button>
      )}
    </div>
  );
}

function Fillers({ measures, type }: { measures: Measures; type: TalkType }) {
  const { fillers, fillersPerMinute } = measures;
  const { ok } = PRESETS[type].norms.fillersPerMinute;
  return (
    <Part title="Filler words">
      <Figure
        value={String(fillers.length)}
        unit={fillers.length === 1 ? "filler" : "fillers"}
      />
      <p className="text-sm text-muted">
        {fillers.length === 0
          ? "None heard. Clean."
          : `${fillersPerMinute.toFixed(1)} a minute. Up to ${ok} a minute is hardly noticed.`}
      </p>
      {fillers.length > 0 && (
        <>
          <p className="wrap-anywhere">
            {countFillers(fillers)
              .map(({ text, count }) => `“${text}” ${plural(count, "time")}`)
              .join(", ")}
          </p>
          <Chips
            items={fillers.map((filler) => ({
              moment: { startMs: filler.startMs, endMs: filler.endMs },
              detail: countFillers([filler])[0]!.text,
            }))}
          />
        </>
      )}
    </Part>
  );
}

function Pauses({ pauses }: { pauses: Measures["pauses"] }) {
  const long = (p: Span) => p.endMs - p.startMs;
  const stops = pauses
    .filter((p) => p.placement === "mid-phrase")
    .sort((a, b) => long(b) - long(a));
  const breaks = pauses.length - stops.length;
  return (
    <Part title="Pauses">
      <Figure
        value={String(pauses.length)}
        unit={pauses.length === 1 ? "pause" : "pauses"}
      />
      <p className="text-sm text-muted">
        {breaks} between sentences, where they help. {stops.length} mid-phrase
        {stops.length > 0 ? ", longest first:" : "."}
      </p>
      <Chips
        items={stops.map((p) => ({
          moment: { startMs: p.startMs, endMs: p.endMs },
          detail: `${(long(p) / 1000).toFixed(1)} s stop`,
        }))}
      />
    </Part>
  );
}

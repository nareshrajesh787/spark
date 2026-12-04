// The voice bloom: rays around a core that reach out as the voice gets louder.

const RAYS = 60;

/** How far each ray reaches for the same level; uneven, so it looks alive. */
const REACH = Array.from(
  { length: RAYS },
  (_, i) => 0.45 + 0.55 * Math.abs(Math.sin(i * 0.52) * Math.cos(i * 0.17)),
);

/** Half a ray's length when silent, and how much a full voice adds. */
const REST = 4;
const SWELL = 15;

export function Bloom({ level }: { level: number }) {
  // Speech sits low on the meter; the root lets an ordinary voice show.
  const voice = Math.sqrt(level);
  return (
    <svg viewBox="0 0 300 300" aria-hidden="true" className="size-full">
      <g className="stroke-coral" strokeWidth="6" strokeLinecap="round">
        {REACH.map((reach, i) => {
          const half = REST + SWELL * reach * voice;
          return (
            <line
              key={i}
              x1="150"
              x2="150"
              y1={(52 - half).toFixed(1)}
              y2={(52 + half).toFixed(1)}
              transform={`rotate(${(360 / RAYS) * i} 150 150)`}
            />
          );
        })}
      </g>
      <circle className="fill-block" cx="150" cy="150" r="70" />
    </svg>
  );
}

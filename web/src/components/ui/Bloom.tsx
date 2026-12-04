// The bloom, Spark's mark: a solid disc ringed by rounded rays of uneven
// length. Two weights from one drawing: a few thick rays that stay legible at
// 16px, and the detailed form whose rays reach out as a voice gets louder.

export type BloomWeight = "mark" | "detail";

/** A ray, drawn straight up from the centre of the box, then turned. */
type Ray = { from: number; to: number; angle: number };

/** The mark's rays, clockwise from the top. Longer than they are thick. */
const MARK_LENGTHS = [14, 9, 12, 8, 13, 10, 14, 8.5, 11, 8, 13, 9.5];

const DETAIL_RAYS = 60;

/** How far each ray reaches for the same level; uneven, so it looks alive. */
const REACH = Array.from(
  { length: DETAIL_RAYS },
  (_, i) => 0.45 + 0.55 * Math.abs(Math.sin(i * 0.52) * Math.cos(i * 0.17)),
);

/** Half a ray's length when silent, and how much a full voice adds. */
const REST = 4;
const SWELL = 15;

export const BLOOM = {
  mark: { box: 100, disc: 22.5, stroke: 10.5 },
  detail: { box: 300, disc: 70, stroke: 6 },
} as const;

const round = (value: number) => Math.round(value * 10) / 10;

/** Where each ray starts and ends, as distances from the centre. */
export function bloomRays(weight: BloomWeight, level = 0): Ray[] {
  if (weight === "mark") {
    return MARK_LENGTHS.map((length, i) => ({
      from: 30.5,
      to: 30.5 + length,
      angle: (360 / MARK_LENGTHS.length) * i,
    }));
  }
  // Speech sits low on the meter; the root lets an ordinary voice show.
  const voice = Math.sqrt(level);
  return REACH.map((reach, i) => {
    const half = REST + SWELL * reach * voice;
    return {
      from: round(98 - half),
      to: round(98 + half),
      angle: (360 / DETAIL_RAYS) * i,
    };
  });
}

type Props = {
  weight?: BloomWeight;
  /** 0 to 1; only the detailed form moves with it. */
  level?: number;
  /** `current` draws it all in the text colour, for use on coral. */
  tone?: "brand" | "current";
  size?: number;
  className?: string;
};

/** Decorative: whatever sits around it carries the name. */
export function Bloom({
  weight = "detail",
  level = 0,
  tone = "brand",
  size,
  className = size ? "shrink-0" : "size-full",
}: Props) {
  const { box, disc, stroke } = BLOOM[weight];
  const centre = box / 2;
  const current = tone === "current";
  // The mark's disc follows its surface, so it shows on a colour block too.
  const discClass = weight === "mark" ? "fill-(--bloom-disc)" : "fill-block";
  return (
    <svg
      viewBox={`0 0 ${box} ${box}`}
      width={size}
      height={size}
      aria-hidden="true"
      data-bloom={weight}
      className={className}
    >
      <g
        data-rays
        className={current ? undefined : "stroke-coral"}
        stroke={current ? "currentColor" : undefined}
        strokeWidth={stroke}
        strokeLinecap="round"
      >
        {bloomRays(weight, level).map(({ from, to, angle }) => (
          <line
            key={angle}
            x1={centre}
            x2={centre}
            y1={round(centre - to)}
            y2={round(centre - from)}
            transform={`rotate(${angle} ${centre} ${centre})`}
          />
        ))}
      </g>
      <circle
        className={current ? undefined : discClass}
        fill={current ? "currentColor" : undefined}
        cx={centre}
        cy={centre}
        r={disc}
      />
    </svg>
  );
}

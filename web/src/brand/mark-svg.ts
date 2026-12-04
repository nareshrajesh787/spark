import { BLOOM, bloomRays, type BloomWeight } from "@/components/ui/Bloom";
import type { Palette } from "./palette";

type Colours = { disc: string; rays: string };

const lines = (weight: BloomWeight, level: number) => {
  const centre = BLOOM[weight].box / 2;
  return bloomRays(weight, level)
    .map(
      ({ from, to, angle }) =>
        `<line x1="${centre}" x2="${centre}" y1="${centre - to}" y2="${centre - from}" transform="rotate(${angle} ${centre} ${centre})"/>`,
    )
    .join("");
};

const shape = (
  weight: BloomWeight,
  { disc, rays }: Partial<Colours> = {},
  level = 0,
) => {
  const { box, disc: radius, stroke } = BLOOM[weight];
  return (
    `<g class="rays" stroke-width="${stroke}" stroke-linecap="round"${rays ? ` stroke="${rays}"` : ""}>${lines(weight, level)}</g>` +
    `<circle class="disc" cx="${box / 2}" cy="${box / 2}" r="${radius}"${disc ? ` fill="${disc}"` : ""}/>`
  );
};

const wrap = (weight: BloomWeight, body: string, size?: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BLOOM[weight].box} ${BLOOM[weight].box}"${size ? ` width="${size}" height="${size}"` : ""}>${body}</svg>`;

/** The mark as a file of its own, in the colours of the system theme. */
export function markSvg({ light, dark }: Palette) {
  const style = (colours: Record<string, string>) =>
    `.rays{stroke:${colours.coral}}.disc{fill:${colours.block}}`;
  return wrap(
    "mark",
    `<style>${style(light)}@media (prefers-color-scheme: dark){${style(dark)}}</style>${shape("mark")}`,
  );
}

/** A bloom in fixed colours, as a data URL for `ImageResponse`. */
export function bloomDataURL(
  weight: BloomWeight,
  colours: Colours,
  size: number,
) {
  const svg = wrap(weight, shape(weight, colours, 1), size);
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

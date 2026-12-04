import { markSvg } from "@/brand/mark-svg";
import { activePalette } from "@/brand/palette";

export const size = { width: 100, height: 100 };
export const contentType = "image/svg+xml";

export default async function Icon() {
  return new Response(markSvg(await activePalette()), {
    headers: { "Content-Type": contentType },
  });
}

import { ImageResponse } from "next/og";
import { bloomDataURL } from "./mark-svg";
import { activePalette } from "./palette";

/**
 * The mark on a full square of the page's colour, for home screens, which crop
 * it to their own shape: the margin keeps the rays inside any of them.
 */
export async function homeIcon(size: number) {
  const { light } = await activePalette();
  const mark = Math.round(size * 0.76);
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: light.bg,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        alt=""
        src={bloomDataURL(
          "mark",
          { disc: light.block, rays: light.coral },
          mark,
        )}
        width={mark}
        height={mark}
      />
    </div>,
    { width: size, height: size },
  );
}

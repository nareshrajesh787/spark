import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { bloomDataURL } from "@/brand/mark-svg";
import { activePalette } from "@/brand/palette";

export const alt =
  "Spark, an AI speaking coach: hear what your audience hears.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const font = (file: string) =>
  readFile(join(process.cwd(), "src/brand/fonts", file));

export default async function OpenGraphImage() {
  const [{ light }, display, body] = await Promise.all([
    activePalette(),
    font("bricolage-800.ttf"),
    font("figtree-600.ttf"),
  ]);
  // On the block, so each disc is inverted to show against it.
  const colours = { disc: light.onblock, rays: light.coral };
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "72px 40px 72px 80px",
        background: light.block,
        color: light.onblock,
        fontFamily: "Figtree",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          height: "100%",
          width: 640,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 16,
            fontFamily: "Bricolage",
            fontSize: 56,
            letterSpacing: "-0.04em",
          }}
        >
          <img
            alt=""
            src={bloomDataURL("mark", colours, 68)}
            width={68}
            height={68}
          />
          spark
        </div>
        <div
          style={{
            display: "flex",
            fontFamily: "Bricolage",
            fontSize: 92,
            lineHeight: 1,
            letterSpacing: "-0.035em",
          }}
        >
          Hear what your audience hears.
        </div>
        <div style={{ display: "flex" }}>
          <div
            style={{
              display: "flex",
              padding: "14px 26px",
              borderRadius: 18,
              background: light.coral,
              color: light.oncoral,
              fontSize: 30,
            }}
          >
            An AI speaking coach
          </div>
        </div>
      </div>
      <img
        alt=""
        src={bloomDataURL("detail", colours, 480)}
        width={480}
        height={480}
      />
    </div>,
    {
      ...size,
      fonts: [
        { name: "Bricolage", data: display, weight: 800 },
        { name: "Figtree", data: body, weight: 600 },
      ],
    },
  );
}

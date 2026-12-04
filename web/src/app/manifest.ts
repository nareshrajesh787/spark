import type { MetadataRoute } from "next";
import { HOME_ICON_SIZES } from "@/brand/home-icon-sizes";
import { activePalette } from "@/brand/palette";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { light } = await activePalette();
  return {
    name: "Spark",
    short_name: "Spark",
    description: "An AI speaking coach",
    start_url: "/",
    display: "standalone",
    background_color: light.bg,
    theme_color: light.bg,
    icons: HOME_ICON_SIZES.map((size) => ({
      src: `/home-icon/${size}`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  };
}

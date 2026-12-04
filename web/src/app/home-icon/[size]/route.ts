import { homeIcon } from "@/brand/home-icon";
import { HOME_ICON_SIZES } from "@/brand/home-icon-sizes";

export const dynamicParams = false;

export const generateStaticParams = () =>
  HOME_ICON_SIZES.map((size) => ({ size: String(size) }));

export async function GET(
  _: Request,
  { params }: RouteContext<"/home-icon/[size]">,
) {
  return homeIcon(Number((await params).size));
}

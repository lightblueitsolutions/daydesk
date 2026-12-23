import { OnePlace, type PlaceProps } from "@/modules/overview/one-place";

export { metadata } from "@/modules/overview/one-place";
export const instant = false;

/** Opened as /area-<ID> (next.config.ts). */
export default function AreaPage(props: PlaceProps) {
  return <OnePlace of="area" {...props} />;
}

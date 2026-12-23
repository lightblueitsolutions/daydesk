import { OnePlace, type PlaceProps } from "@/modules/overview/one-place";

export { metadata } from "@/modules/overview/one-place";
export const instant = false;

/** Opened as /loc-<ID> (next.config.ts). */
export default function LocationPage(props: PlaceProps) {
  return <OnePlace of="location" {...props} />;
}

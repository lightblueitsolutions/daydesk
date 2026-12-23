/** Some programs still list a city under the name it had before. */
const newNames: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Europe/Kiev": "Europe/Kyiv",
};

const home = "Asia/Kolkata";

/** Every time zone in the world, India first. */
export const timeZones = [
  home,
  ...[...new Set(Intl.supportedValuesOf("timeZone").map((zone) => newNames[zone] ?? zone))]
    .filter((zone) => zone !== home)
    .sort(),
];

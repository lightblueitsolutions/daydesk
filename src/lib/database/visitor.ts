import "server-only";

import { headers } from "next/headers";

/** The address the person typed, such as work.daydesk.in. Capitals and a last dot are allowed there and change nothing. */
export const hostIn = (sent: Pick<Headers, "get">) =>
  (sent.get("x-forwarded-host") ?? sent.get("host") ?? "").split(":")[0]!.toLowerCase().replace(/\.$/, "");

export const siteHost = async () => hostIn(await headers());

/** The page a person asked for. The proxy writes it down, because a page can't see its own address. */
export const askedPageHeader = "x-daydesk-page";
export const askedPage = async () => (await headers()).get(askedPageHeader) ?? undefined;

/** The visitor's network address. Only Vercel's own header is trusted, because anyone can send the others. */
export const addressIn = (sent: Pick<Headers, "get">) => (process.env.VERCEL ? sent.get("x-real-ip") : null);

/** The town that Vercel reads from the address, for the list of a person's own devices. */
export const visitorPlace = async () => townIn(await headers());

function townIn(sent: Pick<Headers, "get">) {
  const town = process.env.VERCEL ? sent.get("x-vercel-ip-city") : null;
  try {
    return town && decodeURIComponent(town);
  } catch {
    return null;
  }
}

/** The town and its state, or its country outside India: "Thane, Maharashtra". */
export function placeIn(sent: Pick<Headers, "get">) {
  const town = townIn(sent);
  if (!town) return null;
  const country = sent.get("x-vercel-ip-country") ?? "";
  const around =
    country === "IN"
      ? statesOfIndia[sent.get("x-vercel-ip-country-region") ?? ""]
      : /^[A-Z]{2}$/.test(country) && new Intl.DisplayNames("en", { type: "region" }).of(country);
  return around && around !== town ? `${town}, ${around}` : town;
}

/** By their codes in ISO 3166-2, with the older code of those that have two. */
const statesOfIndia: Record<string, string> = {
  AN: "Andaman and Nicobar Islands",
  AP: "Andhra Pradesh",
  AR: "Arunachal Pradesh",
  AS: "Assam",
  BR: "Bihar",
  CG: "Chhattisgarh",
  CH: "Chandigarh",
  CT: "Chhattisgarh",
  DH: "Dadra and Nagar Haveli and Daman and Diu",
  DL: "Delhi",
  GA: "Goa",
  GJ: "Gujarat",
  HP: "Himachal Pradesh",
  HR: "Haryana",
  JH: "Jharkhand",
  JK: "Jammu and Kashmir",
  KA: "Karnataka",
  KL: "Kerala",
  LA: "Ladakh",
  LD: "Lakshadweep",
  MH: "Maharashtra",
  ML: "Meghalaya",
  MN: "Manipur",
  MP: "Madhya Pradesh",
  MZ: "Mizoram",
  NL: "Nagaland",
  OD: "Odisha",
  OR: "Odisha",
  PB: "Punjab",
  PY: "Puducherry",
  RJ: "Rajasthan",
  SK: "Sikkim",
  TG: "Telangana",
  TN: "Tamil Nadu",
  TR: "Tripura",
  TS: "Telangana",
  UK: "Uttarakhand",
  UP: "Uttar Pradesh",
  UT: "Uttarakhand",
  WB: "West Bengal",
};

export const visitorAddress = async () => addressIn(await headers());

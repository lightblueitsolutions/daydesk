import type { UsedRow, Verdict } from "./list";

/** What DayDesk knows about apps and websites before anyone answers. It only suggests, and says nothing where the answer depends on the
 * work: those stand here without a verdict, with what they are. An app goes by the name that Windows shows for it. */
type Known = { verdict?: Verdict; what: string };

/** Whole kinds of website (app.site_categories). The others depend on the work. */
export const guessedKinds: Record<string, Verdict | undefined> = {
  Shopping: "unproductive",
  "Social media": "unproductive",
  "Video and music": "unproductive",
  Games: "unproductive",
  Gambling: "unproductive",
  "News and sport": "neutral",
};

const work: Record<string, string> = {
  Spreadsheets: "microsoft excel, excel, sheets.google.com",
  Documents: "microsoft word, word, winword, docs.google.com, libreoffice",
  Presentations: "microsoft powerpoint, powerpnt, slides.google.com",
  "PDF files": "adobe acrobat, adobe acrobat reader, acrobat, acrord32, foxit pdf reader",
  Email:
    "microsoft outlook, outlook, mail.google.com, outlook.office.com, outlook.live.com, mail.zoho.in, mail.zoho.com",
  Notes: "microsoft onenote, onenote",
  "Office programs":
    "microsoft access, microsoft publisher, office.com, microsoft365.com, sharepoint.com, zoho.in, zoho.com",
  "Files kept online": "drive.google.com, onedrive.live.com, microsoft onedrive, onedrive",
  Meetings: "zoom meetings, zoom, zoom.us, meet.google.com, microsoft teams, teams.microsoft.com, calendar.google.com", // words-ok: a program's name
  "Messages at work": "slack, slack.com",
  Accounts: "tallyprime, tally.erp 9, tally, busy, quickbooks.intuit.com, books.zoho.in",
  "Billing and stock": "marg erp, gofrugal, vyapar, vyaparapp.in",
  "GST returns": "gst.gov.in",
  "E-way bills": "ewaybillgst.gov.in",
  "Income tax": "incometax.gov.in, tdscpc.gov.in, cleartax.in",
  "Government website": "mca.gov.in, epfindia.gov.in, esic.gov.in, udyamregistration.gov.in",
  Banking: "onlinesbi.sbi, hdfcbank.com, icicibank.com, axisbank.com, federalbank.co.in, fednetbank.com, kotak.com",
  "Scanner program": "epson scan 2, epson scan, hp scan, windows fax and scan, naps2",
  "Customers and sales": "salesforce.com, force.com, hubspot.com, freshworks.com, freshdesk.com, zendesk.com",
};
const neither: Record<string, string> = {
  "Part of Windows": "calculator, notepad, snipping tool, paint, photos, sticky notes, file explorer",
  "Finding things": "google.com, bing.com, duckduckgo.com",
  Maps: "maps.google.com",
  "Look things up": "wikipedia.org",
};
const play: Record<string, string> = {
  Games: "steam, epic games launcher, roblox, solitaire, microsoft solitaire collection, candy crush saga",
  "Music and films": "spotify, vlc media player, netflix, prime video",
};
/** For some it is the work, for others it isn't. */
const depends: Record<string, string> = {
  "Some sell through it and others don't, so DayDesk doesn't guess":
    "whatsapp, web.whatsapp.com, business.whatsapp.com, telegram desktop, telegram, web.telegram.org",
  "Lets someone else control this computer": "anydesk, teamviewer, rustdesk, ultraviewer, remote desktop connection",
  "An AI assistant. Work for some, not for others":
    "chatgpt, chatgpt.com, claude, claude.ai, gemini.google.com, copilot.microsoft.com, perplexity.ai",
  "Work for some, not for others": "linkedin.com, canva, canva.com, github.com, figma, figma.com, coreldraw",
};

const known = new Map<string, Known>();
const learn = (all: Record<string, string>, verdict?: Verdict) => {
  for (const [what, names] of Object.entries(all))
    for (const name of names.split(", ")) known.set(name, { verdict, what });
};
learn(work, "productive");
learn(neither, "neutral");
learn(play, "unproductive");
learn(depends);

export const knownNames = [...known.keys()];

/** What something is, and what DayDesk would answer about it. */
export function guessFor({
  kind,
  name,
  also = [],
  is_part_of_windows,
}: Pick<UsedRow, "kind" | "name"> & Partial<UsedRow>): Known {
  const called = name.toLowerCase();
  const parts = called.split(".");
  const names =
    kind === "site"
      ? parts.map((_, from) => parts.slice(from).join("."))
      : [called, called.replace(/\.(exe|root)$/, ""), ...also];
  // Below google.com stand many websites that have nothing to do with searching.
  for (const one of names) if (known.has(one) && (one === called || one !== "google.com")) return known.get(one)!;
  if (is_part_of_windows)
    return {
      verdict: "neutral",
      what: kind === "site" ? "Part of the browser" : "Part of Windows, or a browser by itself",
    };
  return { what: `DayDesk doesn't know this ${kind === "site" ? "website" : "app"}` };
}

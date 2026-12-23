import type { Print, Prints } from "@/modules/printing/prints";
import type { Found, Hit } from "@/modules/screen-text/found";

const when = (at: string) => ({ at: `2026-12-${at}:00+05:30`, time_zone: "Asia/Kolkata" });

const hit = (at: string, person: string | null, pc: string, text: string, more: Partial<Hit> = {}): Hit => ({
  kind: "screenshot",
  id: `hit-${at}`,
  ...when(at),
  person,
  pc,
  text,
  cut: false,
  number: null,
  seconds: null,
  ...more,
});
/** The prototype's results for "shipping bill". */
export const demoHits: Found = {
  found: 3,
  more: false,
  back_to: null,
  hits: [
    hit("21T10:12", "Anjali Thomas", "PC-019", "ICEGATE\nShipping bill SB-77120\nSubmission failed, retry"),
    hit("21T11:40", "Karthik Iyer", "PC-008", "Proforma invoice PI-2291\nshipping bill reference pending"),
    hit("20T16:02", "Ravi Shankar", "PC-019", "Packing list PL-0912\nshipping bill no. 77098"),
  ],
};
/** What the prototype doesn't show: a clip, a Shared PC, a long text and a second page. */
export const oddHits: Found = {
  found: 500,
  more: true,
  back_to: null,
  hits: [
    hit("22T11:02", null, "PC-023", "Shipping\n  BILL: copy for the visitor"),
    hit("22T10:40", "Karthik Iyer", "PC-008", `${"x".repeat(60)} shipping bill ${"y".repeat(125)}`, { cut: true }),
    hit("21T15:22", "Anjali Thomas", "PC-019", "Shipping bill", { kind: "recording", number: "REC-301", seconds: 120 }),
    ...demoHits.hits,
  ],
};
export const noHits: Found = { found: 0, more: false, back_to: null, hits: [] };
/** The words are on too many screens to look at all of them. */
export const someHits: Found = { ...demoHits, back_to: "2026-12-20T16:00:00+05:30" };

const print = (at: string, pc: string, person: string | null, more: Partial<Print>): Print => ({
  id: `print-${at}`,
  ...when(at),
  pc,
  use: person ? "personal" : "shared",
  person,
  document: null,
  printer: "HO-Colour-MFP",
  pages: 1,
  copies: 1,
  colour: false,
  app: "Microsoft Excel",
  images: "here",
  ...more,
});
/** The prototype's print jobs. */
export const demoPrints: Prints = {
  found: 5,
  more: false,
  rows: [
    print("21T10:14", "PC-019", "Anjali Thomas", {
      document: "Shipping bill SB-77120.pdf",
      printer: "Port-Laser-01",
      pages: 3,
      copies: 2,
      app: "Adobe Acrobat",
    }),
    print("21T11:40", "PC-008", "Karthik Iyer", {
      document: "Proforma invoice PI-2291.docx",
      pages: 2,
      colour: true,
      app: "Microsoft Word",
    }),
    print("21T15:02", "PC-017", "Reshma Krishnan", { document: "GSTR-1 working Dec.xlsx", pages: 6 }),
    print("21T16:30", "PC-023", null, {
      document: "Visitor pass.pdf",
      printer: "Reception-Inkjet",
      colour: true,
      app: "Adobe Acrobat",
      images: "not_available",
    }),
    print("22T09:21", "PC-020", "Suresh Babu", {
      document: "Dispatch challan DC-3391.xlsx",
      printer: "WH-Dot-Matrix",
      copies: 3,
      images: "not_available",
    }),
  ],
};
/** What the prototype doesn't show: images on their way or too old, a job that says little, and a second page. */
export const oddPrints: Prints = {
  found: 1000,
  more: true,
  rows: [
    print("22T11:39", "PC-008", "Karthik Iyer", {
      document: `${"A very long document name ".repeat(9)}.pdf`,
      images: "coming",
    }),
    print("22T11:02", "PC-016", null, {
      use: "multi_user",
      app: null,
      printer: "Microsoft Print to PDF",
      images: "deleted",
    }),
    ...demoPrints.rows,
  ],
};
export const noPrints: Prints = { found: 0, more: false, rows: [] };
/** For a role that sees the log but not the page images. */
export const lockedPrints: Prints = { ...demoPrints, rows: demoPrints.rows.map((row) => ({ ...row, images: null })) };

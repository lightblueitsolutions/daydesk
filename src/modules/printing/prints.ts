export type Print = {
  id: string;
  at: string;
  time_zone: string;
  pc: string;
  use: "personal" | "multi_user" | "shared";
  /** Nothing on a Shared PC, and for a Windows account that isn't matched yet. */
  person: string | null;
  document: string | null;
  printer: string;
  pages: number;
  copies: number;
  colour: boolean;
  app: string | null;
  /** Nothing without the right to them. `coming`: the PC hasn't sent one yet. `deleted`: the retention setting deleted them. */
  images: "here" | "coming" | "not_available" | "deleted" | null;
};
export type Prints = { found: number; more: boolean; rows: Print[] };
/** The image of one page, and a link that opens it for 5 minutes. Without a file store there is no link. */
export type PrintedPage = { page: number; link: string | null };

export const printsPage = "/mon-print";
export const printsOnAPage = 50;
export const mostPrints = 1000;
/** A print job has images of no more pages than this. */
export const mostPages = 500;

export const imageWords = {
  coming: "Not sent by the PC yet.",
  not_available: "Page image not available for this printer.",
  deleted: "Deleted under your retention setting.",
};
/** Whose it is when it is nobody's: "PC-023 (Shared)". */
export const pcWords = ({ pc, use }: Pick<Print, "pc" | "use">) => (use === "shared" ? `${pc} (Shared)` : pc);
export const pagesWords = (pages: number) => (pages === 1 ? "1 page" : `${pages} pages`);

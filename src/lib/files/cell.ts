/** What stands in one place of a table. The words are the same on the page, in Excel and in a PDF. */
export type Cell = {
  words: string;
  /** For Excel, so that it can add up and sort. */
  value?: number;
  /** How Excel writes the value, so that it looks like the words. */
  format?: string;
};

/** What holds for the whole company until something else is chosen. */
export type Defaults = {
  /** In minutes, like the others with a number. */
  idle_after: number;
  discard_idle: boolean;
  rounding: number;
  reporting_chain: "whole" | "direct";
  private_limit: number;
};

export const roundings = [0, 5, 10, 15];
export const roundingWords = (minutes: number) => (minutes ? `${minutes} min` : "Off");
export const chains = [
  ["whole", "Whole chain"],
  ["direct", "Direct reportees"],
] as const;

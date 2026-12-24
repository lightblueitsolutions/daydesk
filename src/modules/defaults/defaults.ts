/** What holds for the whole company until something else is chosen. */
export type Defaults = {
  /** In minutes, like the others with a number. */
  idle_after: number;
  discard_idle: boolean;
  rounding: number;
  reporting_chain: "whole" | "direct";
  private_limit: number;
  /** Whether task timers pause while the device is idle. */
  timer_pause: boolean;
  /** In hours. */
  timer_safety: number;
  /** Whether people write what they finished and what is in their way. */
  self_report: boolean;
  /** Whether they write what they finished and what they plan for tomorrow. */
  day_report: boolean;
  check_on: boolean;
  /** For apps that are allowed but not expected on the work. */
  check_long: number;
  /** For apps that are on no allowed list. */
  check_short: number;
};

export const roundings = [0, 5, 10, 15];
export const roundingWords = (minutes: number) => (minutes ? `${minutes} min` : "Off");
export const chains = [
  ["whole", "Whole chain"],
  ["direct", "Direct reportees"],
] as const;

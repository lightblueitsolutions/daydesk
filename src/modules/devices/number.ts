/** What every device number begins with, whatever kind of device it is. The database makes the numbers (public.devices.number). */
export const numberPrefix = "DEV";

/**
 * The number of a device from an address, in any case. One from before 25 December 2026, such as PC-001, has the same digits.
 * The next step lets a company choose its own, such as FRONT-1, and this site has to open those too if it ever comes back.
 */
export const deviceNumber = (typed: string) => {
  const number = typed.trim().toUpperCase();
  const digits = /^(?:DEV|PC)-(\d{3,9})$/.exec(number)?.[1];
  if (digits) return `${numberPrefix}-${digits}`;
  return number.length <= 20 && /^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(number) && /[A-Z]/.test(number) ? number : undefined;
};

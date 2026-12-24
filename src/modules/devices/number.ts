/** What every device number begins with, whatever kind of device it is. The database makes the numbers (public.devices.number). */
export const numberPrefix = "DEV";

/** The number of a device from an address, in any case. One from before 25 December 2026, such as PC-001, has the same digits. */
export const deviceNumber = (typed: string) => {
  const digits = /^(?:DEV|PC)-(\d{3,9})$/i.exec(typed)?.[1];
  return digits && `${numberPrefix}-${digits}`;
};

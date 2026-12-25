/** The longest number that a company may give a device. One that has ended can carry "-OLD" after it. */
export const longestNumber = 12;

/**
 * The number of a device from an address, in any case: DEV-031, or one of the company's own, such as FRONT-1. The database
 * finds the device by it, also by a number that it had before, such as PC-031 (app.device_numbered).
 */
export const deviceNumber = (typed: string) => {
  const number = typed.trim().toUpperCase();
  return number.length <= 20 && /^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(number) && /[A-Z]/.test(number) ? number : undefined;
};

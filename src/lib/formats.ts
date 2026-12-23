const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 2027-12-31 as "31 Dec 2027". */
export function day(date: string) {
  const [year, month, number] = date.split("-").map(Number);
  return `${number} ${months[month! - 1]} ${year}`;
}

/** 2026-12-31 as "31 Dec" during 2026, and with the year after that. */
export const shortDay = (date: string, now: Date) => day(date).replace(new RegExp(` ${now.getFullYear()}$`), "");

/** An amount in the way India writes it: ₹16,500, and ₹16,500.50 when there are paise. */
export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, trailingZeroDisplay: "stripIfInteger" }).format(amount);

/** 1 PC, 4 PCs. The word for several is given when it isn't the word for one and an s. */
export const count = (number: number, one: string, many = `${one}s`) => `${number} ${number === 1 ? one : many}`;

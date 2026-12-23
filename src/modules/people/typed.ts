import { phoneFrom } from "@/lib/phone";

/** "Lakshmi Rao" as a first name and the rest. A name that is as it was keeps the two parts it had. */
export function nameParts(typed: string, was?: { first_name: string; last_name: string }) {
  const name = typed.trim().replace(/\s+/g, " ");
  if (was && name === `${was.first_name} ${was.last_name}`.trim()) return was;
  const [first_name = "", ...rest] = name.split(" ");
  return { first_name, last_name: rest.join(" ") };
}

/** An Indian mobile number is often typed without its country code. */
export function mobileFrom(typed: string) {
  const number = phoneFrom(typed);
  const local = /^0?([6-9]\d{9})$/.exec(number)?.[1];
  return local ? `+91${local}` : number;
}

export const mobileProblem = (number: string) =>
  !number || /^\+91[6-9]\d{9}$/.test(number) || /^\+(?!91)[1-9]\d{6,14}$/.test(number)
    ? undefined
    : "Enter a mobile number like +91 98450 00000.";

export const emailProblem = (email: string) =>
  /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && email.length <= 254
    ? undefined
    : "Enter an email address like name@company.com.";

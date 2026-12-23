/** Who gets an email: the company's own people, and any other address (03-screens.md section 9.2). */
export type Recipients = { users: { id: string; name: string; email: string }[]; addresses: string[] };

export const isAddress = (typed: string) => /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>".]{2,}$/.test(typed.trim());

/** One more address, unless it is there already. */
export function addAddress(to: Recipients, address: string): Recipients {
  const one = address.trim().toLowerCase();
  const known = [...to.addresses, ...to.users.map(({ email }) => email.toLowerCase())];
  return known.includes(one) ? to : { ...to, addresses: [...to.addresses, one] };
}

/** Someone who signs in here is a person, however they were typed. An address that was taken out meanwhile stays out. */
export function nameAddress(to: Recipients, address: string, person: Recipients["users"][number]): Recipients {
  const one = address.trim().toLowerCase();
  if (!to.addresses.includes(one)) return to;
  const users = to.users.some(({ id }) => id === person.id) ? to.users : [...to.users, person];
  return { users, addresses: to.addresses.filter((other) => other !== one) };
}

/** With what is still in the box when the form around it is saved. A whole address counts, half a name doesn't. */
export const withLeft = (to: Recipients, left: string) => (isAddress(left) ? addAddress(to, left) : to);

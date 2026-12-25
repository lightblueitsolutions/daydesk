const count = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;
const tries = (left: number) => count(left, "try", "tries");

export const wrongDetails = (left: number) => `Sign-in details incorrect. ${tries(left)} left before a 15-minute wait.`;

/** Behind some companies' firewalls Cloudflare can't be reached. The emailed code doesn't need it. */
export const notSurePerson =
  "We couldn't check that you aren't a robot. Reload the page and try again, or use “Sign in another way”.";

export function tooManyTries(seconds: number) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const wait = minutes > 90 ? count(Math.ceil(minutes / 60), "hour", "hours") : count(minutes, "minute", "minutes");
  return `Too many tries. Try again in ${wait}.`;
}

export const wrongCode = (left: number) =>
  left > 0 ? `Code incorrect. ${tries(left)} left.` : "Too many tries. Ask for a new code.";

export function passwordProblem(password: string) {
  if (!password) return "Enter a password.";
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 72) return "Use at most 72 characters.";
  // The sign-in service counts bytes.
  if (new TextEncoder().encode(password).length > 72)
    return "This password is too long. Letters outside A to Z take more room.";
  if (![/[A-Z]/, /[a-z]/, /\d/].every((needed) => needed.test(password)))
    return "Use a capital letter, a small letter and a digit.";
}

/** The words when the sign-in service itself refuses a new password, or nothing when something else went wrong. */
export function refusedPassword(error: unknown) {
  const { code, reasons } = (error ?? {}) as { code?: unknown; reasons?: unknown };
  if (code !== "weak_password") return;
  return Array.isArray(reasons) && reasons.includes("pwned")
    ? "This password has appeared in a known leak. Choose another one."
    : "This password is too easy to guess. Choose a longer one, with capital letters, small letters and digits.";
}

export function usernameProblem(typed: string) {
  const username = typed.trim().toLowerCase();
  if (!username) return "Enter a username.";
  if (username.length < 3 || username.length > 30) return "Use 3 to 30 characters.";
  if (/[^a-z0-9._-]/.test(username)) return "Use letters, digits, dot, hyphen and underscore only.";
  if (!/^[a-z0-9].*[a-z0-9]$/.test(username)) return "Start and end with a letter or a digit.";
}

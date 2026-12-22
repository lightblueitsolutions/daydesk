const count = (number: number, one: string, many: string) => `${number} ${number === 1 ? one : many}`;
const tries = (left: number) => count(left, "try", "tries");

export const wrongDetails = (left: number) => `Sign-in details incorrect. ${tries(left)} left before a 15-minute wait.`;

export const tooManyTries = (seconds: number) =>
  `Too many tries. Try again in ${count(Math.max(1, Math.ceil(seconds / 60)), "minute", "minutes")}.`;

export const wrongCode = (left: number) =>
  left > 0 ? `Code incorrect. ${tries(left)} left.` : "Too many tries. Ask for a new code.";

export function passwordProblem(password: string) {
  if (!password) return "Enter a password.";
  if (password.length < 8) return "Use at least 8 characters.";
  if (password.length > 128) return "Use at most 128 characters.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Use at least one letter and one digit.";
}

export function usernameProblem(typed: string) {
  const username = typed.trim().toLowerCase();
  if (!username) return "Enter a username.";
  if (username.length < 3 || username.length > 30) return "Use 3 to 30 characters.";
  if (/[^a-z0-9._-]/.test(username)) return "Use letters, digits, dot, hyphen and underscore only.";
  if (!/^[a-z0-9].*[a-z0-9]$/.test(username)) return "Start and end with a letter or a digit.";
}

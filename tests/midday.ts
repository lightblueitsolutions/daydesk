/** A time zone in which it is the middle of the day now. There the last hours were today, at whatever hour a test runs. */
export function zoneWithMidday() {
  const hours = 12 - new Date().getUTCHours();
  return `Etc/GMT${hours < 0 ? "+" : "-"}${Math.abs(hours)}`; // The sign in these names is the other way round.
}

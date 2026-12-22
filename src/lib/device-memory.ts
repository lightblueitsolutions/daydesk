/** Small choices remembered on this device. They hold nothing about the person. */

/** Monitor and Work are two addresses of one product, so a choice made in one holds in the other. */
export function rememberOnDevice(name: string, value: string) {
  const everywhere = location.hostname.endsWith("daydesk.in") ? "; Domain=daydesk.in; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax${everywhere}`;
}

export function recallFromDevice(name: string) {
  const found = document.cookie.split("; ").find((part) => part.startsWith(`${name}=`));
  return found ? decodeURIComponent(found.slice(name.length + 1)) : undefined;
}

/** Small choices remembered on this device. They hold nothing about the person. */

/** Monitor and Work are two addresses of one product, so a choice made in one holds in the other. */
export function rememberOnDevice(name: string, value: string) {
  const everywhere = /(^|\.)daydesk\.in$/.test(location.hostname) ? "; Domain=daydesk.in; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; SameSite=Lax${everywhere}`;
}

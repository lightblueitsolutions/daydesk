import "server-only";
import * as Sentry from "@sentry/nextjs";

/** What a browser or a device needs to reach the other one. */
export type RelayServer = { urls: string[]; username?: string; credential?: string };

/** Two rounds of a live view. "Keep watching" gets a new password. */
const PASSWORD_SECONDS = 600;

/**
 * Cloudflare's relay with a password of its own for this one asking. An empty list where the relay isn't set up or doesn't
 * answer: then only a direct connection can work, and after it fresh screenshots.
 */
export async function relayServers(): Promise<RelayServer[]> {
  const [id, token] = [process.env.CLOUDFLARE_TURN_TOKEN_ID, process.env.CLOUDFLARE_TURN_API_TOKEN];
  if (!id || !token) return [];
  try {
    const answer = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ttl: PASSWORD_SECONDS }),
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!answer.ok) throw new Error(`The relay answered ${answer.status}`);
    const { iceServers } = (await answer.json()) as {
      iceServers: (Omit<RelayServer, "urls"> & { urls: string | string[] })[];
    };
    // Browsers block port 53 and would only wait for it.
    return iceServers.map(({ urls, ...password }) => ({
      ...password,
      urls: [urls].flat().filter((url) => !/:53\b/.test(url)),
    }));
  } catch (error) {
    Sentry.captureException(error);
    return [];
  }
}

// The servers a judge's phone and the host screen use to find a path to each other.
// STUN only tells each side its public address. That is enough between friendly networks,
// but phones on mobile data, and on Wi-Fi that keeps devices apart, can only get through
// a TURN relay. /api/ice hands one out when it is configured.

export const STUN_SERVERS: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] },
];

// How long to wait for /api/ice before going on with STUN alone.
const FETCH_TIMEOUT_MS = 5000;

// A phone that keeps retrying asks for the servers once in this long, not on every try.
// Relay credentials last far longer (see CREDENTIALS_TTL_S in app/api/ice/route.ts).
const REUSE_MS = 60 * 60 * 1000;

let last: { config: RTCConfiguration; at: number } | null = null;

export async function fetchIceConfig(): Promise<RTCConfiguration> {
  if (last && Date.now() - last.at < REUSE_MS) return last.config;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch("/api/ice", { cache: "no-store", signal: abort.signal });
    const data = (await res.json()) as { iceServers?: RTCIceServer[] };
    if (res.ok && data.iceServers?.length) {
      last = { config: { iceServers: data.iceServers }, at: Date.now() };
      return last.config;
    }
  } catch {
  } finally {
    clearTimeout(timer);
  }
  // Not kept, so the next try asks again.
  return { iceServers: STUN_SERVERS };
}

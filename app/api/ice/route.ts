import { NextResponse } from "next/server";
import { STUN_SERVERS } from "@/lib/ice";

// How long the relay accepts the credentials handed out here. Cloudflare allows up to 48 hours.
const CREDENTIALS_TTL_S = 24 * 60 * 60;

// Hands out the servers the host screen and the judges' phones connect through (see lib/ice.ts).
// With a Cloudflare TURN key it mints short-lived relay credentials, so the key stays server-side.
// Optional: without TURN_KEY_ID and TURN_KEY_API_TOKEN only STUN is used, and phones that need
// a relay (most of them on mobile data) can't join.
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  const keyId = process.env.TURN_KEY_ID;
  const token = process.env.TURN_KEY_API_TOKEN;
  if (!keyId || !token) {
    return NextResponse.json({ iceServers: STUN_SERVERS, relay: false }, { headers });
  }

  try {
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: CREDENTIALS_TTL_S }),
        cache: "no-store",
      },
    );
    if (!res.ok) throw new Error(`Cloudflare answered ${res.status}`);
    const data = (await res.json()) as { iceServers?: RTCIceServer[] };
    if (!data.iceServers?.length) throw new Error("Cloudflare sent no servers");
    return NextResponse.json({ iceServers: data.iceServers, relay: true }, { headers });
  } catch (err) {
    console.error("Could not get relay credentials. Check TURN_KEY_ID and TURN_KEY_API_TOKEN.", err);
    return NextResponse.json({ error: "Could not get relay credentials." }, { status: 502, headers });
  }
}

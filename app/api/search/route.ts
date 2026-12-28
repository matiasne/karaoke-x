import { NextResponse } from "next/server";
import type { VideoResult } from "@/lib/youtube";

// Proxies YouTube search so the API key stays server-side.
// Optional: without YOUTUBE_API_KEY the app still works by pasting links.
export async function GET(request: Request) {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    return NextResponse.json(
      { error: "Search is not configured. Paste a YouTube link instead." },
      { status: 501 },
    );
  }

  const q = new URL(request.url).searchParams.get("q")?.trim();
  if (!q) return NextResponse.json({ results: [] });

  const query = /karaoke/i.test(q) ? q : `${q} karaoke`;
  const params = new URLSearchParams({
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    maxResults: "12",
    q: query,
    key,
  });

  const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`);
  if (!res.ok) {
    return NextResponse.json({ error: "YouTube search failed." }, { status: 502 });
  }

  const data = (await res.json()) as {
    items: {
      id: { videoId: string };
      snippet: {
        title: string;
        channelTitle: string;
        thumbnails: { medium?: { url: string }; default?: { url: string } };
      };
    }[];
  };

  const results: VideoResult[] = data.items.map((item) => ({
    id: item.id.videoId,
    title: decodeEntities(item.snippet.title),
    channel: decodeEntities(item.snippet.channelTitle),
    thumbnail:
      item.snippet.thumbnails.medium?.url ?? item.snippet.thumbnails.default?.url ?? "",
  }));

  return NextResponse.json({ results });
}

function decodeEntities(text: string) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

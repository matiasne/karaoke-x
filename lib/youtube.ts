export type VideoResult = {
  id: string;
  title: string;
  channel: string;
  thumbnail: string;
};

// Accepts any common YouTube URL form, or a bare 11-character video id.
export function parseYouTubeId(input: string): string | null {
  const text = input.trim();
  if (/^[\w-]{11}$/.test(text)) return text;

  try {
    const url = new URL(text);
    const host = url.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") return url.pathname.slice(1, 12) || null;
    if (host === "youtube.com" || host === "music.youtube.com") {
      const v = url.searchParams.get("v");
      if (v) return v;
      const match = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/);
      if (match) return match[1];
    }
  } catch {
    // not a URL
  }
  return null;
}

export function thumbnailUrl(id: string) {
  return `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
}

// Looks up a video's title through YouTube's oEmbed endpoint, which needs no API key.
export async function fetchVideoTitle(id: string): Promise<string | null> {
  try {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
    const res = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl)}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string };
    return data.title || null;
  } catch {
    return null;
  }
}

// Asks /api/search for songs. It comes back with the songs found, or with a message to show in their place.
export async function searchVideos(text: string): Promise<{ results: VideoResult[]; message: string | null }> {
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(text)}`);
    const data = (await res.json()) as { results?: VideoResult[]; error?: string };
    if (!res.ok) return { results: [], message: data.error ?? "Search failed." };
    return { results: data.results ?? [], message: data.results?.length ? null : "No results." };
  } catch {
    return { results: [], message: "Search failed." };
  }
}

// Minimal typings for the YouTube IFrame Player API.
export type YTPlayer = {
  loadVideoById(id: string): void;
  stopVideo(): void;
  destroy(): void;
  getVideoData(): { title?: string };
};

type YTNamespace = {
  Player: new (
    el: HTMLElement,
    opts: {
      videoId?: string;
      width?: string;
      height?: string;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: (e: { target: YTPlayer }) => void;
        onStateChange?: (e: { data: number; target: YTPlayer }) => void;
        onError?: (e: { data: number }) => void;
      };
    },
  ) => YTPlayer;
  PlayerState: { ENDED: 0; PLAYING: 1 };
};

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;

export function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve) => {
      window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}

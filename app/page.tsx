"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DataConnection, Peer } from "peerjs";
import { QRCodeSVG } from "qrcode.react";
import {
  hasLost,
  LOSE_THRESHOLD,
  PEER_PREFIX,
  type GameStatus,
  type HostMessage,
  type JudgeMessage,
} from "@/lib/protocol";
import { playBuzzer, playGameOver, unlockAudio } from "@/lib/buzzer";
import { loadYouTubeApi, parseYouTubeId, type VideoResult, type YTPlayer } from "@/lib/youtube";

type Judge = {
  id: string;
  name: string;
  conn: DataConnection | null;
  votedRound: number;
};

function randomRoomCode() {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

export default function HostPage() {
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [peerError, setPeerError] = useState<string | null>(null);
  const [joinUrl, setJoinUrl] = useState("");
  const [, setRenderTick] = useState(0);
  const rerender = useCallback(() => setRenderTick((t) => t + 1), []);

  // Authoritative game state lives in refs so PeerJS callbacks always see
  // the latest values; `rerender` refreshes the UI after each change.
  const judgesRef = useRef(new Map<string, Judge>());
  const roundRef = useRef(0);
  const statusRef = useRef<GameStatus>("idle");
  const titleRef = useRef<string | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const playerElRef = useRef<HTMLDivElement>(null);
  const [videoError, setVideoError] = useState<string | null>(null);

  const counts = useCallback(() => {
    let judgeCount = 0;
    let xCount = 0;
    for (const j of judgesRef.current.values()) {
      if (!j.conn) continue;
      judgeCount++;
      if (j.votedRound === roundRef.current) xCount++;
    }
    return { judgeCount, xCount };
  }, []);

  const broadcast = useCallback(() => {
    const { judgeCount, xCount } = counts();
    for (const j of judgesRef.current.values()) {
      if (!j.conn?.open) continue;
      const msg: HostMessage = {
        type: "state",
        round: roundRef.current,
        status: statusRef.current,
        title: titleRef.current,
        voted: j.votedRound === roundRef.current,
        xCount,
        judgeCount,
      };
      j.conn.send(msg);
    }
    rerender();
  }, [counts, rerender]);

  const checkLose = useCallback(() => {
    if (statusRef.current !== "playing") return;
    const { judgeCount, xCount } = counts();
    if (hasLost(xCount, judgeCount)) {
      statusRef.current = "lost";
      playerRef.current?.stopVideo();
      setTimeout(() => playGameOver(), 350);
    }
  }, [counts]);

  // --- Peer (WebRTC) setup: the host's browser acts as the game server ---
  useEffect(() => {
    let peer: Peer | null = null;
    let cancelled = false;

    const handleConnection = (conn: DataConnection) => {
      let judgeId: string | null = null;

      conn.on("data", (raw) => {
        const msg = raw as JudgeMessage;
        if (msg.type === "hello") {
          judgeId = msg.judgeId;
          const existing = judgesRef.current.get(judgeId);
          if (existing?.conn && existing.conn !== conn) existing.conn.close();
          judgesRef.current.set(judgeId, {
            id: judgeId,
            name: msg.name.slice(0, 24) || "Judge",
            conn,
            votedRound: existing?.votedRound ?? 0,
          });
          broadcast();
        } else if (msg.type === "x" && judgeId) {
          const judge = judgesRef.current.get(judgeId);
          if (
            judge &&
            statusRef.current === "playing" &&
            msg.round === roundRef.current &&
            judge.votedRound !== roundRef.current
          ) {
            judge.votedRound = roundRef.current;
            playBuzzer(0.4);
            checkLose();
          }
          broadcast();
        }
      });

      conn.on("close", () => {
        if (!judgeId) return;
        const judge = judgesRef.current.get(judgeId);
        if (judge?.conn === conn) judge.conn = null;
        // Fewer judges can push the X ratio over the threshold.
        checkLose();
        broadcast();
      });
    };

    const start = async () => {
      const { Peer } = await import("peerjs");
      if (cancelled) return;
      const code = randomRoomCode();
      peer = new Peer(PEER_PREFIX + code);

      peer.on("open", () => {
        setRoomCode(code);
        setPeerError(null);
        setJoinUrl(`${window.location.origin}/judge?room=${code}`);
      });
      peer.on("connection", handleConnection);
      peer.on("disconnected", () => peer?.reconnect());
      peer.on("error", (err) => {
        if (err.type === "unavailable-id") {
          peer?.destroy();
          void start();
        } else if (err.type !== "peer-unavailable") {
          setPeerError(`Connection problem (${err.type}). Try reloading the page.`);
        }
      });
    };

    void start();
    return () => {
      cancelled = true;
      peer?.destroy();
    };
  }, [broadcast, checkLose]);

  // --- YouTube player ---
  const selectVideo = useCallback(
    async (videoId: string, title?: string) => {
      unlockAudio(); // user gesture: lets the host screen play buzzers later
      setVideoError(null);
      roundRef.current += 1;
      statusRef.current = "playing";
      titleRef.current = title ?? null;
      broadcast();

      if (playerRef.current) {
        playerRef.current.loadVideoById(videoId);
        return;
      }

      const YT = await loadYouTubeApi();
      playerRef.current = new YT.Player(playerElRef.current!, {
        videoId,
        width: "100%",
        height: "100%",
        playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
        events: {
          onStateChange: (e) => {
            if (e.data === YT.PlayerState.PLAYING && !titleRef.current) {
              titleRef.current = e.target.getVideoData().title || null;
              broadcast();
            }
            if (e.data === YT.PlayerState.ENDED && statusRef.current === "playing") {
              statusRef.current = "survived";
              broadcast();
            }
          },
          onError: (e) => {
            statusRef.current = "idle";
            setVideoError(
              e.data === 101 || e.data === 150
                ? "This video doesn't allow embedding. Pick another one."
                : "This video can't be played. Pick another one.",
            );
            broadcast();
          },
        },
      });
    },
    [broadcast],
  );

  const judges = [...judgesRef.current.values()];
  const { judgeCount, xCount } = counts();
  const needed = judgeCount > 0 ? Math.ceil(judgeCount * LOSE_THRESHOLD) : 0;
  const status = statusRef.current;

  return (
    <main className="host">
      <header className="host-header">
        <h1 className="logo">
          Karaoke <span className="logo-x">✕</span>
        </h1>
        {titleRef.current && status !== "idle" && (
          <p className="now-playing">♪ {titleRef.current}</p>
        )}
      </header>

      <div className="host-grid">
        <section className="stage">
          <div className="player-frame">
            {/* The YouTube API replaces the inner div with an iframe. */}
            <div className="player-mount">
              <div ref={playerElRef} />
            </div>
            {status === "idle" && !playerRef.current && (
              <div className="player-placeholder">
                <p>Pick a karaoke song to start</p>
              </div>
            )}
            {status === "lost" && (
              <div className="overlay overlay-lost">
                <div className="overlay-x">✕</div>
                <h2>Eliminated!</h2>
                <p>The judges have spoken. Pick another song below.</p>
              </div>
            )}
            {status === "survived" && (
              <div className="overlay overlay-survived">
                <h2>You survived!</h2>
                <p>Pick another song below.</p>
              </div>
            )}
          </div>

          <div className="x-row" aria-label={`${xCount} of ${judgeCount} judges pressed X`}>
            {judgeCount === 0 ? (
              <span className="muted">Waiting for judges to scan the QR code…</span>
            ) : (
              judges
                .filter((j) => j.conn)
                .map((j) => (
                  <div key={j.id} className="x-slot">
                    <span className={`x-mark ${j.votedRound === roundRef.current && status !== "idle" ? "on" : ""}`}>
                      ✕
                    </span>
                    <span className="x-name">{j.name}</span>
                  </div>
                ))
            )}
          </div>

          {videoError && <p className="error">{videoError}</p>}
          <SongPicker onSelect={selectVideo} />
        </section>

        <aside className="sidebar">
          <div className="card qr-card">
            <h2>Judges, scan to join</h2>
            {joinUrl ? (
              <>
                <div className="qr">
                  <QRCodeSVG value={joinUrl} size={220} marginSize={2} />
                </div>
                <p className="room-code">
                  Room <strong>{roomCode}</strong>
                </p>
                <a className="join-link" href={joinUrl} target="_blank" rel="noreferrer">
                  {joinUrl.replace(/^https?:\/\//, "")}
                </a>
              </>
            ) : (
              <p className="muted">{peerError ?? "Opening room…"}</p>
            )}
            {peerError && joinUrl && <p className="error">{peerError}</p>}
          </div>

          <div className="card">
            <h2>Judges ({judgeCount})</h2>
            {judgeCount > 0 && (
              <p className="muted">
                {xCount} / {judgeCount} X — {needed} needed to eliminate (
                {Math.round(LOSE_THRESHOLD * 100)}%)
              </p>
            )}
            <ul className="judge-list">
              {judges.map((j) => (
                <li key={j.id} className={j.conn ? "" : "offline"}>
                  <span>{j.name}</span>
                  <span>
                    {!j.conn
                      ? "offline"
                      : j.votedRound === roundRef.current && status !== "idle"
                        ? "✕"
                        : "—"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </main>
  );
}

function SongPicker({ onSelect }: { onSelect: (id: string, title?: string) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<VideoResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = query.trim();
    if (!text) return;

    // A pasted link or video id plays immediately.
    const id = parseYouTubeId(text);
    if (id) {
      onSelect(id);
      setQuery("");
      setResults([]);
      setMessage(null);
      return;
    }

    setLoading(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(text)}`);
      const data = (await res.json()) as { results?: VideoResult[]; error?: string };
      if (!res.ok) {
        setResults([]);
        setMessage(data.error ?? "Search failed.");
      } else {
        setResults(data.results ?? []);
        if (!data.results?.length) setMessage("No results.");
      }
    } catch {
      setMessage("Search failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="picker">
      <form onSubmit={submit} className="picker-form">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a song or paste a YouTube link"
          aria-label="Search a song or paste a YouTube link"
        />
        <button type="submit" disabled={loading}>
          {loading ? "…" : "Go"}
        </button>
      </form>
      {message && <p className="muted">{message}</p>}
      {results.length > 0 && (
        <ul className="results">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => {
                  onSelect(r.id, r.title);
                  setResults([]);
                  setQuery("");
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.thumbnail} alt="" />
                <span className="result-title">{r.title}</span>
                <span className="result-channel">{r.channel}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

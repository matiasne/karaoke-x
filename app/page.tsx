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
import { isAudioRunning, playBuzzer, playGameOver, playJudgeJoin, unlockAudio } from "@/lib/buzzer";
import {
  fetchVideoTitle,
  loadYouTubeApi,
  parseYouTubeId,
  thumbnailUrl,
  type VideoResult,
  type YTPlayer,
} from "@/lib/youtube";
import { BigX } from "@/components/BigX";

type Judge = {
  id: string;
  name: string;
  conn: DataConnection | null;
  votedRound: number;
};

// A judge who just joined, waiting to be (or being) announced on the stage.
type Arrival = {
  key: number;
  id: string;
  name: string;
};

// How long each announcement stays up. Keep in sync with the `arrival` animation in globals.css.
const ARRIVAL_MS = 2800;

type PlaylistSong = {
  key: number; // the same video can be added twice
  id: string;
  title?: string;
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
  // The player takes a moment to load and only accepts commands once ready, so
  // `playerRef` is set in onReady and `videoIdRef` remembers what should be on screen.
  const playerRef = useRef<YTPlayer | null>(null);
  const playerRequestedRef = useRef(false);
  const videoIdRef = useRef("");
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

  // --- New judge announcements: shown one at a time, each with a sound ---
  const [arrivals, setArrivals] = useState<Arrival[]>([]);
  const arrivalKeyRef = useRef(0);
  const arrival = arrivals.at(0);

  const announceJudge = useCallback((id: string, name: string) => {
    const key = ++arrivalKeyRef.current;
    setArrivals((list) => [...list, { key, id, name }]);
  }, []);

  useEffect(() => {
    if (!arrival) return;
    if (isAudioRunning()) playJudgeJoin();
    const timer = setTimeout(() => setArrivals((list) => list.slice(1)), ARRIVAL_MS);
    return () => clearTimeout(timer);
  }, [arrival]);

  // Browsers keep sound muted until the first click or key press on the page.
  const [soundOn, setSoundOn] = useState(false);
  useEffect(() => {
    const unlock = () => {
      unlockAudio();
      setSoundOn(true);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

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
          const name = msg.name.slice(0, 24) || "Judge";
          judgesRef.current.set(judgeId, {
            id: judgeId,
            name,
            conn,
            votedRound: existing?.votedRound ?? 0,
          });
          // Reconnecting judges are not announced again.
          if (!existing) announceJudge(judgeId, name);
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
  }, [broadcast, checkLose, announceJudge]);

  // --- YouTube player ---
  const selectVideo = useCallback(
    async (videoId: string, title?: string) => {
      unlockAudio(); // user gesture: lets the host screen play buzzers later
      setVideoError(null);
      roundRef.current += 1;
      statusRef.current = "playing";
      titleRef.current = title ?? null;
      videoIdRef.current = videoId;
      broadcast();

      if (playerRef.current) {
        playerRef.current.loadVideoById(videoId);
        return;
      }
      // Still loading from an earlier pick: onReady catches up with this one.
      if (playerRequestedRef.current) return;
      playerRequestedRef.current = true;

      const YT = await loadYouTubeApi();
      const firstVideoId = videoIdRef.current;
      new YT.Player(playerElRef.current!, {
        videoId: firstVideoId,
        width: "100%",
        height: "100%",
        // fs: 0 hides YouTube's own fullscreen button, which would hide the judges' X's;
        // our fullscreen button enlarges the whole stage instead.
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, fs: 0, iv_load_policy: 3 },
        events: {
          onReady: (e) => {
            playerRef.current = e.target;
            // Catch up with whatever happened while the player was loading.
            if (statusRef.current !== "playing") e.target.stopVideo();
            else if (videoIdRef.current !== firstVideoId) e.target.loadVideoById(videoIdRef.current);
          },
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

  // --- Playlist: songs waiting their turn; the host starts each one with a click ---
  const [playlist, setPlaylist] = useState<PlaylistSong[]>([]);
  const playlistKeyRef = useRef(0);
  const nextSong = playlist.at(0);

  const addToPlaylist = useCallback((id: string, title?: string) => {
    const key = ++playlistKeyRef.current;
    setPlaylist((list) => [...list, { key, id, title }]);
    // Pasted links come without a title; look it up so the list is readable.
    if (!title) {
      void fetchVideoTitle(id).then((found) => {
        if (found) setPlaylist((list) => list.map((s) => (s.key === key ? { ...s, title: found } : s)));
      });
    }
  }, []);

  const removeFromPlaylist = (key: number) => setPlaylist((list) => list.filter((s) => s.key !== key));

  const playNext = () => {
    if (!nextSong) return;
    setPlaylist((list) => list.filter((s) => s.key !== nextSong.key));
    void selectVideo(nextSong.id, nextSong.title);
  };

  // --- Fullscreen: the whole stage (video + X bar) goes fullscreen ---
  const screenRef = useRef<HTMLDivElement>(null);
  const pickerInputRef = useRef<HTMLInputElement>(null);
  const [nativeFull, setNativeFull] = useState(false);
  // Fallback for browsers without the Fullscreen API (e.g. iPhone Safari).
  const [pseudoFull, setPseudoFull] = useState(false);
  const isFull = nativeFull || pseudoFull;

  useEffect(() => {
    const onChange = () => setNativeFull(document.fullscreenElement === screenRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const exitFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    setPseudoFull(false);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement || pseudoFull) return exitFullscreen();
    const el = screenRef.current;
    if (el?.requestFullscreen) el.requestFullscreen().catch(() => setPseudoFull(true));
    else setPseudoFull(true);
  }, [pseudoFull, exitFullscreen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "f" || e.key === "F") toggleFullscreen();
      if (e.key === "Escape") setPseudoFull(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleFullscreen]);

  const pickAnother = () => {
    exitFullscreen();
    setTimeout(() => {
      pickerInputRef.current?.focus();
      pickerInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
  };

  const judges = [...judgesRef.current.values()];
  const onlineJudges = judges.filter((j) => j.conn);
  const { judgeCount, xCount } = counts();
  const needed = judgeCount > 0 ? Math.ceil(judgeCount * LOSE_THRESHOLD) : 0;
  const status = statusRef.current;
  const hasVoted = (j: Judge) => status !== "idle" && j.votedRound === roundRef.current;

  return (
    <main className="host">
      <header className="host-header">
        <h1 className="logo">
          KARAOKE <BigX state="on" className="logo-x" />
        </h1>
        {titleRef.current && status !== "idle" && (
          <p className="now-playing">♪ {titleRef.current}</p>
        )}
        {!soundOn && (
          <button type="button" className="sound-hint pulse">
            Click anywhere to turn sound on
          </button>
        )}
      </header>

      <div className="host-grid">
        <section className="stage">
          <div
            ref={screenRef}
            className={`screen screen-frame ${isFull ? "is-full" : ""} ${pseudoFull ? "is-pseudo-full" : ""}`}
          >
            <div className="video-box">
              {/* The YouTube API replaces the inner div with an iframe. */}
              <div className="player-mount">
                <div ref={playerElRef} />
              </div>

              {status === "idle" && !playerRef.current && (
                <div className="player-placeholder">
                  <p className="placeholder-title">{nextSong ? "READY TO SING" : "CHOOSE YOUR SONG"}</p>
                  {nextSong ? (
                    <button type="button" className="btn" onClick={playNext}>
                      PLAY FIRST SONG
                    </button>
                  ) : (
                    <p className="muted">Search or paste a YouTube link below</p>
                  )}
                </div>
              )}
              {status === "lost" && (
                <div className="overlay overlay-lost">
                  <BigX state="on" className="overlay-x" />
                  <h2>ELIMINATED</h2>
                  <p>The judges have spoken!</p>
                  <button type="button" className="btn" onClick={nextSong ? playNext : pickAnother}>
                    {nextSong ? "NEXT SONG" : "PICK ANOTHER SONG"}
                  </button>
                  {nextSong?.title && <p className="overlay-next">Up next: {nextSong.title}</p>}
                </div>
              )}
              {status === "survived" && (
                <div className="overlay overlay-survived">
                  <h2>YOU'RE THROUGH!</h2>
                  <p>The judges let you finish the song.</p>
                  <button type="button" className="btn btn-gold" onClick={nextSong ? playNext : pickAnother}>
                    NEXT SONG
                  </button>
                  {nextSong?.title && <p className="overlay-next">Up next: {nextSong.title}</p>}
                </div>
              )}
            </div>

            {isFull && (
              <div className="hud">
                <span className="hud-title">{titleRef.current ? `♪ ${titleRef.current}` : ""}</span>
                {judgeCount > 0 && (
                  <span className="hud-count">
                    {xCount}/{judgeCount} X · {needed} TO LOSE
                  </span>
                )}
              </div>
            )}

            {arrival && (
              <div key={arrival.key} className="arrival" role="status">
                <BigX state="off" className="arrival-x" />
                <div className="arrival-text">
                  <span className="arrival-label">New judge</span>
                  <span className="arrival-name">{arrival.name}</span>
                </div>
              </div>
            )}

            <button
              type="button"
              className="fs-btn"
              onClick={toggleFullscreen}
              aria-label={isFull ? "Exit fullscreen" : "Fullscreen"}
              title={isFull ? "Exit fullscreen (F)" : "Fullscreen (F)"}
            >
              <FullscreenIcon exit={isFull} />
            </button>

            <div className="x-bar" aria-label={`${xCount} of ${judgeCount} judges pressed X`}>
              {onlineJudges.length === 0 ? (
                <span className="x-bar-empty">Waiting for judges to scan the QR…</span>
              ) : (
                onlineJudges.map((j) => (
                  <div
                    key={`${j.id}-${hasVoted(j)}`}
                    className={`x-slot ${hasVoted(j) ? "on" : ""} ${arrival?.id === j.id ? "fresh" : ""}`}
                  >
                    <BigX state={hasVoted(j) ? "on" : "off"} />
                    <span className="x-name">{j.name}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {videoError && <p className="error">{videoError}</p>}
          <SongPicker
            onSelect={selectVideo}
            onAdd={addToPlaylist}
            addedIds={new Set(playlist.map((s) => s.id))}
            inputRef={pickerInputRef}
          />
        </section>

        <aside className="sidebar">
          <div className="panel qr-card">
            <h2>Scan to judge</h2>
            {joinUrl ? (
              <>
                <div className="qr">
                  <QRCodeSVG value={joinUrl} size={200} marginSize={1} />
                </div>
                <p className="room-code">
                  Room <strong>{roomCode}</strong>
                </p>
                <a className="join-link" href={joinUrl} target="_blank" rel="noreferrer">
                  {joinUrl.replace(/^https?:\/\//, "")}
                </a>
              </>
            ) : (
              <p className="muted pulse">{peerError ?? "Opening room…"}</p>
            )}
            {peerError && joinUrl && <p className="error">{peerError}</p>}
          </div>

          <div className="panel">
            <h2>Playlist · {playlist.length}</h2>
            {nextSong ? (
              <>
                <ol className="playlist">
                  {playlist.map((song) => (
                    <li key={song.key}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={thumbnailUrl(song.id)} alt="" />
                      <span className="playlist-title">{song.title ?? "YouTube video"}</span>
                      <button
                        type="button"
                        className="playlist-remove"
                        onClick={() => removeFromPlaylist(song.key)}
                        aria-label={`Remove ${song.title ?? "song"} from playlist`}
                        title="Remove"
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ol>
                <button type="button" className="btn" onClick={playNext}>
                  {status === "playing" ? "Skip to next" : "Play next song"}
                </button>
              </>
            ) : (
              <p className="muted">No songs lined up. Add some with “+ Playlist”.</p>
            )}
          </div>

          <div className="panel">
            <h2>Judges · {judgeCount}</h2>
            {judgeCount > 0 && (
              <p className="muted">
                {xCount}/{judgeCount} X — {needed} needed to eliminate ({Math.round(LOSE_THRESHOLD * 100)}%)
              </p>
            )}
            {judges.length === 0 && <p className="muted">No judges yet.</p>}
            <ul className="judge-list">
              {judges.map((j) => (
                <li key={j.id} className={`${j.conn ? "" : "offline"} ${arrival?.id === j.id ? "fresh" : ""}`}>
                  <span>{j.name}</span>
                  {j.conn ? (
                    <BigX state={hasVoted(j) ? "on" : "dim"} className="judge-list-x" />
                  ) : (
                    <span className="muted">offline</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </main>
  );
}

function FullscreenIcon({ exit }: { exit: boolean }) {
  const d = exit
    ? "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"
    : "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5";
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SongPicker({
  onSelect,
  onAdd,
  addedIds,
  inputRef,
}: {
  onSelect: (id: string, title?: string) => void;
  onAdd: (id: string, title?: string) => void;
  addedIds: Set<string>;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<VideoResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pastedId = parseYouTubeId(query);

  const clear = () => {
    setQuery("");
    setResults([]);
    setMessage(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = query.trim();
    if (!text) return;

    // A pasted link or video id plays immediately.
    if (pastedId) {
      onSelect(pastedId);
      clear();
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
          ref={inputRef}
          className="field"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a song or paste a YouTube link"
          aria-label="Search a song or paste a YouTube link"
        />
        {pastedId && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              onAdd(pastedId);
              clear();
            }}
          >
            + Playlist
          </button>
        )}
        <button type="submit" className="btn" disabled={loading}>
          {loading ? "…" : "Sing"}
        </button>
      </form>
      {message && <p className="muted">{message}</p>}
      {results.length > 0 && (
        <ul className="results">
          {results.map((r) => (
            <li key={r.id} className="panel result-card">
              <button
                type="button"
                className="result-play"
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
              {/* Results stay open after adding so several songs can be lined up. */}
              <button
                type="button"
                className="btn btn-ghost result-add"
                disabled={addedIds.has(r.id)}
                onClick={() => onAdd(r.id, r.title)}
                aria-label={`Add ${r.title} to playlist`}
              >
                {addedIds.has(r.id) ? "✓ In playlist" : "+ Playlist"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

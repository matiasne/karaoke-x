"use client";

import { useEffect, useRef, useState } from "react";
import { useScreenConnection } from "@/lib/connection";
import {
  LOSE_THRESHOLD,
  type RemoteCommand,
  type RemoteDenied,
  type RemoteMessage,
  type RemoteState,
} from "@/lib/protocol";
import {
  SINGER_NAME_MAX,
  songLabel,
  withoutSong,
  withSinger,
  withSongAt,
  type PlaylistSong,
} from "@/lib/playlist";
import { scoreStyle } from "@/lib/score";
import { parseYouTubeId, searchVideos, type VideoResult } from "@/lib/youtube";
import { BigX } from "@/components/BigX";
import { Playlist } from "@/components/Playlist";

// The host's remote: a phone that runs the show on the host screen (app/page.tsx). The screen
// keeps the game and the playlist. This page shows what the screen sends and tells it what to do.

// What the link to the remote carries: the room, and the key that lets this phone in.
type RemoteLink = { room: string; key: string };

// The buttons for the song on stage change places as the song moves on, so the second tap of a
// double tap could land on another one. It would skip a song just started, or a score just
// shown. After a tap on one of them, the next tap waits this long.
const STAGE_TAP_PAUSE_MS = 1000;

export default function RemotePage() {
  // Unset until the link has been read, and null if it is not a link to a remote.
  const [link, setLink] = useState<RemoteLink | null>();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const room = params.get("room");
    const key = params.get("key");
    setLink(room && key ? { room, key } : null);
  }, []);

  if (!link) {
    return (
      <Notice>{link === null && "Open the remote from the karaoke screen: Remote, then Show code."}</Notice>
    );
  }

  return <RemoteControls room={link.room} remoteKey={link.key} />;
}

// A page with nothing to work yet: the logo, and a word on why.
function Notice({ children }: { children: React.ReactNode }) {
  return (
    <main className="judge">
      <h1 className="logo">
        KARAOKE <BigX state="on" className="logo-x" />
      </h1>
      {children && <p className="judge-status">{children}</p>}
    </main>
  );
}

function RemoteControls({ room, remoteKey }: { room: string; remoteKey: string }) {
  const [state, setState] = useState<RemoteState | null>(null);
  // The screen did not take this phone's key.
  const [denied, setDenied] = useState(false);
  // The number of the last command sent. What the screen said before it carried that command
  // out is old news, and would undo on this phone what the host just did.
  const seqRef = useRef(0);
  const stageTapAtRef = useRef(0);

  const { connState, send } = useScreenConnection<RemoteState | RemoteDenied, RemoteMessage>(
    room,
    () => {
      // Each connection numbers its commands from 1.
      seqRef.current = 0;
      send({ type: "remote-hello", key: remoteKey });
    },
    (msg) => {
      if (msg.type === "remote-denied") setDenied(true);
      else if (msg.seq >= seqRef.current) setState(msg);
    },
  );

  if (denied) return <Notice>This link no longer works. Open the remote again from the karaoke screen.</Notice>;

  const connected = connState === "connected" && !!state;
  let statusText: string | null = null;
  if (connState === "not-found") statusText = "Room not found — is the karaoke screen open?";
  else if (connState === "unreachable") statusText = "Can't reach the screen. Try switching between Wi-Fi and mobile data.";
  else if (connState === "unsupported") statusText = "This browser can't run the remote. Open the link in Safari or Chrome.";
  else if (!connected) statusText = "Connecting to the karaoke screen…";

  if (!state) return <Notice>{statusText}</Notice>;

  // Sends a command to the screen. `change` is what the command does to the playlist. This phone
  // makes the change to its own copy at once, and the screen's copy takes its place when it arrives.
  const run = (command: RemoteCommand, change?: (list: PlaylistSong[]) => PlaylistSong[]) => {
    if (!connected) return;
    send({ ...command, seq: ++seqRef.current });
    if (change) setState((s) => s && { ...s, playlist: change(s.playlist) });
  };

  const { mode, status, judgeCount, xCount, scoreCount, total, playlist } = state;
  const playing = status === "playing";
  const next = playlist.at(0);
  const needed = Math.ceil(judgeCount * LOSE_THRESHOLD);
  // Score mode keeps the final score secret until the host asks to see it.
  const scored = mode === "score" && status === "survived";
  const toReveal = scored && total === null;

  let verdict: string;
  if (status === "lost") verdict = "Eliminated. The judges have spoken!";
  else if (status === "survived" && mode === "x") verdict = "Song over. The judges let it finish.";
  else if (scored && total !== null) verdict = "Final score";
  else if (judgeCount === 0) verdict = "No judges yet.";
  else if (mode === "x") verdict = `${xCount}/${judgeCount} X — ${needed} needed to eliminate`;
  else verdict = `${scoreCount}/${judgeCount} judges scored`;

  // A tap on one of the buttons for the song on stage.
  const stageTap = (command: RemoteCommand) => {
    const now = Date.now();
    if (now - stageTapAtRef.current < STAGE_TAP_PAUSE_MS) return;
    stageTapAtRef.current = now;
    run(command);
  };

  const addSong = (id: string, title: string | null, singer: string) => {
    // The screen gives the song its key. Until its copy arrives, the song goes by a key of its own.
    const key = -(seqRef.current + 1);
    run({ type: "add", id, title, singer }, (list) => [...list, { key, id, title, singer }]);
  };

  return (
    <main className="remote">
      <header className="remote-header">
        <h1 className="logo">
          KARAOKE <BigX state="on" className="logo-x" />
        </h1>
        <p className="remote-tag">Remote</p>
      </header>
      {statusText && <p className="remote-status pulse">{statusText}</p>}

      {/* Away from the screen nothing here would do anything, so it all switches off. */}
      <fieldset className="remote-controls" disabled={!connected}>
        <section className="panel">
          <h2>On stage</h2>
          {status === "idle" ? (
            state.error ? (
              <p className="error">{state.error}</p>
            ) : (
              <p className="muted">No song on the screen yet.</p>
            )
          ) : (
            <>
              <p className="remote-song">♪ {songLabel(state.singer, state.title) || "YouTube video"}</p>
              <p className="muted">{verdict}</p>
            </>
          )}
          {scored && total !== null && (
            <p className="remote-total" style={scoreStyle(judgeCount > 0 ? total / judgeCount : 0)}>
              {total}
            </p>
          )}
          {!state.soundOn && (
            <p className="remote-warning">
              Click once anywhere on the karaoke screen. Until then its browser may not start a song.
            </p>
          )}

          {playing && mode === "score" && (
            <button type="button" className="btn" onClick={() => stageTap({ type: "stop" })}>
              Stop & show score
            </button>
          )}
          {toReveal && (
            <button type="button" className="btn btn-gold" onClick={() => stageTap({ type: "reveal" })}>
              Show final score
            </button>
          )}
          {next && (
            <>
              {/* The main button while nothing else is left to do with the song on stage. */}
              <button
                type="button"
                className={`btn ${playing || toReveal ? "btn-ghost" : ""}`}
                onClick={() => stageTap({ type: "play", key: next.key })}
              >
                {playing ? "Skip to next" : "Play next song"}
              </button>
              <p className="muted">Up next: {songLabel(next.singer, next.title) || "YouTube video"}</p>
            </>
          )}

          <div className="remote-switches">
            <div className="mode-switch" role="group" aria-label="Game mode">
              <span>Mode</span>
              <button type="button" aria-pressed={mode === "x"} onClick={() => run({ type: "mode", mode: "x" })}>
                X
              </button>
              <button
                type="button"
                aria-pressed={mode === "score"}
                onClick={() => run({ type: "mode", mode: "score" })}
              >
                Score
              </button>
            </div>
            <div className="mode-switch" role="group" aria-label="Leaderboard on the screen">
              <span>Leaderboard</span>
              <button
                type="button"
                aria-pressed={!state.boardOpen}
                onClick={() => run({ type: "board", open: false })}
              >
                Off
              </button>
              <button
                type="button"
                aria-pressed={state.boardOpen}
                onClick={() => run({ type: "board", open: true })}
              >
                On
              </button>
            </div>
          </div>
        </section>

        <section className="panel">
          <h2>Playlist · {playlist.length}</h2>
          {next ? (
            <Playlist
              songs={playlist}
              onMove={(key, to) => run({ type: "move", key, to }, (list) => withSongAt(list, key, to))}
              onRemove={(key) => run({ type: "remove", key }, (list) => withoutSong(list, key))}
              onSinger={(key, singer) => run({ type: "singer", key, singer }, (list) => withSinger(list, key, singer))}
            />
          ) : (
            <p className="muted">No songs lined up. Add some below.</p>
          )}
        </section>

        <section className="panel">
          <h2>Add a song</h2>
          <AddSong addedIds={new Set(playlist.map((s) => s.id))} onAdd={addSong} />
        </section>
      </fieldset>
    </main>
  );
}

// Finds a song, by search or from a pasted link, and puts it at the end of the playlist.
function AddSong({
  addedIds,
  onAdd,
}: {
  addedIds: Set<string>;
  onAdd: (id: string, title: string | null, singer: string) => void;
}) {
  const [query, setQuery] = useState("");
  // Who sings the next song added here. It goes with one song, then the box empties for the next singer.
  const [singer, setSinger] = useState("");
  const [results, setResults] = useState<VideoResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pastedId = parseYouTubeId(query);

  const add = (id: string, title: string | null) => {
    onAdd(id, title, singer);
    setSinger("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = query.trim();
    if (!text) return;

    // A pasted link or video id needs no search. The screen looks up its title.
    if (pastedId) {
      add(pastedId, null);
      setQuery("");
      setResults([]);
      setMessage("Added to the playlist.");
      return;
    }

    setLoading(true);
    setMessage(null);
    const found = await searchVideos(text);
    setResults(found.results);
    setMessage(found.message);
    setLoading(false);
  };

  return (
    <>
      <form onSubmit={submit} className="remote-add">
        <input
          className="field remote-query"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a song or paste a YouTube link"
          aria-label="Search a song or paste a YouTube link"
          enterKeyHint="search"
        />
        <input
          className="field"
          value={singer}
          maxLength={SINGER_NAME_MAX}
          onChange={(e) => setSinger(e.target.value)}
          placeholder="Singer (optional)"
          aria-label="Who sings it (optional)"
        />
        <button type="submit" className="btn" disabled={loading}>
          {loading ? "…" : pastedId ? "+ Playlist" : "Search"}
        </button>
      </form>
      {message && <p className="muted">{message}</p>}
      {results.length > 0 && (
        <>
          <ul className="remote-results" aria-label="Search results">
            {results.map((r) => (
              <li key={r.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.thumbnail} alt="" />
                <span className="playlist-text">
                  <span className="playlist-title">{r.title}</span>
                  <span className="result-channel">{r.channel}</span>
                </span>
                {/* Results stay open after adding so several songs can be lined up. */}
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={addedIds.has(r.id)}
                  onClick={() => add(r.id, r.title)}
                  aria-label={`Add ${r.title} to playlist`}
                >
                  {addedIds.has(r.id) ? "✓ Added" : "+ Add"}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="playlist-more" onClick={() => setResults([])}>
            Close results
          </button>
        </>
      )}
    </>
  );
}

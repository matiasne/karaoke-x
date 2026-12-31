"use client";

import { useEffect, useRef, useState } from "react";
import type { DataConnection, Peer } from "peerjs";
import { fetchIceConfig } from "@/lib/ice";
import { PEER_PREFIX, type HostMessage, type JudgeMessage } from "@/lib/protocol";
import { clampScore, MAX_SCORE, scoreStyle } from "@/lib/score";
import { playBuzzer, unlockAudio } from "@/lib/buzzer";
import { BigX } from "@/components/BigX";

type ConnState = "connecting" | "connected" | "reconnecting" | "not-found" | "unreachable" | "unsupported";

// A try that has not connected after this long is given up, and the next one starts.
const CONNECT_TIMEOUT_MS = 15000;

// The pause between two tries.
const RETRY_MS = 2000;

// A score and the round it was given in.
type RoundScore = { round: number; value: number };

// While a judge drags the score bar, the host gets the new score at most this often.
const SCORE_SEND_MS = 80;

function getJudgeId() {
  try {
    let id = localStorage.getItem("karaoke-x-judge-id");
    if (!id) {
      id = Math.random().toString(36).slice(2) + Date.now().toString(36);
      localStorage.setItem("karaoke-x-judge-id", id);
    }
    return id;
  } catch {
    return Math.random().toString(36).slice(2);
  }
}

function getSavedName() {
  try {
    return localStorage.getItem("karaoke-x-judge-name") ?? "";
  } catch {
    return "";
  }
}

export default function JudgePage() {
  const [room, setRoom] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    setRoom(new URLSearchParams(window.location.search).get("room"));
    setName(getSavedName());
  }, []);

  if (room === null) {
    return (
      <main className="judge">
        <h1 className="logo">
          KARAOKE <BigX state="on" className="logo-x" />
        </h1>
        <p className="judge-status">Scan the QR code on the karaoke screen to join.</p>
      </main>
    );
  }

  if (!joined) {
    return (
      <main className="judge">
        <h1 className="logo">
          KARAOKE <BigX state="on" className="logo-x" />
        </h1>
        <form
          className="join-form panel"
          onSubmit={(e) => {
            e.preventDefault();
            unlockAudio(); // tapping Join unlocks sound on mobile
            try {
              localStorage.setItem("karaoke-x-judge-name", name.trim());
            } catch {}
            setJoined(true);
          }}
        >
          <label htmlFor="name">Your judge name</label>
          <input
            id="name"
            className="field"
            value={name}
            maxLength={24}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Simon"
            autoFocus
          />
          <button type="submit" className="btn">Take your seat</button>
        </form>
      </main>
    );
  }

  return <JudgeControls room={room} name={name.trim() || "Judge"} />;
}

function JudgeControls({ room, name }: { room: string; name: string }) {
  const [connState, setConnState] = useState<ConnState>("connecting");
  const [state, setState] = useState<HostMessage | null>(null);
  const [voted, setVoted] = useState(false);
  // The score this judge set, kept here so the bar follows the finger without waiting for the host.
  // The ref holds the same value for the callbacks that outlive a render.
  const [myScore, setMyScore] = useState<RoundScore | null>(null);
  const myScoreRef = useRef<RoundScore | null>(null);
  const sendTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const connRef = useRef<DataConnection | null>(null);

  useEffect(() => {
    let peer: Peer | null = null;
    // Either the deadline of the try in progress or the pause before the next one.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    // Counts the tries given up, so a slow one can tell it is no longer wanted.
    let givenUp = 0;
    const judgeId = getJudgeId();

    const dropPeer = () => {
      const old = peer;
      peer = null;
      old?.destroy();
    };

    // Gives up on the try in progress and starts the next one after a pause.
    const retry = (state: ConnState) => {
      if (cancelled) return;
      givenUp++;
      // A connection that fails before it opens never says so, and stays around until it is closed.
      const conn = connRef.current;
      connRef.current = null;
      conn?.close();
      // While the room is missing, the same peer keeps asking for it. After anything else the
      // next try starts clean: the broker may have dropped this peer, or its servers expired.
      if (state !== "not-found") dropPeer();
      setConnState(state);
      clearTimeout(timer);
      timer = setTimeout(connect, RETRY_MS);
    };

    // Each step of a try gets this long: reaching the broker, then reaching the screen.
    const setDeadline = () => {
      clearTimeout(timer);
      timer = setTimeout(() => retry("unreachable"), CONNECT_TIMEOUT_MS);
    };

    const dial = () => {
      if (cancelled || !peer) return;
      setDeadline();
      const conn = peer.connect(PEER_PREFIX + room, { reliable: true });
      connRef.current = conn;

      conn.on("open", () => {
        if (connRef.current !== conn) return;
        clearTimeout(timer);
        setConnState("connected");
        const hello: JudgeMessage = { type: "hello", judgeId, name };
        conn.send(hello);
        // A score set just as the connection dropped may not have arrived, so it goes again.
        // The host ignores it if that round is over.
        if (myScoreRef.current) {
          const score: JudgeMessage = { type: "score", ...myScoreRef.current };
          conn.send(score);
        }
      });
      conn.on("data", (raw) => {
        const msg = raw as HostMessage;
        setState(msg);
        setVoted(msg.voted);
      });
      conn.on("close", () => {
        if (connRef.current === conn) retry("reconnecting");
      });
      // The phone and the screen found no path to each other.
      conn.on("error", (err) => {
        if (connRef.current !== conn || err.type !== "negotiation-failed") return;
        retry(conn.open ? "reconnecting" : "unreachable");
      });
    };

    const openPeer = async () => {
      const mine = givenUp;
      setDeadline();
      const [{ Peer }, config] = await Promise.all([import("peerjs"), fetchIceConfig()]);
      if (cancelled || mine !== givenUp) return;
      const p = new Peer({ config });
      peer = p;
      p.on("open", () => {
        if (peer === p) dial();
      });
      p.on("error", (err) => {
        // Once connected, the phone talks to the screen directly and no longer needs the broker.
        if (peer !== p || connRef.current?.open) return;
        if (err.type === "browser-incompatible") {
          clearTimeout(timer);
          setConnState("unsupported");
        } else retry(err.type === "peer-unavailable" ? "not-found" : "unreachable");
      });
    };

    const connect = () => {
      if (cancelled) return;
      if (peer?.open) return dial();
      dropPeer();
      void openPeer();
    };

    connect();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      peer?.destroy();
    };
  }, [room, name]);

  // Keep the phone screen awake while judging.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = async () => {
      try {
        lock = await navigator.wakeLock?.request("screen");
      } catch {}
    };
    void request();
    const onVisible = () => document.visibilityState === "visible" && void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, []);

  const playing = state?.status === "playing";
  const canPress = connState === "connected" && playing && !voted;
  const isRed = voted && !!state && state.status !== "idle";

  const pressX = () => {
    if (!canPress || !state) return;
    setVoted(true);
    playBuzzer();
    const msg: JudgeMessage = { type: "x", round: state.round };
    connRef.current?.send(msg);
  };

  // Score mode. Scoring opens with the song and stays open after it ends, until the next one starts.
  const scoring = state?.mode === "score";
  const canScore = connState === "connected" && !!state && state.status !== "idle";
  // What this judge set this round, or what the host remembers of it after a reload.
  let score: number | null = null;
  if (state && state.status !== "idle") score = myScore?.round === state.round ? myScore.value : state.score;

  const setScore = (value: number) => {
    if (!canScore || !state) return;
    const next = { round: state.round, value };
    myScoreRef.current = next;
    setMyScore(next);
    // However fast the bar moves, one message goes out per interval, with the latest score.
    sendTimerRef.current ??= setTimeout(() => {
      sendTimerRef.current = undefined;
      if (!myScoreRef.current) return;
      const msg: JudgeMessage = { type: "score", ...myScoreRef.current };
      connRef.current?.send(msg);
    }, SCORE_SEND_MS);
  };

  let statusText: string;
  if (connState === "not-found") statusText = "Room not found — is the karaoke screen open?";
  else if (connState === "unreachable") statusText = "Can't reach the screen. Try switching between Wi-Fi and mobile data.";
  else if (connState === "unsupported") statusText = "This browser can't join. Open the link in Safari or Chrome.";
  else if (connState !== "connected") statusText = "Connecting to the karaoke screen…";
  else if (!state || state.status === "idle") statusText = "Waiting for a song…";
  else if (state.status === "lost") statusText = "Eliminated! Waiting for the next song…";
  else if (scoring && state.status === "survived") statusText = "Song over! Last call for scores";
  else if (scoring) statusText = score === null ? "Slide to score the singer" : "Slide to change your score";
  else if (state.status === "survived") statusText = "They survived! Waiting for the next song…";
  else statusText = voted ? "You pressed X" : "Press X if it's bad!";

  return (
    <main className={`judge ${state?.status === "lost" ? "judge-lost" : ""}`}>
      <p className="judge-name">Judge · {name}</p>
      {playing && state?.title && <p className="now-playing">♪ {state.title}</p>}

      {scoring ? (
        <div className="score-pad" style={scoreStyle(score)}>
          <p className="score-value" aria-hidden="true">
            {score ?? "?"}
          </p>
          <ScoreBar value={score} disabled={!canScore} onChange={setScore} />
          <p className="score-ends" aria-hidden="true">
            <span>0</span>
            <span>{MAX_SCORE}</span>
          </p>
        </div>
      ) : (
        <button
          type="button"
          className={`buzzer ${isRed ? "on" : ""}`}
          onClick={pressX}
          disabled={!canPress}
          aria-pressed={voted}
          aria-label="Press X"
        >
          <BigX key={isRed ? "on" : "off"} state={isRed ? "on" : canPress ? "off" : "dim"} />
        </button>
      )}

      <p className="judge-status">{statusText}</p>
      {connState === "connected" && state && state.status !== "idle" && (
        <p className="judge-count">
          {scoring ? (
            <>
              {state.scoreCount}/{state.judgeCount} judges scored
              {state.total !== null && ` · total ${state.total}`}
            </>
          ) : (
            <>
              {state.xCount}/{state.judgeCount} judges pressed X
            </>
          )}
        </p>
      )}
    </main>
  );
}

// How far each key moves the score bar.
const SCORE_KEYS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowDown: -1,
  ArrowRight: 1,
  ArrowUp: 1,
  PageDown: -10,
  PageUp: 10,
  Home: -MAX_SCORE,
  End: MAX_SCORE,
};

// The bar a judge scores on: red at 0, green at the top. A press anywhere on it sets
// the score there, and a drag follows the finger.
function ScoreBar({
  value,
  disabled,
  onChange,
}: {
  value: number | null;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onChange(clampScore(((e.clientX - box.left) / box.width) * MAX_SCORE));
  };

  return (
    <div
      className="score-scale score-bar"
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Your score"
      aria-valuemin={0}
      aria-valuemax={MAX_SCORE}
      aria-valuenow={value ?? undefined}
      aria-valuetext={value === null ? "No score yet" : undefined}
      aria-disabled={disabled}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => {
        if (!disabled && e.currentTarget.hasPointerCapture(e.pointerId)) pick(e);
      }}
      onKeyDown={(e) => {
        const step = SCORE_KEYS[e.key];
        if (disabled || step === undefined) return;
        e.preventDefault();
        // The first key press starts from the middle of the bar.
        onChange(clampScore((value ?? MAX_SCORE / 2) + step));
      }}
    >
      {value !== null && <span className="score-bar-thumb" />}
    </div>
  );
}

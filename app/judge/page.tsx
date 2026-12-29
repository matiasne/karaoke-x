"use client";

import { useEffect, useRef, useState } from "react";
import type { DataConnection, Peer } from "peerjs";
import { PEER_PREFIX, type HostMessage, type JudgeMessage } from "@/lib/protocol";
import { clampScore, MAX_SCORE, scoreStyle } from "@/lib/score";
import { playBuzzer, unlockAudio } from "@/lib/buzzer";
import { BigX } from "@/components/BigX";

type ConnState = "connecting" | "connected" | "reconnecting" | "not-found";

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
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const judgeId = getJudgeId();

    const connect = () => {
      if (cancelled || !peer || peer.destroyed) return;
      if (peer.disconnected) peer.reconnect();
      const conn = peer.connect(PEER_PREFIX + room, { reliable: true });
      connRef.current = conn;

      conn.on("open", () => {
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
        if (cancelled || connRef.current !== conn) return;
        setConnState("reconnecting");
        retryTimer = setTimeout(connect, 2000);
      });
    };

    const start = async () => {
      const { Peer } = await import("peerjs");
      if (cancelled) return;
      peer = new Peer();
      peer.on("open", connect);
      peer.on("error", (err) => {
        if (cancelled) return;
        if (err.type === "peer-unavailable") setConnState("not-found");
        else setConnState("reconnecting");
        clearTimeout(retryTimer);
        retryTimer = setTimeout(connect, 3000);
      });
    };

    void start();
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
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
              {state.average !== null && ` · average ${state.average}`}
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

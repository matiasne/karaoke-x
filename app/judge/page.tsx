"use client";

import { useEffect, useRef, useState } from "react";
import type { DataConnection, Peer } from "peerjs";
import { PEER_PREFIX, type HostMessage, type JudgeMessage } from "@/lib/protocol";
import { playBuzzer, unlockAudio } from "@/lib/buzzer";
import { BigX } from "@/components/BigX";

type ConnState = "connecting" | "connected" | "reconnecting" | "not-found";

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

  return <JudgeButton room={room} name={name.trim() || "Judge"} />;
}

function JudgeButton({ room, name }: { room: string; name: string }) {
  const [connState, setConnState] = useState<ConnState>("connecting");
  const [state, setState] = useState<HostMessage | null>(null);
  const [voted, setVoted] = useState(false);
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

  let statusText: string;
  if (connState === "not-found") statusText = "Room not found — is the karaoke screen open?";
  else if (connState !== "connected") statusText = "Connecting to the karaoke screen…";
  else if (!state || state.status === "idle") statusText = "Waiting for a song…";
  else if (state.status === "lost") statusText = "Eliminated! Waiting for the next song…";
  else if (state.status === "survived") statusText = "They survived! Waiting for the next song…";
  else statusText = voted ? "You pressed X" : "Press X if it's bad!";

  return (
    <main className={`judge ${state?.status === "lost" ? "judge-lost" : ""}`}>
      <p className="judge-name">Judge · {name}</p>
      {playing && state?.title && <p className="now-playing">♪ {state.title}</p>}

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

      <p className="judge-status">{statusText}</p>
      {connState === "connected" && state && state.status !== "idle" && (
        <p className="judge-count">
          {state.xCount}/{state.judgeCount} judges pressed X
        </p>
      )}
    </main>
  );
}

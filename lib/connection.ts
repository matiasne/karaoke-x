// How a phone reaches the host screen and stays with it. The judges' page and the host's remote
// both connect this way.

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { DataConnection, Peer } from "peerjs";
import { fetchIceConfig } from "./ice";
import { PEER_PREFIX } from "./protocol";

export type ConnState = "connecting" | "connected" | "reconnecting" | "not-found" | "unreachable" | "unsupported";

// A try that has not connected after this long is given up, and the next one starts.
const CONNECT_TIMEOUT_MS = 15000;

// The pause between two tries.
const RETRY_MS = 2000;

// Connects to the screen of a room, and connects again whenever the connection is lost.
// `onOpen` runs each time a connection opens, for the phone to say who it is. `onMessage` gets
// what the screen sends. `send` drops a message while there is no connection.
export function useScreenConnection<In, Out>(room: string, onOpen: () => void, onMessage: (msg: In) => void) {
  const [connState, setConnState] = useState<ConnState>("connecting");
  const connRef = useRef<DataConnection | null>(null);
  // The connection is set up once, and these always run the page's callbacks as they are now.
  const opened = useEffectEvent(onOpen);
  const received = useEffectEvent(onMessage);

  useEffect(() => {
    let peer: Peer | null = null;
    // Either the deadline of the try in progress or the pause before the next one.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    // Counts the tries given up, so a slow one can tell it is no longer wanted.
    let givenUp = 0;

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
        opened();
      });
      conn.on("data", (raw) => received(raw as In));
      conn.on("close", () => {
        if (connRef.current === conn) retry("reconnecting");
      });
      // The phone and the screen found no path to each other.
      conn.on("error", (err) => {
        if (connRef.current !== conn || err.type !== "negotiation-failed") return;
        retry(conn.open ? "reconnecting" : "unreachable");
      });
      // A screen that goes away without a word, like one whose tab is closed, is never reported
      // closed by PeerJS in Chrome. The connection under it does say that it failed.
      const link = conn.peerConnection;
      link.addEventListener("connectionstatechange", () => {
        if (connRef.current !== conn || link.connectionState !== "failed") return;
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
  }, [room]);

  const send = useCallback((msg: Out) => {
    if (connRef.current?.open) connRef.current.send(msg);
  }, []);

  return { connState, send };
}

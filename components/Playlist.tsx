"use client";

import { useRef, useState } from "react";
import { SINGER_NAME_MAX, type PlaylistSong } from "@/lib/playlist";
import { thumbnailUrl } from "@/lib/youtube";

// The songs waiting their turn, on the host screen and on the host's remote. Each one can be
// dragged to another place, removed, and given a singer.

// How many upcoming songs the playlist shows until it is expanded.
const PLAYLIST_PREVIEW = 4;

// How far the pointer travels before a press on a song turns into a drag.
const DRAG_START_PX = 5;

// A press on a song. It becomes a drag once the pointer moves far enough.
type SongPress = {
  pointerId: number;
  key: number;
  from: number;
  to: number;
  startY: number;
  // Where each song sat when the drag started; unset until then.
  rows?: { top: number; height: number }[];
  gap: number;
};

// What the list needs to draw a drag in progress.
type SongDrag = {
  key: number;
  from: number;
  to: number; // where the song lands if dropped now
  dy: number;
  shift: number; // how far the songs in between slide to make room
};

export function Playlist({
  songs,
  onMove,
  onRemove,
  onSinger,
}: {
  songs: PlaylistSong[];
  onMove: (key: number, to: number) => void;
  onRemove: (key: number) => void;
  onSinger: (key: number, singer: string) => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  const pressRef = useRef<SongPress | null>(null);
  const [drag, setDrag] = useState<SongDrag | null>(null);
  const [expanded, setExpanded] = useState(false);
  // The songs on screen are always the front of the queue, so their positions match `songs`.
  const shown = expanded ? songs : songs.slice(0, PLAYLIST_PREVIEW);
  // A drag is void if its song has moved on its own, e.g. the song above started playing.
  const isCurrent = (d: { key: number; from: number }) => songs[d.from]?.key === d.key;
  const active = drag && isCurrent(drag) ? drag : null;

  const onPointerDown = (e: React.PointerEvent<HTMLLIElement>, key: number, index: number) => {
    const target = e.target as Element;
    // A press on the singer's name is for typing in it, not for dragging the song.
    if (pressRef.current || e.button !== 0 || target.closest(".playlist-remove, .playlist-singer")) return;
    // A finger on a song scrolls the page, so touch drags start from the grip only.
    if (e.pointerType !== "mouse" && !target.closest(".playlist-grip")) return;
    pressRef.current = { pointerId: e.pointerId, key, from: index, to: index, startY: e.pageY, gap: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLLIElement>) => {
    const press = pressRef.current;
    const list = listRef.current;
    if (!press || press.pointerId !== e.pointerId || !list) return;
    let dy = e.pageY - press.startY;

    if (!press.rows) {
      if (Math.abs(dy) < DRAG_START_PX) return;
      press.rows = Array.from(list.children, (el) => {
        const { top, height } = el.getBoundingClientRect();
        return { top: top + window.scrollY, height };
      });
      press.gap = parseFloat(getComputedStyle(list).rowGap) || 0;
    }
    const rows = press.rows;
    const row = rows.at(press.from);
    const first = rows.at(0);
    const last = rows.at(-1);
    if (!row || !first || !last) return;

    // Keep the song inside the list.
    dy = Math.max(first.top - row.top, Math.min(dy, last.top + last.height - row.top - row.height));
    // It takes a neighbour's place once its leading edge passes that neighbour's middle.
    const top = row.top + dy;
    const bottom = top + row.height;
    const passedBelow = rows.filter((r, i) => i > press.from && r.top + r.height / 2 < bottom).length;
    const passedAbove = rows.filter((r, i) => i < press.from && r.top + r.height / 2 > top).length;
    press.to = press.from + passedBelow - passedAbove;
    setDrag({ key: press.key, from: press.from, to: press.to, dy, shift: row.height + press.gap });
  };

  const endPress = (e: React.PointerEvent<HTMLLIElement>, drop: boolean) => {
    const press = pressRef.current;
    if (press?.pointerId !== e.pointerId) return;
    pressRef.current = null;
    setDrag(null);
    if (drop && press.rows && isCurrent(press)) onMove(press.key, press.to);
  };

  // Keyboard version of the drag: the arrow keys move the focused song.
  const onGripKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, key: number, index: number) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault(); // keep the page from scrolling
    const to = index + (e.key === "ArrowUp" ? -1 : 1);
    if (to < 0 || to >= shown.length) return;
    onMove(key, to);
    // Moving the song in the list can make its grip lose focus.
    const grip = e.currentTarget;
    requestAnimationFrame(() => grip.focus());
  };

  return (
    <>
      <ol ref={listRef} className={`playlist ${active ? "is-sorting" : ""}`}>
        {shown.map((song, i) => {
          let offset = 0;
          if (active) {
            if (i === active.from) offset = active.dy;
            else if (i > active.from && i <= active.to) offset = -active.shift;
            else if (i < active.from && i >= active.to) offset = active.shift;
          }
          // The songs around the dragged one slide to their offsets. Each song carries the slide
          // itself, so on the drop it loses the slide and its offset together and lands at once.
          const dragClass = active?.from === i ? "dragging" : "sliding";
          return (
            <li
              key={song.key}
              className={active ? dragClass : undefined}
              style={offset ? { transform: `translateY(${offset}px)` } : undefined}
              onPointerDown={(e) => onPointerDown(e, song.key, i)}
              onPointerMove={onPointerMove}
              onPointerUp={(e) => endPress(e, true)}
              onPointerCancel={(e) => endPress(e, false)}
            >
              <button
                type="button"
                className="playlist-grip"
                onKeyDown={(e) => onGripKeyDown(e, song.key, i)}
                aria-label={`Reorder ${song.title ?? "song"}: drag it, or press the up and down arrow keys`}
                title="Drag to reorder"
              >
                <GripIcon />
              </button>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={thumbnailUrl(song.id)} alt="" draggable={false} />
              <span className="playlist-text">
                <span className="playlist-title">{song.title ?? "YouTube video"}</span>
                <input
                  className="playlist-singer"
                  value={song.singer}
                  maxLength={SINGER_NAME_MAX}
                  onChange={(e) => onSinger(song.key, e.target.value)}
                  placeholder="Add singer"
                  aria-label={`Who sings ${song.title ?? "this song"}`}
                />
              </span>
              <button
                type="button"
                className="playlist-remove"
                onClick={() => onRemove(song.key)}
                aria-label={`Remove ${song.title ?? "song"} from playlist`}
                title="Remove"
              >
                ×
              </button>
            </li>
          );
        })}
      </ol>
      {songs.length > PLAYLIST_PREVIEW && (
        <button
          type="button"
          className="playlist-more"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
        >
          {expanded ? "Show less ▴" : `Show ${songs.length - shown.length} more ▾`}
        </button>
      )}
    </>
  );
}

function GripIcon() {
  return (
    <svg viewBox="0 0 10 16" aria-hidden="true">
      <path
        d="M3 3h.01M7 3h.01M3 8h.01M7 8h.01M3 13h.01M7 13h.01"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

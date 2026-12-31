// The songs waiting their turn. The list lives on the host screen. The host's remote keeps a
// copy, and makes the same changes to its copy while the screen catches up.

// No field is optional: the list travels to the remote, and a missing field would arrive as null.
export type PlaylistSong = {
  key: number; // the same video can be added twice
  id: string;
  title: string | null; // a pasted link has none until it is looked up
  singer: string;
};

// The key of a song added from a remote. The screen counts its own keys up from 1, so a remote's
// are negative, and random so that two remotes don't make the same one.
export function remoteSongKey() {
  return -1 - Math.floor(Math.random() * 1e9);
}

// Longest name a singer can have, the same as a judge's.
export const SINGER_NAME_MAX = 24;

// How a song is named on screen: who sings it, if known, and its title.
export function songLabel(singer?: string | null, title?: string | null) {
  return [singer?.trim(), title].filter(Boolean).join(" · ");
}

export function withoutSong(list: PlaylistSong[], key: number) {
  return list.filter((s) => s.key !== key);
}

export function withSinger(list: PlaylistSong[], key: number, singer: string) {
  return list.map((s) => (s.key === key ? { ...s, singer } : s));
}

// The list with one song moved to the place `to`.
export function withSongAt(list: PlaylistSong[], key: number, to: number) {
  const from = list.findIndex((s) => s.key === key);
  if (from < 0 || from === to) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

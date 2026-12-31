// Messages exchanged over the WebRTC data channel between the host screen
// and the phones: the judges' and the host's remote. All game state lives in
// the host's browser — no database.

import type { PlaylistSong } from "./playlist";

export type GameStatus = "idle" | "playing" | "lost" | "survived";

// How the judges judge. "x": enough X's stop the song. "score": each judge gives a score.
export type GameMode = "x" | "score";

export type HostMessage = {
  type: "state";
  mode: GameMode;
  round: number;
  status: GameStatus;
  title: string | null;
  voted: boolean; // has this judge already pressed X this round
  xCount: number;
  judgeCount: number;
  score: number | null; // this judge's score this round, if they gave one
  scoreCount: number; // judges who gave a score this round
  total: number | null; // the sum of those scores; null until the host reveals it
};

export type JudgeMessage =
  | { type: "hello"; judgeId: string; name: string }
  | { type: "x"; round: number }
  | { type: "score"; round: number; value: number };

// --- The host's remote (/host): a phone that works the host screen's controls ---

// What the remote asks the screen to do. A song in the playlist is named by its key. The remote
// makes the key of a song it adds, so it can go on working with the song before the screen answers.
export type RemoteCommand =
  | { type: "add"; key: number; id: string; title: string | null; singer: string }
  | { type: "remove"; key: number }
  | { type: "move"; key: number; to: number }
  | { type: "singer"; key: number; singer: string }
  | { type: "play"; key: number } // start this song
  | { type: "stop" } // score mode: stop the song and show its final score
  | { type: "reveal" } // score mode: show the final score of the song that ended
  | { type: "mode"; mode: GameMode }
  | { type: "board"; open: boolean }; // the leaderboard on the screen

// The remote first says hello with the key from its link, and the screen lets it in if the key
// is right. Its commands are numbered from 1, so the screen can say which ones it has carried out.
export type RemoteMessage = { type: "remote-hello"; key: string } | (RemoteCommand & { seq: number });

// Everything the remote shows. The screen sends it after each change.
export type RemoteState = {
  type: "remote-state";
  seq: number; // the last command from this remote that was carried out; 0 if none
  mode: GameMode;
  status: GameStatus;
  title: string | null;
  singer: string | null;
  xCount: number;
  judgeCount: number;
  scoreCount: number;
  total: number | null; // the sum of the scores; null until the host reveals it
  boardOpen: boolean;
  soundOn: boolean; // the screen has been clicked, so its browser lets a song start with sound
  error: string | null; // why the last song could not be played
  playlist: PlaylistSong[];
};

// The screen's answer to a hello with the wrong key.
export type RemoteDenied = { type: "remote-denied" };

// Fraction of connected judges that must press X to eliminate the singer.
export const LOSE_THRESHOLD = 0.75;

export const PEER_PREFIX = "karaoke-x-";

export function hasLost(xCount: number, judgeCount: number) {
  return judgeCount > 0 && xCount / judgeCount >= LOSE_THRESHOLD;
}

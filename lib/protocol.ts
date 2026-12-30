// Messages exchanged over the WebRTC data channel between the host screen
// and judge phones. All game state lives in the host's browser — no database.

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

// Fraction of connected judges that must press X to eliminate the singer.
export const LOSE_THRESHOLD = 0.75;

export const PEER_PREFIX = "karaoke-x-";

export function hasLost(xCount: number, judgeCount: number) {
  return judgeCount > 0 && xCount / judgeCount >= LOSE_THRESHOLD;
}

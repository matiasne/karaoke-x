// Messages exchanged over the WebRTC data channel between the host screen
// and judge phones. All game state lives in the host's browser — no database.

export type GameStatus = "idle" | "playing" | "lost" | "survived";

export type HostMessage = {
  type: "state";
  round: number;
  status: GameStatus;
  title: string | null;
  voted: boolean; // has this judge already pressed X this round
  xCount: number;
  judgeCount: number;
};

export type JudgeMessage =
  | { type: "hello"; judgeId: string; name: string }
  | { type: "x"; round: number };

// Fraction of connected judges that must press X to eliminate the singer.
export const LOSE_THRESHOLD = 0.75;

export const PEER_PREFIX = "karaoke-x-";

export function hasLost(xCount: number, judgeCount: number) {
  return judgeCount > 0 && xCount / judgeCount >= LOSE_THRESHOLD;
}

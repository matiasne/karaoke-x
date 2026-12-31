# Karaoke X

Karaoke with live judges. The host picks a YouTube karaoke video and judges join from their phones by scanning a QR code. Each judge gets one big X button. Pressing it turns the X from white to red and plays a "wrong answer" buzzer. When **75%** of the connected judges have pressed X, the video stops and the singer is eliminated. Then the host picks another song and every X resets.

## Modes

The **Mode** switch at the top of the host screen picks how the judges judge. It can be changed at any time, even in the middle of a song.

- **X** is the game described above.
- **Score** gives each judge a bar that runs from red to green in place of the X button. Sliding along it sets a score from 0 to 100. The scores stay secret while the song plays: the desk only shows a check mark for each judge who has scored. Nobody is eliminated. The song plays to the end, and then the host clicks **Show final score** to reveal one number, the sum of all the judges' scores. To cut a song short, click **Stop & show score** at the right edge of the video. It stops the song and shows the final score right away, and it works in fullscreen too. Judges can still set or change their score after the song ends, until the next one starts.

## Singers and leaderboard

When you add a song, you can type who will sing it in the **Singer** box next to the search box. The name is optional. For a song already in the playlist, type the name under its title.

The podium button on the judges' desk opens the leaderboard. It adds up each singer's songs and shows their total score, their X's, or both if the night used both modes. A song counts once it ends, and only if it has a singer's name. Songs skipped in the middle don't count. In Score mode a song joins the table after its final score is revealed. The leaderboard lives in the host page, so reloading the page clears it.

## Playlist

Line up songs ahead of time with **+ Playlist**. The button is on every search result, and it appears next to **Sing** when you paste a YouTube link. Search results open in a carousel pinned to the bottom of the page. It stays open while you add songs, and **×** or **Esc** closes it. The songs wait in the Playlist panel, which shows the next four. **Show more** opens the rest. Drag a song up or down to change the order. On a touch screen, drag it by the dots on its left. When a round ends, **Next song** on the screen starts the next one, and it works in fullscreen too. **Skip to next** in the panel moves on in the middle of a song. The playlist lives in the host page, so reloading the page clears it.

## Fullscreen

Click the fullscreen button on the judges' desk (or press **F**) to fill the screen with the video. The judges' X's (or their check marks) stay pinned on top of the video at the bottom. Press **F** or **Esc** to leave.

## How it works (no database)

- The **host's browser is the game server.** All state lives in memory on the host page.
- Judges connect **directly** to the host over WebRTC using [PeerJS](https://peerjs.com). PeerJS's free public broker only introduces the peers. It stores nothing and needs no account.
- Sounds are synthesized with the Web Audio API, so there are no audio files.
- The room code is saved in the host's browser, so the QR code stays the same after a reload and the judges' phones reconnect on their own. The game itself starts over. A second host tab in the same browser gets a room of its own, which lasts until that tab is reloaded.

## Pages

| Route | Who | What |
|---|---|---|
| `/` | Host (TV / laptop) | Song picker, YouTube player, QR code, judge X's or the final score, leaderboard |
| `/judge?room=CODE` | Judges (phones) | Big X button, or the score bar |
| `/api/search` | — | Optional YouTube search proxy |

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. To test judges on a phone, the phone must reach your machine. The easiest way is to deploy to Vercel.

## Deploy to Vercel

1. Push this repo to GitHub.
2. Import it at https://vercel.com/new (the Next.js preset needs no settings).
3. *(Optional)* Add the `YOUTUBE_API_KEY` environment variable to enable in-app search. Create the key in Google Cloud Console and enable **YouTube Data API v3**. Without it, paste any YouTube link or video id into the box.

## Notes

- Some videos block embedding. The app shows a message and you can pick another one.
- iPhones on silent mode mute web audio. Android phones also vibrate on X.
- Change the elimination rule in `lib/protocol.ts` (`LOSE_THRESHOLD`).

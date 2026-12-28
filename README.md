# Karaoke X

Karaoke with live judges. The host picks a YouTube karaoke video and judges join from their phones by scanning a QR code. Each judge gets one big X button. Pressing it turns the X from white to red and plays a "wrong answer" buzzer. When **75%** of the connected judges have pressed X, the video stops and the singer is eliminated. Then the host picks another song and every X resets.

## Playlist

Line up songs ahead of time with **+ Playlist**. The button is on every search result, and it appears next to **Sing** when you paste a YouTube link. The songs wait in the Playlist panel, which shows the next four. **Show more** opens the rest. Drag a song up or down to change the order. On a touch screen, drag it by the dots on its left. When a round ends, **Next song** on the screen starts the next one, and it works in fullscreen too. **Skip to next** in the panel moves on in the middle of a song. The playlist lives in the host page, so reloading the page clears it.

## Fullscreen

Click the fullscreen button on the judges' desk (or press **F**) to fill the screen with the video. The judges' X's stay pinned on top of the video at the bottom. Press **F** or **Esc** to leave.

## How it works (no database)

- The **host's browser is the game server.** All state lives in memory on the host page.
- Judges connect **directly** to the host over WebRTC using [PeerJS](https://peerjs.com). PeerJS's free public broker only introduces the peers. It stores nothing and needs no account.
- Sounds are synthesized with the Web Audio API, so there are no audio files.
- If the host reloads the page, a new room (and QR code) is created and judges need to scan again.

## Pages

| Route | Who | What |
|---|---|---|
| `/` | Host (TV / laptop) | Song picker, YouTube player, QR code, judge X's |
| `/judge?room=CODE` | Judges (phones) | Big X button |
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

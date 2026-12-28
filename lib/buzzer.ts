// A "wrong answer" buzzer synthesized with the Web Audio API, so there are
// no audio files to host. Must first be triggered from a user gesture
// (tap/click) to satisfy mobile autoplay rules.

let ctx: AudioContext | null = null;

function getContext() {
  if (!ctx) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    ctx = new Ctor();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

// Call inside a click handler to make later, non-gesture buzzes audible.
export function unlockAudio() {
  getContext();
}

export function playBuzzer(volume = 0.5) {
  const ac = getContext();
  const now = ac.currentTime;
  const duration = 0.75;

  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.02);
  gain.gain.setValueAtTime(volume, now + duration - 0.1);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  const filter = ac.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 1800;

  filter.connect(gain);
  gain.connect(ac.destination);

  // Two slightly detuned low sawtooths give the classic harsh game-show buzz.
  for (const freq of [110, 116]) {
    const osc = ac.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, now);
    osc.connect(filter);
    osc.start(now);
    osc.stop(now + duration);
  }

  navigator.vibrate?.([120, 60, 220]);
}

// A longer descending "game over" tone for when the singer is eliminated.
export function playGameOver(volume = 0.5) {
  const ac = getContext();
  const now = ac.currentTime;
  const notes = [392, 330, 262, 196];

  notes.forEach((freq, i) => {
    const start = now + i * 0.28;
    const length = i === notes.length - 1 ? 0.9 : 0.25;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume * 0.5, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(start);
    osc.stop(start + length);
  });
}

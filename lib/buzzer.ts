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

// True once a user gesture has unlocked sound. Sounds scheduled before that
// would all fire together at the first click, so callers can skip them.
export function isAudioRunning() {
  return ctx?.state === "running";
}

// A "new judge" sting: a rising whoosh into a bright, shimmering chord.
export function playJudgeJoin(volume = 0.4) {
  const ac = getContext();
  const now = ac.currentTime;
  const hit = now + 0.28;

  // Whoosh: noise through a band-pass filter that sweeps upward.
  const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.4), ac.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const noise = ac.createBufferSource();
  noise.buffer = buffer;
  const sweep = ac.createBiquadFilter();
  sweep.type = "bandpass";
  sweep.Q.value = 1.2;
  sweep.frequency.setValueAtTime(300, now);
  sweep.frequency.exponentialRampToValueAtTime(6000, hit);
  const noiseGain = ac.createGain();
  noiseGain.gain.setValueAtTime(0.0001, now);
  noiseGain.gain.exponentialRampToValueAtTime(volume * 0.6, hit - 0.03);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, hit + 0.1);
  noise.connect(sweep);
  sweep.connect(noiseGain);
  noiseGain.connect(ac.destination);
  noise.start(now);
  noise.stop(hit + 0.12);

  // Chord hit: A major with a fast attack and a long tail that darkens as it fades.
  const tone = ac.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.setValueAtTime(4200, hit);
  tone.frequency.exponentialRampToValueAtTime(900, hit + 1.1);
  const chordGain = ac.createGain();
  chordGain.gain.setValueAtTime(0.0001, hit);
  chordGain.gain.exponentialRampToValueAtTime(volume * 0.3, hit + 0.02);
  chordGain.gain.exponentialRampToValueAtTime(0.0001, hit + 1.2);
  tone.connect(chordGain);
  chordGain.connect(ac.destination);
  for (const freq of [220, 440, 554.37, 659.25, 880]) {
    const osc = ac.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, hit);
    osc.connect(tone);
    osc.start(hit);
    osc.stop(hit + 1.2);
  }

  // Sparkle: three quick high notes climbing the same chord.
  [1760, 2217.46, 2637.02].forEach((freq, i) => {
    const start = hit + 0.08 + i * 0.07;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume * 0.35, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(start);
    osc.stop(start + 0.55);
  });
}

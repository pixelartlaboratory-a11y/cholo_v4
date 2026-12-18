// Tiny synthesised typing sounds (no audio files needed), plus a soft paper sound (a real recording, see paperSamples.ts).

import { PAPER_LONG, PAPER_SHORT } from "./paperSamples";

export type Sfx = "key" | "space" | "enter" | "back" | "shift" | "lang" | "paper" | "papers" | "hold";

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

/* the sound effects can be turned off (in the menu); the choice is kept */
const SOUND_KEY = "cholo:sound";
let enabled = true;
try {
  enabled = localStorage.getItem(SOUND_KEY) !== "off";
} catch {
  /* ignore */
}
export const soundEnabled = () => enabled;
export function setSoundEnabled(on: boolean) {
  enabled = on;
  try {
    localStorage.setItem(SOUND_KEY, on ? "on" : "off");
  } catch {
    /* ignore */
  }
}

/** Call from a user gesture (a click) so the browser lets us make sound later on. */
export function initAudio() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
    }
    if (ctx.state === "suspended") void ctx.resume();
    loadPaper(ctx);
  } catch {
    /* no audio available */
  }
}

function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise) return noise;
  const n = Math.floor(c.sampleRate * 0.12);
  noise = c.createBuffer(1, n, c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

/** a short filtered noise burst (the "click" of a key) */
function click(c: AudioContext, t: number, freq: number, q: number, dur: number, vol: number) {
  const src = c.createBufferSource();
  src.buffer = noiseBuffer(c);
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(c.destination);
  src.start(t, Math.random() * 0.05);
  src.stop(t + dur + 0.02);
}

/** a short falling sine (the "thock" of a key bottoming out) */
function thump(c: AudioContext, t: number, from: number, to: number, dur: number, vol: number, type: OscillatorType = "sine") {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

/* ---- real paper ---------------------------------------------------------------------------------------------- */

const paper: { short: AudioBuffer | null; long: AudioBuffer | null } = { short: null, long: null };
let paperLoading = false;

/** the embedded recordings, decoded once (the first time sound is switched on) */
function loadPaper(c: AudioContext) {
  if (paperLoading) return;
  paperLoading = true;
  const decode = (uri: string): Promise<AudioBuffer | null> => {
    try {
      const bin = atob(uri.slice(uri.indexOf(",") + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      // (both the promise and the callback form: older Safari only knows the callback one)
      return new Promise((resolve) => {
        const r = c.decodeAudioData(bytes.buffer, (b) => resolve(b), () => resolve(null));
        if (r && typeof r.then === "function") r.then(resolve, () => resolve(null));
      });
    } catch {
      return Promise.resolve(null);
    }
  };
  void decode(PAPER_SHORT).then((b) => (paper.short = b));
  void decode(PAPER_LONG).then((b) => (paper.long = b));
}

/**
 * A soft sheet of paper: a real recording, played very quietly, a little lower in pitch than it was recorded (never the same
 * twice), rounded off with a low-pass filter and faded in and out so that it is only a whisper under the interface.
 * If it could not be loaded, a faint pop plays instead.
 */
function sheet(c: AudioContext, t: number, which: "short" | "long") {
  const buf = paper[which];
  if (!buf) {
    pop(c, t);
    return;
  }
  const short = which === "short";
  const peak = short ? 0.055 : 0.045;
  const len = Math.min(buf.duration, short ? 0.45 : 0.85);
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = 0.86 + Math.random() * 0.08;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 2600;
  lp.Q.value = 0.3;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.025);
  g.gain.setTargetAtTime(0.0001, t + len * 0.45, len * 0.16);
  src.connect(lp).connect(g).connect(c.destination);
  src.start(t, 0);
  src.stop(t + len + 0.25);
}

/** a faint, round pop (the stand-in for the paper) */
function pop(c: AudioContext, t: number) {
  const j = 0.94 + Math.random() * 0.12;
  thump(c, t, 420 * j, 190, 0.07, 0.03);
  thump(c, t + 0.004, 840 * j, 380, 0.04, 0.008);
}

export function playSfx(kind: Sfx) {
  const c = ctx;
  if (!enabled || !c || c.state !== "running") return;
  const t = c.currentTime;
  const j = 0.92 + Math.random() * 0.16; // every press sounds a little different
  switch (kind) {
    case "key":
      click(c, t, 2600 * j, 1.1, 0.05, 0.45);
      thump(c, t, 210 * j, 95, 0.06, 0.22);
      break;
    case "space":
      click(c, t, 1100 * j, 0.9, 0.08, 0.4);
      thump(c, t, 150 * j, 70, 0.1, 0.3);
      break;
    case "enter":
      click(c, t, 1700 * j, 0.9, 0.07, 0.42);
      thump(c, t, 170 * j, 80, 0.1, 0.3);
      thump(c, t + 0.07, 880, 880, 0.08, 0.06, "triangle");
      break;
    case "back":
      click(c, t, 3200 * j, 1.2, 0.04, 0.38);
      thump(c, t, 260 * j, 120, 0.05, 0.18);
      break;
    case "shift":
      click(c, t, 2000 * j, 1, 0.04, 0.3);
      break;
    case "paper":
      sheet(c, t, "short");
      break;
    case "papers":
      sheet(c, t, "long");
      break;
    case "hold":
      // a press that has been held long enough: a tiny, low drop
      thump(c, t, 150, 56, 0.12, 0.085);
      thump(c, t + 0.003, 300, 120, 0.04, 0.012);
      break;
    case "lang":
      thump(c, t, 660, 660, 0.09, 0.14, "triangle");
      thump(c, t + 0.09, 990, 990, 0.12, 0.14, "triangle");
      break;
  }
}

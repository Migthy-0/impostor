/**
 * The games' background music: Ale's gentle-stream track, looped from a file.
 *
 * The track is «Deep Code Circuit» — the prompt he saved in gentle-stream: chiptune
 * in D minor at 110 BPM, pad chords, piano lead, lo-fi drums — rendered offline from
 * that preset by scripts/render-music.py with gentle-stream's own engine. Sixteen
 * bars of it are trimmed to a whole number of samples and looped with Web Audio at
 * exact loop points, so the last bar joins the first one with no gap and no cut.
 *
 * The synthesized 80s arcade loop below is the fallback: it plays when this browser
 * knows none of the rendered containers, or when the file cannot be fetched or
 * decoded.
 *
 * The arrangement below is one original loop of 16 bars in A minor at 156 BPM:
 * an 80s arcade-cabinet stage theme (Galaga / Pac-Man energy), not a jingle.
 * The harmony lives in the A minor family, with the dorian 6th (F#) on the D
 * chord and the leading tone (G#) in the turnarounds. The last bar sits on the
 * dominant E with the lead hanging on G#, which leans into the A of the first
 * bar: the loop closes musically, not by a cut. Every note is scheduled on
 * absolute AudioContext time, so the join between the last and the first bar
 * is sample-accurate even after the phone has been asleep.
 *
 * The module is deliberately "pure-ish": the arrangement, the timing math and
 * the remembered preference can be imported by node (unit tests), while the
 * audio engine only touches Web Audio when a browser is there.
 *
 * Starting: browsers only allow sound after a gesture unless the site has
 * earned it (an installed PWA on Android, a high Media Engagement Index on
 * desktop). So the page asks: it creates the context right away, wakes it and
 * watches it for a short moment — if it comes up running the music starts with
 * the page, and the first gesture stays armed as the fallback for everyone
 * else. Never a prompt, never an error: silence until the browser relents.
 */

// The long press opens the diagnostics panel; the constant lives with the
// viewport measurements it reports.
import { LONG_PRESS_MS, openDiagnostics } from './viewport.js';

const BPM = 156;
const STEP = 60 / BPM / 4; // one sixteenth note, in seconds
const STEPS_PER_BAR = 16;
const BARS = 16;

/** What tests and the offline render need to know about one loop. */
export const LOOP = {
  bpm: BPM,
  bars: BARS,
  beatsPerBar: 4,
  seconds: STEP * STEPS_PER_BAR * BARS,
};

/** Low enough to sit under a conversation without fighting the game sounds. */
export const MASTER_GAIN = 0.1;

// ---- The rendered track --------------------------------------------------------

const TRACK_BPM = 110;
const TRACK_BARS = 16;
const TRACK_RATE = 44100; // the render's sample rate
// gentle-stream rounds every bar to whole samples, so "whole bars" means these.
const TRACK_BAR_SAMPLES = Math.round((60 / TRACK_BPM) * 4 * TRACK_RATE); // 96218

/**
 * One loop of the rendered file: sixteen bars of the A and B sections of the
 * piece, at 110 BPM in D minor. `loopEnd` is exactly `bars` bars of samples, so
 * the loop never ends a fraction of a bar early or late — the reason the seam is
 * sample-clean instead of depending on the container's length.
 */
export const TRACK_LOOP = Object.freeze({
  bpm: TRACK_BPM,
  bars: TRACK_BARS,
  beatsPerBar: 4,
  sampleRate: TRACK_RATE,
  barSamples: TRACK_BAR_SAMPLES,
  loopStart: 0,
  loopEnd: (TRACK_BARS * TRACK_BAR_SAMPLES) / TRACK_RATE,
});

/**
 * What scripts/render-music.py writes into public/music: Opus first (the smaller
 * file, and the one Chrome/Firefox/Edge play), AAC second because every Safari
 * decodes it.
 */
export const TRACK_SOURCES = Object.freeze([
  { type: 'audio/webm; codecs=opus', url: '/music/deep-code-circuit.webm' },
  { type: 'audio/mp4; codecs=mp4a.40.2', url: '/music/deep-code-circuit.m4a' },
]);

/** The first container this browser answers for, or null when it knows none of them. */
export function pickTrackSource(canPlayType) {
  if (typeof canPlayType !== 'function') return null;
  for (const source of TRACK_SOURCES) {
    let answer = '';
    try {
      answer = canPlayType(source.type);
    } catch {
      answer = '';
    }
    if (answer) return source;
  }
  return null;
}

function browserCanPlayType() {
  if (typeof document === 'undefined') return null;
  try {
    const probe = document.createElement('audio');
    return probe.canPlayType.bind(probe);
  } catch {
    return null;
  }
}

/**
 * Fetch and decode the rendered loop. Resolves null when this browser cannot play
 * any of the containers, or when the file cannot be fetched or decoded: the
 * synthesized loop then plays instead.
 */
export async function loadRenderedTrack(ctx, options = {}) {
  if (!ctx || typeof ctx.decodeAudioData !== 'function') return null;
  const source = options.source === undefined ? pickTrackSource(browserCanPlayType()) : options.source;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  if (!source || typeof fetchImpl !== 'function') return null;
  try {
    const response = await fetchImpl(source.url);
    if (!response?.ok) return null;
    const bytes = await response.arrayBuffer();
    return (await ctx.decodeAudioData(bytes)) ?? null;
  } catch {
    return null;
  }
}

export const VOICES = ['lead', 'bass', 'arp', 'kick', 'snare', 'hat'];

/**
 * The timbre of each voice. Every pitched voice is a pulse wave with a real
 * duty cycle (the thin 12.5% and the fatter 25% pulse are what give the track
 * its bite) — never a triangle: the triangle gave the old loop its bell, and
 * bells are what made it sound like a Christmas series.
 */
export const TIMBRES = {
  lead: { wave: 'pulse', duty: 0.25 },
  bass: { wave: 'pulse', duty: 0.125 },
  arp: { wave: 'pulse', duty: 0.125 },
  kick: { wave: 'sine' },
  snare: { wave: 'noise' },
  hat: { wave: 'noise' },
};

// Gains are budgeted so the whole mix stays under the old peak once MASTER_GAIN
// is applied: short envelopes, no two loud voices on the same downbeat.
const ENVELOPES = {
  lead: { gain: 0.3, attack: 0.004, release: 0.025 },
  bass: { gain: 0.26, attack: 0.003, release: 0.03 },
  arp: { gain: 0.09, attack: 0.003, release: 0.02 },
  kick: { gain: 0.46, attack: 0.002, release: 0.05, dur: 0.13 },
  snare: { gain: 0.2, attack: 0.002, release: 0.05, dur: 0.1 },
  hat: { gain: 0.07, attack: 0.001, release: 0.012, dur: 0.03 },
};

const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** 'A4' → 440. Any note name used by the arrangement must resolve. */
export function noteFreq(name) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(String(name ?? '').trim());
  if (!m) throw new Error(`Nota inválida: ${name}`);
  const accidental = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  const midi = (Number(m[3]) + 1) * 12 + LETTERS[m[1]] + accidental;
  return 440 * 2 ** ((midi - 69) / 12);
}

// Lead: [sixteenth, note, length in sixteenths]. Sixteenth-note staccato riff
// over an A minor stage progression: Am | Am | C | D | Am | Am | F | E, then
// the same cycle with the riff lifted and the F# (dorian) colour on the D
// chord. Bars pair up as call and response: odd bars end high and open, the
// even bar answers back down on the tonic.
const BARS_SPEC = [
  {
    // 1 — call: stab up the Am triad, then the hook drops.
    root: 'A2',
    duty: 0.25,
    lead: [[0, 'A4', 1], [2, 'C5', 1], [3, 'E5', 2], [6, 'A5', 1], [7, 'G5', 1], [8, 'E5', 1], [10, 'C5', 1], [11, 'A4', 2], [14, 'C5', 1], [15, 'D5', 1]],
  },
  {
    // 2 — response: mirrors bar 1 downward and lands on the tonic.
    root: 'A2',
    duty: 0.25,
    lead: [[0, 'E5', 1], [1, 'C5', 1], [2, 'A4', 2], [5, 'C5', 1], [6, 'E5', 1], [8, 'D5', 1], [9, 'C5', 1], [10, 'B4', 1], [12, 'A4', 2], [14, 'B4', 1], [15, 'C5', 1]],
  },
  {
    root: 'C3',
    duty: 0.125,
    lead: [[0, 'C5', 1], [2, 'E5', 1], [4, 'G5', 2], [6, 'E5', 1], [7, 'C5', 1], [8, 'G4', 1], [10, 'C5', 1], [12, 'E5', 2], [14, 'G5', 1], [15, 'E5', 1]],
  },
  {
    root: 'D3',
    duty: 0.125,
    lead: [[0, 'D5', 1], [2, 'F5', 1], [4, 'A5', 2], [6, 'F5', 1], [8, 'E5', 1], [9, 'D5', 1], [10, 'C5', 1], [12, 'D5', 1], [13, 'E5', 1], [14, 'F5', 2]],
    fill: true,
  },
  {
    root: 'A2',
    duty: 0.25,
    lead: [[0, 'A5', 1], [1, 'G5', 1], [2, 'E5', 2], [4, 'A4', 1], [6, 'C5', 1], [8, 'E5', 1], [9, 'A5', 1], [10, 'C6', 2], [12, 'B5', 1], [13, 'A5', 1], [14, 'E5', 2]],
  },
  {
    root: 'A2',
    duty: 0.25,
    lead: [[0, 'A5', 1], [2, 'E5', 1], [3, 'C5', 1], [4, 'A4', 2], [6, 'B4', 1], [8, 'C5', 1], [10, 'E5', 1], [12, 'A4', 2], [14, 'G4', 1], [15, 'A4', 1]],
  },
  {
    root: 'F2',
    duty: 0.125,
    lead: [[0, 'F5', 1], [2, 'E5', 1], [4, 'C5', 2], [6, 'A4', 1], [8, 'C5', 1], [9, 'D5', 1], [10, 'E5', 1], [12, 'F5', 2], [14, 'E5', 1], [15, 'D5', 1]],
  },
  {
    // 8 — half-way turnaround: the snare fills and G#4 pulls the loop on.
    root: 'E2',
    duty: 0.125,
    lead: [[0, 'E5', 1], [2, 'G5', 1], [4, 'B5', 2], [6, 'A5', 1], [8, 'G5', 1], [9, 'E5', 1], [10, 'B4', 1], [12, 'D5', 1], [13, 'C5', 1], [14, 'G#4', 2]],
    fill: true,
  },
  {
    // 9 — second half opens with the pulse-wave answer on the offbeats.
    root: 'A2',
    duty: 0.25,
    arp: ['E5', 'A5', 'C6', 'E5'],
    lead: [[0, 'A4', 1], [1, 'E5', 1], [2, 'A4', 1], [4, 'C5', 2], [6, 'B4', 1], [8, 'A4', 1], [10, 'C5', 1], [11, 'D5', 1], [12, 'E5', 2], [14, 'A5', 1], [15, 'G5', 1]],
  },
  {
    root: 'A2',
    duty: 0.25,
    arp: ['C6', 'E5', 'A5', 'C6'],
    lead: [[0, 'C6', 1], [2, 'A5', 1], [3, 'E5', 1], [4, 'C5', 2], [6, 'A4', 1], [8, 'E5', 1], [9, 'C5', 1], [10, 'A4', 1], [12, 'C5', 2], [14, 'D5', 1], [15, 'E5', 1]],
  },
  {
    root: 'G2',
    duty: 0.125,
    arp: ['D5', 'G5', 'B5', 'D6'],
    lead: [[0, 'G5', 1], [2, 'D5', 1], [4, 'B4', 2], [6, 'G4', 1], [8, 'B4', 1], [10, 'D5', 1], [12, 'G5', 2], [14, 'F5', 1], [15, 'D5', 1]],
  },
  {
    // 12 — D major: the dorian 6th (F#) brightens the middle of the loop.
    root: 'D3',
    duty: 0.125,
    arp: ['A5', 'D6', 'F#5', 'A5'],
    lead: [[0, 'F#5', 1], [2, 'A5', 1], [4, 'D6', 2], [6, 'A5', 1], [8, 'F#5', 1], [9, 'E5', 1], [10, 'D5', 1], [12, 'F#5', 2], [14, 'A5', 1], [15, 'C6', 1]],
    fill: true,
  },
  {
    root: 'A2',
    duty: 0.25,
    arp: ['C6', 'E5', 'A5', 'C6'],
    lead: [[0, 'E6', 1], [1, 'C6', 1], [2, 'A5', 2], [4, 'E5', 1], [6, 'A5', 1], [8, 'C6', 1], [10, 'E6', 2], [12, 'D6', 1], [13, 'C6', 1], [14, 'A5', 2]],
  },
  {
    root: 'A2',
    duty: 0.25,
    arp: ['A5', 'C6', 'E5', 'A5'],
    lead: [[0, 'A5', 1], [2, 'C6', 1], [4, 'B5', 1], [5, 'A5', 1], [6, 'E5', 1], [8, 'A5', 1], [10, 'C6', 1], [12, 'B5', 1], [13, 'A5', 1], [14, 'G5', 1], [15, 'A5', 1]],
  },
  {
    root: 'F2',
    duty: 0.125,
    arp: ['C6', 'F5', 'A5', 'C6'],
    lead: [[0, 'F5', 1], [2, 'A5', 1], [4, 'C6', 2], [6, 'A5', 1], [8, 'G5', 1], [9, 'F5', 1], [10, 'E5', 1], [12, 'D5', 1], [14, 'C5', 1], [15, 'B4', 1]],
  },
  {
    // 16 — dominant E with a climb up to G#, so the wrap lands on the A of
    // bar 1 instead of cutting. The last note ends exactly at the loop end.
    root: 'E2',
    duty: 0.125,
    arp: ['B5', 'E5', 'G#5', 'B5'],
    lead: [[0, 'E5', 1], [1, 'B4', 1], [2, 'G#4', 1], [4, 'B4', 1], [6, 'E5', 1], [8, 'G#5', 1], [10, 'F5', 1], [12, 'E5', 1], [13, 'D5', 1], [14, 'B4', 1], [15, 'G#4', 1]],
    bass: [0, 12, 0, 12, 0, 12, 0, 0],
    fill: true,
  },
];

// Bass drive: an eighth note on every half-beat, jumping the octave on the
// offbeats (that pulse bass is the arcade cabinet sound), with the fifth on the
// last eighth of the bar to push into the next downbeat.
const BASS_DRIVE = [0, 12, 0, 12, 0, 12, 0, 7];
const BASS_STACCATO = 1.9; // in sixteenths: staccato, but never a hole between eighths

/**
 * The whole loop as flat note events: { t, dur, voice, freq, gain, attack,
 * release } with times in seconds from the loop start, plus `duty` (the pulse
 * width) on the pitched voices. Noise voices carry freq 0. No note ever ends
 * after the loop end.
 */
export function buildLoopEvents() {
  const events = [];
  const add = (t, dur, voice, freq, duty) => {
    const env = ENVELOPES[voice];
    const length = Math.min(dur, LOOP.seconds - t);
    if (length <= 0) return;
    const event = {
      t,
      dur: length,
      voice,
      freq,
      gain: env.gain,
      attack: env.attack,
      release: env.release,
    };
    const pulse = duty ?? TIMBRES[voice]?.duty;
    if (pulse) event.duty = pulse;
    events.push(event);
  };

  BARS_SPEC.forEach((bar, index) => {
    const barStart = index * STEPS_PER_BAR * STEP;

    for (const [step, name, steps] of bar.lead) {
      add(barStart + step * STEP, steps * STEP, 'lead', noteFreq(name), bar.duty);
    }

    const rootFreq = noteFreq(bar.root);
    (bar.bass ?? BASS_DRIVE).forEach((semitones, i) => {
      const freq = rootFreq * 2 ** (semitones / 12);
      add(barStart + i * 2 * STEP, BASS_STACCATO * STEP, 'bass', freq);
    });

    // Off-beat 16th pulse blips on the chord tones: a percussive sparkle, not a
    // bell arpeggio — it rides in the second half only, so it stays a contrast.
    bar.arp?.forEach((name, i) => {
      add(barStart + (3 + i * 4) * STEP, STEP, 'arp', noteFreq(name));
    });

    for (const step of [0, 8]) add(barStart + step * STEP, ENVELOPES.kick.dur, 'kick', 0);
    for (const step of bar.fill ? [4, 12, 14, 15] : [4, 12]) {
      add(barStart + step * STEP, ENVELOPES.snare.dur, 'snare', 0);
    }
    for (const step of [0, 2, 4, 6, 8, 10, 12, 14]) add(barStart + step * STEP, ENVELOPES.hat.dur, 'hat', 0);
    if (bar.fill) {
      for (const step of [13, 15]) add(barStart + step * STEP, ENVELOPES.kick.dur, 'kick', 0);
    }
  });

  events.sort((a, b) => a.t - b.t);
  return events;
}

/** The same notes laid out over `loops` consecutive loops, absolute in time. */
export function eventsForLoops(loops = 1) {
  const base = buildLoopEvents();
  const out = [];
  for (let k = 0; k < Math.max(0, Math.floor(loops)); k += 1) {
    for (const e of base) out.push({ ...e, t: e.t + k * LOOP.seconds });
  }
  return out;
}

// ---- Web Audio rendering -------------------------------------------------------

const noiseCache = new WeakMap();

/** White noise for the hats and the snare, deterministic across devices. */
function noiseBuffer(ctx, seconds = 0.25) {
  const cached = noiseCache.get(ctx);
  if (cached) return cached;
  const length = Math.max(1, Math.ceil(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x2f6e2b1;
  for (let i = 0; i < length; i += 1) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    data[i] = seed / 0x3fffffff - 1;
  }
  noiseCache.set(ctx, buffer);
  return buffer;
}

/** Short attack, short release: no click at either end of a note. */
function envelope(ctx, at, dur, gain, attack, release) {
  const node = ctx.createGain();
  const peak = Math.max(0.0001, gain);
  const end = at + dur;
  const hold = Math.max(at + attack, end - release);
  node.gain.setValueAtTime(0, at);
  node.gain.linearRampToValueAtTime(peak, at + attack);
  if (hold > at + attack) node.gain.setValueAtTime(peak, hold);
  node.gain.linearRampToValueAtTime(0, end);
  return node;
}

const PULSE_HARMONICS = 24;
const pulseCache = new WeakMap();

/**
 * A pulse wave as a PeriodicWave: duty 0.5 is a plain square, and the thin
 * 0.125 / 0.25 pulses are the nasal arcade lead. Cached per context so a loop
 * of a thousand notes builds the wave twice.
 */
function pulseWave(ctx, duty) {
  let byDuty = pulseCache.get(ctx);
  if (!byDuty) {
    byDuty = new Map();
    pulseCache.set(ctx, byDuty);
  }
  const key = Number(duty.toFixed(3));
  const cached = byDuty.get(key);
  if (cached) return cached;
  const real = new Float32Array(PULSE_HARMONICS + 1);
  const imag = new Float32Array(PULSE_HARMONICS + 1);
  for (let n = 1; n <= PULSE_HARMONICS; n += 1) {
    imag[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * key);
  }
  const wave = ctx.createPeriodicWave(real, imag, { disableNormalization: true });
  byDuty.set(key, wave);
  return wave;
}

/** Give an oscillator its typed pulse; a plain square is the safe fallback. */
function applyPulse(ctx, source, duty) {
  if (typeof ctx.createPeriodicWave === 'function' && typeof source.setPeriodicWave === 'function') {
    source.setPeriodicWave(pulseWave(ctx, duty));
    return;
  }
  source.type = 'square'; // never a triangle: this is the voice that "sang"
}

function playNote(ctx, destination, at, note) {
  const gain = envelope(ctx, at, note.dur, note.gain, note.attack, note.release);
  gain.connect(destination);
  const end = at + note.dur;

  if (note.voice === 'snare' || note.voice === 'hat') {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx, 0.1);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(note.voice === 'snare' ? 1800 : 8500, at);
    source.connect(filter);
    filter.connect(gain);
    source.start(at);
    source.stop(end);
    return;
  }

  const source = ctx.createOscillator();
  if (note.voice === 'kick') {
    source.type = 'sine';
    source.frequency.setValueAtTime(150, at);
    source.frequency.exponentialRampToValueAtTime(48, end);
  } else {
    applyPulse(ctx, source, note.duty ?? TIMBRES[note.voice]?.duty ?? 0.5);
    source.frequency.setValueAtTime(note.freq, at);
  }
  source.connect(gain);
  source.start(at);
  source.stop(end);
}

/**
 * Put one whole loop on the AudioContext timeline, starting at `when`
 * (absolute context time). Called ahead of time by the running engine, and
 * directly by the offline render that proves the seam is silent.
 */
export function scheduleLoop(ctx, destination, when) {
  if (!ctx || !destination) return;
  for (const note of buildLoopEvents()) playNote(ctx, destination, when + note.t, note);
}

// ---- The remembered choice -----------------------------------------------------

const MUSIC_KEY = 'impostor:music';

const defaultStorage = () => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

/** ON unless this phone said otherwise. */
export function loadMusicOn(storage = defaultStorage()) {
  try {
    return storage?.getItem(MUSIC_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveMusicOn(on, storage = defaultStorage()) {
  try {
    storage?.setItem(MUSIC_KEY, on ? 'on' : 'off');
  } catch {
    // Private mode or full storage: the music still works for this visit.
  }
}

let preference = null;

export function isMusicOn() {
  if (preference === null) preference = loadMusicOn();
  return preference;
}

// ---- The engine ----------------------------------------------------------------

const START_DELAY = 0.12; // seconds between the gesture and the first note
// Starting and resuming both come in straight at the standard volume: the only
// ramp they get is this de-click, short enough to be inaudible but long enough
// that the first sample is not a step from 0. Ale asked for it: «la musica inicie
// ya con un volumen estandar siempre».
const DECLICK = 0.02;
// Leaving the page is the opposite: the music fades out gradually while the tab
// goes away, and only then does the device get released.
const HIDDEN_FADE = 0.7;
const HIDDEN_TAIL_MS = 120; // the faded tail rings out, then the device sleeps
const FADE_OUT = 0.35; // the speaker button keeps its own gentle fade-out
const TICK_MS = 100;
const LOOKAHEAD_PAD = 0.15;

/**
 * How long a load-time start waits for the context to come up running before it
 * gives the job back to the first gesture. Long enough for a real resume, short
 * enough that a blocked context costs nothing.
 */
export const AUTOPLAY_WAIT_MS = 300;

let engine = null;

function AudioCtor() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext ?? window.webkitAudioContext ?? null;
}

/** The gain the engine's own ramp holds at `now` (never the AudioParam's static value). */
function gainAt(fade, now) {
  if (!fade) return 0;
  if (now >= fade.end) return fade.to;
  if (now <= fade.start) return fade.from;
  return fade.from + ((fade.to - fade.from) * (now - fade.start)) / (fade.end - fade.start);
}

/**
 * Ramp the master gain to `value` over `seconds`, starting from the gain the
 * engine's last ramp actually holds.
 *
 * Where the ramp starts is computed from that ramp (`gainAt`), never read back
 * from `master.gain.value`: an AudioParam's `value` is the node's static value —
 * 1.0 on a fresh GainNode — not its scheduled automation, so seeding from it set
 * the master to 1.0 and made the first 0.8 s play ten times too loud before the
 * ramp reached MASTER_GAIN («inicia con un alto volumen y baja drasticamente»,
 * Ale on the Pixel 9). `cancelScheduledValues` first, then an explicit
 * `setValueAtTime` at that known value, then the ramp: the node never sits at its
 * default 1.0, not even for one render quantum.
 */
function fadeTo(e, value, seconds) {
  const { ctx, master } = e;
  const now = ctx.currentTime;
  const from = gainAt(e.fade, now);
  try {
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(from, now);
    master.gain.linearRampToValueAtTime(value, now + seconds);
  } catch {
    // A suspended context with a dead audio device: nothing to do.
  }
  e.fade = { from, to: value, start: now, end: now + seconds };
}

/**
 * The playback engine around one Web Audio context: the master gain, the looping
 * file once it is decoded, and the synth scheduler while it is not. Exported so
 * the tests can drive it with a stub context instead of a real audio device.
 */
export function createEngine(ctx) {
  const master = ctx.createGain();
  const now = ctx.currentTime ?? 0;
  // The one node between the music and the speakers: pinned at 0 from the build,
  // so nothing can be heard before the first explicit ramp.
  master.gain.setValueAtTime(0, now);
  master.connect(ctx.destination);
  return {
    ctx,
    master,
    fade: { from: 0, to: 0, start: now, end: now },
    buffer: null,
    source: null,
    load: 'idle',
    timer: null,
    nextLoopAt: 0,
    stopped: false,
    // The track loader the page was built with (tests inject one); null means
    // the real rendered file.
    loader: null,
    // Set while startPlayback runs, so a synchronous 'statechange' fired by
    // resume() cannot start a second load of the same engine.
    starting: false,
    // The persistent listener that catches Chrome unblocking this context
    // after the load-time start gave up.
    runningWatch: null,
  };
}

function ensureEngine(createContext) {
  if (engine) return engine;
  const Ctor = createContext ?? AudioCtor();
  if (!Ctor) return null;
  let ctx;
  try {
    ctx = new Ctor();
  } catch {
    return null;
  }
  engine = createEngine(ctx);
  return engine;
}

/** Keep one loop scheduled ahead; the timer only exists while it is playing. */
function pump(e) {
  const { ctx, master } = e;
  const now = ctx.currentTime;
  const ahead = now + LOOP.seconds + LOOKAHEAD_PAD;
  if (e.nextLoopAt < now) {
    // The clock jumped (a wake-up that skipped the fade): start the loop from
    // now instead of stacking notes in the past.
    e.nextLoopAt = now + START_DELAY;
  }
  while (e.nextLoopAt < ahead) {
    scheduleLoop(ctx, master, e.nextLoopAt);
    e.nextLoopAt += LOOP.seconds;
  }
}

/** The rendered file, looping on whole bars from its first sample. */
function playRendered(e, buffer) {
  if (!e || e.stopped || !buffer || e.source) return;
  const { ctx, master } = e;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.loopStart = TRACK_LOOP.loopStart;
  // A decoder may hand back a hair more than the file (codec padding): the loop
  // still ends on the last bar, never past the buffer.
  source.loopEnd = Math.min(TRACK_LOOP.loopEnd, buffer.duration || TRACK_LOOP.loopEnd);
  source.connect(master);
  try {
    source.start(ctx.currentTime + START_DELAY, TRACK_LOOP.loopStart);
  } catch {
    return; // unusable device: the next gesture retries
  }
  e.source = source;
}

/** The synthesized arcade loop (the fallback): keep one loop scheduled ahead. */
function playSynth(e) {
  if (!e || e.stopped) return;
  if (!e.timer) {
    e.nextLoopAt = e.ctx.currentTime + START_DELAY;
    pump(e);
    e.timer = setInterval(() => pump(e), TICK_MS);
  }
}

/**
 * Start one engine: the rendered loop when it decodes, the synthesized arcade
 * loop when this browser cannot play any of the files or the file fails. `load`
 * is the track loader (the tests pass a stub).
 */
export async function startEngine(e, load = e?.loader ?? loadRenderedTrack) {
  if (!e) return;
  let buffer = null;
  try {
    buffer = await load(e.ctx);
  } catch {
    buffer = null;
  }
  if (e.stopped) return;
  e.load = buffer ? 'ready' : 'failed';
  e.buffer = buffer;
  if (!isMusicOn()) return;
  if (buffer) {
    if (e.timer) clearInterval(e.timer);
    e.timer = null;
    playRendered(e, buffer);
  } else {
    playSynth(e);
  }
}

/**
 * Start (or resume) playback on one engine: wake the device, put the right loop
 * on it (the file when it decoded, the synthesized fallback when it did not, the
 * load when it is still in flight), then bring the master gain straight up to
 * MASTER_GAIN over the de-click ramp. No audible fade-in: the music is at its
 * standard volume by the time the first note sounds. Exported so the tests can
 * drive the ramp with a stub context instead of a speaker.
 */
export function startPlayback(e, options = {}) {
  if (!e || e.stopped) return;
  e.starting = true;
  try {
    const { ctx } = e;
    const load = options.load ?? e.loader ?? loadRenderedTrack;
    try {
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch {
      // Older iOS without resume(): the notes simply stay silent.
    }
    if (e.buffer) playRendered(e, e.buffer);
    else if (e.load === 'failed') playSynth(e);
    else if (e.load === 'idle') {
      e.load = 'loading';
      startEngine(e, load).catch(() => {});
    }
    fadeTo(e, MASTER_GAIN, DECLICK);
  } finally {
    e.starting = false;
  }
}

export function startMusic(options = {}) {
  if (!isMusicOn()) return;
  const e = ensureEngine(options.createContext);
  if (!e) return;
  if (options.load) e.loader = options.load;
  startPlayback(e, options);
}

export function stopEngine(e) {
  if (!e || e.stopped) return;
  e.stopped = true;
  detachRunningWatch(e);
  if (e.timer) clearInterval(e.timer);
  e.timer = null;
  const { ctx } = e;
  if (e.source) {
    try {
      e.source.stop(ctx.currentTime + FADE_OUT);
    } catch {
      // already stopped
    }
    e.source = null;
  }
  fadeTo(e, 0, FADE_OUT);
  // Let the tail ring out, then release the audio device.
  const timer = setTimeout(() => {
    try {
      ctx.close?.();
    } catch {
      // already closed
    }
  }, FADE_OUT * 1000 + 120);
  timer?.unref?.();
}

export function stopMusic() {
  // Nothing is playing, so nothing is waiting for a gesture either.
  disarmFirstGesture();
  const e = engine;
  if (!e) return;
  engine = null;
  stopEngine(e);
}

export function toggleMusic() {
  const next = !isMusicOn();
  preference = next;
  saveMusicOn(next);
  if (next) {
    disarmFirstGesture();
    startMusic();
  } else {
    stopMusic();
  }
  return next;
}

// ---- Hidden tab: no audio, no timer -------------------------------------------

function suspendForHidden() {
  suspendEngine(engine);
}

function resumeFromHidden() {
  if (!engine) {
    armFirstGesture();
    return;
  }
  resumeEngine(engine);
}

/**
 * Leaving the page (another app, another tab, the screen off): ramp the music
 * down over HIDDEN_FADE so it goes away gradually instead of cutting, and only
 * release the audio device once the ramp is through. Returns how long the
 * suspend waits, in ms. Exported so the tests can drive a hide with no browser.
 */
export function suspendEngine(e, options = {}) {
  if (!e) return 0;
  if (e.timer) clearInterval(e.timer);
  e.timer = null;
  const { ctx } = e;
  const fade = options.fade ?? HIDDEN_FADE;
  fadeTo(e, 0, fade);
  const waitMs = fade * 1000 + HIDDEN_TAIL_MS;
  const timer = setTimeout(() => {
    try {
      ctx.suspend?.();
    } catch {
      // already suspended
    }
  }, waitMs);
  timer?.unref?.();
  return waitMs;
}

/**
 * The page is visible again: wake the device and come straight back in at the
 * standard volume (the same de-click ramp a start gets). Exported for the tests.
 */
export function resumeEngine(e) {
  if (!e) {
    armFirstGesture();
    return;
  }
  if (!isMusicOn()) return;
  startPlayback(e);
}

// ---- Starting at load, with the first gesture as the fallback -----------------

/**
 * What this browser says about autoplay, when it answers at all: 'allowed',
 * 'disallowed', or null on the browsers that never implemented the method.
 */
function autoplayPolicy() {
  try {
    return globalThis.navigator?.getAutoplayPolicy?.('audiocontext') ?? null;
  } catch {
    return null;
  }
}

/**
 * Resolve once the context is running, or `false` when the bounded wait is up
 * and it is still blocked. Never polls: it waits on the 'statechange' event
 * (every AudioContext fires it when its state changes) and on one timer.
 */
function waitForRunning(ctx, waitMs) {
  if (ctx?.state === 'running') return Promise.resolve(true);
  if (typeof ctx?.addEventListener !== 'function') return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const finish = (running) => {
      if (settled) return;
      settled = true;
      if (timer !== null) clearTimeout(timer);
      try {
        ctx.removeEventListener?.('statechange', onChange);
      } catch {
        // a closed context: nothing left to listen to
      }
      resolve(running);
    };
    const onChange = () => {
      if (ctx.state === 'running') finish(true);
    };
    try {
      ctx.addEventListener('statechange', onChange);
    } catch {
      finish(false);
      return;
    }
    timer = setTimeout(() => finish(ctx.state === 'running'), Math.max(0, waitMs));
    timer?.unref?.();
  });
}

/**
 * Keep listening after the load-time start gave up: if Chrome flips this
 * context to running on its own (a gesture it handled itself, a policy that
 * changed), the music starts then — exactly once, because the engine's own
 * guards (`source`, `timer`, `load`) refuse a second copy and the listener
 * detaches as soon as it has decided.
 */
function watchForRunning(e) {
  if (!e || e.runningWatch) return;
  const { ctx } = e;
  if (typeof ctx?.addEventListener !== 'function') return;
  const onChange = () => {
    if (e.stopped) {
      detachRunningWatch(e);
      return;
    }
    if (ctx.state !== 'running') return;
    // Already playing (or a start is in flight): nothing left to decide.
    if (e.starting || e.source || e.timer || e.load === 'loading' || e.load === 'ready') {
      detachRunningWatch(e);
      return;
    }
    detachRunningWatch(e);
    if (!isMusicOn()) return;
    startPlayback(e);
  };
  try {
    ctx.addEventListener('statechange', onChange);
    e.runningWatch = onChange;
  } catch {
    e.runningWatch = null;
  }
}

function detachRunningWatch(e) {
  if (!e?.runningWatch) return;
  const watcher = e.runningWatch;
  e.runningWatch = null;
  try {
    e.ctx?.removeEventListener?.('statechange', watcher);
  } catch {
    // already closed
  }
}

/**
 * Try to start the music with no gesture, the way Chrome/Android lets an
 * installed PWA (and a high-engagement site on desktop) do. Returns whether it
 * actually got sound out; false leaves the engine untouched and the first
 * gesture armed. Exported so the tests can drive it with a stub context.
 */
export async function attemptAutoplay(e, options = {}) {
  if (!e || e.stopped) return false;
  if (!isMusicOn()) return false;
  const waitMs = options.waitMs ?? AUTOPLAY_WAIT_MS;
  const policy = options.policy === undefined ? autoplayPolicy() : options.policy;
  const { ctx } = e;
  if (policy !== 'disallowed' && ctx.state !== 'running') {
    try {
      ctx.resume?.()?.catch?.(() => {});
    } catch {
      // an engine without resume(): the wait below decides
    }
    await waitForRunning(ctx, waitMs);
  }
  if (e.stopped || !isMusicOn()) return false;
  if (ctx.state !== 'running') {
    // Blocked: stay silent, keep the gesture fallback, and catch the context if
    // the browser unblocks it later.
    watchForRunning(e);
    return false;
  }
  detachRunningWatch(e);
  startPlayback(e, options);
  return true;
}

// ---- First gesture ------------------------------------------------------------

// Browsers refuse to make a sound before the user touches the page. One
// listener, removed as soon as it fires, is all the autoplay policy needs.
const GESTURES = ['pointerdown', 'keydown', 'touchstart'];
let armed = null; // the window the listeners sit on, or null when disarmed

function defaultWindow() {
  return typeof window === 'undefined' ? null : window;
}

function onFirstGesture(event) {
  // The speaker button toggles itself: letting the gesture start the music
  // would make "turn it off" play a blip.
  if (event?.target?.closest?.('[data-music]')) return;
  disarmFirstGesture();
  if (isMusicOn()) startMusic();
}

function armFirstGesture(target = defaultWindow()) {
  if (armed || !target) return;
  armed = target;
  for (const type of GESTURES) {
    target.addEventListener(type, onFirstGesture, { capture: true, passive: true });
  }
}

function disarmFirstGesture() {
  const target = armed;
  if (!target) return;
  armed = null;
  for (const type of GESTURES) {
    target.removeEventListener(type, onFirstGesture, { capture: true });
  }
}

/**
 * Wire the page's music: ON starts it right away when the browser allows it,
 * with the first gesture kept as the fallback; OFF creates nothing at all, so a
 * phone that turned the music off never pays for an audio context. Exported so
 * the tests can hand it a stub window and context.
 */
export async function initMusic(options = {}) {
  const target = options.window ?? defaultWindow();
  if (!target) return null;
  if (!isMusicOn()) return null;
  const e = ensureEngine(options.createContext);
  if (!e) return null;
  if (options.load) e.loader = options.load;
  // Armed before the wait: a tap that lands while the context is still coming
  // up must not be lost.
  armFirstGesture(target);
  const doc = options.document ?? (typeof document === 'undefined' ? null : document);
  const hidden = doc?.hidden === true || doc?.visibilityState === 'hidden';
  let started = false;
  if (hidden) {
    // Nothing to hear yet; the context may still come up running on its own.
    watchForRunning(e);
  } else {
    started = await attemptAutoplay(e, options);
  }
  if (started) disarmFirstGesture();
  return e;
}

if (typeof window !== 'undefined') {
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) suspendForHidden();
      else resumeFromHidden();
    });
  }
  if (isMusicOn()) {
    initMusic().catch(() => {
      // A page that cannot start the music still plays the game.
    });
  }
}

// ---- The button ---------------------------------------------------------------

/**
 * Wire a speaker button (the icon is markup): toggles the music and keeps
 * aria-pressed in sync. Safe to call with nothing (hub markup missing).
 *
 * A normal tap toggles the music; holding it for a second and a bit opens the
 * screen diagnostics panel instead (the numbers we cannot read from a
 * screenshot on Ale's phone). The click that closes a long press is swallowed,
 * and the context menu a phone long-press would otherwise raise is cancelled,
 * so the diagnostics never flip the music by accident.
 */
const boundMusicButtons = new WeakSet();

export function mountMusicButton(button) {
  if (!button) return button;
  if (boundMusicButtons.has(button)) {
    button.setAttribute('aria-pressed', String(isMusicOn()));
    return button;
  }
  boundMusicButtons.add(button);
  button.setAttribute('data-music', '');
  if (!button.hasAttribute('type')) button.setAttribute('type', 'button');
  const sync = () => button.setAttribute('aria-pressed', String(isMusicOn()));

  let timer = null;
  let held = false;
  const stop = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  button.addEventListener('pointerdown', () => {
    held = false;
    stop();
    timer = setTimeout(() => {
      timer = null;
      held = true;
      openDiagnostics();
    }, LONG_PRESS_MS);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) button.addEventListener(type, stop);
  button.addEventListener('contextmenu', (event) => event.preventDefault());
  button.addEventListener('click', (event) => {
    if (held) {
      held = false;
      event.preventDefault();
      return;
    }
    toggleMusic();
    sync();
  });
  sync();
  return button;
}

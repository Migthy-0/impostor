/**
 * 8-bit background music, generated in code — no audio files, no network.
 *
 * The arrangement below is one original loop of 8 bars in A minor at 132 BPM.
 * The last bar is the dominant (G) and its lead note is E5, which leans into
 * the A of the first bar: the loop closes musically, not by a cut. Every note
 * is scheduled on absolute AudioContext time, so the join between the last and
 * the first bar is sample-accurate even after the phone has been asleep.
 *
 * The module is deliberately "pure-ish": the arrangement, the timing math and
 * the remembered preference can be imported by node (unit tests), while the
 * audio engine only touches Web Audio when a browser is there.
 */

const BPM = 132;
const STEP = 60 / BPM / 4; // one sixteenth note, in seconds
const STEPS_PER_BAR = 16;
const BARS = 8;

/** What tests and the offline render need to know about one loop. */
export const LOOP = {
  bpm: BPM,
  bars: BARS,
  beatsPerBar: 4,
  seconds: STEP * STEPS_PER_BAR * BARS,
};

/** Low enough to sit under a conversation without fighting the game sounds. */
export const MASTER_GAIN = 0.1;

export const VOICES = ['lead', 'bass', 'arp', 'kick', 'snare', 'hat'];

const ENVELOPES = {
  lead: { gain: 0.34, attack: 0.006, release: 0.05 },
  bass: { gain: 0.3, attack: 0.004, release: 0.05 },
  arp: { gain: 0.1, attack: 0.004, release: 0.03 },
  kick: { gain: 0.5, attack: 0.002, release: 0.06, dur: 0.16 },
  snare: { gain: 0.22, attack: 0.002, release: 0.06, dur: 0.12 },
  hat: { gain: 0.09, attack: 0.001, release: 0.02, dur: 0.045 },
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

// Lead: [sixteenth, note, length in sixteenths]. Am – F – C – G, twice; the
// second pass lifts the melody an octave in places. The last note (E5) fills
// the final two sixteenths and hands over to the A4 of bar one.
const BARS_SPEC = [
  {
    root: 'A2',
    arp: ['A4', 'C5', 'E5', 'C5'],
    lead: [[0, 'A4', 2], [2, 'C5', 2], [4, 'E5', 2], [6, 'A5', 2], [8, 'G5', 1], [9, 'E5', 1], [10, 'C5', 2], [12, 'E5', 2], [14, 'A4', 2]],
  },
  {
    root: 'F2',
    arp: ['F4', 'A4', 'C5', 'A4'],
    lead: [[0, 'F4', 2], [2, 'A4', 2], [4, 'C5', 2], [6, 'F5', 2], [8, 'E5', 1], [9, 'C5', 1], [10, 'A4', 2], [12, 'C5', 2], [14, 'A4', 2]],
  },
  {
    root: 'C3',
    arp: ['E4', 'G4', 'C5', 'G4'],
    lead: [[0, 'E4', 2], [2, 'G4', 2], [4, 'C5', 2], [6, 'E5', 2], [8, 'D5', 1], [9, 'E5', 1], [10, 'G5', 2], [12, 'E5', 2], [14, 'C5', 2]],
  },
  {
    root: 'G2',
    arp: ['D4', 'G4', 'B4', 'G4'],
    lead: [[0, 'D4', 2], [2, 'G4', 2], [4, 'B4', 2], [6, 'D5', 2], [8, 'C5', 1], [9, 'B4', 1], [10, 'G4', 2], [12, 'B4', 2], [14, 'D5', 2]],
  },
  {
    root: 'A2',
    arp: ['A4', 'C5', 'E5', 'C5'],
    lead: [[0, 'A4', 2], [2, 'C5', 2], [4, 'E5', 2], [6, 'A5', 2], [8, 'C6', 1], [9, 'A5', 1], [10, 'E5', 2], [12, 'C5', 2], [14, 'E5', 2]],
  },
  {
    root: 'F2',
    arp: ['F4', 'A4', 'C5', 'A4'],
    lead: [[0, 'F4', 2], [2, 'A4', 2], [4, 'C5', 2], [6, 'F5', 2], [8, 'A5', 1], [9, 'F5', 1], [10, 'C5', 2], [12, 'A4', 2], [14, 'C5', 2]],
  },
  {
    root: 'C3',
    arp: ['E4', 'G4', 'C5', 'G4'],
    lead: [[0, 'E4', 2], [2, 'G4', 2], [4, 'C5', 2], [6, 'E5', 2], [8, 'G5', 1], [9, 'C6', 1], [10, 'G5', 2], [12, 'E5', 2], [14, 'G5', 2]],
  },
  {
    // Bar 8: G (dominant) with a 16th-note snare fill and E5 on the last
    // eighth, resolving into the A of the loop's downbeat.
    root: 'G2',
    arp: ['D4', 'G4', 'B4', 'G4'],
    lead: [[0, 'D4', 2], [2, 'G4', 2], [4, 'B4', 2], [6, 'D5', 2], [8, 'F5', 1], [9, 'E5', 1], [10, 'D5', 2], [12, 'B4', 2], [14, 'E5', 2]],
    fill: true,
  },
];

// Bass bounce: root, root, octave, root, fifth, root, octave, root.
const BASS_BOUNCE = [0, 0, 12, 0, 7, 0, 12, 0];

/**
 * The whole loop as flat note events: { t, dur, voice, freq, gain, attack,
 * release } with times in seconds from the loop start. Noise voices carry
 * freq 0. No note ever ends after the loop end.
 */
export function buildLoopEvents() {
  const events = [];
  const add = (t, dur, voice, freq) => {
    const env = ENVELOPES[voice];
    const length = Math.min(dur, LOOP.seconds - t);
    if (length <= 0) return;
    events.push({
      t,
      dur: length,
      voice,
      freq,
      gain: env.gain,
      attack: env.attack,
      release: env.release,
    });
  };

  BARS_SPEC.forEach((bar, index) => {
    const barStart = index * STEPS_PER_BAR * STEP;

    for (const [step, name, steps] of bar.lead) {
      add(barStart + step * STEP, steps * STEP, 'lead', noteFreq(name));
    }

    const rootFreq = noteFreq(bar.root);
    BASS_BOUNCE.forEach((semitones, i) => {
      const freq = rootFreq * 2 ** (semitones / 12);
      add(barStart + i * 2 * STEP, 2 * STEP, 'bass', freq);
    });

    // Off-beat 16th arpeggio: it fills the gaps the lead leaves, so the loop
    // never opens a quiet hole that would read as a cut.
    for (let step = 1; step < STEPS_PER_BAR; step += 2) {
      const name = bar.arp[((step - 1) / 2) % bar.arp.length];
      add(barStart + step * STEP, STEP, 'arp', noteFreq(name));
    }

    for (const step of [0, 8]) add(barStart + step * STEP, ENVELOPES.kick.dur, 'kick', 0);
    for (const step of [6, 14]) add(barStart + step * STEP, ENVELOPES.hat.dur, 'hat', 0);
    for (const step of [0, 2, 4, 6, 8, 10, 12, 14]) add(barStart + step * STEP, ENVELOPES.hat.dur, 'hat', 0);
    for (const step of bar.fill ? [4, 12, 13, 14, 15] : [4, 12]) {
      add(barStart + step * STEP, ENVELOPES.snare.dur, 'snare', 0);
    }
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

function playNote(ctx, destination, at, note) {
  const gain = envelope(ctx, at, note.dur, note.gain, note.attack, note.release);
  gain.connect(destination);
  const end = at + note.dur;

  if (note.voice === 'snare' || note.voice === 'hat') {
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer(ctx, 0.25);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(note.voice === 'snare' ? 1600 : 7000, at);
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
    source.type = note.voice === 'bass' ? 'triangle' : 'square';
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
const FADE_IN = 0.8;
const FADE_OUT = 0.35;
const TICK_MS = 100;
const LOOKAHEAD_PAD = 0.15;

let engine = null;

function AudioCtor() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext ?? window.webkitAudioContext ?? null;
}

function fadeTo(e, value, seconds) {
  const { ctx, master } = e;
  const now = ctx.currentTime;
  try {
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value ?? 0, now);
    master.gain.linearRampToValueAtTime(value, now + seconds);
  } catch {
    // A suspended context with a dead audio device: nothing to do.
  }
}

function ensureEngine() {
  if (engine) return engine;
  const Ctor = AudioCtor();
  if (!Ctor) return null;
  let ctx;
  try {
    ctx = new Ctor();
  } catch {
    return null;
  }
  const master = ctx.createGain();
  master.gain.setValueAtTime(0, ctx.currentTime);
  master.connect(ctx.destination);
  engine = { ctx, master, timer: null, nextLoopAt: 0 };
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

export function startMusic() {
  if (!isMusicOn()) return;
  const e = ensureEngine();
  if (!e) return;
  const { ctx } = e;
  try {
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch {
    // Older iOS without resume(): the notes simply stay silent.
  }
  if (!e.timer) {
    e.nextLoopAt = ctx.currentTime + START_DELAY;
    pump(e);
    e.timer = setInterval(() => pump(e), TICK_MS);
  }
  fadeTo(e, MASTER_GAIN, FADE_IN);
}

export function stopMusic() {
  const e = engine;
  if (!e) return;
  engine = null;
  if (e.timer) clearInterval(e.timer);
  e.timer = null;
  const { ctx } = e;
  fadeTo(e, 0, FADE_OUT);
  // Let the tail ring out, then release the audio device.
  setTimeout(() => {
    try {
      ctx.close?.();
    } catch {
      // already closed
    }
  }, FADE_OUT * 1000 + 120);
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
  const e = engine;
  if (!e) return;
  if (e.timer) clearInterval(e.timer);
  e.timer = null;
  const { ctx } = e;
  fadeTo(e, 0, 0.12);
  setTimeout(() => {
    try {
      ctx.suspend?.();
    } catch {
      // already suspended
    }
  }, 160);
}

function resumeFromHidden() {
  const e = engine;
  if (!e) {
    armFirstGesture();
    return;
  }
  if (!isMusicOn()) return;
  const { ctx } = e;
  try {
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch {
    // ignored: the next gesture retries
  }
  if (!e.timer) {
    pump(e);
    e.timer = setInterval(() => pump(e), TICK_MS);
  }
  fadeTo(e, MASTER_GAIN, 0.4);
}

// ---- First gesture ------------------------------------------------------------

// Browsers refuse to make a sound before the user touches the page. One
// listener, removed as soon as it fires, is all the autoplay policy needs.
const GESTURES = ['pointerdown', 'keydown', 'touchstart'];
let armed = false;

function onFirstGesture(event) {
  // The speaker button toggles itself: letting the gesture start the music
  // would make "turn it off" play a blip.
  if (event?.target?.closest?.('[data-music]')) return;
  disarmFirstGesture();
  if (isMusicOn()) startMusic();
}

function armFirstGesture() {
  if (armed || typeof window === 'undefined') return;
  armed = true;
  for (const type of GESTURES) {
    window.addEventListener(type, onFirstGesture, { capture: true, passive: true });
  }
}

function disarmFirstGesture() {
  if (!armed || typeof window === 'undefined') return;
  armed = false;
  for (const type of GESTURES) {
    window.removeEventListener(type, onFirstGesture, { capture: true });
  }
}

if (typeof window !== 'undefined') {
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) suspendForHidden();
      else resumeFromHidden();
    });
  }
  if (isMusicOn()) {
    // Chrome/Android answer this honestly: when the site has already earned
    // autoplay the music starts with the page; everywhere else the first tap
    // does it (and that first tap stays harmless when it already plays).
    let allowed = false;
    try {
      allowed = navigator.getAutoplayPolicy?.('audiocontext') === 'allowed';
    } catch {
      allowed = false;
    }
    if (allowed) startMusic();
    armFirstGesture();
  }
}

// ---- The button ---------------------------------------------------------------

/**
 * Wire a speaker button (the icon is markup): toggles the music and keeps
 * aria-pressed in sync. Safe to call with nothing (hub markup missing).
 */
export function mountMusicButton(button) {
  if (!button) return button;
  button.setAttribute('data-music', '');
  if (!button.hasAttribute('type')) button.setAttribute('type', 'button');
  const sync = () => button.setAttribute('aria-pressed', String(isMusicOn()));
  button.addEventListener('click', () => {
    toggleMusic();
    sync();
  });
  sync();
  return button;
}

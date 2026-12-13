import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOOP,
  VOICES,
  MASTER_GAIN,
  TIMBRES,
  noteFreq,
  buildLoopEvents,
  eventsForLoops,
  scheduleLoop,
  loadMusicOn,
  saveMusicOn,
  isMusicOn,
  toggleMusic,
  mountMusicButton,
} from '../src/music.js';

const memory = () => {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
};

const EPS = 1e-6;

// ---- The loop is one musical unit, and it repeats without a seam ----------

test('the loop length follows the tempo and the bars', () => {
  assert.equal(LOOP.bars, 16);
  assert.equal(LOOP.beatsPerBar, 4);
  assert.ok(LOOP.bpm >= 145 && LOOP.bpm <= 165, `tempo ${LOOP.bpm} out of range`);
  assert.ok(Math.abs(LOOP.seconds - (60 / LOOP.bpm) * LOOP.beatsPerBar * LOOP.bars) < EPS);
});

// ---- It sounds like an arcade cabinet, not a Christmas jingle ----------------

const STEP = 60 / LOOP.bpm / 4;

/** Note step (sixteenths from the loop start) → the bar and step inside it. */
const stepsByBar = (events, voice) => {
  const bars = new Map();
  for (const e of events) {
    if (e.voice !== voice) continue;
    const step = Math.round(e.t / STEP);
    const bar = Math.floor(step / 16);
    if (!bars.has(bar)) bars.set(bar, []);
    bars.get(bar).push(step % 16);
  }
  return bars;
};

const pitchClass = (freq) => Math.round(12 * Math.log2(freq / 440) + 69) % 12;

const A_MINOR_FAMILY = new Set([0, 2, 4, 5, 6, 7, 8, 9, 11]); // C D E F F# G G# A B

test('the track is a fast minor arcade theme and no voice is a triangle bell', () => {
  // Fast enough for a shoot-'em-up stage, not the old 132 BPM jingle.
  assert.ok(LOOP.bpm >= 145 && LOOP.bpm <= 165, `tempo ${LOOP.bpm} out of range`);

  const events = buildLoopEvents();
  const pitched = events.filter((e) => ['lead', 'bass', 'arp'].includes(e.voice));
  assert.ok(pitched.length > 100, `only ${pitched.length} pitched notes`);

  // A minor family: the minor third (C) is there, the major third (C#) is not,
  // and the only outside notes are the dorian 6th and the leading tone the
  // turnarounds lean on. A major-key I-IV-V-I cadence cannot survive this.
  const used = new Set(pitched.map((e) => pitchClass(e.freq)));
  for (const pc of used) assert.ok(A_MINOR_FAMILY.has(pc), `pitch class ${pc} is outside A minor`);
  assert.ok(used.has(0), 'no minor third: the tune is not minor');
  assert.ok(!used.has(1), 'major third present: the tune drifted major');

  // No triangle-only bell arp: every pitched voice is a pulse with an
  // explicit duty cycle, and the lead really alternates between the thin
  // 12.5% pulse and the 25% one.
  for (const voice of ['lead', 'bass', 'arp']) {
    assert.equal(TIMBRES[voice].wave, 'pulse', `${voice} is not a pulse wave`);
    assert.ok([0.125, 0.25, 0.5].includes(TIMBRES[voice].duty), `${voice} has no duty cycle`);
  }
  for (const voice of ['kick', 'snare', 'hat']) {
    assert.notEqual(TIMBRES[voice].wave, 'triangle', `${voice} is a triangle tone`);
  }
  for (const e of pitched) assert.ok(e.duty > 0 && e.duty <= 0.5, `no pulse duty: ${JSON.stringify(e)}`);
  const leadDuties = [...new Set(events.filter((e) => e.voice === 'lead').map((e) => e.duty))].sort();
  assert.deepEqual(leadDuties, [0.125, 0.25], `lead duties ${leadDuties.join('/')}`);
});

test('the kick lands on 1 and 3, the snare answers on 2 and 4, the hats stay tight', () => {
  const events = buildLoopEvents();
  const kicks = stepsByBar(events, 'kick');
  const snares = stepsByBar(events, 'snare');
  for (let bar = 0; bar < LOOP.bars; bar += 1) {
    assert.ok(kicks.get(bar)?.includes(0), `bar ${bar + 1}: no kick on beat 1`);
    assert.ok(kicks.get(bar)?.includes(8), `bar ${bar + 1}: no kick on beat 3`);
    assert.ok(snares.get(bar)?.includes(4), `bar ${bar + 1}: no snare on beat 2`);
    assert.ok(snares.get(bar)?.includes(12), `bar ${bar + 1}: no snare on beat 4`);
  }

  // Closed 16th-or-tighter hats on the offbeats: no ringing open hat, which
  // is what gave the old loop its sleigh-bell shimmer.
  const hats = events.filter((e) => e.voice === 'hat');
  assert.ok(hats.length >= LOOP.bars * 4, `only ${hats.length} hats`);
  for (const hat of hats) assert.ok(hat.dur <= 0.05, `hat rings ${hat.dur.toFixed(3)}s: too open`);
});

test('the bass drives in eighths with octave jumps, and the lead is staccato', () => {
  const events = buildLoopEvents();
  const bass = events.filter((e) => e.voice === 'bass');
  const lead = events.filter((e) => e.voice === 'lead');

  assert.ok(bass.length >= LOOP.bars * 8, `only ${bass.length} bass notes: not an eighth-note drive`);
  const octaveJumps = bass.filter((e, i) => i > 0 && Math.abs(e.freq / bass[i - 1].freq - 2) < 0.02);
  assert.ok(octaveJumps.length >= LOOP.bars, `only ${octaveJumps.length} octave jumps in the bass`);
  assert.ok(bass.every((e) => e.dur <= 2 * STEP + EPS), 'bass notes are too long: that is a pad, not a drive');

  const mean = lead.reduce((sum, e) => sum + e.dur, 0) / lead.length;
  assert.ok(mean <= 1.6 * STEP, `mean lead note ${mean.toFixed(3)}s is not staccato`);
});

test('the last bar turns around into the first bar', () => {
  const events = buildLoopEvents();
  const lead = events.filter((e) => e.voice === 'lead');
  const bass = events.filter((e) => e.voice === 'bass');

  // Starts on the tonic, and the final lead note is the leading tone (G#) or
  // the dominant (E) hanging there, so the wrap resolves instead of cutting.
  assert.equal(pitchClass(lead[0].freq), 9, 'the first lead note is not the tonic (A)');
  assert.ok([8, 4].includes(pitchClass(lead[lead.length - 1].freq)), 'the last lead note does not lean home');
  assert.equal(pitchClass(bass[0].freq), 9, 'the first bass note is not the tonic (A)');
  assert.equal(pitchClass(bass[bass.length - 1].freq), 4, 'the last bar is not on the dominant (E)');
});

test('every note lives inside the loop: no note is cut by the wrap', () => {
  const events = buildLoopEvents();
  assert.ok(events.length > 50, `only ${events.length} notes`);
  for (const e of events) {
    assert.ok(e.t >= 0, `note before the start: ${JSON.stringify(e)}`);
    assert.ok(e.dur > 0, `zero-length note: ${JSON.stringify(e)}`);
    assert.ok(
      e.t + e.dur <= LOOP.seconds + EPS,
      `note runs past the loop end (${(e.t + e.dur).toFixed(6)} > ${LOOP.seconds.toFixed(6)}): ${JSON.stringify(e)}`,
    );
  }
});

test('notes are handed to the scheduler in time order', () => {
  const events = buildLoopEvents();
  for (let i = 1; i < events.length; i += 1) {
    assert.ok(events[i].t >= events[i - 1].t, `note ${i} starts before the previous one`);
  }
});

test('the loop joins end to start with no gap and no silence', () => {
  const events = buildLoopEvents();
  // The last sound of the loop must reach the exact end of the loop, and the
  // first sound must start exactly at 0: the wrap has no hole at all.
  const lastEnd = Math.max(...events.map((e) => e.t + e.dur));
  assert.ok(Math.abs(lastEnd - LOOP.seconds) < EPS, `loop ends ${(LOOP.seconds - lastEnd).toFixed(6)}s early`);
  assert.ok(events.some((e) => e.t === 0), 'nothing sounds on the downbeat of the loop');

  // And the loop never opens a hole inside itself (chip tunes are dense; a
  // long silence would read as the "cortón" Ale complained about).
  const spans = events.map((e) => [e.t, e.t + e.dur]).sort((a, b) => a[0] - b[0]);
  let covered = 0;
  for (const [start, end] of spans) {
    const gap = start - covered;
    assert.ok(gap < 0.3, `silence gap of ${gap.toFixed(3)}s at ${start.toFixed(3)}s`);
    covered = Math.max(covered, end);
  }
});

test('loop k+1 starts exactly where loop k ends (no drift, no overlap)', () => {
  const one = buildLoopEvents();
  const three = eventsForLoops(3);
  assert.equal(three.length, one.length * 3);
  for (let i = 0; i < one.length; i += 1) {
    assert.ok(Math.abs(three[i].t - one[i].t) < EPS, 'first loop shifted');
    for (const k of [1, 2]) {
      const shifted = three[i + k * one.length];
      assert.ok(
        Math.abs(shifted.t - (one[i].t + k * LOOP.seconds)) < EPS,
        `note ${i} of loop ${k} is not exactly one loop later`,
      );
      assert.ok(Math.abs(shifted.dur - one[i].dur) < EPS, `note ${i} of loop ${k} changed length`);
      assert.equal(shifted.voice, one[i].voice);
    }
  }
});

test('every note has an attack and a release that fit inside it', () => {
  for (const e of buildLoopEvents()) {
    assert.ok(e.attack > 0, `no attack: ${JSON.stringify(e)}`);
    assert.ok(e.release > 0, `no release: ${JSON.stringify(e)}`);
    assert.ok(
      e.attack + e.release <= e.dur + EPS,
      `envelope longer than the note: ${JSON.stringify(e)}`,
    );
  }
});

test('voices are the chip set and their pitches are sane', () => {
  const pitched = new Set(['lead', 'bass', 'arp']);
  for (const e of buildLoopEvents()) {
    assert.ok(VOICES.includes(e.voice), `unknown voice ${e.voice}`);
    if (pitched.has(e.voice)) {
      assert.ok(e.freq >= 40 && e.freq <= 4000, `pitch out of range: ${JSON.stringify(e)}`);
    } else {
      assert.equal(e.freq, 0, `drum voice ${e.voice} should not carry a pitch`);
    }
  }
});

test('note names turn into the right frequencies', () => {
  assert.ok(Math.abs(noteFreq('A4') - 440) < EPS);
  assert.ok(Math.abs(noteFreq('A3') - 220) < EPS);
  assert.ok(Math.abs(noteFreq('C5') - 523.2511306011972) < EPS);
  assert.throws(() => noteFreq('H4'));
  assert.throws(() => noteFreq(''));
});

// ---- The scheduler places those notes at sample times ---------------------

/** Minimal AudioContext stand-in that records when every source starts/stops. */
const stubCtx = () => {
  const started = [];
  const stopped = [];
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
  });
  const ctx = {
    sampleRate: 44100,
    currentTime: 0,
    started,
    stopped,
    createGain: () => ({ gain: param(), connect: (n) => n, disconnect() {} }),
    createOscillator: () => ({
      type: 'square',
      frequency: param(),
      detune: param(),
      connect: (n) => n,
      start: (t) => started.push(t),
      stop: (t) => stopped.push(t),
    }),
    createBiquadFilter: () => ({ type: 'lowpass', frequency: param(), Q: param(), connect: (n) => n, disconnect() {} }),
    createBuffer: (channels, length) => ({
      length,
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: () => ({
      buffer: null,
      loop: false,
      connect: (n) => n,
      start: (t) => started.push(t),
      stop: (t) => stopped.push(t),
    }),
  };
  return ctx;
};

test('scheduleLoop places every note at its absolute time and never past the loop end', () => {
  const ctx = stubCtx();
  const master = { connect: (n) => n };
  const when = 10;

  scheduleLoop(ctx, master, when);

  const events = buildLoopEvents();
  assert.equal(ctx.started.length, events.length, 'one source per note');
  for (let i = 0; i < events.length; i += 1) {
    assert.ok(Math.abs(ctx.started[i] - (when + events[i].t)) < EPS, `note ${i} scheduled late/early`);
    assert.ok(Math.abs(ctx.stopped[i] - (when + events[i].t + events[i].dur)) < EPS, `note ${i} release shifted`);
    assert.ok(ctx.stopped[i] <= when + LOOP.seconds + EPS, `note ${i} rings past the loop end`);
  }
});

test('loops scheduled one after another stay continuous', () => {
  const ctx = stubCtx();
  const master = { connect: (n) => n };
  const base = 3.5;
  scheduleLoop(ctx, master, base);
  const firstLoop = ctx.started.length;
  const firstStarts = ctx.started.slice();
  scheduleLoop(ctx, master, base + LOOP.seconds);

  assert.equal(ctx.started.length, firstLoop * 2);
  for (let i = 0; i < firstLoop; i += 1) {
    assert.ok(
      Math.abs(ctx.started[i + firstLoop] - (firstStarts[i] + LOOP.seconds)) < EPS,
      `note ${i} of the second loop is not exactly one loop after the first`,
    );
  }
});

// ---- The on/off choice lives on the phone, like the name and the icon ----

test('music is ON by default', () => {
  assert.equal(loadMusicOn(memory()), true);
  assert.equal(loadMusicOn(undefined), true);
});

test('the choice survives the next visit', () => {
  const s = memory();
  saveMusicOn(false, s);
  assert.equal(loadMusicOn(s), false);
  saveMusicOn(true, s);
  assert.equal(loadMusicOn(s), true);
});

test('a stored value we do not understand still means ON', () => {
  const s = memory();
  s.setItem('impostor:music', 'quizas');
  assert.equal(loadMusicOn(s), true);
  s.setItem('impostor:music', '');
  assert.equal(loadMusicOn(s), true);
});

test('a broken or unavailable storage never throws', () => {
  const broken = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('quota'); },
  };
  assert.equal(loadMusicOn(broken), true);
  assert.doesNotThrow(() => saveMusicOn(false, broken));
});

test('toggling flips the choice without an audio device and keeps it', () => {
  const before = isMusicOn();
  assert.doesNotThrow(() => toggleMusic());
  assert.equal(isMusicOn(), !before);
  assert.doesNotThrow(() => toggleMusic());
  assert.equal(isMusicOn(), before);
});

test('the master volume is quiet enough to sit under a conversation', () => {
  assert.ok(MASTER_GAIN > 0.05 && MASTER_GAIN <= 0.12, `master ${MASTER_GAIN}`);
});

test('mounting without a button (hub markup missing) is harmless', () => {
  assert.equal(mountMusicButton(null), null);
  assert.equal(mountMusicButton(undefined), undefined);
});

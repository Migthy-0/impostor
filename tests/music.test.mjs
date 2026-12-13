import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOOP,
  VOICES,
  MASTER_GAIN,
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
  assert.equal(LOOP.bars, 8);
  assert.equal(LOOP.beatsPerBar, 4);
  assert.ok(LOOP.bpm >= 120 && LOOP.bpm <= 140, `tempo ${LOOP.bpm} out of range`);
  assert.ok(Math.abs(LOOP.seconds - (60 / LOOP.bpm) * LOOP.beatsPerBar * LOOP.bars) < EPS);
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

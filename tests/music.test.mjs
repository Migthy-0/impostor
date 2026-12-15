import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LOOP,
  TRACK_LOOP,
  TRACK_SOURCES,
  pickTrackSource,
  loadRenderedTrack,
  createEngine,
  startEngine,
  startPlayback,
  suspendEngine,
  resumeEngine,
  stopEngine,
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
  stopMusic,
  mountMusicButton,
  initMusic,
  attemptAutoplay,
  startMusic,
  AUTOPLAY_WAIT_MS,
} from '../src/shared/music.js';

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
    destination: {},
    started,
    offsets: [],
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
      start: (t, offset) => {
        started.push(t);
        ctx.offsets.push(offset);
      },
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

// ---- The rendered track: Ale's saved gentle-stream prompt, as a file ---------

test('the rendered loop is a whole number of bars of samples', () => {
  assert.equal(TRACK_LOOP.bars, 16);
  assert.equal(TRACK_LOOP.beatsPerBar, 4);
  assert.equal(TRACK_LOOP.bpm, 110);
  // Whole bars: the bar length is the engine's own (rounded) bar, so loopEnd is
  // exactly `bars` bars of samples at the file's rate, never a fractional bar.
  const barSeconds = (60 / TRACK_LOOP.bpm) * TRACK_LOOP.beatsPerBar;
  assert.equal(TRACK_LOOP.barSamples, Math.round(barSeconds * TRACK_LOOP.sampleRate));
  assert.equal(TRACK_LOOP.loopStart, 0);
  const samples = TRACK_LOOP.loopEnd * TRACK_LOOP.sampleRate;
  assert.ok(
    Math.abs(samples - TRACK_LOOP.bars * TRACK_LOOP.barSamples) < 1e-6,
    `loopEnd is ${samples} samples, not ${TRACK_LOOP.bars} bars`,
  );
  assert.ok(TRACK_LOOP.loopEnd > 30 && TRACK_LOOP.loopEnd < 90, `loop is ${TRACK_LOOP.loopEnd}s`);
});

test('the rendered track is picked by what this browser can play', () => {
  const webm = pickTrackSource((type) => (type.startsWith('audio/webm') ? 'probably' : ''));
  assert.equal(webm?.url, '/music/deep-code-circuit.webm');
  const m4a = pickTrackSource((type) => (type.startsWith('audio/mp4') ? 'maybe' : ''));
  assert.equal(m4a?.url, '/music/deep-code-circuit.m4a', 'Safari without WebM must get the AAC file');
  assert.equal(pickTrackSource(() => ''), null, 'a browser with none of them falls back to the chip loop');
  assert.equal(pickTrackSource(() => { throw new Error('no'); }), null);
  assert.equal(pickTrackSource(undefined), null);
  assert.deepEqual(
    TRACK_SOURCES.map((s) => s.type),
    ['audio/webm; codecs=opus', 'audio/mp4; codecs=mp4a.40.2'],
    'Opus first, AAC as the fallback the browser has already answered for',
  );
});

test('the encoded loop ships small and in the container it claims', () => {
  for (const source of TRACK_SOURCES) {
    const bytes = readFileSync(new URL(`../public${source.url}`, import.meta.url));
    assert.ok(bytes.length > 1000, `${source.url} is empty`);
    assert.ok(bytes.length < 700 * 1024, `${source.url} is ${Math.round(bytes.length / 1024)} KB`);
    if (source.url.endsWith('.webm')) {
      assert.deepEqual([...bytes.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3], 'not an EBML/WebM file');
    } else {
      assert.equal(bytes.subarray(4, 8).toString('latin1'), 'ftyp', 'not an MP4/M4A file');
    }
  }
});

test('a file that cannot be fetched or decoded resolves to nothing', async () => {
  const source = TRACK_SOURCES[0];
  const bytes = new ArrayBuffer(8);
  const okFetch = async () => ({ ok: true, arrayBuffer: async () => bytes });
  const ctx = { decodeAudioData: async () => ({ duration: TRACK_LOOP.loopEnd }) };

  assert.equal(await loadRenderedTrack(ctx, { source, fetch: async () => ({ ok: false }) }), null);
  assert.equal(await loadRenderedTrack(ctx, { source, fetch: async () => { throw new Error('offline'); } }), null);
  assert.equal(await loadRenderedTrack(ctx, { source: null }), null);
  assert.equal(await loadRenderedTrack(null, { source }), null);

  const badDecoder = { decodeAudioData: async () => { throw new Error('unsupported'); } };
  assert.equal(await loadRenderedTrack(badDecoder, { source, fetch: okFetch }), null);

  const buffer = { duration: TRACK_LOOP.loopEnd };
  assert.deepEqual(
    await loadRenderedTrack({ decodeAudioData: async () => buffer }, { source, fetch: okFetch }),
    buffer,
  );
});

test('the rendered loop starts on its first sample and loops on the last bar', async () => {
  const ctx = stubCtx();
  const e = createEngine(ctx);
  const buffer = { duration: TRACK_LOOP.loopEnd + 0.01 };

  await startEngine(e, async () => buffer);

  assert.equal(e.source?.buffer, buffer);
  assert.equal(e.source.loop, true);
  assert.equal(e.source.loopStart, 0);
  assert.equal(e.source.loopEnd, TRACK_LOOP.loopEnd, 'the loop does not end on the last bar');
  assert.equal(ctx.started.length, 1, 'the file plays, no synthesized notes');
  assert.equal(ctx.offsets[0], 0, 'playback does not start on the first sample');
  assert.equal(e.timer, null, 'the synth scheduler is still running under the file');

  stopEngine(e);
});

test('without the rendered file the synthesized arcade loop still plays', async () => {
  const ctx = stubCtx();
  const e = createEngine(ctx);

  await startEngine(e, async () => null);

  assert.equal(e.source, null, 'a decoded file played even though loading failed');
  assert.notEqual(e.timer, null, 'the fallback loop never started');
  assert.ok(ctx.started.length > 0, 'the fallback scheduled no notes');

  stopEngine(e);
  assert.equal(e.timer, null);
});

test('a decoder that pads the end still loops on the last bar', async () => {
  const ctx = stubCtx();
  const e = createEngine(ctx);
  // AAC in MP4 can hand back a few extra samples: the loop must not run past the bar.
  const short = { duration: TRACK_LOOP.loopEnd - 0.0001 };

  await startEngine(e, async () => short);

  assert.equal(e.source.loopEnd, short.duration);
  stopEngine(e);
});

// ---- The standard volume comes in at once, never from the GainNode default ---
// Starting, resuming and hiding are all ramps off the engine's own known gain:
// start/resume are a 20 ms de-click straight to MASTER_GAIN (no fade-in, Ale),
// hiding is a gradual fade to silence before the device is released.

/**
 * A context whose gain params behave like a browser's: `value` reports the
 * node's static value — 1 on a fresh GainNode — and never the scheduled
 * automation, which is what a fade must not read back. Every automation call is
 * recorded on the param so the test can replay the gain timeline.
 */
const automationCtx = () => {
  const started = [];
  const suspended = [];
  const resumed = [];
  const param = () => {
    const calls = [];
    return {
      value: 1,
      calls,
      setValueAtTime(v, t) { calls.push({ m: 'set', v, t }); },
      linearRampToValueAtTime(v, t) { calls.push({ m: 'linear', v, t }); },
      exponentialRampToValueAtTime(v, t) { calls.push({ m: 'exponential', v, t }); },
      setTargetAtTime(v, t, c) { calls.push({ m: 'target', v, t, c }); },
      cancelScheduledValues(t) { calls.push({ m: 'cancel', t }); },
    };
  };
  const ctx = {
    state: 'running',
    sampleRate: 44100,
    currentTime: 0,
    destination: {},
    resume: async () => { resumed.push(ctx.currentTime); },
    suspend: async () => { suspended.push(ctx.currentTime); },
    createGain: () => ({ gain: param(), connect: (n) => n }),
    createBufferSource: () => ({
      buffer: null,
      loop: false,
      connect: (n) => n,
      start: (t, offset) => started.push({ t, offset }),
      stop: () => {},
    }),
  };
  return { ctx, started, suspended, resumed };
};

/**
 * The gain these recorded automation calls produce at `t`. It starts at the
 * GainNode default of 1, so a fade that leaves the node there shows up.
 * `cancel` only drops future events, so it changes nothing in a replay.
 */
const gainAtTime = (calls, t) => {
  let value = 1;
  let since = 0;
  for (const c of calls) {
    if (c.m !== 'set' && c.m !== 'linear') continue;
    if (c.m === 'set') {
      if (c.t > t) return value;
      value = c.v;
      since = c.t;
      continue;
    }
    // A linear ramp runs from the value at the previous event to `v` at `t`.
    if (t <= c.t) {
      if (c.t <= since) return c.v;
      return value + ((c.v - value) * (t - since)) / (c.t - since);
    }
    value = c.v;
    since = c.t;
  }
  return value;
};

/** The hottest the master gain gets across the whole fade: never above target. */
const loudestGain = (calls, seconds = 6) => {
  let loudest = 0;
  for (let t = 0; t <= seconds; t += 0.005) loudest = Math.max(loudest, gainAtTime(calls, t));
  return loudest;
};

test('the music starts at the standard volume within 20 ms, never from the GainNode default of 1', async () => {
  const { ctx } = automationCtx();
  const e = createEngine(ctx);
  const calls = e.master.gain.calls;

  // The node is pinned at 0 the moment it exists: it is never at its default 1.
  assert.deepEqual(calls, [{ m: 'set', v: 0, t: 0 }], 'the master gain does not start at silence');

  await startEngine(e, async () => ({ duration: TRACK_LOOP.loopEnd }));
  startPlayback(e);

  const sets = calls.filter((c) => c.m === 'set');
  assert.equal(sets.at(-1).v, 0, 'the fade-up starts from the node default, not from silence');
  assert.ok(
    sets.every((c) => c.v <= MASTER_GAIN),
    `the master gain was set above ${MASTER_GAIN}: ${JSON.stringify(sets)}`,
  );

  // One short de-click ramp from that explicit 0 straight up to MASTER_GAIN:
  // no audible fade-in, and no click either.
  const ramp = calls.at(-1);
  assert.equal(ramp.m, 'linear', `the start ends with a ${ramp.m}, not a ramp`);
  assert.equal(ramp.v, MASTER_GAIN);
  assert.ok(ramp.t > 0 && ramp.t <= 0.02, `the start reaches the standard volume in ${ramp.t}s`);
  assert.ok(
    Math.abs(gainAtTime(calls, ramp.t) - MASTER_GAIN) < EPS,
    `at ${ramp.t}s the music is at ${gainAtTime(calls, ramp.t)}, not at ${MASTER_GAIN}`,
  );

  // By the time the first notes are audible it is already at steady state.
  assert.ok(
    Math.abs(gainAtTime(calls, 0.05) - MASTER_GAIN) < EPS,
    `0.05s after the tap the level is ${gainAtTime(calls, 0.05)}, not ${MASTER_GAIN}`,
  );

  // Nothing in the timeline ever plays louder than the target volume.
  assert.ok(
    loudestGain(calls) <= MASTER_GAIN + 1e-9,
    `the master gain reaches ${loudestGain(calls).toFixed(3)}, above ${MASTER_GAIN}`,
  );

  stopEngine(e);
});

test('a ramp that starts mid-way continues from where the music already is', async () => {
  const { ctx } = automationCtx();
  const e = createEngine(ctx);

  await startEngine(e, async () => ({ duration: TRACK_LOOP.loopEnd }));
  startPlayback(e);
  const halfway = e.master.gain.calls.at(-1).t / 2; // half-way up the de-click ramp
  ctx.currentTime = halfway;

  // Starting again must not jump: it picks up the gain the music is at.
  startPlayback(e);

  const seeded = e.master.gain.calls.filter((c) => c.m === 'set').at(-1);
  assert.equal(seeded.t, halfway);
  assert.ok(
    Math.abs(seeded.v - MASTER_GAIN / 2) < 1e-9,
    `the second start jumped to ${seeded.v} instead of continuing at ${MASTER_GAIN / 2}`,
  );
  const ramp = e.master.gain.calls.at(-1);
  assert.equal(ramp.v, MASTER_GAIN);
  assert.ok(ramp.t - halfway <= 0.02, `the second ramp takes ${ramp.t - halfway}s`);
  assert.ok(
    loudestGain(e.master.gain.calls) <= MASTER_GAIN + 1e-9,
    `the second start reaches ${loudestGain(e.master.gain.calls).toFixed(3)}`,
  );

  stopEngine(e);
});

test('leaving the page ramps the music down over half a second, then suspends', async () => {
  const { ctx, suspended } = automationCtx();
  const e = createEngine(ctx);

  await startEngine(e, async () => ({ duration: TRACK_LOOP.loopEnd }));
  startPlayback(e);
  ctx.currentTime = 3; // the music is already playing at the standard volume
  assert.ok(Math.abs(gainAtTime(e.master.gain.calls, 3) - MASTER_GAIN) < EPS, 'not at steady state yet');

  const suspendAfterMs = suspendEngine(e);
  const calls = e.master.gain.calls;

  // The hide is a real fade to silence, not a cut.
  const ramp = calls.at(-1);
  assert.equal(ramp.m, 'linear', `the hide ends with a ${ramp.m}, not a ramp`);
  assert.equal(ramp.v, 0, 'hiding the page does not fade the music to silence');
  const seconds = ramp.t - 3;
  assert.ok(seconds >= 0.5, `hiding the page fades out in ${seconds}s: that is a cut`);
  const half = gainAtTime(calls, 3 + seconds / 2);
  assert.ok(
    half < MASTER_GAIN * 0.75 && half > 0,
    `half-way through the hide the level is ${half.toFixed(4)}, not decaying gradually`,
  );

  // It starts from the volume the music holds now, never from gain.value (1).
  const seeded = calls.filter((c) => c.m === 'set').at(-1);
  assert.equal(seeded.v, MASTER_GAIN, 'the hide started from the node default or from 0');

  // The device is released after the fade, never before it ends.
  assert.ok(
    suspendAfterMs >= seconds * 1000,
    `the engine suspends after ${suspendAfterMs}ms, before the ${seconds}s fade is through`,
  );
  assert.equal(suspended.length, 0, 'the context was suspended in the middle of the fade');

  // …and it does suspend, once the ramp is through (short fade, same code path).
  const fast = automationCtx();
  const quick = createEngine(fast.ctx);
  await startEngine(quick, async () => ({ duration: TRACK_LOOP.loopEnd }));
  startPlayback(quick);
  const quickMs = suspendEngine(quick, { fade: 0.05 });
  assert.ok(quickMs >= 50, `the suspend waits only ${quickMs}ms`);
  await new Promise((done) => setTimeout(done, quickMs + 80));
  assert.equal(fast.suspended.length, 1, 'the audio device stayed awake after hiding the page');
});

test('coming back brings the music in at the standard volume within 20 ms', async () => {
  const { ctx } = automationCtx();
  const e = createEngine(ctx);

  await startEngine(e, async () => ({ duration: TRACK_LOOP.loopEnd }));
  startPlayback(e);
  ctx.currentTime = 1;
  suspendEngine(e);

  ctx.currentTime = 5; // the hide faded to silence while the tab was away
  assert.ok(Math.abs(gainAtTime(e.master.gain.calls, 5)) < EPS, 'the hidden fade left sound on');

  resumeEngine(e);

  const calls = e.master.gain.calls;
  const seeded = calls.filter((c) => c.m === 'set').at(-1);
  assert.equal(seeded.t, 5);
  assert.equal(seeded.v, 0, 'the resume starts from gain.value, not from the real gain');
  const ramp = calls.at(-1);
  assert.equal(ramp.m, 'linear');
  assert.equal(ramp.v, MASTER_GAIN);
  assert.ok(ramp.t - 5 <= 0.02, `the resume takes ${ramp.t - 5}s to reach the standard volume`);
  assert.ok(
    Math.abs(gainAtTime(calls, 5.02) - MASTER_GAIN) < EPS,
    `0.02s after coming back the level is ${gainAtTime(calls, 5.02)}, not ${MASTER_GAIN}`,
  );
  assert.ok(
    Math.abs(gainAtTime(calls, 5.05) - MASTER_GAIN) < EPS,
    `the resumed music is not at steady state at 0.05s: ${gainAtTime(calls, 5.05)}`,
  );
  assert.ok(
    loudestGain(calls, 8) <= MASTER_GAIN + 1e-9,
    `the resume reaches ${loudestGain(calls, 8).toFixed(3)}, above ${MASTER_GAIN}`,
  );

  stopEngine(e);
});

// PRESERVE: the speaker button's own fade-out is unchanged (gentle, not a cut).
test('turning the speaker off still fades the music out gently', async () => {
  const { ctx } = automationCtx();
  const e = createEngine(ctx);

  await startEngine(e, async () => ({ duration: TRACK_LOOP.loopEnd }));
  startPlayback(e);
  ctx.currentTime = 2; // playing at the standard volume
  stopEngine(e);

  const ramp = e.master.gain.calls.at(-1);
  assert.equal(ramp.m, 'linear', `the off fades with a ${ramp.m}, not a ramp`);
  assert.equal(ramp.v, 0);
  const seconds = ramp.t - 2;
  assert.ok(seconds >= 0.2 && seconds <= 1, `the off fade takes ${seconds}s`);
  assert.equal(e.stopped, true);
});

// ---- Starting at load when the browser allows it, first tap as the fallback --
// Browsers keep sound behind a gesture unless the site earned autoplay (the
// installed PWA on Android, a high Media Engagement Index on desktop). Ale had
// to tap the screen before the music began («tengo que dar clic en cualquier
// lado para que comience a sonar»): the page must now try on its own, and stay
// silent — never an error, never a prompt — when the browser says no.

const tick = (ms = 20) => new Promise((done) => setTimeout(done, ms));

/** A window stand-in that records its listeners and can dispatch a gesture. */
const fakeWindow = () => {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn({ type, target: null, ...event });
    },
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
};

/**
 * A context stand-in with the one behaviour that matters here: `resume()` brings
 * it up running only when the browser lets it (`gate.open`), and every state
 * change fires 'statechange' like a real AudioContext.
 */
const autoplayRig = ({ openAtLoad = false } = {}) => {
  const gate = { open: openAtLoad };
  const started = [];
  const stateListeners = new Set();
  let state = 'suspended';
  let creations = 0;
  let resumeCalls = 0;

  const setState = (next) => {
    if (state === next) return;
    state = next;
    for (const fn of [...stateListeners]) fn({ type: 'statechange' });
  };
  const param = () => ({
    value: 1,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
  });
  const ctx = {
    get state() {
      return state;
    },
    sampleRate: 44100,
    currentTime: 0,
    destination: {},
    addEventListener(type, fn) {
      if (type === 'statechange') stateListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'statechange') stateListeners.delete(fn);
    },
    resume() {
      resumeCalls += 1;
      if (gate.open) setState('running');
      return Promise.resolve();
    },
    suspend() {
      setState('suspended');
      return Promise.resolve();
    },
    createGain: () => ({ gain: param(), connect: (n) => n }),
    createBufferSource: () => ({
      buffer: null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      connect: (n) => n,
      start: (t, offset) => started.push({ t, offset }),
      stop: () => {},
    }),
  };
  // The browser's AudioContext is a constructor: the page must call `new` once.
  function Ctor() {
    creations += 1;
    return ctx;
  }

  return {
    ctx,
    gate,
    started,
    Ctor,
    setState,
    load: async () => ({ duration: TRACK_LOOP.loopEnd }),
    get creations() {
      return creations;
    },
    get resumeCalls() {
      return resumeCalls;
    },
  };
};

test('the attempt at load gives up inside the 300 ms bound', () => {
  assert.ok(AUTOPLAY_WAIT_MS > 0 && AUTOPLAY_WAIT_MS <= 300, `the load-time wait is ${AUTOPLAY_WAIT_MS}ms`);
});

test('with autoplay allowed the music starts with the page, no tap needed', async () => {
  const rig = autoplayRig({ openAtLoad: true });
  const win = fakeWindow();

  const e = await initMusic({ window: win, createContext: rig.Ctor, load: rig.load, waitMs: 20 });
  await tick();

  assert.equal(rig.creations, 1, 'the page never asked the browser for sound');
  assert.equal(rig.resumeCalls >= 1, true, 'a suspended context was never woken');
  assert.equal(rig.ctx.state, 'running');
  assert.equal(rig.started.length, 1, 'the music did not start at load');
  assert.equal(e.source?.loop, true, 'the rendered loop is not what plays at load');
  assert.equal(win.listenerCount(), 0, 'the first-gesture fallback stayed armed after the music started');

  stopMusic();
});

test('when autoplay is blocked nothing plays until a tap, and then exactly one source', async () => {
  const rig = autoplayRig({ openAtLoad: false });
  const win = fakeWindow();

  const e = await initMusic({ window: win, createContext: rig.Ctor, load: rig.load, waitMs: 10 });
  await tick();

  assert.equal(rig.ctx.state, 'suspended', 'the context came up running with no gesture');
  assert.equal(rig.started.length, 0, 'the music played before any gesture');
  assert.equal(e.source, null, 'a source was created on a blocked context');
  assert.equal(e.timer, null, 'the synth fallback ran on a blocked context');
  assert.ok(win.listenerCount() > 0, 'the first-gesture fallback was not armed');

  rig.gate.open = true; // the tap is what the browser was waiting for
  win.dispatch('pointerdown');
  await tick();

  assert.equal(rig.started.length, 1, 'the first tap did not start exactly one source');
  assert.equal(win.listenerCount(), 0, 'the gesture listeners stayed armed after the music started');

  win.dispatch('pointerdown');
  win.dispatch('touchstart');
  win.dispatch('keydown');
  await tick();
  assert.equal(rig.started.length, 1, 'a later tap started a second source');

  stopMusic();
});

test('a gesture after the autoplay start does not start a second source', async () => {
  const rig = autoplayRig({ openAtLoad: true });
  const win = fakeWindow();

  await initMusic({ window: win, createContext: rig.Ctor, load: rig.load, waitMs: 20 });
  await tick();
  assert.equal(rig.started.length, 1);

  for (const type of ['pointerdown', 'keydown', 'touchstart']) win.dispatch(type);
  startMusic(); // the speaker button's own start path, for good measure
  await tick();

  assert.equal(rig.started.length, 1, 'a gesture after the autoplay start started a second source');

  stopMusic();
});

test('a context the browser unblocks later starts the music exactly once', async () => {
  const rig = autoplayRig({ openAtLoad: false });
  const win = fakeWindow();

  await initMusic({ window: win, createContext: rig.Ctor, load: rig.load, waitMs: 10 });
  await tick();
  assert.equal(rig.started.length, 0, 'the music started while the context was blocked');

  rig.setState('running'); // no gesture from us: the browser made the call
  await tick();
  assert.equal(rig.started.length, 1, 'the unblocked context did not start the music');

  rig.setState('suspended');
  rig.setState('running');
  await tick();
  assert.equal(rig.started.length, 1, 'the context coming back started a second source');

  stopMusic();
});

test('music OFF creates no audio context and starts nothing', async () => {
  assert.equal(isMusicOn(), true, 'this test needs the default ON preference');
  toggleMusic(); // OFF, as the phone remembered it
  try {
    const rig = autoplayRig({ openAtLoad: true });
    const win = fakeWindow();

    const e = await initMusic({ window: win, createContext: rig.Ctor, load: rig.load, waitMs: 10 });
    win.dispatch('pointerdown');
    await tick();

    assert.equal(e, null, 'the page started the music for a phone that turned it off');
    assert.equal(rig.creations, 0, 'a context was created for a phone that turned the music off');
    assert.equal(rig.started.length, 0, 'the music played with the preference off');
  } finally {
    if (!isMusicOn()) toggleMusic();
    stopMusic();
  }
});

test('a browser that says audiocontext is disallowed is not woken up', async () => {
  const rig = autoplayRig({ openAtLoad: false });
  const win = fakeWindow();

  const e = await initMusic({
    window: win,
    createContext: rig.Ctor,
    load: rig.load,
    waitMs: 10,
    policy: 'disallowed',
  });
  await tick();

  assert.equal(rig.resumeCalls, 0, 'the context the browser forbade was resumed anyway');
  assert.equal(rig.started.length, 0);
  assert.ok(win.listenerCount() > 0, 'the first-gesture fallback is not armed');

  // And a later attempt without the hint answers honestly for a context that
  // stays blocked: it asks once, gets nothing, and stays silent.
  assert.equal(await attemptAutoplay(e, { waitMs: 10 }), false);
  assert.equal(rig.resumeCalls, 1, 'the blocked context was resumed once, never in a loop');
  assert.equal(rig.started.length, 0);

  stopMusic();
});

// PRESERVE: the speaker button's own tap never starts the music through the
// first-gesture path (that would make "turn it off" play a blip).
test('a tap on the speaker button does not start the music through the fallback', async () => {
  const rig = autoplayRig({ openAtLoad: false });
  const win = fakeWindow();

  await initMusic({ window: win, createContext: rig.Ctor, load: rig.load, waitMs: 10 });
  await tick();
  const button = { closest: (selector) => (selector === '[data-music]' ? {} : null) };

  win.dispatch('pointerdown', { target: button });
  await tick();

  assert.equal(rig.started.length, 0, 'the speaker button started the music through the first-gesture path');
  assert.ok(win.listenerCount() > 0, 'the speaker tap disarmed the gesture fallback');

  // A real tap on the page still does it.
  rig.gate.open = true;
  win.dispatch('pointerdown');
  await tick();
  assert.equal(rig.started.length, 1);

  stopMusic();
});

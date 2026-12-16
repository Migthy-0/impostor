import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  alivePlayers,
  resolveVote,
  finalResult,
  revealResult,
  endRoundCaught,
} from '../supabase/functions/_shared/round-rules.js';

const players = ['a', 'b', 'c', 'd', 'e'];
const names = { a: 'Ana', b: 'Bea', c: 'Cy', d: 'Dan', e: 'Eva' };
const vote = (voter, target) => ({ voter, target });

test('alivePlayers drops eliminated ids and keeps order', () => {
  assert.deepEqual(alivePlayers(players, ['b', 'd']), ['a', 'c', 'e']);
  assert.deepEqual(alivePlayers(players), players);
});

test('resolveVote stays pending until every alive player voted', () => {
  const r = resolveVote({
    playerIds: players,
    impostorIds: ['a', 'b'],
    eliminated: [],
    votes: [vote('c', 'a'), vote('d', 'a')],
  });
  assert.equal(r.kind, 'pending');
  assert.equal(r.expected, 5);
  assert.equal(r.cast, 2);
});

test('an eliminated player is not expected to vote in the next round', () => {
  // 5 players, 'b' eliminated: 4 alive voters are needed.
  const three = resolveVote({
    playerIds: players,
    impostorIds: ['a'],
    eliminated: ['b'],
    votes: [vote('a', 'c'), vote('c', 'a'), vote('d', 'c')],
  });
  assert.equal(three.kind, 'pending');
  assert.equal(three.expected, 4);
});

test('one impostor voted out ends the round (single-impostor flow unchanged)', () => {
  const r = resolveVote({
    playerIds: players,
    impostorIds: ['a'],
    eliminated: [],
    votes: [vote('b', 'a'), vote('c', 'a'), vote('d', 'a'), vote('e', 'a'), vote('a', 'b')],
  });
  assert.equal(r.kind, 'eliminated');
  assert.equal(r.target, 'a');
  assert.equal(r.wasImpostor, true);
  assert.equal(r.continues, false);
});

test('two impostors, one voted out with another alive and fewer than crew: game continues', () => {
  // 5 players, impostors a and b. Crew c, d, e. Vote out a.
  const r = resolveVote({
    playerIds: players,
    impostorIds: ['a', 'b'],
    eliminated: [],
    votes: [vote('b', 'a'), vote('c', 'a'), vote('d', 'a'), vote('e', 'a'), vote('a', 'c')],
  });
  assert.equal(r.kind, 'eliminated');
  assert.equal(r.target, 'a');
  assert.equal(r.wasImpostor, true);
  assert.equal(r.impostorsLeft, 1);
  assert.equal(r.crewLeft, 3);
  assert.equal(r.continues, true);
});

test('two impostors, a crewmate voted out while impostors are not outnumbered: game continues', () => {
  // 6 players, 2 impostors: after one crewmate leaves, 2 impostors vs 3 crew.
  const six = ['a', 'b', 'c', 'd', 'e', 'f'];
  const r = resolveVote({
    playerIds: six,
    impostorIds: ['a', 'b'],
    eliminated: [],
    votes: [vote('a', 'c'), vote('b', 'c'), vote('c', 'd'), vote('d', 'c'), vote('e', 'c'), vote('f', 'c')],
  });
  assert.equal(r.kind, 'eliminated');
  assert.equal(r.wasImpostor, false);
  assert.equal(r.continues, true);
});

test('impostors equal to crew after elimination: round ends, impostors win', () => {
  // Alive a(imp), b(imp), c(crew), d(crew). Vote out d -> imp 2 vs crew 1.
  const r = resolveVote({
    playerIds: players,
    impostorIds: ['a', 'b'],
    eliminated: ['e'],
    votes: [vote('a', 'd'), vote('b', 'd'), vote('c', 'd'), vote('d', 'a')],
  });
  assert.equal(r.kind, 'eliminated');
  assert.equal(r.target, 'd');
  assert.equal(r.continues, false);
});

test('a tie is not an elimination', () => {
  const r = resolveVote({
    playerIds: players,
    impostorIds: ['a', 'b'],
    eliminated: [],
    votes: [vote('b', 'c'), vote('c', 'a'), vote('d', 'c'), vote('e', 'a'), vote('a', 'c')],
  });
  assert.equal(r.kind, 'eliminated');
  // Alive a, b, c, d (e eliminated). c and d get two votes each.
  const tie = resolveVote({
    playerIds: players,
    impostorIds: ['a', 'b'],
    eliminated: ['e'],
    votes: [vote('a', 'c'), vote('b', 'd'), vote('c', 'd'), vote('d', 'c')],
  });
  assert.equal(tie.kind, 'tie');
  assert.deepEqual(tie.winners.sort(), ['c', 'd']);
});

test('finalResult lists every player with their votes and reveals impostors and word', () => {
  const res = finalResult({
    players: players.map((id) => ({ id, name: names[id] })),
    impostorIds: ['a'],
    word: 'Tacos',
    counts: { a: 3, c: 1 },
    winners: ['a'],
    tie: false,
    caught: true,
  });
  assert.deepEqual(res.impostors, ['Ana']);
  assert.equal(res.word, 'Tacos');
  assert.equal(res.caught, true);
  assert.equal(res.votes.length, 5);
  assert.deepEqual(res.votes.find((v) => v.id === 'a'), { id: 'a', name: 'Ana', avatar: null, votes: 3 });
  assert.deepEqual(res.winners, ['Ana']);
});

test('finalResult carries the picked avatar into the tally', () => {
  const res = finalResult({
    players: [
      { id: 'a', name: 'Ana', avatar: 'cat' },
      { id: 'b', name: 'Bea', avatar: null },
    ],
    impostorIds: ['a'],
    word: 'Tacos',
    counts: { a: 2 },
    winners: ['a'],
    tie: false,
    caught: true,
  });
  assert.deepEqual(res.votes.find((v) => v.id === 'a'), { id: 'a', name: 'Ana', avatar: 'cat', votes: 2 });
  assert.deepEqual(res.votes.find((v) => v.id === 'b'), { id: 'b', name: 'Bea', avatar: null, votes: 0 });
});

test('revealResult publishes the impostor players and word without any vote tally or win state', () => {
  const res = revealResult({
    players: [
      { id: 'a', name: 'Ana', avatar: 'cat' },
      { id: 'b', name: 'Bea', avatar: null },
      { id: 'c', name: 'Cy', avatar: 'pizza' },
    ],
    impostorIds: ['b', 'c'],
    word: 'Tacos',
  });
  assert.deepEqual(res, {
    phase: 'reveal',
    impostors: ['Bea', 'Cy'],
    impostor_players: [
      { id: 'b', name: 'Bea', avatar: null },
      { id: 'c', name: 'Cy', avatar: 'pizza' },
    ],
    word: 'Tacos',
    votes: [],
    tie: false,
    caught: false,
  });
});

test('endRoundCaught is true only when every impostor was eliminated', () => {
  assert.equal(endRoundCaught(['a', 'b'], ['a']), false);
  assert.equal(endRoundCaught(['a', 'b'], ['a', 'b']), true);
  assert.equal(endRoundCaught(['a'], ['a']), true);
});

test('eliminationReveal exposes the role only when the option is on', async () => {
  const { eliminationReveal } = await import('../supabase/functions/_shared/round-rules.js');
  assert.deepEqual(eliminationReveal({ revealOnEliminate: true, wasImpostor: true }), { was_impostor: true });
  assert.deepEqual(eliminationReveal({ revealOnEliminate: true, wasImpostor: false }), { was_impostor: false });
  assert.equal(eliminationReveal({ revealOnEliminate: false, wasImpostor: true }), null);
  assert.equal(eliminationReveal({ revealOnEliminate: undefined, wasImpostor: true }), null);
});

test('publicElimination leaks no role hint when the reveal option is off', async () => {
  const { publicElimination } = await import('../supabase/functions/_shared/round-rules.js');
  const off = publicElimination({ revealOnEliminate: false, wasImpostor: true, impostorsLeft: 1 });
  assert.equal('impostors_left' in off, false);
  assert.equal('revealed' in off, false);
  const on = publicElimination({ revealOnEliminate: true, wasImpostor: false, impostorsLeft: 2 });
  assert.deepEqual(on, { revealed: { was_impostor: false }, impostors_left: 2 });
});

test('a skipped vote ties with a player that shares the most votes: nobody is eliminated', async () => {
  const { SKIP } = await import('../supabase/functions/_shared/round-rules.js');
  const r = resolveVote({
    playerIds: players,
    impostorIds: ['a'],
    votes: [vote('a', 'c'), vote('b', 'c'), vote('c', 'a'), vote('d', SKIP), vote('e', SKIP)],
  });
  assert.equal(r.kind, 'tie');
});

test('when most votes are skips, nobody is eliminated', async () => {
  const { SKIP } = await import('../supabase/functions/_shared/round-rules.js');
  const r = resolveVote({
    playerIds: players,
    impostorIds: ['a'],
    votes: [vote('a', SKIP), vote('b', SKIP), vote('c', SKIP), vote('d', 'a'), vote('e', 'c')],
  });
  assert.equal(r.kind, 'tie');
});

test('a player with more votes than any skip is still eliminated', async () => {
  const { SKIP } = await import('../supabase/functions/_shared/round-rules.js');
  const r = resolveVote({
    playerIds: players,
    impostorIds: ['a'],
    votes: [vote('a', 'c'), vote('b', 'c'), vote('c', 'd'), vote('d', 'c'), vote('e', SKIP)],
  });
  assert.equal(r.kind, 'eliminated');
  assert.equal(r.target, 'c');
});

test('one impostor, five players: a crewmate voted out and the crew still outnumbers: game continues', () => {
  // 5 players, 1 impostor a. Vote out crewmate e: 1 impostor vs 3 crew.
  const r = resolveVote({
    playerIds: players,
    impostorIds: ['a'],
    eliminated: [],
    votes: [vote('a', 'e'), vote('b', 'e'), vote('c', 'e'), vote('d', 'e'), vote('e', 'a')],
  });
  assert.equal(r.kind, 'eliminated');
  assert.equal(r.wasImpostor, false);
  assert.equal(r.impostorsLeft, 1);
  assert.equal(r.crewLeft, 3);
  assert.equal(r.continues, true);
});

test('one impostor, four players: the first elimination of a crewmate ends the round', () => {
  const four = ['a', 'b', 'c', 'd'];
  const r = resolveVote({
    playerIds: four,
    impostorIds: ['a'],
    eliminated: [],
    votes: [vote('a', 'd'), vote('b', 'd'), vote('c', 'd'), vote('d', 'a')],
  });
  assert.equal(r.kind, 'eliminated');
  assert.equal(r.wasImpostor, false);
  assert.equal(r.continues, false);
});

test('one impostor, three players: the first elimination ends the round', () => {
  const three = ['a', 'b', 'c'];
  const r = resolveVote({
    playerIds: three,
    impostorIds: ['a'],
    eliminated: [],
    votes: [vote('a', 'c'), vote('b', 'c'), vote('c', 'b')],
  });
  assert.equal(r.kind, 'eliminated');
  assert.equal(r.continues, false);
});

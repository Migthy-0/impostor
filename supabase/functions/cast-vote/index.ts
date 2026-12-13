import { createClient } from 'jsr:@supabase/supabase-js@2';
import { alivePlayers, resolveVote, finalResult, publicElimination, SKIP } from '../_shared/round-rules.js';

// CORS: the PWA runs on a different origin than the functions host, so every
// response (including preflight) needs these headers or the browser blocks it.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-app-proto',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * cast-vote: records one vote with the caller's verified identity, keeps a
 * public votes_cast counter on the room, and when every ALIVE player has voted,
 * resolves the round server-side (rules in _shared/round-rules.js).
 *
 * With 2+ impostors an elimination does not end the game: the room stays in
 * `result` with a public `phase: 'eliminated'` payload and no impostor
 * identity, until someone reveals it or the host decides (round-action).
 * Clients never read the votes table directly.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const { room_code, target } = await req.json();
    if (!room_code || !target) throw new Error('room_code and target required');

    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const { data: { user }, error: authErr } = await admin.auth.getUser(jwt);
    if (authErr || !user) throw new Error('unauthorized');

    const { data: players, error: playersErr } = await admin
      .from('players')
      .select('id, name, avatar')
      .eq('room_code', room_code)
      .order('joined_at');
    if (playersErr || !players) throw new Error('players query failed');
    const ids = players.map((p: any) => p.id);
    if (!ids.includes(user.id)) throw new Error('not a player in this room');

    const { data: room, error: roomErr } = await admin
      .from('rooms')
      .select('config')
      .eq('id', room_code)
      .single();
    if (roomErr || !room) throw new Error('room not found');

    const eliminated: string[] = room.config?.eliminated ?? [];
    const alive = alivePlayers(ids, eliminated);
    if (!alive.includes(user.id)) throw new Error('you were eliminated from this game');

    // "skip" (omitir) is a vote for nobody; the client never sends the nil UUID.
    const choice = target === 'skip' ? SKIP : target;
    if (choice !== SKIP && !alive.includes(choice)) throw new Error('target is not a player');
    if (choice === user.id) throw new Error('you cannot vote for yourself');

    const deadline = Number(room.config?.vote_deadline ?? 0);
    const expired = deadline > 0 && Date.now() > deadline;
    if (expired) {
      // Time is up: every alive player who has not voted is recorded as skipped.
      // A late vote is not accepted after this, so nobody can change a skip.
      const { data: cast, error: castErr } = await admin
        .from('votes')
        .select('voter')
        .eq('room_code', room_code);
      if (castErr) throw castErr;
      const done = new Set((cast ?? []).map((v: any) => v.voter));
      const missing = alive
        .filter((id: string) => !done.has(id))
        .map((id: string) => ({ room_code, voter: id, target: SKIP }));
      if (missing.length) {
        const { error: fillErr } = await admin.from('votes').insert(missing);
        if (fillErr) throw fillErr;
      }
    } else {
      const { error: voteErr } = await admin
        .from('votes')
        .upsert({ room_code, voter: user.id, target: choice }, { onConflict: 'room_code,voter' });
      if (voteErr) throw voteErr;
    }

    const { data: voteRows, error: votesErr } = await admin
      .from('votes')
      .select('voter, target')
      .eq('room_code', room_code);
    if (votesErr) throw votesErr;
    const votes = (voteRows ?? []).map((v: any) => ({ voter: v.voter, target: v.target }));

    const config: Record<string, unknown> = { ...room.config, votes_cast: votes.length };
    const updates: Record<string, unknown> = { config };
    // A finished vote closes its timer: the next vote waits for everybody to be ready again.
    const closeVoteTimer = async () => {
      delete config.vote_deadline;
      const { error: readyErr } = await admin
        .from('players')
        .update({ ready_at: null })
        .eq('room_code', room_code);
      if (readyErr) throw readyErr;
    };

    const { data: hands, error: handsErr } = await admin
      .from('hands')
      .select('word, is_impostor, player_id')
      .eq('room_code', room_code);
    if (handsErr) throw handsErr;
    const impostorIds = (hands ?? []).filter((h: any) => h.is_impostor).map((h: any) => h.player_id);
    const word = (hands ?? []).find((h: any) => !h.is_impostor)?.word ?? '';

    const r = resolveVote({ playerIds: ids, impostorIds, eliminated, votes });

    if (r.kind === 'pending') {
      // A new vote is under way: the tie note from the previous vote no longer applies.
      if ((config.result as { phase?: string } | null)?.phase === 'tie') config.result = null;
      const { error } = await admin.from('rooms').update(updates).eq('id', room_code);
      if (error) throw error;
      return json({ ok: true, votes_cast: votes.length, expected: r.expected, done: false });
    }

    const nameOf = (id: string) => players.find((p: any) => p.id === id)?.name ?? id;
    const tally = players.map((p: any) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar ?? null,
      votes: r.counts[p.id] ?? 0,
    }));

    if (r.kind === 'tie') {
      // Nobody is eliminated and the round goes on: clear this vote and send everyone back to the cards.
      const { error: clearErr } = await admin.from('votes').delete().eq('room_code', room_code);
      if (clearErr) throw clearErr;
      config.votes_cast = 0;
      config.next_screen = 'card';
      config.result = { phase: 'tie', votes: tally };
      updates.state = 'playing';
      await closeVoteTimer();
      const { error: tieErr } = await admin.from('rooms').update(updates).eq('id', room_code);
      if (tieErr) throw tieErr;
      return json({ ok: true, votes_cast: votes.length, expected: alive.length, done: false, tie: true });
    }

    if (r.kind === 'eliminated' && r.continues) {
      // The game goes on: announce the elimination, keep impostor identity hidden.
      config.eliminated = [...eliminated, r.target];
      // Role fields (the reveal AND the impostors-left count, which gives the
      // role away) are written only when the host enabled the reveal option.
      const { revealed, impostors_left } = publicElimination({
        revealOnEliminate: !!room.config?.reveal_on_eliminate,
        wasImpostor: r.wasImpostor,
        impostorsLeft: r.impostorsLeft,
      });
      config.result = {
        phase: 'eliminated',
        eliminated: {
          id: r.target,
          name: nameOf(r.target),
          ...(revealed ? { revealed } : {}),
        },
        ...(impostors_left !== undefined ? { impostors_left } : {}),
        votes: tally,
        tie: false,
      };
      updates.state = 'result';
    } else {
      const tie = r.kind === 'tie';
      const caught = !tie && r.wasImpostor;
      config.result = finalResult({
        players,
        impostorIds,
        word,
        counts: r.counts,
        winners: tie ? r.winners : [r.target],
        tie,
        caught,
      });
      updates.state = 'result';
    }

    await closeVoteTimer();
    const { error: updErr } = await admin.from('rooms').update(updates).eq('id', room_code);
    if (updErr) throw updErr;

    return json({ ok: true, votes_cast: votes.length, expected: alive.length, done: true });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 400,
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    });
  }
});

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, 'content-type': 'application/json' },
  });
}

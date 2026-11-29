import { createClient } from 'jsr:@supabase/supabase-js@2';

// CORS: the PWA runs on a different origin than the functions host, so every
// response (including preflight) needs these headers or the browser blocks it.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * cast-vote: records one vote with the caller's verified identity, keeps a
 * public votes_cast counter on the room, and when every player has voted,
 * tallies server-side and writes the public result (winner names, whether
 * the impostor was caught). Clients never read the votes table directly.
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
      .select('id, name')
      .eq('room_code', room_code)
      .order('joined_at');
    if (playersErr || !players) throw new Error('players query failed');
    const ids = players.map((p: any) => p.id);
    if (!ids.includes(user.id)) throw new Error('not a player in this room');
    if (!ids.includes(target)) throw new Error('target is not a player');
    if (target === user.id) throw new Error('you cannot vote for yourself');

    const { error: voteErr } = await admin
      .from('votes')
      .upsert({ room_code, voter: user.id, target }, { onConflict: 'room_code,voter' });
    if (voteErr) throw voteErr;

    const { count, error: countErr } = await admin
      .from('votes')
      .select('*', { count: 'exact', head: true })
      .eq('room_code', room_code);
    if (countErr) throw countErr;

    const { data: room, error: roomErr } = await admin
      .from('rooms')
      .select('config')
      .eq('id', room_code)
      .single();
    if (roomErr || !room) throw new Error('room not found');

    const config = { ...room.config, votes_cast: count };

    let result = null;
    if (count >= players.length) {
      // Tally: count votes per target.
      const { data: votes, error: votesErr } = await admin
        .from('votes')
        .select('target')
        .eq('room_code', room_code);
      if (votesErr) throw votesErr;
      const tallyMap = new Map<string, number>();
      for (const v of votes ?? []) {
        tallyMap.set(v.target, (tallyMap.get(v.target) ?? 0) + 1);
      }
      const max = Math.max(...tallyMap.values());
      const winners = [...tallyMap.entries()].filter(([, n]) => n === max).map(([id]) => id);

      const nameOf = (id: string) => players.find((p: any) => p.id === id)?.name ?? id;
      const { data: hands, error: handsErr } = await admin
        .from('hands')
        .select('word, is_impostor, player_id')
        .eq('room_code', room_code);
      if (handsErr) throw handsErr;
      const impostors = (hands ?? []).filter((h: any) => h.is_impostor).map((h: any) => h.player_id);
      // Only a single, unambiguous accusation convicts. A tie means the table
      // never agreed, so the impostor walks free.
      const tie = winners.length > 1;
      const caught = !tie && impostors.includes(winners[0]);
      // The word everyone else had: the word of any non-impostor hand.
      const word = (hands ?? []).find((h: any) => !h.is_impostor)?.word ?? '';

      result = {
        votes: players.map((p: any) => ({ id: p.id, name: p.name, votes: tallyMap.get(p.id) ?? 0 })),
        winners: winners.map(nameOf),
        impostors: impostors.map(nameOf),
        word,
        tie,
        caught,
      };
      config.result = result;
    }

    const updates: Record<string, unknown> = { config };
    if (result) { updates.state = 'result'; }
    await admin.from('rooms').update(updates).eq('id', room_code);

    return new Response(JSON.stringify({ ok: true, votes_cast: count, done: !!result }), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 400,
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    });
  }
});

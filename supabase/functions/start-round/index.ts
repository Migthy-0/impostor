// deno-lint-ignore-file no-explicit-any
import { createClient } from 'jsr:@supabase/supabase-js@2';

// CORS: the PWA runs on a different origin than the functions host, so every
// response (including preflight) needs these headers or the browser blocks it.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * start-round: server-side deal. Reads the room config, picks a word and
 * impostors, writes private hands (RLS: each player reads only their own),
 * then flips the room to 'playing'. Clients never see others' words.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const { room_code } = await req.json();
    if (!room_code) throw new Error('room_code required');

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const { data: room, error: roomErr } = await admin
      .from('rooms')
      .select('id, host_id, config, state')
      .eq('id', room_code)
      .single();
    if (roomErr || !room) throw new Error('room not found');

    const { data: players, error: playersErr } = await admin
      .from('players')
      .select('id')
      .eq('room_code', room_code)
      .order('joined_at');
    if (playersErr || !players) throw new Error('players query failed');
    const playerIds: string[] = players.map((p: any) => p.id);

    const { category, impostors } = room.config;
    if (playerIds.length < 3) throw new Error('need at least 3 players');
    if (impostors * 2 >= playerIds.length) throw new Error('too many impostors');

    // Deal: shuffle players, first N are impostors.
    const shuffled = [...playerIds].sort(() => Math.random() - 0.5);
    const impostorSet = new Set(shuffled.slice(0, impostors));

    // Pick a random word from the pack (packs mirrored server-side).
    const { CATEGORIES } = await import('./wordpacks.ts');
    const words = CATEGORIES[category];
    if (!words) throw new Error(`unknown category: ${category}`);
    const word = words[Math.floor(Math.random() * words.length)];

    // A new round must start from zero: votes persist across rounds, and stale
    // rows made cast-vote reach "everyone voted" after the first fresh vote.
    const { error: voteClearErr } = await admin.from('votes').delete().eq('room_code', room_code);
    if (voteClearErr) throw voteClearErr;
    // Same for hands: a player who left the room keeps a stale hand that the
    // tally would count as an impostor.
    const { error: handClearErr } = await admin.from('hands').delete().eq('room_code', room_code);
    if (handClearErr) throw handClearErr;

    const rows = playerIds.map((id) => ({
      room_code,
      player_id: id,
      word: impostorSet.has(id) ? 'IMPOSTOR' : word,
      is_impostor: impostorSet.has(id),
    }));
    const { error: handErr } = await admin.from('hands').upsert(rows);
    if (handErr) throw handErr;

    const startedAt = new Date().toISOString();
    // A new round starts with no eliminations, result or vote counter.
    await admin
      .from('rooms')
      .update({
        state: 'playing',
        started_at: startedAt,
        config: { ...room.config, eliminated: [], result: null, votes_cast: 0 },
      })
      .eq('id', room_code);

    return new Response(JSON.stringify({ ok: true, round: { started_at: startedAt } }), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 400,
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    });
  }
});

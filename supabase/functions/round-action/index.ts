import { createClient } from 'jsr:@supabase/supabase-js@2';
import { endRoundCaught, finalResult } from '../_shared/round-rules.js';

// CORS: same reasoning as cast-vote; the PWA and the functions host differ in origin.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * round-action: the moves that follow an elimination when 2+ impostors play.
 *   reveal      any player in the room may reveal the eliminated player's role
 *               (the answer is read from their hand here and written publicly
 *               only at this moment, never before)
 *   next-vote   host only: start another vote among the players still in the game
 *   end-round   host only: end the round with the real verdict
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const { room_code, action } = await req.json();
    if (!room_code || !action) throw new Error('room_code and action required');

    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const { data: { user }, error: authErr } = await admin.auth.getUser(jwt);
    if (authErr || !user) throw new Error('unauthorized');

    const { data: room, error: roomErr } = await admin
      .from('rooms')
      .select('host_id, config')
      .eq('id', room_code)
      .single();
    if (roomErr || !room) throw new Error('room not found');

    const { data: players, error: playersErr } = await admin
      .from('players')
      .select('id, name')
      .eq('room_code', room_code)
      .order('joined_at');
    if (playersErr || !players) throw new Error('players query failed');
    if (!players.some((p: any) => p.id === user.id)) throw new Error('not a player in this room');

    const result = room.config?.result;
    if (result?.phase !== 'eliminated') throw new Error('no elimination is waiting for an answer');

    if (action === 'reveal') {
      if (result.eliminated.revealed) return json({ ok: true, revealed: true });
      const { data: hand, error: handErr } = await admin
        .from('hands')
        .select('is_impostor')
        .eq('room_code', room_code)
        .eq('player_id', result.eliminated.id)
        .single();
      if (handErr || !hand) throw new Error('hand not found');
      const config = {
        ...room.config,
        result: {
          ...result,
          eliminated: { ...result.eliminated, revealed: { was_impostor: !!hand.is_impostor } },
        },
      };
      const { error } = await admin.from('rooms').update({ config }).eq('id', room_code);
      if (error) throw error;
      return json({ ok: true, revealed: true });
    }

    if (room.host_id !== user.id) throw new Error('only the host can do that');

    if (action === 'next-vote') {
      const { error: clearErr } = await admin.from('votes').delete().eq('room_code', room_code);
      if (clearErr) throw clearErr;
      const config = { ...room.config, votes_cast: 0, result: null };
      const { error } = await admin.from('rooms').update({ config, state: 'playing' }).eq('id', room_code);
      if (error) throw error;
      return json({ ok: true });
    }

    if (action === 'end-round') {
      const { data: hands, error: handsErr } = await admin
        .from('hands')
        .select('word, is_impostor, player_id')
        .eq('room_code', room_code);
      if (handsErr) throw handsErr;
      const impostorIds = (hands ?? []).filter((h: any) => h.is_impostor).map((h: any) => h.player_id);
      const word = (hands ?? []).find((h: any) => !h.is_impostor)?.word ?? '';
      const eliminated: string[] = room.config?.eliminated ?? [];
      const counts = Object.fromEntries((result.votes ?? []).map((v: any) => [v.id, v.votes]));

      const finished = finalResult({
        players,
        impostorIds,
        word,
        counts,
        winners: [result.eliminated.id],
        tie: false,
        caught: endRoundCaught(impostorIds, eliminated),
      });
      const config = { ...room.config, result: finished };
      const { error } = await admin.from('rooms').update({ config, state: 'result' }).eq('id', room_code);
      if (error) throw error;
      return json({ ok: true });
    }

    throw new Error(`unknown action: ${action}`);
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

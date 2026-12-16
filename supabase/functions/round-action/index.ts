import { createClient } from 'jsr:@supabase/supabase-js@2';
import { revealResult } from '../_shared/round-rules.js';

// CORS: same reasoning as cast-vote; the PWA and the functions host differ in origin.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-app-proto',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * round-action: the host's moves on the round.
 *   reveal      (IRL voting) reveal the impostor(s) and the word to every phone:
 *               moves the room to `result` with the reveal payload
 *   next-vote   legacy: another vote among the players still in the game
 *   continue    legacy: back to the cards for everyone
 * The legacy actions keep their old contract (they require a pending
 * elimination) so already-open clients are not broken mid-round.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const { room_code, action } = await req.json();
    if (!room_code || !action) throw new Error('room_code and action required');
    if (action !== 'next-vote' && action !== 'continue' && action !== 'reveal') {
      throw new Error(`unknown action: ${action}`);
    }

    const jwt = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );
    const { data: { user }, error: authErr } = await admin.auth.getUser(jwt);
    if (authErr || !user) throw new Error('unauthorized');

    const { data: room, error: roomErr } = await admin
      .from('rooms')
      .select('host_id, config, state')
      .eq('id', room_code)
      .single();
    if (roomErr || !room) throw new Error('room not found');

    const { data: players, error: playersErr } = await admin
      .from('players')
      .select('id, name, avatar')
      .eq('room_code', room_code);
    if (playersErr || !players) throw new Error('players query failed');
    if (!players.some((p: any) => p.id === user.id)) throw new Error('not a player in this room');
    if (room.host_id !== user.id) throw new Error('only the host can do that');

    if (action === 'reveal') {
      // Idempotent: a second tap after the reveal landed is already done.
      if (room.state === 'result' && room.config?.result?.phase === 'reveal') {
        return json({ ok: true });
      }
      if (room.state !== 'playing') throw new Error('the round is not running');

      const { data: hands, error: handsErr } = await admin
        .from('hands')
        .select('word, is_impostor, player_id')
        .eq('room_code', room_code);
      if (handsErr || !hands) throw new Error('hands query failed');
      const impostorIds = (hands ?? [])
        .filter((h: any) => h.is_impostor)
        .map((h: any) => h.player_id);
      const word = (hands ?? []).find((h: any) => !h.is_impostor)?.word ?? '';

      const config = {
        ...room.config,
        votes_cast: 0,
        result: revealResult({ players, impostorIds, word }),
        next_screen: 'card',
        vote_deadline: undefined,
      };
      const { error } = await admin
        .from('rooms')
        .update({ config, state: 'result' })
        .eq('id', room_code);
      if (error) throw error;
      return json({ ok: true });
    }

    if (room.config?.result?.phase !== 'eliminated') {
      throw new Error('no elimination is waiting for an answer');
    }

    const { error: clearErr } = await admin.from('votes').delete().eq('room_code', room_code);
    if (clearErr) throw clearErr;

    // Both legacy moves send everyone to the cards; the vote opens again only when all are ready.
    const config = {
      ...room.config,
      votes_cast: 0,
      result: null,
      next_screen: 'card',
      vote_deadline: undefined,
    };
    const { error: readyErr } = await admin.from('players').update({ ready_at: null }).eq('room_code', room_code);
    if (readyErr) throw readyErr;
    const { error } = await admin.from('rooms').update({ config, state: 'playing' }).eq('id', room_code);
    if (error) throw error;
    return json({ ok: true });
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

import { createClient } from 'jsr:@supabase/supabase-js@2';

// CORS: same reasoning as cast-vote; the PWA and the functions host differ in origin.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-app-proto',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * round-action: the host's moves after an elimination when 2+ impostors play.
 *   next-vote   start another vote among the players still in the game (everyone goes to the vote screen)
 *   continue    back to the cards for everyone; the same players then vote again when ready
 * Both reset the vote counter and the vote rows. The roles of eliminated players
 * are never read here: cast-vote writes them only under the reveal option.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const { room_code, action } = await req.json();
    if (!room_code || !action) throw new Error('room_code and action required');
    if (action !== 'next-vote' && action !== 'continue') throw new Error(`unknown action: ${action}`);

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
      .select('id')
      .eq('room_code', room_code);
    if (playersErr || !players) throw new Error('players query failed');
    if (!players.some((p: any) => p.id === user.id)) throw new Error('not a player in this room');
    if (room.host_id !== user.id) throw new Error('only the host can do that');

    if (room.config?.result?.phase !== 'eliminated') {
      throw new Error('no elimination is waiting for an answer');
    }

    const { error: clearErr } = await admin.from('votes').delete().eq('room_code', room_code);
    if (clearErr) throw clearErr;

    // Both moves send everyone to the cards; the vote opens again only when all are ready.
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

// deno-lint-ignore-file no-explicit-any
import { createClient } from 'jsr:@supabase/supabase-js@2';

/**
 * start-round: server-side deal. Reads the room config, picks a word and
 * impostors, writes private hands (RLS: each player reads only their own),
 * then flips the room to 'playing'. Clients never see others' words.
 */
Deno.serve(async (req) => {
  try {
    const { room_code } = await req.json();
    if (!room_code) throw new Error('room_code required');

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const { data: room, error: roomErr } = await admin
      .from('rooms')
      .select('id, host_id, config, players, state')
      .eq('id', room_code)
      .single();
    if (roomErr || !room) throw new Error('room not found');

    const { category, impostors } = room.config;
    const players: string[] = room.players.map((p: any) => p.id);
    if (players.length < 3) throw new Error('need at least 3 players');
    if (impostors >= Math.floor(players.length / 2)) throw new Error('too many impostors');

    // Deal: shuffle players, first N are impostors.
    const shuffled = [...players].sort(() => Math.random() - 0.5);
    const impostorSet = new Set(shuffled.slice(0, impostors));

    // Pick a random word from the pack (packs mirrored server-side).
    const packs: Record<string, string[]> = await import('./wordpacks.ts').then((m) => m.CATEGORIES);
    const words = packs[category];
    if (!words) throw new Error(`unknown category: ${category}`);
    const word = words[Math.floor(Math.random() * words.length)];

    const rows = players.map((id) => ({
      room_code,
      player_id: id,
      word: impostorSet.has(id) ? 'IMPOSTOR' : word,
      is_impostor: impostorSet.has(id),
    }));
    const { error: handErr } = await admin.from('hands').upsert(rows);
    if (handErr) throw handErr;

    await admin
      .from('rooms')
      .update({ state: 'playing', started_at: new Date().toISOString() })
      .eq('id', room_code);

    return new Response(JSON.stringify({ ok: true, round: { word, impostors } }), {
      headers: { 'content-type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 400 });
  }
});

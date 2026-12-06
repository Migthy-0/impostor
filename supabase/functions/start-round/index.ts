// deno-lint-ignore-file no-explicit-any
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { normalizeCategory, buildPrompt, extractText, parseWord, isRepeat, rememberWord } from '../_shared/custom-word.js';

// CORS: the PWA runs on a different origin than the functions host, so every
// response (including preflight) needs these headers or the browser blocks it.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-app-proto',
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

    // "Listo" from a previous round must not count for this one.
    const { error: readyErr } = await admin.from('players').update({ ready_at: null }).eq('room_code', room_code);
    if (readyErr) throw readyErr;

    const { data: players, error: playersErr } = await admin
      .from('players')
      .select('id, name')
      .eq('room_code', room_code)
      .order('joined_at');
    if (playersErr || !players) throw new Error('players query failed');
    const playerIds: string[] = players.map((p: any) => p.id);
    const nameOf = new Map<string, string>(players.map((p: any) => [p.id, p.name]));

    const { category, impostors } = room.config;
    if (playerIds.length < 3) throw new Error('need at least 3 players');
    if (impostors * 2 >= playerIds.length) throw new Error('too many impostors');

    // Deal: shuffle players, first N are impostors.
    const shuffled = [...playerIds].sort(() => Math.random() - 0.5);
    const impostorSet = new Set(shuffled.slice(0, impostors));

    // Previous round's word (private hands), so the new word avoids recent ones.
    // Only PREVIOUS words go into the public config, never the current one.
    const { data: prevHand } = await admin
      .from('hands')
      .select('word')
      .eq('room_code', room_code)
      .eq('is_impostor', false)
      .limit(1)
      .maybeSingle();
    const recent: string[] = rememberWord(
      Array.isArray(room.config.recent_words) ? room.config.recent_words : [],
      prevHand?.word,
    );

    // The word comes from a pack, or from the AI for a host-written category.
    // It is resolved BEFORE any delete below, so a failure leaves the room as it was.
    let word: string;
    if (category === 'custom') {
      let picked = await pickWordWithAI(room.config.custom_category, room.config.custom_level, recent);
      if (!picked.ok) return json({ ok: false, error: picked.message });
      if (isRepeat(picked.word, recent)) {
        // One retry with the repeated word added; fail open if it repeats again.
        const again = await pickWordWithAI(
          room.config.custom_category,
          room.config.custom_level,
          [picked.word, ...recent],
        );
        if (again.ok) picked = again;
      }
      word = picked.word;
    } else {
      // Packs are mirrored server-side.
      const { CATEGORIES } = await import('./wordpacks.ts');
      const words = CATEGORIES[category];
      if (!words) throw new Error(`unknown category: ${category}`);
      const fresh = words.filter((w: string) => !isRepeat(w, recent));
      const pool = fresh.length > 0 ? fresh : words;
      word = pool[Math.floor(Math.random() * pool.length)];
    }

    // A new round must start from zero: votes persist across rounds, and stale
    // rows made cast-vote reach "everyone voted" after the first fresh vote.
    const { error: voteClearErr } = await admin.from('votes').delete().eq('room_code', room_code);
    if (voteClearErr) throw voteClearErr;
    // Same for hands: a player who left the room keeps a stale hand that the
    // tally would count as an impostor.
    const { error: handClearErr } = await admin.from('hands').delete().eq('room_code', room_code);
    if (handClearErr) throw handClearErr;

    // Each impostor sees the names of the other impostors (never a crew member's role).
    const impostorIds = playerIds.filter((id) => impostorSet.has(id));
    const rows = playerIds.map((id) => ({
      room_code,
      player_id: id,
      word: impostorSet.has(id) ? 'IMPOSTOR' : word,
      is_impostor: impostorSet.has(id),
      companions: impostorSet.has(id)
        ? impostorIds.filter((other) => other !== id).map((other) => nameOf.get(other) ?? '')
        : [],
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
        config: { ...room.config, eliminated: [], result: null, votes_cast: 0, recent_words: recent, vote_deadline: undefined },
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

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, 'content-type': 'application/json' },
  });
}

const AI_MODEL = Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.5-flash-lite';

/**
 * Ask Gemini for ONE word of the host's category. Expected failures return a
 * Spanish message the host can read (the client shows data.error as is); the
 * API key is never part of any message or log.
 */
async function pickWordWithAI(rawCategory: unknown, rawLevel: unknown, avoid: string[]): Promise<{ ok: true; word: string } | { ok: false; message: string }> {
  const category = normalizeCategory(rawCategory);
  if (!category) return { ok: false, message: 'Escribe una categoría de al menos 2 letras.' };

  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) return { ok: false, message: 'La IA no está configurada en el servidor (falta GEMINI_API_KEY).' };

  const retry = 'Intenta de nuevo o elige una categoría de la lista.';
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${AI_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: buildPrompt({ category, level: rawLevel, avoid }) }] }],
          generationConfig: { temperature: 1.2, maxOutputTokens: 200 },
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (res.status === 429) return { ok: false, message: `La IA llegó a su límite por ahora. ${retry}` };
    if (!res.ok) {
      console.error(`gemini http ${res.status}`);
      return { ok: false, message: `La IA no respondió (error ${res.status}). ${retry}` };
    }
    const word = parseWord(extractText(await res.json()));
    if (!word) return { ok: false, message: `La IA no dio una palabra válida. ${retry}` };
    return { ok: true, word };
  } catch (e) {
    console.error('gemini call failed', (e as Error).name);
    return { ok: false, message: `No se pudo contactar a la IA. ${retry}` };
  }
}

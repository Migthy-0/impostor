// deno-lint-ignore-file no-explicit-any
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  normalizeTheme,
  catalogSizeFor,
  buildCatalogPrompt,
  parseCatalog,
  assignTiers,
  isRepeatName,
  publicCatalog,
  auctionScoreRows,
} from '../_shared/auction-catalog.js';

// CORS: the PWA runs on a different origin than the functions host, so every
// response (including preflight) needs these headers or the browser blocks it.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-app-proto',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * subasta-catalog: server-side AI catalog for the auction game. Reads the
 * room's theme, asks NaN (OpenAI-compatible) for items, hides 3 tiers in the
 * data (the UI never renders them) and saves the catalog into room config.
 * The AI also scores every item on the five criteria; those scores go to the
 * private auction_scores table (never to the readable rooms.config) and are
 * revealed only on the end screen through the subasta_scores RPC.
 * The NaN API key lives only here, never in the browser.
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
      .select('id, config')
      .eq('id', room_code)
      .single();
    if (roomErr || !room) throw new Error('room not found');

    const { data: players, error: playersErr } = await admin
      .from('players')
      .select('id')
      .eq('room_code', room_code);
    if (playersErr || !players) throw new Error('players query failed');

    const theme = normalizeTheme(room.config?.auction_theme);
    if (!theme) throw new Error('Escribe un tema de al menos 3 letras.');

    const size = catalogSizeFor(players.length);
    const avoid: string[] = Array.isArray(room.config?.recent_catalog)
      ? room.config.recent_catalog.slice(0, 24)
      : [];

    let picked = await generateCatalog(theme, size.items, avoid);
    if (!picked.ok) return json({ ok: false, error: picked.message });

    // Top-up loop: the model sometimes returns fewer valid entries than asked
    // (a truncated JSON array included). Up to 2 calls, fresh names only.
    const seen = new Set(picked.items.map((i) => i.name.toLowerCase()));
    for (let round = 0; picked.items.length < size.items && round < 2; round++) {
      const again = await generateCatalog(theme, size.items - picked.items.length + 2, [
        ...seen,
        ...avoid,
      ]);
      if (!again.ok) break;
      let added = 0;
      for (const item of again.items) {
        if (seen.has(item.name.toLowerCase())) continue;
        seen.add(item.name.toLowerCase());
        picked.items.push(item);
        added++;
      }
      if (added === 0) break; // the model keeps repeating: stop asking
    }

    if (picked.items.length < players.length * 4) {
      return json({
        ok: false,
        error: 'El generador de catálogos no dio suficientes ítems; intenta de nuevo.',
      });
    }

    const stored = assignTiers({
      items: picked.items,
      popular: size.popular,
      medio: size.medio,
      sabotaje: size.sabotaje,
    });
    // rooms.config keeps today's shape (name, note, tier): every player can
    // read it, so the AI scores travel in their own private table.
    const catalog = publicCatalog(stored);

    // Replace this room's private rows with the ones of the catalog that is
    // about to go live: a rewind + new theme must never leave stale scores.
    const { error: clearScoresErr } = await admin
      .from('auction_scores')
      .delete()
      .eq('room_code', room_code);
    if (clearScoresErr) throw clearScoresErr;
    const { error: scoresErr } = await admin
      .from('auction_scores')
      .insert(auctionScoreRows(room_code, stored));
    if (scoresErr) throw scoresErr;

    const { error: updateErr } = await admin
      .from('rooms')
      .update({
        config: {
          ...room.config,
          catalog,
          recent_catalog: catalog.map((i) => i.name),
          auction_items: size.items,
        },
      })
      .eq('id', room_code);
    if (updateErr) throw updateErr;

    return json({ ok: true, count: catalog.length });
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

const NAN_BASE = Deno.env.get('NAN_BASE_URL') ?? 'https://api.nan.builders/v1';
const NAN_MODEL = Deno.env.get('NAN_MODEL') ?? 'deepseek-v4-flash';

/**
 * Ask NaN for the catalog. Expected failures return a Spanish message the
 * host can read (the client shows data.error as is); the API key is never
 * part of any message or log.
 */
async function generateCatalog(
  theme: string,
  items: number,
  avoid: string[],
): Promise<{ ok: true; items: { name: string; note: string; puntos: unknown }[] } | { ok: false; message: string }> {
  const key = Deno.env.get('NAN_API_KEY');
  if (!key) return { ok: false, message: 'El generador de catálogos no está configurado.' };

  const retry = 'Intenta de nuevo o escribe otro tema.';
  try {
    const res = await fetch(`${NAN_BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: NAN_MODEL,
        messages: [
          { role: 'system', content: 'Responde SIEMPRE en español latino neutro (nombres propios pueden conservar su idioma original). Solo con el JSON pedido, sin introducción ni cierre.' },
          { role: 'user', content: buildCatalogPrompt({ theme, size: { items }, avoid }) },
        ],
        temperature: 1.1,
        max_tokens: 8000,
      }),
      signal: AbortSignal.timeout(25000),
    });
    if (res.status === 429) return { ok: false, message: `El generador de catálogos llegó a su límite por ahora. ${retry}` };
    if (!res.ok) {
      console.error(`nan http ${res.status}`);
      return { ok: false, message: `El generador de catálogos no respondió (error ${res.status}). ${retry}` };
    }
    const data = await res.json();
    // Some OpenAI-compatible models put the text in content, reasoning_content
    // or the legacy .text field; take the first that has anything.
    const msg = data?.choices?.[0]?.message ?? {};
    const text: string =
      (typeof msg.content === 'string' && msg.content) ||
      (typeof msg.reasoning_content === 'string' ? msg.reasoning_content : '') ||
      (typeof data?.choices?.[0]?.text === 'string' ? data.choices[0].text : '') ||
      '';
    const parsed = parseCatalog(text, items);
    // Empty answers are transient with this provider: one silent retry.
    if (parsed.length === 0) {
      const retryRes = await fetch(`${NAN_BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: NAN_MODEL,
          messages: [
            { role: 'system', content: 'Responde SIEMPRE en español latino neutro (nombres propios pueden conservar su idioma original). Solo con el JSON pedido, sin introducción ni cierre.' },
            { role: 'user', content: buildCatalogPrompt({ theme, size: { items }, avoid }) },
          ],
          temperature: 1.1,
          max_tokens: 8000,
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (retryRes.ok) {
        const retryData = await retryRes.json();
        const retryMsg = retryData?.choices?.[0]?.message ?? {};
        const retryText =
          (typeof retryMsg.content === 'string' && retryMsg.content) ||
          (typeof retryMsg.reasoning_content === 'string' ? retryMsg.reasoning_content : '') ||
          '';
        const retryParsed = parseCatalog(retryText, items);
        if (retryParsed.length > 0) return { ok: true, items: retryParsed };
      }
    }
    // Drop names the model repeated despite the avoid list.
    const fresh = parsed.filter((e) => !avoid.some((a) => isRepeatName(e.name, [a])));
    const final = fresh.length >= 4 ? fresh : parsed;
    if (final.length === 0) return { ok: false, message: `El generador de catálogos no dio un catálogo válido. ${retry}` };
    return { ok: true, items: final };
  } catch (e) {
    console.error('nan call failed', (e as Error).name);
    return { ok: false, message: `No se pudo contactar al generador de catálogos. ${retry}` };
  }
}

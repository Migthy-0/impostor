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
  normalizeCatalogKind,
  mergeCatalogIntoConfig,
} from '../_shared/auction-catalog.js';
import { extractText } from '../_shared/custom-word.js';
import {
  geminiGenerateContent,
  OVERALL_DEADLINE_MS,
} from '../_shared/gemini-call.js';

// CORS: the PWA runs on a different origin than the functions host, so every
// response (including preflight) needs these headers or the browser blocks it.
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-app-proto',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/**
 * subasta-catalog: server-side AI catalog for the auction game. Reads the
 * room's theme, asks Gemini for items, hides 3 tiers in the data (the UI never
 * renders them) and saves the catalog into room config.
 * The AI also scores every item on the five criteria; those scores go to the
 * private auction_scores table (never to the readable rooms.config) and are
 * revealed only on the end screen through the subasta_scores RPC.
 * The Gemini API key lives only here, never in the browser.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const { room_code, kind } = await req.json();
    if (!room_code) throw new Error('room_code required');
    const catalogKind = normalizeCatalogKind(kind);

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

    // One deadline for the whole generation, including the top-up rounds, so
    // the function answers before the client gives up at 75 s.
    const deadlineAt = Date.now() + OVERALL_DEADLINE_MS;
    let picked = await generateCatalog(theme, size.items, avoid, catalogKind, deadlineAt);
    if (!picked.ok) return json({ ok: false, error: picked.message });

    // Top-up loop: the model sometimes returns fewer valid entries than asked
    // (a truncated JSON array included). Up to 2 calls, fresh names only.
    const seen = new Set(picked.items.map((i) => i.name.toLowerCase()));
    for (let round = 0; picked.items.length < size.items && round < 2; round++) {
      const again = await generateCatalog(
        theme,
        size.items - picked.items.length,
        [...seen, ...avoid],
        catalogKind,
        deadlineAt,
      );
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

    // Never publish more items than the exact target (4 per player).
    if (picked.items.length > size.items) picked.items = picked.items.slice(0, size.items);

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

    // Re-read the room right before publishing: generation took ~40-55 s and
    // the host (or another run) may have written config meanwhile. Merging
    // into the stale start snapshot would wipe those keys, and a stale client
    // write could wipe this catalog; only the catalog fields are ours.
    const { data: freshRoom, error: freshErr } = await admin
      .from('rooms')
      .select('config')
      .eq('id', room_code)
      .maybeSingle();
    if (freshErr) throw freshErr;
    if (!freshRoom) throw new Error('room not found');
    room.config = mergeCatalogIntoConfig(freshRoom.config, {
      catalog,
      auctionItems: size.items,
    });
    const { error: updateErr } = await admin
      .from('rooms')
      .update({
        config: {
          ...room.config,
          catalog,
          recent_catalog: room.config.recent_catalog,
          auction_items: room.config.auction_items,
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

/**
 * Ask Gemini for the catalog. Expected failures return a Spanish message the
 * host can read (the client shows data.error as is); the API key is never
 * part of any message or log.
 */
async function generateCatalog(
  theme: string,
  items: number,
  avoid: string[],
  kind: string | null,
  deadlineAt: number,
): Promise<{ ok: true; items: { name: string; note: string; puntos: unknown }[] } | { ok: false; message: string }> {
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) return { ok: false, message: 'El generador de catálogos no está configurado.' };

  const retry = 'Intenta de nuevo o escribe otro tema.';
  try {
    const result = await geminiGenerateContent({
      apiKey: key,
      env: {
        GEMINI_MODEL: Deno.env.get('GEMINI_MODEL'),
        GEMINI_FALLBACK_MODEL: Deno.env.get('GEMINI_FALLBACK_MODEL'),
      },
      deadlineAt,
      body: {
        systemInstruction: {
          parts: [{
            text: 'Responde SIEMPRE en español latino neutro (nombres propios pueden conservar su idioma original). Solo con el JSON pedido, sin introducción ni cierre.',
          }],
        },
        contents: [{
          parts: [{ text: buildCatalogPrompt({ theme, size: { items }, avoid, kind }) }],
        }],
        generationConfig: {
          temperature: 1.1,
          maxOutputTokens: 8000,
          responseMimeType: 'application/json',
        },
      },
    });
    if (!result.ok) return { ok: false, message: result.message };
    const text = extractText(result.data);
    const parsed = parseCatalog(text, items);
    // Drop names the model repeated despite the avoid list.
    const fresh = parsed.filter((e) => !avoid.some((a) => isRepeatName(e.name, [a])));
    const final = fresh.length >= 4 ? fresh : parsed;
    if (final.length === 0) return { ok: false, message: `El generador de catálogos no dio un catálogo válido. ${retry}` };
    return { ok: true, items: final };
  } catch {
    return { ok: false, message: `No se pudo contactar al generador de catálogos. ${retry}` };
  }
}

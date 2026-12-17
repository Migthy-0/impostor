import { registerScreen, go, el, topbar } from '../../../shared/ui.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { state, leaveRoom, isRoomDeleted, startRoomHeartbeat, startHostWatch, ensureRoundStartedAt } from '../../../shared/state.js';
import { isNewRound } from '../redeal.js';
import { icons, CATEGORY_ICONS } from '../../../shared/icons.js';
import { CATEGORIES } from '../wordpacks.js';
import { friendlyRoundError } from '../config-rules.js';
import { buildQuery, buildUrl, buildExactUrl, parseInfo, titleMatches, firstSentence } from '../wiki-info.js';
import { describeWord } from '../descriptions.js';
import { englishName, fandomUrl, parseFandomImage } from '../fandom-image.js';
import { pageTimeout, clearPageTimeout, pageInterval, clearPageInterval, onPageLeave } from '../../../shared/lifecycle.js';
import { CARD_WARNING, guardCardPaste, isCardLike } from '../../../shared/text-privacy.js';
import '../partida.css';

/** Insert the centered screen title into the shared topbar when the DOM supports it. */
const withTopbarTitle = (bar, text) => {
  if (bar && typeof bar.insertBefore === 'function') {
    bar.insertBefore(el('span', { class: 'topbar-title' }, text), bar.children[1] ?? null);
  }
  return bar;
};

/** Card reveal: only the owner sees their card; can hide it again. The host reveals when the IRL vote ends. */
registerScreen('card', () => {
  const container = el('main', { class: 'screen card-screen has-dock partida-screen', 'data-game': 'impostor' });
  // While the hand loads, show the face-down card itself: the swap is card to card, not text to card.
  container.append(el('div', { class: 'card face-down card-loading', 'aria-hidden': 'true' },
    el('div', { class: 'env' }, el('span', { class: 'env-seal' }, icons.secret('ic'))),
    el('p', { class: 'card-loading__label' }, 'Repartiendo cartas…')));
  let sheet = null;
  let infoAbort = null;
  let roomWatch = null;
  let pollTimer = null;
  let gone = false;
  // True while THIS host's own re-deal/category change runs: its own realtime
  // echo must not navigate a second time.
  let redealing = false;

  const onSheetKey = (e) => e.key === 'Escape' && !redealing && closeSheet();
  /** Single teardown for the info sheet: DOM, key listener and pending fetch. */
  const closeSheet = () => {
    document.removeEventListener('keydown', onSheetKey);
    infoAbort?.abort();
    infoAbort = null;
    sheet?.remove();
    sheet = null;
  };
  /** One-way exit from this screen: close watchers/timers before navigating. */
  const routeAway = (name, params = {}) => {
    if (gone) return;
    gone = true;
    closeSheet();
    clearPageInterval(pollTimer);
    pollTimer = null;
    roomWatch?.unsubscribe();
    state.channel = null;
    go(name, params);
  };
  const leave = () => {
    gone = true;
    clearPageInterval(pollTimer);
    pollTimer = null;
    closeSheet();
    roomWatch?.unsubscribe();
    leaveRoom().finally(() => go('home'));
  };
  // A page swap removes the body while the info/redeal sheet may be open.
  onPageLeave(() => {
    clearPageInterval(pollTimer);
    pollTimer = null;
    closeSheet();
  });

  // Re-deal: know which round we are in before reacting to any room event.
  const roundReady = ensureRoundStartedAt();

  /**
   * Room UPDATE shared by realtime and the poll fallback. Returns true when
   * the event moved this client (result -> result, lobby -> lobby, new round
   * -> countdown).
   */
  const followRoom = async (payload) => {
    if (redealing || gone) return true;
    const next = payload.new;
    if (next?.state === 'lobby') {
      routeAway('lobby');
      return true;
    }
    if (next?.state === 'result') {
      routeAway('result');
      return true;
    }
    if (next?.state === 'playing') {
      await roundReady;
      if (gone) return true;
      if (isNewRound(state.roundStartedAt, next.started_at)) {
        routeAway('countdown', { startedAt: next.started_at, label: 'Cambiando la palabra…' });
        return true;
      }
      if (!state.roundStartedAt && next.started_at) state.roundStartedAt = next.started_at;
    }
    return false;
  };

  /** Host-only sheet: re-deal the word (same category) or go pick another category. */
  const openRedealSheet = () => {
    closeSheet();
    const err = el('p', { class: 'hint redeal-error', role: 'alert' });
    err.hidden = true;
    const showError = (msg) => {
      err.replaceChildren(icons.alert('ic-inline'), ` ${msg}`);
      err.hidden = false;
    };
    const sameBtn = el('button', { class: 'btn primary redeal-btn', type: 'button' }, 'Otra palabra (misma categoría)');
    const buttons = [sameBtn];
    const setBusy = (busy) => {
      for (const b of buttons) b.disabled = busy;
    };

    /** Write the room config (category only changes), then deal with it. */
    const redealWith = async (nextConfig, busyBtn) => {
      if (isCardLike(nextConfig?.custom_category)) {
        showError(CARD_WARNING);
        return;
      }
      setBusy(true);
      redealing = true;
      err.hidden = true;
      const label = busyBtn.textContent;
      busyBtn.textContent = 'Repartiendo…';
      const writeConfig = (config) => supabase.from('rooms').update({ config }).eq('id', state.roomCode);
      let previous = null;
      let data = null;
      let fnErr = null;
      try {
        const { data: row, error: readErr } = await supabase.from('rooms').select('config').eq('id', state.roomCode).maybeSingle();
        if (readErr || !row) throw readErr ?? new Error('la sala no respondió');
        previous = row.config ?? {};
        const { error: upErr } = await writeConfig({ ...previous, ...nextConfig });
        if (upErr) throw upErr;
        ({ data, error: fnErr } = await supabase.functions.invoke('start-round', {
          body: { room_code: state.roomCode },
        }));
      } catch (e) {
        fnErr = fnErr ?? e;
      }
      if (sheet === null || gone) return; // sheet torn down meanwhile (left the screen)
      if (fnErr || !data?.ok) {
        // Keep the previous category when the deal fails.
        if (previous) await writeConfig(previous);
        redealing = false;
        setBusy(false);
        busyBtn.textContent = label;
        showError(friendlyRoundError(fnErr?.message ?? data?.error ?? ''));
        return;
      }
      closeSheet();
      state.roundStartedAt = data.round.started_at;
      routeAway('countdown', { startedAt: data.round.started_at, label: 'Repartiendo otra palabra…' });
    };

    // Categories: one tap deals a word from that pack right away.
    const chips = CATEGORIES.map((c) => {
      const chip = el('button', { class: 'cat-chip', type: 'button' },
        (icons[CATEGORY_ICONS[c.id]] ?? icons.tags)('ic-inline'), ` ${c.name}`);
      chip.onclick = () => redealWith({ category: c.id, custom_category: undefined, custom_level: undefined }, chip);
      buttons.push(chip);
      return chip;
    });

    // AI: the word comes from a topic the host writes (min 2 letters, server rule).
    const aiInput = el('input', { class: 'redeal-input', type: 'text', inputmode: 'text', maxlength: '40', placeholder: 'Tema, ej. animales marinos', autocomplete: 'off' });
    guardCardPaste(aiInput, () => showError(CARD_WARNING));
    const aiSend = el('button', { class: 'btn primary redeal-btn', type: 'button' }, 'Repartir con tema');
    // Difficulty traffic light, same markup and classes as the initial config.
    let aiLevel = 'easy';
    const LEVEL_OPTIONS = [
      { id: 'easy', label: 'Fácil' },
      { id: 'medium', label: 'Medio' },
      { id: 'hard', label: 'Difícil' },
    ];
    const levelBtns = LEVEL_OPTIONS.map((o) => {
      const b = el('button', { class: `cat-chip level-chip level-${o.id}`, type: 'button' },
        el('span', { class: 'level-dot', 'aria-hidden': 'true' }), o.label);
      b.onclick = () => {
        aiLevel = o.id;
        paintLevels();
      };
      return b;
    });
    const paintLevels = () => {
      LEVEL_OPTIONS.forEach((o, i) => levelBtns[i].setAttribute('aria-pressed', String(o.id === aiLevel)));
    };
    paintLevels();
    const levelGroup = el('div', { class: 'cat-chips', role: 'group', 'aria-label': 'Dificultad de la palabra' }, ...levelBtns);
    const aiBox = el('div', { class: 'redeal-ai' }, aiInput, levelGroup, aiSend);
    aiBox.hidden = true;
    const aiChip = el('button', { class: 'cat-chip', type: 'button' }, icons.sparkles('ic-inline'), ' Tema propio');
    aiChip.onclick = () => {
      aiBox.hidden = !aiBox.hidden;
      if (!aiBox.hidden) aiInput.focus();
    };
    aiSend.onclick = () => {
      const topic = aiInput.value.trim();
      if (isCardLike(topic)) return showError(CARD_WARNING);
      if (topic.length < 2) return showError('Escribe un tema de al menos 2 letras.');
      redealWith({ category: 'custom', custom_category: topic, custom_level: aiLevel }, aiSend);
    };
    buttons.push(aiChip, aiSend);

    sameBtn.onclick = async () => {
      setBusy(true);
      redealing = true;
      err.hidden = true;
      sameBtn.textContent = 'Repartiendo…';
      let data = null;
      let fnErr = null;
      try {
        ({ data, error: fnErr } = await supabase.functions.invoke('start-round', {
          body: { room_code: state.roomCode },
        }));
      } catch (e) {
        fnErr = e;
      }
      if (sheet === null || gone) return; // sheet torn down meanwhile (left the screen)
      if (fnErr || !data?.ok) {
        redealing = false;
        setBusy(false);
        sameBtn.textContent = 'Otra palabra (misma categoría)';
        showError(friendlyRoundError(fnErr?.message ?? data?.error ?? ''));
        return;
      }
      closeSheet();
      state.roundStartedAt = data.round.started_at;
      routeAway('countdown', { startedAt: data.round.started_at, label: 'Repartiendo otra palabra…' });
    };

    const overlay = el('div', { class: 'info-overlay', onclick: (e) => e.target === overlay && !redealing && closeSheet() },
      el('div', { class: 'info-sheet redeal-sheet', role: 'dialog', 'aria-label': 'Cambiar palabra' },
        el('button', { class: 'icon-btn info-close', type: 'button', 'aria-label': 'Cerrar', onclick: () => !redealing && closeSheet() }, '✕'),
        el('h3', {}, 'Cambiar palabra'),
        sameBtn,
        el('p', { class: 'hint redeal-help' }, 'Reparte una palabra nueva a todos con la misma configuración.'),
        el('h4', { class: 'redeal-sub' }, 'O elige una categoría'),
        el('div', { class: 'cat-chips redeal-chips' }, ...chips, aiChip),
        aiBox,
        err,
      ),
    );
    sheet = overlay;
    document.body.append(overlay);
    document.addEventListener('keydown', onSheetKey);
  };

  /** Secondary host button; null for everybody else. */
  const redealButton = () =>
    state.isHost
      ? el('button', { class: 'btn ghost redeal-open', type: 'button', onclick: () => openRedealSheet() },
          icons.refresh('ic-inline'), ' Cambiar palabra')
      : null;
  const infoCache = new Map();
  const loadInfo = async (word) => {
    if (infoCache.has(word)) return { info: infoCache.get(word), failed: false };
    const ctrl = new AbortController();
    infoAbort = ctrl;
    const timer = pageTimeout(() => ctrl.abort(), 8000);
    let failed = false;
    const getJson = async (url) => {
      try {
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) {
          failed = true;
          return null;
        }
        return await res.json();
      } catch {
        failed = true;
        return null;
      }
    };
    try {
      const category = state.room?.config?.category;
      const fUrl = fandomUrl(word, category);
      const own = describeWord(word);
      let image = null;
      let text = own ?? '';
      let url = '';
      if (fUrl) {
        // Franchise word: the official picture from the fandom wiki. Wikipedia
        // is skipped because its lead image for a character is often unrelated.
        const fandom = await getJson(fUrl);
        image = fandom ? parseFandomImage(fandom) : null;
      } else {
        const wiki = parseInfo(await getJson(buildUrl(buildQuery(word, category))));
        // Only trust the article when it is about this very word.
        if (wiki && titleMatches(word, wiki.title, [englishName(word)])) {
          image = wiki.image;
          if (!own) {
            text = firstSentence(wiki.extract);
            url = wiki.url;
          }
        } else if (!failed) {
          // The search hit is not this exact word (e.g. "pulpo" -> "Octopoda").
          // Ask Wikipedia for the exact title; its curated redirect is
          // trustworthy, so accept the returned page without the title gate.
          const exact = parseInfo(await getJson(buildExactUrl(word)));
          if (exact) {
            image = exact.image;
            if (!own) {
              text = firstSentence(exact.extract);
              url = exact.url;
            }
          }
        }
      }
      const info = image || text ? { title: word, extract: text, image, url } : null;
      // A failed lookup must never stick: only a real result is cached, so a
      // later retry re-runs the request instead of returning a cached empty.
      if (info && !ctrl.signal.aborted) infoCache.set(word, info);
      return { info, failed };
    } catch {
      failed = true;
      return { info: null, failed: true };
    } finally {
      clearPageTimeout(timer);
    }
  };

  const openSheet = (word, hint = '') => {
    closeSheet();
    const body = el('div', { class: 'info-body' }, el('p', { class: 'hint' }, 'Buscando…'));
    const overlay = el('div', { class: 'info-overlay', onclick: (e) => e.target === overlay && closeSheet() },
      el('div', { class: 'info-sheet', role: 'dialog', 'aria-label': 'Información' },
        el('button', { class: 'icon-btn info-close', type: 'button', 'aria-label': 'Cerrar', onclick: closeSheet }, '✕'),
        body,
      ),
    );
    sheet = overlay;
    document.body.append(overlay);
    document.addEventListener('keydown', onSheetKey);

    /** Render one loadInfo result; ignore it if the sheet was closed/replaced. */
    const show = (result) => {
      if (sheet !== overlay) return;
      const { info, failed } = result;
      // The AI's own comment for this character (custom categories) is shown
      // even when the web lookup finds nothing.
      const note = hint ? el('p', { class: 'info-note' }, hint) : null;
      if (!info && note) {
        body.replaceChildren(el('h3', {}, word), note);
        return;
      }
      if (!info) {
        if (failed) {
          body.replaceChildren(
            el('p', { class: 'hint' }, 'No pude cargar la información. Revisa tu conexión.'),
            el('button', { class: 'btn primary', type: 'button', onclick: () => loadInfo(word).then(show) }, 'Reintentar'),
          );
          return;
        }
        body.replaceChildren(el('p', { class: 'hint' }, 'No encontré información de esto.'));
        return;
      }
      body.replaceChildren(
        ...(info.image ? [el('img', { class: 'info-img', src: info.image, alt: info.title, referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() })] : []),
        el('h3', {}, info.title || word),
        ...(note ? [note] : []),
        ...(info.extract ? [el('p', {}, info.extract)] : note ? [] : [el('p', { class: 'hint' }, 'No encontré una descripción en español.')]),
        ...(info.url ? [el('a', { class: 'info-src', href: info.url, target: '_blank', rel: 'noopener' }, 'Fuente: Wikipedia')] : []),
      );
    };

    loadInfo(word).then(show);
  };

  const build = (hand, info = null) => {
    const card = el('div', {
      class: 'card ticket ticket--impostor card-ticket face-down',
      role: 'button',
      tabindex: '0',
      'aria-label': 'Toca para revelar tu carta',
      'aria-pressed': 'false',
    });
    const main = el('div', { class: 't-main' });
    const players = info?.players ?? 0;
    const impostors = info?.impostors ?? 1;
    const stub = el(
      'div',
      { class: 't-stub', 'aria-hidden': 'true' },
      el('span', { class: 't-stub-ic' }, icons.secret('ic')),
      el('span', { class: 't-stub-num' }, String(impostors), players > 0 ? el('small', {}, `/${players}`) : null),
      el('span', { class: 't-stub-label' }, impostors === 1 ? 'impostor' : 'impostores'),
    );
    card.append(el('span', { class: 't-band', 'aria-hidden': 'true' }), main, stub);
    // Role-neutral subtext lives outside the card so crew and impostor keep
    // the same card silhouette; both lines are always present and reserve
    // their height even while face-down.
    const helper = el('p', { class: 'card-helper' });
    const companions = el('p', { class: 'card-companions' });
    let revealed = false;

    const paint = () => {
      card.classList.toggle('face-down', !revealed);
      card.classList.toggle('card-revealed', revealed);
      card.setAttribute('aria-pressed', String(revealed));
      card.setAttribute('aria-label', revealed ? 'Carta revelada, toca para ocultar' : 'Toca para revelar tu carta');
      if (!revealed) {
        main.replaceChildren(
          el('div', { class: 'env', 'aria-hidden': 'true' },
            el('span', { class: 'env-seal' }, icons.secret('ic'))),
          el('span', { class: 'tap-hint' }, 'Toca para ver tu carta'),
        );
        helper.textContent = '';
        companions.textContent = '';
        return;
      }
      const isImpostor = Boolean(hand.is_impostor);
      main.replaceChildren(
        el('span', { class: 't-title' }, 'Tu palabra'),
        el('span', { class: 'word' }, isImpostor ? 'IMPOSTOR' : hand.word),
        el('button', {
          class: 'eye-btn',
          type: 'button',
          'aria-label': isImpostor ? 'Ocultar carta' : 'Ver qué es esto',
          onclick: isImpostor
            ? (e) => {
                e.stopPropagation();
                flip();
              }
            : (e) => {
                e.stopPropagation();
                openSheet(hand.word, hand.hint ?? '');
              },
          onkeydown: (e) => e.stopPropagation(),
        }, icons.eye('ic')),
      );
      helper.textContent = isImpostor ? 'Inventa y que no te descubran' : 'Describe sin decirla';
      companions.textContent = isImpostor && hand.companions?.length
        ? `${hand.companions.length > 1 ? 'Compañeros' : 'Compañero'}: ${hand.companions.join(', ')}`
        : '';
    };

    const flip = () => {
      revealed = !revealed;
      navigator.vibrate?.(revealed ? [40, 30, 90] : 30);
      paint();
    };
    card.addEventListener('click', flip);
    card.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), flip()));

    const readyMsg = el('p', { class: 'hint redeal-error', role: 'alert' });
    const cfg = state.room?.config;
    const category = cfg?.category === 'custom'
      ? cfg.custom_category
      : CATEGORIES.find((c) => c.id === cfg?.category)?.name;
    const kickerText = category || 'Impostor';

    let revealing = false;
    let revealBtn = null;
    const reveal = async () => {
      if (revealing || gone) return;
      revealing = true;
      if (revealBtn) revealBtn.disabled = true;
      readyMsg.replaceChildren();
      let data = null;
      let fnErr = null;
      try {
        ({ data, error: fnErr } = await supabase.functions.invoke('round-action', {
          body: { room_code: state.roomCode, action: 'reveal' },
        }));
      } catch (e) {
        fnErr = e;
      }
      if (gone) return;
      if (fnErr || !data?.ok) {
        revealing = false;
        if (revealBtn) revealBtn.disabled = false;
        readyMsg.replaceChildren(icons.alert('ic-inline'), ' No se pudo revelar. Intenta de nuevo.');
        return;
      }
      routeAway('result');
    };

    if (state.isHost) {
      revealBtn = el('button', {
        class: 'btn primary reveal-btn',
        type: 'button',
        onclick: () => reveal(),
      }, icons.secret('ic-inline'), ' Revelar impostor');
    }

    container.replaceChildren(...[
      withTopbarTitle(topbar(leave, 'Salir de la sala'), 'Carta'),
      el('div', { class: 'stage' },
        el('header', { class: 'head' },
          el('span', { class: 'kicker' }, kickerText),
          el('h1', { class: 'heading' }, 'Tu carta'),
          el('span', { class: 'orn', 'aria-hidden': 'true' }, el('i')),
        ),
        card,
        helper,
        companions,
        el('p', { class: 'hint center' }, `Carta de ${state.playerName ?? 'ti'}`),
      ),
      el('div', { class: 'dock' },
        state.isHost
          ? revealBtn
          : el('p', { class: 'waiting-chip reveal-hint' }, 'El impostor se revela pronto'),
        readyMsg,
        redealButton(),
      ),
    ].filter(Boolean));
    paint();

    // The host closed the room: nobody is left to play with, back to start.
    roomWatch = freshChannel(`cardwatch:${state.roomCode}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
        async (payload) => {
          if (isRoomDeleted(payload)) {
            gone = true;
            clearPageInterval(pollTimer);
            pollTimer = null;
            closeSheet();
            roomWatch?.unsubscribe();
            leaveRoom().finally(() => go('home'));
            return;
          }
          await followRoom(payload);
        },
      )
      .subscribe();
    state.channel = roomWatch;

    // Poll fallback: mobile browsers freeze websockets in the background, so
    // the host's reveal must still reach every phone. Realtime stays the fast path.
    const pollRoom = async () => {
      if (gone || redealing) return;
      const { data: row } = await supabase
        .from('rooms')
        .select('state, config, started_at')
        .eq('id', state.roomCode)
        .maybeSingle();
      if (gone || redealing || !row) return;
      if (row.state === 'result') return routeAway('result');
      if (row.state === 'lobby') return routeAway('lobby');
      if (row.state === 'playing') {
        await roundReady;
        if (gone) return;
        if (isNewRound(state.roundStartedAt, row.started_at)) {
          routeAway('countdown', { startedAt: row.started_at, label: 'Cambiando la palabra…' });
        }
      }
    };
    pollTimer = pageInterval(pollRoom, 2000);
  };

  (async () => {
    const [{ data: hand, error }, { data: room }, { count: playerCount }] = await Promise.all([
      supabase
        .from('hands')
        .select('word, is_impostor, room_code, companions, hint')
        .eq('room_code', state.roomCode)
        .eq('player_id', state.playerId)
        .single(),
      supabase.from('rooms').select('state, config').eq('id', state.roomCode).single(),
      supabase.from('players').select('id', { count: 'exact', head: true }).eq('room_code', state.roomCode),
    ]);
    if (gone) return;
    if (room?.config) state.room = { ...state.room, config: room.config };
    if (room?.state === 'result') {
      routeAway('result');
      return;
    }
    if (room?.state === 'lobby') {
      routeAway('lobby');
      return;
    }
    if (error || !hand) {
      container.replaceChildren(el('p', { class: 'hint' }, 'No se pudo cargar tu carta 😿'));
      return;
    }
    build(hand, {
      players: playerCount ?? 0,
      impostors: room?.config?.impostors ?? 1,
    });
  })();

  // Heartbeat for the host; joiners notice a host that vanished without Salir.
  if (state.isHost) startRoomHeartbeat(state.roomCode);
  else {
    startHostWatch(state.roomCode, () => {
      gone = true;
      clearPageInterval(pollTimer);
      pollTimer = null;
      roomWatch?.unsubscribe();
      state.notice = 'La sala se cerró.';
      leaveRoom().finally(() => go('home'));
    });
  }

  return container;
});

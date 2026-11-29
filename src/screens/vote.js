import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';

/** Vote phase: everyone votes another player by name; result is server-tallied. */
registerScreen('vote', () => {
  const players = state.roomPlayers ?? [];
  const others = players.filter((p) => p.id !== state.playerId);
  const list = el('div', { class: 'vote-list' });

  const castVote = async (targetId) => {
    for (const b of list.querySelectorAll('button')) b.disabled = true;
    const { data, error } = await supabase.functions.invoke('cast-vote', {
      body: { room_code: state.roomCode, target: targetId },
    });
    if (error || !data?.ok) {
      alert(`No se pudo votar: ${error?.message ?? data?.error ?? 'desconocido'}`);
      for (const b of list.querySelectorAll('button')) b.disabled = false;
      return;
    }
    waiting.replaceChildren(
      el('p', { class: 'hint' },
        data.done ? '¡Revelando resultado!' : `Tu voto quedó registrado (${data.votes_cast} de ${players.length})`),
    );
  };

  for (const p of others) {
    list.append(el('button', { class: 'btn vote-btn', onclick: () => castVote(p.id) }, p.name));
  }

  const waiting = el('div', {}, el('p', { class: 'hint' }, 'Elige a quién acusas…'));

  return el(
    'main',
    { class: 'screen vote' },
    el('h2', {}, '¿Quién es el impostor?'),
    list,
    waiting,
  );
});

registerScreen('result', () => {
  const box = el('div', { class: 'result' });

  const render = (r) => {
    const res = r?.config?.result;
    if (!res) {
      box.replaceChildren(el('p', { class: 'hint' }, 'Esperando resultado…'));
      return;
    }
    const { caught, winners, impostors, votes } = res;
    box.replaceChildren(
      el('h3', {}, caught ? '¡Atraparon al impostor! 🎉' : 'Se libró el impostor 😈'),
      el('p', {}, caught ? `Acusaron a: ${winners.join(', ')}` : `El impostor era: ${impostors.join(', ')}`),
      ...votes
        .filter((v) => v.votes > 0)
        .sort((a, b) => b.votes - a.votes)
        .map((v) => el('p', { class: 'hint' }, `${v.name}: ${v.votes} voto${v.votes > 1 ? 's' : ''}`)),
    );
  };
  render(state.room);

  // Live update while the tally lands.
  const channel = supabase
    .channel(`result:${state.roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
      (payload) => {
        state.room = payload.new;
        render(payload.new);
      },
    )
    .subscribe();

  return el('main', { class: 'screen result-screen' }, el('h2', {}, 'Resultado'), box);
});

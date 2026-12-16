import { registerScreen, go, el, musicButton } from '../../../shared/ui.js';
import { state } from '../../../shared/state.js';
import { icons } from '../../../shared/icons.js';
import { pageInterval, clearPageInterval, pageTimeout } from '../../../shared/lifecycle.js';
import '../partida.css';

/**
 * Countdown 3→0, synced to the server's started_at timestamp so every device
 * flips together. Cartelera count ticket, pop animation, haptic ticks.
 */
registerScreen('countdown', ({ startedAt, label: labelText = 'Revelando cartas en…' } = {}) => {
  if (startedAt) state.roundStartedAt = startedAt;
  const shell = el('main', { class: 'screen countdown-screen partida-screen' });
  const stack = el('div', { class: 'stage stage--center count-stack' });
  const label = el('p', { class: 'hint countdown-label' }, labelText);
  const num = el('div', { class: 'countdown', 'aria-live': 'assertive' }, '3');
  const playersOnline = state.roomPlayers?.length ?? 0;
  const impostors = state.room?.config?.impostors ?? 1;
  const voteSeconds = state.room?.config?.vote_seconds ?? 25;

  stack.append(
    el(
      'header',
      { class: 'head' },
      el('span', { class: 'kicker' }, state.roomCode ? `Sala ${state.roomCode} · Impostor` : 'Impostor'),
      el('h1', { class: 'heading' }, 'Reparto'),
    ),
    el(
      'div',
      { class: 'ticket ticket--impostor count-ticket' },
      el('span', { class: 't-band', 'aria-hidden': 'true' }),
      el(
        'div',
        { class: 't-main' },
        label,
        num,
        el('p', { class: 't-note' }, 'La partida empieza a la vez en todos los celulares.'),
      ),
      el(
        'div',
        { class: 't-stub', 'aria-hidden': 'true' },
        el('span', { class: 't-stub-ic' }, icons.users('ic')),
        el('span', { class: 't-stub-num' }, playersOnline > 0 ? String(playersOnline) : '—'),
        el('span', { class: 't-stub-label' }, 'jugando'),
      ),
    ),
  );
  if (playersOnline > 0) {
    stack.append(
      el(
        'p',
        { class: 'facts-line' },
        icons.secret('ic-inline'),
        ` ${playersOnline} jugadores · ${impostors} ${impostors === 1 ? 'impostor' : 'impostores'} · ${voteSeconds} s para votar`,
      ),
    );
  }
  // No topbar here (the screen is a 4 second beat), but the music stays
  // reachable: same round button, pinned to the corner.
  shell.append(stack, musicButton('countdown-music'));
  num.classList.add('pulse');

  const vibrate = (ms) => navigator.vibrate?.(ms);
  // Devices that missed the realtime UPDATE still know the round's absolute
  // start via state.roundStartedAt (kept in sync across screens); only a
  // genuinely local round (no server timestamp anywhere) starts a fresh 4s
  // count.
  const roundStart = startedAt || state.roundStartedAt;
  const end = roundStart ? Date.parse(roundStart) + 4000 : Date.now() + 4000;
  // Late arrival: the round's absolute end already passed — flip straight to
  // the card instead of counting down for a round that is already over.
  if (roundStart && end <= Date.now()) {
    pageTimeout(() => go('card'), 0);
    return shell;
  }
  let shown = null;
  let timer = null;

  const tick = () => {
    const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    // `end` stays the absolute started_at + 4s (unchanged, so devices stay
    // synced); only the DISPLAY is clamped so a fresh round never flashes "4".
    const shownNum = Math.min(3, remaining);
    if (shownNum !== shown) {
      shown = shownNum;
      vibrate(remaining === 0 ? [80, 60, 240] : 150);
      // Screen quivers in rhythm with the haptic tick.
      stack.classList.remove('tick');
      void stack.offsetWidth; // restart the quiver animation
      stack.classList.add('tick');
      if (remaining === 0) {
        clearPageInterval(timer);
        stack.classList.add('explode');
        pageTimeout(() => go('card'), 350);
        return;
      }
      num.textContent = String(shownNum);
      num.classList.remove('pulse');
      void num.offsetWidth; // restart the pop animation
      num.classList.add('pulse');
    }
  };

  timer = pageInterval(tick, 150);
  tick();

  return shell;
});

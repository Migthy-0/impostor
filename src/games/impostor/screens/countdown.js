import { registerScreen, go, el, musicButton } from '../../../shared/ui.js';
import { state } from '../../../shared/state.js';
import { pageInterval, clearPageInterval, pageTimeout } from '../../../shared/lifecycle.js';

/**
 * Countdown 3→0, synced to the server's started_at timestamp so every device
 * flips together. Big number, pop animation, haptic ticks, drumroll feel.
 */
registerScreen('countdown', ({ startedAt, label: labelText = 'Revelando cartas en…' } = {}) => {
  if (startedAt) state.roundStartedAt = startedAt;
  const shell = el('main', { class: 'screen countdown-screen' });
  const stack = el('div', { class: 'count-stack' });
  const label = el('p', { class: 'hint countdown-label' }, labelText);
  const num = el('div', { class: 'countdown', 'aria-live': 'assertive' }, '3');
  stack.append(label, num);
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

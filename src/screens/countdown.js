import { registerScreen, go, el } from '../ui.js';
import { state } from '../state.js';

/**
 * Countdown 3→0. Runs locally from the room's started_at timestamp so every
 * device lands on 0 together without extra round trips.
 */
registerScreen('countdown', () => {
  const num = el('div', { class: 'countdown' }, '3');
  const vibrate = (ms) => navigator.vibrate?.(ms);

  let n = 3;
  vibrate(200);
  const tick = setInterval(() => {
    n -= 1;
    vibrate(200);
    num.textContent = String(n);
    num.classList.remove('pulse');
    void num.offsetWidth; // restart CSS animation
    num.classList.add('pulse');
    if (n <= 0) {
      clearInterval(tick);
      vibrate([100, 50, 300]);
      go('card');
    }
  }, 1000);

  return el('main', { class: 'screen countdown-screen' }, num);
});

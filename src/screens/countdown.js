import { registerScreen, go, el } from '../ui.js';
import { state } from '../state.js';

/**
 * Countdown 3→0, synced to the server's started_at timestamp so every device
 * flips together. Vibrates on each tick where supported.
 */
registerScreen('countdown', ({ startedAt } = {}) => {
  const num = el('div', { class: 'countdown' }, '3');
  const vibrate = (ms) => navigator.vibrate?.(ms);

  // Server deal timestamp + a fixed 4s sequence: 3, 2, 1, 0 → flip.
  const end = startedAt ? Date.parse(startedAt) + 4000 : Date.now() + 4000;
  let shown = null;

  const tick = () => {
    const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
    if (remaining !== shown) {
      shown = remaining;
      num.textContent = String(remaining);
      vibrate(150);
      num.classList.remove('pulse');
      void num.offsetWidth; // restart CSS animation
      num.classList.add('pulse');
    }
    if (remaining === 0) {
      clearInterval(timer);
      vibrate([100, 50, 300]);
      go('card');
      return;
    }
  };

  const timer = setInterval(tick, 200);
  tick();

  return el('main', { class: 'screen countdown-screen' }, num);
});

import { el } from '../../../shared/ui.js';
import { pageTimeout, clearPageTimeout } from '../../../shared/lifecycle.js';

export const CURTAIN_TEXT = '¡TIEMPO TERMINADO!';
export const CURTAIN_MS = 1500;

/** True when the phone asks for reduced motion. */
export function prefersReducedMotion() {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
    );
  } catch {
    return false;
  }
}

/** Short haptic impact, only where the browser supports it. */
export function vibrateImpact() {
  try {
    const nav = globalThis.navigator;
    if (nav && typeof nav.vibrate === 'function') nav.vibrate([120, 60, 220]);
  } catch {
    // Vibration is optional feedback.
  }
}

/**
 * Small synthesized metallic clang (no audio asset): a few detuned square/
 * triangle partials with a sharp attack and short decay. Any missing/blocked
 * AudioContext is ignored; the curtain still closes.
 */
export function playMetalSound() {
  try {
    const Ctx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (typeof Ctx !== 'function') return;
    const ctx = new Ctx();
    const now = typeof ctx.currentTime === 'number' ? ctx.currentTime : 0;
    const master = ctx.createGain();
    if (!master) return;
    master.gain?.setValueAtTime?.(0.0001, now);
    master.gain?.exponentialRampToValueAtTime?.(0.22, now + 0.012);
    master.gain?.exponentialRampToValueAtTime?.(0.0001, now + 0.42);
    master.connect?.(ctx.destination);
    const partials = [
      [523.25, 'triangle', 0],
      [784.0, 'square', 0.012],
      [1046.5, 'square', 0.024],
    ];
    let last = null;
    for (const [freq, type, delay] of partials) {
      const osc = ctx.createOscillator?.();
      if (!osc) continue;
      osc.type = type;
      osc.frequency?.setValueAtTime?.(freq, now + delay);
      osc.connect?.(master);
      osc.start?.(now + delay);
      osc.stop?.(now + 0.46);
      last = osc;
    }
    if (last) {
      last.onended = () => {
        try {
          ctx.close?.();
        } catch {
          // Already closed.
        }
      };
    } else {
      ctx.close?.();
    }
  } catch {
    // Sound is optional and may be blocked before the first gesture.
  }
}

/**
 * Metallic curtain overlay for both round closures (deadline expiry and all
 * players finished): drops down, shakes on impact and shows the exact
 * «¡TIEMPO TERMINADO!» text. Reduced motion shows the static curtain and
 * calls onClose right away without an animation timer.
 */
export function createCurtain({ onClose, durationMs = CURTAIN_MS } = {}) {
  let timer = null;
  let opened = false;
  let cancelled = false;
  let finished = false;

  const title = el(
    'p',
    { class: 'basta-curtain-text', role: 'heading', 'aria-level': '2' },
    CURTAIN_TEXT,
  );
  const panel = el(
    'div',
    { class: 'basta-curtain-panel', 'aria-hidden': 'true' },
    el('span', { class: 'basta-curtain-shutter' }),
    el('span', { class: 'basta-curtain-seam' }),
    el('span', { class: 'basta-curtain-shutter' }),
  );
  const node = el(
    'div',
    {
      class: 'basta-curtain',
      role: 'alert',
      'aria-live': 'assertive',
      'aria-atomic': 'true',
      'data-state': 'idle',
      hidden: true,
    },
    panel,
    el('div', { class: 'basta-curtain-copy' }, title),
  );

  function finish() {
    if (cancelled || finished) return;
    finished = true;
    node.classList?.add?.('is-done');
    node.setAttribute?.('data-state', 'done');
    onClose?.();
  }

  function open() {
    if (opened || cancelled) return;
    opened = true;
    node.hidden = false;
    node.removeAttribute?.('hidden');
    node.setAttribute?.('data-state', 'closing');
    node.classList?.add?.('is-closing');
    playMetalSound();
    vibrateImpact();

    if (prefersReducedMotion()) {
      node.classList?.add?.('is-reduced');
      Promise.resolve().then(finish);
      return;
    }
    timer = pageTimeout(() => {
      timer = null;
      finish();
    }, durationMs);
  }

  function cancel() {
    cancelled = true;
    if (timer !== null) {
      clearPageTimeout(timer);
      timer = null;
    }
  }

  return {
    node,
    open,
    cancel,
    isOpen: () => opened && !finished,
    text: CURTAIN_TEXT,
  };
}

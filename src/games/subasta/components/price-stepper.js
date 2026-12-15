/**
 * PriceStepper — Reactive price input with −5, −1, +1, +5 buttons.
 * Clamps value between min (default 1) and max (player's available money).
 */

import { el } from '../../../shared/ui.js';

/**
 * @param {object} opts
 * @param {number} opts.value - Current price
 * @param {number} opts.min - Minimum allowed (default 1)
 * @param {number} opts.max - Maximum allowed (player's money)
 * @param {(newValue: number) => void} opts.onChange - Called when value changes
 * @returns {HTMLElement}
 */
export function PriceStepper({ value, min = 1, max, onChange }) {
  const clamp = (v) => Math.max(min, Math.min(max, v));

  const container = el('div', { class: 'price-stepper' });

  const render = () => {
    const current = clamp(value);
    const canDecrease5 = current - 5 >= min;
    const canDecrease1 = current - 1 >= min;
    const canIncrease1 = current + 1 <= max;
    const canIncrease5 = current + 5 <= max;

    container.replaceChildren(
      el(
        'button',
        {
          type: 'button',
          class: `step-btn minus${canDecrease5 ? '' : ' disabled'}`,
          'aria-label': 'Restar 5',
          disabled: !canDecrease5,
          onclick: () => {
            if (canDecrease5) {
              value = clamp(value - 5);
              onChange(value);
              render();
            }
          },
        },
        '−5',
      ),
      el(
        'button',
        {
          type: 'button',
          class: `step-btn minus${canDecrease1 ? '' : ' disabled'}`,
          'aria-label': 'Restar 1',
          disabled: !canDecrease1,
          onclick: () => {
            if (canDecrease1) {
              value = clamp(value - 1);
              onChange(value);
              render();
            }
          },
        },
        '−1',
      ),
      el('span', { class: 'step-value', 'aria-live': 'polite' }, `$${current}`),
      el(
        'button',
        {
          type: 'button',
          class: `step-btn${canIncrease1 ? '' : ' disabled'}`,
          'aria-label': 'Sumar 1',
          disabled: !canIncrease1,
          onclick: () => {
            if (canIncrease1) {
              value = clamp(value + 1);
              onChange(value);
              render();
            }
          },
        },
        '+1',
      ),
      el(
        'button',
        {
          type: 'button',
          class: `step-btn${canIncrease5 ? '' : ' disabled'}`,
          'aria-label': 'Sumar 5',
          disabled: !canIncrease5,
          onclick: () => {
            if (canIncrease5) {
              value = clamp(value + 5);
              onChange(value);
              render();
            }
          },
        },
        '+5',
      ),
    );
  };

  render();

  // Expose update method for external state changes
  container.update = (newValue, newMax) => {
    value = newValue;
    if (newMax !== undefined) max = newMax;
    render();
  };

  return container;
}

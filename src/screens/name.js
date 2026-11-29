import { registerScreen, go, el } from '../ui.js';
import { state } from '../state.js';

registerScreen('name', ({ mode }) => {
  const input = el('input', {
    class: 'field',
    type: 'text',
    maxlength: 16,
    placeholder: 'Tu nombre',
    autocomplete: 'off',
    value: state.playerName ?? '',
  });

  const next = () => {
    const name = input.value.trim();
    if (!name) {
      input.focus();
      return;
    }
    state.playerName = name;
    go(mode === 'host' ? 'config' : 'join');
  };

  input.addEventListener('keydown', (e) => e.key === 'Enter' && next());

  return el(
    'main',
    { class: 'screen name' },
    el('h2', {}, mode === 'host' ? 'Crear sala' : 'Unirme'),
    el('p', { class: 'hint' }, '¿Cómo te llamamos?'),
    input,
    el('button', { class: 'btn primary', onclick: next }, 'Continuar'),
  );
});

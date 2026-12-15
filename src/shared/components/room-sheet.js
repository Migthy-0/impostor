/**
 * RoomSheet — confirmation bottom sheet before joining an open room.
 *
 * Modal dialog with Escape, backdrop click, focus trap between its two actions
 * and focus return to the ticket that opened it. Mounted on demand so the home
 * screen keeps a single primary action until a room is picked.
 */
import { el } from '../ui.js';
import { gameIcon } from './room-ticket.js';

export function openRoomSheet({ root, ticket, opener = null, onConfirm = () => {}, onCancel = () => {} }) {
  const hostName = ticket.host?.name ?? 'Sin jugadores';
  const free = Math.max(0, ticket.max - ticket.count);
  const freeText = free === 1 ? 'Queda 1 lugar libre.' : `Quedan ${free} lugares libres.`;
  const titleId = `rooms-sheet-title-${ticket.id}`;
  const descId = `rooms-sheet-desc-${ticket.id}`;

  let closed = false;

  const cancelBtn = el('button', { type: 'button', class: 'btn rooms-sheet-cancel' }, 'Cancelar');
  const enterBtn = el('button', { type: 'button', class: 'btn primary rooms-sheet-enter' }, 'Entrar');

  const onKeydown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault?.();
      cancel();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusables = [cancelBtn, enterBtn];
    const idx = focusables.indexOf(document.activeElement);
    let next;
    if (event.shiftKey) next = idx <= 0 ? focusables.length - 1 : idx - 1;
    else next = idx === -1 || idx === focusables.length - 1 ? 0 : idx + 1;
    event.preventDefault?.();
    focusables[next].focus();
  };

  const close = (restoreFocus) => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeydown);
    layer.remove();
    if (restoreFocus && opener && typeof opener.focus === 'function') opener.focus();
  };

  const cancel = () => {
    close(true);
    onCancel();
  };

  const confirm = () => {
    close(false);
    onConfirm(ticket);
  };

  cancelBtn.addEventListener('click', cancel);
  enterBtn.addEventListener('click', confirm);

  const sheet = el(
    'div',
    {
      class: 'rooms-sheet',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': titleId,
      'aria-describedby': descId,
    },
    el('span', { class: 'rooms-sheet__grab', 'aria-hidden': 'true' }),
    el('p', { class: 'rooms-sheet__kicker' }, 'Confirmar entrada'),
    el('h2', { class: 'rooms-sheet__title', id: titleId }, `Entrar a la sala de ${hostName}`),
    el(
      'div',
      { class: 'rooms-sheet__room' },
      el(
        'span',
        { class: `rooms-badge rooms-badge--${ticket.game}` },
        gameIcon(ticket.game),
        ticket.gameLabel,
      ),
      el('span', { class: 'rooms-sheet__meta' }, `${ticket.count} de ${ticket.max} jugadores`),
    ),
    el(
      'p',
      { class: 'rooms-sheet__desc', id: descId },
      `${hostName} te espera en el lobby. ${freeText}`,
    ),
    el('div', { class: 'rooms-sheet__actions' }, cancelBtn, enterBtn),
  );

  const layer = el('div', { class: 'rooms-sheet-layer' }, sheet);
  layer.addEventListener('click', (event) => {
    if (event.target === layer) cancel();
  });

  root.append(layer);
  document.addEventListener('keydown', onKeydown);
  enterBtn.focus();

  return { close, layer };
}

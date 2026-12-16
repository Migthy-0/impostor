/**
 * RoomTicket — one "boleto" of the open-rooms cartelera.
 *
 * An open room is a button that opens the confirmation sheet. A locked room
 * (already playing or full) is `aria-disabled` and explains why in visible
 * text ("Jugando" / "Llena") so the reason is never color-only.
 */
import { el } from '../ui.js';
import { icons } from '../icons.js';
import { normalizeAvatar } from '../avatars.js';

export function gameIcon(game, cls = 'ic') {
  if (game === 'subasta') return icons.gavel(cls);
  if (game === 'basta') return icons.edit(cls);
  return icons.secret(cls);
}

export function roomAriaLabel(ticket) {
  const host = ticket.host?.name ?? 'Sin jugadores';
  const base = `Sala de ${host}, ${ticket.gameLabel}, ${ticket.count} de ${ticket.max} jugadores`;
  if (ticket.state === 'locked') return `${base}, ${ticket.reason}, no se puede entrar`;
  return `Entrar a la sala de ${host}, ${ticket.gameLabel}, ${ticket.count} de ${ticket.max} jugadores`;
}

export function roomTicket(ticket, { onOpen = () => {} } = {}) {
  const locked = ticket.state === 'locked';
  const hostName = ticket.host?.name ?? 'Sin jugadores';
  const shown = ticket.players.slice(0, 4);
  const extra = ticket.players.length - shown.length;

  const attrs = {
    type: 'button',
    class: `rooms-ticket ticket--${ticket.game}${locked ? ' is-locked' : ''}`,
    'data-room': ticket.id,
    'data-game': ticket.game,
    'aria-label': roomAriaLabel(ticket),
  };
  if (locked) attrs['aria-disabled'] = 'true';

  const button = el(
    'button',
    attrs,
    el('span', { class: 'rooms-ticket__band', 'aria-hidden': 'true' }),
    el(
      'span',
      { class: 'rooms-ticket__main' },
      el(
        'span',
        { class: 'rooms-ticket__top' },
        el('span', { class: 'rooms-badge' }, gameIcon(ticket.game), ticket.gameLabel),
        el(
          'span',
          { class: `rooms-state ${locked ? 'rooms-state--locked' : 'rooms-state--open'}` },
          locked
            ? icons.lock('ic')
            : el('span', { class: 'rooms-state__dot', 'aria-hidden': 'true' }),
          ticket.stateLabel,
        ),
      ),
      el(
        'span',
        { class: 'rooms-hostline' },
        el('span', { class: 'rooms-ticket__label' }, 'Sala de'),
        el('span', { class: 'rooms-host' }, hostName),
      ),
      el(
        'span',
        { class: 'rooms-avatars', 'aria-hidden': 'true' },
        ...shown.map((p) => {
          const avatar = normalizeAvatar(p.avatar);
          const icon = avatar ? icons.avatar(avatar, 'rooms-av__ic') : null;
          return el('span', { class: 'rooms-av', style: `--av:${p.color}` }, icon);
        }),
        extra > 0 ? el('span', { class: 'rooms-av rooms-av--more' }, `+${extra}`) : null,
      ),
    ),
    el(
      'span',
      { class: 'rooms-ticket__stub' },
      el('span', { class: 'rooms-count' }, String(ticket.count), el('small', {}, `/${ticket.max}`)),
      locked
        ? el('span', { class: 'rooms-lock', 'aria-hidden': 'true' }, icons.lock('ic'))
        : el('span', { class: 'rooms-enter' }, 'Entrar', icons.arrowRight('ic')),
      locked
        ? el('span', { class: 'rooms-stubtext' }, ticket.stubText)
        : el('span', { class: 'rooms-players-label' }, 'jugadores'),
    ),
  );

  if (!locked) {
    button.addEventListener('click', () => onOpen(ticket, button));
  }

  return el('li', { class: 'rooms-tickets__item' }, button);
}

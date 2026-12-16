import '../../shared/viewport.js';
import { navigate } from 'astro:transitions/client';
import { pageInterval, clearPageInterval } from '../../shared/lifecycle.js';
import { icons } from '../../shared/icons.js';
import {
  ROUND_CATEGORY_COUNT,
  drawCategories,
  BANNER_SECONDS,
  BANNER_MESSAGE,
  pickLetter,
  validateAnswers,
  canCallBasta,
  bannerRemaining,
  formatClock,
} from './basta.js';
import userSvg from 'lucide-static/icons/user.svg?raw';
import usersSvg from 'lucide-static/icons/users.svg?raw';
import mapPinSvg from 'lucide-static/icons/map-pin.svg?raw';
import flowerSvg from 'lucide-static/icons/flower-2.svg?raw';
import pawSvg from 'lucide-static/icons/paw-print.svg?raw';
import bagSvg from 'lucide-static/icons/shopping-bag.svg?raw';
import tagsSvg from 'lucide-static/icons/tags.svg?raw';

const ROUND_SECONDS = 42;

const CATEGORY_SVGS = {
  nombre: userSvg,
  apellido: usersSvg,
  lugar: mapPinSvg,
  fruto: flowerSvg,
  animal: pawSvg,
  cosa: bagSvg,
};

/** The six classic keys keep their icon; every other category gets one neutral tag icon. */
function categorySvg(category) {
  return CATEGORY_SVGS[category.key] ?? tagsSvg;
}

/** Tiny DOM builder (same shape as ui.js's el, without pulling Supabase). */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (typeof value === 'boolean') {
      if (value) node.setAttribute(key, '');
    } else if (value !== null && value !== undefined) {
      node.setAttribute(key, value);
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Lucide raw SVG string -> an accessible decorative SVG node. */
function iconNode(svg, cls = 'ic') {
  const template = document.createElement('template');
  template.innerHTML = svg.trim();
  const node = template.content.firstElementChild;
  if (node) {
    for (const token of cls.split(/\s+/)) {
      if (token) node.classList.add(token);
    }
    node.setAttribute('aria-hidden', 'true');
    node.setAttribute('focusable', 'false');
  }
  return node;
}

/**
 * Local single-device Basta slice (S5): no rooms, no realtime, no Supabase.
 * ?demo=1 simulates "another player shouted BASTA": the 10 s warning banner
 * and 0:10 urgent clock show up (and the chip says 4 de 5).
 */
export function mountBasta(root, { demo = false, now = () => Date.now(), rng = Math.random } = {}) {
  if (!root) return null;

  let state = createState({ demo });
  let timer = null;
  let refs = null;
  let rows = new Map();

  function createState({ demo: isDemo = false, letter, categories } = {}) {
    const drawn = categories ?? drawCategories(ROUND_CATEGORY_COUNT, rng);
    const answers = {};
    for (const category of drawn) answers[category.key] = '';
    const at = now();
    return {
      letter: letter ?? pickLetter(rng),
      categories: drawn,
      answers,
      finished: isDemo ? 4 : 3,
      totalPlayers: 5,
      deadline: at + (isDemo ? BANNER_SECONDS : ROUND_SECONDS) * 1000,
      bannerStartedAt: isDemo ? at : null,
      ended: false,
      finalSeconds: ROUND_SECONDS,
    };
  }

  function stopTimer() {
    if (timer) {
      clearPageInterval(timer);
      timer = null;
    }
  }

  function currentSeconds() {
    const at = now();
    if (state.bannerStartedAt !== null) {
      const left = bannerRemaining(state.bannerStartedAt, at);
      if (left > 0) return left;
      state.bannerStartedAt = null;
    }
    const left = Math.ceil((state.deadline - at) / 1000);
    return Math.max(0, Math.min(ROUND_SECONDS, left));
  }

  function buildTopbar() {
    const clockText = el('span', {}, formatClock(0));
    const clock = el(
      'div',
      { class: 'basta-clock', role: 'timer' },
      icons.timer('ic'),
      clockText,
    );
    const bar = el(
      'header',
      { class: 'topbar basta-topbar' },
      el(
        'button',
        {
          class: 'btn ghost back',
          type: 'button',
          onclick: () => {
            stopTimer();
            navigate('/');
          },
        },
        icons.leave(),
        el('span', {}, 'Salir'),
      ),
      el('span', { class: 'topbar-title' }, 'Basta'),
      clock,
    );
    return { bar, clock, clockText };
  }

  function paintClock() {
    if (!refs) return;
    const seconds = currentSeconds();
    refs.clockText.textContent = formatClock(seconds);
    refs.clock.classList.toggle('urgent', seconds <= BANNER_SECONDS);
    refs.clock.setAttribute('aria-label', `Tiempo restante: ${seconds} segundos`);
    if (refs.banner) refs.banner.hidden = state.bannerStartedAt === null;
  }

  function startTimer() {
    stopTimer();
    timer = pageInterval(() => {
      if (state.ended) {
        stopTimer();
        return;
      }
      paintClock();
    }, 250);
  }

  function buildAnswerRow(category, index, categories) {
    const inputId = `f-${category.key}`;
    const hintId = `hint-${category.key}`;
    const input = el('input', {
      class: 'basta-answer',
      id: inputId,
      'data-cat': category.key,
      type: 'text',
      placeholder: `Con ${state.letter}…`,
      maxlength: '24',
      autocomplete: 'off',
      autocapitalize: 'words',
      spellcheck: 'false',
      enterkeyhint: index === categories.length - 1 ? 'done' : 'next',
      'aria-describedby': hintId,
      oninput: () => {
        state.answers[category.key] = input.value;
        update();
      },
      onkeydown: (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        const next = categories[index + 1];
        if (next) rows.get(next.key)?.input.focus();
        else input.blur();
      },
    });
    input.value = state.answers[category.key] ?? '';
    const hint = el(
      'p',
      { class: 'basta-hint', id: hintId, hidden: true },
      icons.alert('ic'),
      el('span', {}, `Debe empezar con ${state.letter}`),
    );
    const row = el(
      'div',
      { class: 'basta-row', 'data-field': category.key },
      el(
        'label',
        { class: 'basta-cat', for: inputId },
        iconNode(categorySvg(category)),
        el('span', {}, category.label),
      ),
      el('div', { class: 'basta-cell' }, input, hint),
    );
    rows.set(category.key, { row, input, hint });
    return row;
  }

  function renderPlaying() {
    stopTimer();
    rows = new Map();
    refs = { rows, clock: null, clockText: null, banner: null };

    const topbarParts = buildTopbar();
    const head = el(
      'section',
      { class: 'basta-head', 'aria-label': 'Ronda actual' },
      el('span', { class: 'basta-kicker' }, 'Ronda 1'),
      el(
        'div',
        { class: 'basta-head-row' },
        el(
          'div',
          { class: 'basta-stamp', role: 'img', 'aria-label': `Letra de la ronda: ${state.letter}` },
          state.letter,
        ),
        el(
          'div',
          { class: 'basta-head-meta' },
          el(
            'p',
            { class: 'basta-head-line' },
            'Cada respuesta empieza con ',
            el('strong', {}, state.letter),
          ),
          el(
            'p',
            { class: 'basta-finish-chip' },
            icons.check('ic'),
            el('span', {}, `${state.finished} de ${state.totalPlayers} ya terminaron`),
          ),
        ),
      ),
    );

    const banner = el(
      'div',
      { class: 'basta-banner', role: 'alert', hidden: state.bannerStartedAt === null },
      icons.alert('ic'),
      el('p', {}, BANNER_MESSAGE),
    );

    const sheet = el(
      'div',
      { class: 'basta-hoja', role: 'group', 'aria-label': 'Hoja de respuestas' },
      state.categories.map((category, index) => buildAnswerRow(category, index, state.categories)),
    );

    const dockHint = el('p', { class: 'dock-hint', role: 'status' }, '');
    const bastaBtn = el(
      'button',
      {
        class: 'btn primary basta-btn',
        type: 'button',
        disabled: true,
        onclick: () => {
          if (!canCallBasta(state.answers, state.letter, state.categories)) return;
          state.finalSeconds = currentSeconds();
          state.ended = true;
          stopTimer();
          renderEnd();
        },
      },
      icons.megaphone('ic'),
      el('span', {}, 'BASTA'),
    );

    refs = { ...refs, clock: topbarParts.clock, clockText: topbarParts.clockText, banner, dockHint, bastaBtn };

    root.replaceChildren(
      el(
        'main',
        { class: 'screen basta-screen has-dock' },
        topbarParts.bar,
        el('div', { class: 'stage' }, head, banner, sheet),
        el('footer', { class: 'dock basta-dock' }, dockHint, bastaBtn),
      ),
    );

    update();
    paintClock();
    startTimer();
  }

  function update() {
    if (!refs?.rows) return;
    const report = validateAnswers(state.answers, state.letter, state.categories);
    let missing = 0;
    for (const category of state.categories) {
      const entry = refs.rows.get(category.key);
      if (!entry) continue;
      const result = report[category.key];
      if (result.empty) missing += 1;
      entry.row.classList.toggle('warn', result.wrongLetter);
      entry.hint.hidden = !result.wrongLetter;
      if (result.wrongLetter) entry.input.setAttribute('aria-invalid', 'true');
      else entry.input.removeAttribute('aria-invalid');
    }
    const ready = canCallBasta(state.answers, state.letter, state.categories);
    refs.bastaBtn.disabled = !ready;
    if (ready) refs.dockHint.textContent = '¡Todo listo! Grita BASTA';
    else if (missing === 1) refs.dockHint.textContent = 'Te falta 1 categoría';
    else if (missing > 1) refs.dockHint.textContent = `Faltan ${missing} categorías`;
    else refs.dockHint.textContent = `Revisa las respuestas: deben empezar con ${state.letter}`;
  }

  function renderEnd() {
    stopTimer();
    const topbarParts = buildTopbar();
    const endHead = el(
      'div',
      { class: 'basta-end-head' },
      el('span', { class: 'basta-kicker' }, `Letra ${state.letter}`),
      el('h2', { class: 'basta-end-title' }, 'Ronda terminada'),
    );
    const sheet = el(
      'div',
      { class: 'basta-hoja', role: 'group', 'aria-label': 'Respuestas de la ronda' },
      state.categories.map((category) => {
        const answer = String(state.answers[category.key] ?? '').trim();
        return el(
          'div',
          { class: 'basta-row basta-row--end', 'data-field': category.key },
          el(
            'div',
            { class: 'basta-cat' },
            iconNode(categorySvg(category)),
            el('span', {}, category.label),
          ),
          el('p', { class: 'basta-end-answer' }, answer || '—'),
        );
      }),
    );
    const againBtn = el(
      'button',
      {
        class: 'btn primary basta-btn',
        type: 'button',
        onclick: () => {
          stopTimer();
          let next = pickLetter(rng);
          let guard = 0;
          while (next === state.letter && guard < 10) {
            next = pickLetter(rng);
            guard += 1;
          }
          state = createState({ demo: false, letter: next });
          renderPlaying();
        },
      },
      icons.refresh('ic'),
      el('span', {}, 'Otra ronda'),
    );

    const seconds = state.finalSeconds;
    topbarParts.clockText.textContent = formatClock(seconds);
    topbarParts.clock.classList.toggle('urgent', seconds <= BANNER_SECONDS);
    topbarParts.clock.setAttribute('aria-label', `Tiempo restante: ${seconds} segundos`);
    refs = { rows: null, clock: topbarParts.clock, clockText: topbarParts.clockText, banner: null };

    root.replaceChildren(
      el(
        'main',
        { class: 'screen basta-screen has-dock' },
        topbarParts.bar,
        el('div', { class: 'stage' }, endHead, sheet),
        el('footer', { class: 'dock basta-dock' }, againBtn),
      ),
    );
  }

  renderPlaying();
  return {
    stop: stopTimer,
    getState: () => ({ ...state, answers: { ...state.answers } }),
  };
}

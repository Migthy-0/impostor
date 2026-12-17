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
import { CARD_WARNING, guardCardPaste, isCardLike } from '../../shared/text-privacy.js';
import {
  MODES,
  MODE_LIST,
  drawSample,
  loadMode,
  saveMode,
  storedMode,
} from './modes.js';
import userSvg from 'lucide-static/icons/user.svg?raw';
import usersSvg from 'lucide-static/icons/users.svg?raw';
import mapPinSvg from 'lucide-static/icons/map-pin.svg?raw';
import flowerSvg from 'lucide-static/icons/flower-2.svg?raw';
import pawSvg from 'lucide-static/icons/paw-print.svg?raw';
import bagSvg from 'lucide-static/icons/shopping-bag.svg?raw';
import tagsSvg from 'lucide-static/icons/tags.svg?raw';
import shuffleSvg from 'lucide-static/icons/shuffle.svg?raw';
import historySvg from 'lucide-static/icons/history.svg?raw';

const ROUND_SECONDS = 42;
const SAMPLE_LINE = 'Esta muestra es la que vas a jugar';
const LETTER_HINT = 'La letra se sortea al empezar la ronda';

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

/** localStorage can be missing or throw on access (private mode, embedded webviews). */
function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Local single-device Basta slice (S5): no rooms, no realtime, no Supabase.
 * Shows the mode screen (Basta clásico / Mixed) before each round;
 * the previewed sample is exactly the category list played when pressing
 * Jugar. ?demo=1 simulates "another player shouted BASTA" on the first round.
 */
export function mountBasta(root, { demo = false, now = () => Date.now(), rng = Math.random, storage } = {}) {
  if (!root) return null;

  const store = storage === undefined ? defaultStorage() : storage;
  let mode = loadMode(store);
  let remembered = storedMode(store);
  let sample = drawSample(mode, rng);
  let view = 'mode';
  let state = null;
  let demoNext = demo;
  let lastLetter = null;
  let timer = null;
  let refs = null;
  let modeRefs = null;
  let rows = new Map();

  function createState({ demo: isDemo = false, letter, categories, mode: roundMode = mode } = {}) {
    const drawn = categories ?? drawCategories(ROUND_CATEGORY_COUNT, rng);
    const answers = {};
    for (const category of drawn) answers[category.key] = '';
    const at = now();
    return {
      mode: roundMode,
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
    if (!state) return 0;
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
        icons.arrowLeft(),
        el('span', {}, 'Juegos'),
      ),
      el('span', { class: 'topbar-title' }, 'Basta'),
      clock,
    );
    return { bar, clock, clockText };
  }

  function buildModeTopbar() {
    return el(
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
        icons.arrowLeft(),
        el('span', {}, 'Juegos'),
      ),
      el('span', { class: 'topbar-title' }, 'Basta'),
      el('span', { class: 'basta-topbar-gap', 'aria-hidden': 'true' }),
    );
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
      if (state?.ended) {
        stopTimer();
        return;
      }
      paintClock();
    }, 250);
  }

  // ---- Mode screen ---------------------------------------------------------

  function pickRoundLetter(previous) {
    let next = pickLetter(rng);
    let guard = 0;
    while (previous && next === previous && guard < 10) {
      next = pickLetter(rng);
      guard += 1;
    }
    return next;
  }

  function shuffleSample() {
    if (mode !== 'revoltijo' || !modeRefs) return;
    sample = drawSample('revoltijo', rng);
    renderModePreviewBody(true);
    if (modeRefs.statusMsg) {
      modeRefs.statusMsg.textContent = 'Nueva muestra de Mixed.';
    }
    modeRefs.shuffleBtn?.focus();
  }

  function renderModePreviewBody(fresh = false) {
    if (!modeRefs) return;
    const body = modeRefs.previewBody;
    body.replaceChildren();
    body.classList.remove('is-fresh');
    if (mode === 'trad') {
      const list = el('ul', { class: 'basta-cat-list basta-cat-list--fixed' });
      for (const category of sample) {
        list.append(
          el(
            'li',
            { class: 'basta-cat-chip', 'data-cat': category.key },
            iconNode(categorySvg(category)),
            el('span', {}, category.label),
          ),
        );
      }
      body.append(list);
      body.append(el('p', { class: 'basta-p-note' }, 'Las mismas seis en cada ronda.'));
      modeRefs.shuffleBtn = null;
    } else {
      const list = el('ul', { class: 'basta-cat-list basta-cat-list--random' });
      for (const category of sample) {
        list.append(
          el(
            'li',
            { class: 'basta-cat-chip basta-cat-chip--sm', 'data-cat': category.key },
            iconNode(tagsSvg),
            el('span', {}, category.label),
          ),
        );
      }
      body.append(list);
      const shuffle = el(
        'button',
        {
          class: 'basta-shuffle-btn',
          type: 'button',
          onclick: () => shuffleSample(),
        },
        iconNode(shuffleSvg),
        el('span', {}, 'Otra muestra'),
      );
      modeRefs.shuffleBtn = shuffle;
      body.append(shuffle);
    }
    if (fresh) body.classList.add('is-fresh');
  }

  function paintMode({ announce = false } = {}) {
    if (!modeRefs) return;
    const info = MODES[mode];
    modeRefs.radios.forEach((radio) => {
      const on = radio.getAttribute('data-mode') === mode;
      radio.setAttribute('aria-checked', on ? 'true' : 'false');
      radio.setAttribute('tabindex', on ? '0' : '-1');
    });
    modeRefs.rememberChip.hidden = !remembered;
    if (remembered) {
      modeRefs.rememberText.textContent = `Tu última ronda fue con ${MODES[remembered].name}`;
    }
    modeRefs.preview.setAttribute('data-mode', mode);
    modeRefs.previewPill.textContent = info.pill;
    modeRefs.previewTitle.textContent = info.name;
    modeRefs.previewLine.textContent = info.line;
    modeRefs.sampleLine.textContent = SAMPLE_LINE;
    modeRefs.sampleLine.hidden = false;
    modeRefs.dockHint.textContent = info.hint;
    modeRefs.playBtn.disabled = false;
    renderModePreviewBody(false);
    if (announce) modeRefs.statusMsg.textContent = `Modo seleccionado: ${info.name}.`;
  }

  function selectMode(key, { user = false, focus = false } = {}) {
    if (!MODES[key]) return;
    const changed = key !== mode;
    mode = key;
    if (changed) sample = drawSample(mode, rng);
    if (user) saveMode(mode, store);
    paintMode({ announce: true });
    if (focus) {
      const target = modeRefs?.radios.find((radio) => radio.getAttribute('data-mode') === key);
      target?.focus();
    }
  }

  function onGroupKeydown(event) {
    if (!modeRefs) return;
    const radios = modeRefs.radios;
    let current = radios.indexOf(document.activeElement);
    if (current === -1) {
      current = radios.findIndex((radio) => radio.getAttribute('data-mode') === mode);
    }
    if (current === -1) current = 0;
    let next = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % radios.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + radios.length) % radios.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = radios.length - 1;
    if (next === null) return;
    event.preventDefault();
    selectMode(radios[next].getAttribute('data-mode'), { user: true, focus: true });
  }

  function startRound() {
    if (!MODES[mode]) return;
    saveMode(mode, store);
    remembered = mode;
    stopTimer();
    const nextLetter = pickRoundLetter(lastLetter);
    lastLetter = nextLetter;
    state = createState({
      demo: demoNext,
      mode,
      letter: nextLetter,
      categories: sample,
    });
    renderPlaying();
  }

  function renderMode() {
    stopTimer();
    state = null;
    rows = new Map();
    view = 'mode';

    const topbar = buildModeTopbar();
    const head = el(
      'section',
      { class: 'basta-mode-head', 'aria-labelledby': 'basta-mode-title' },
      el('span', { class: 'basta-kicker' }, 'Modo de juego'),
      el('h1', { class: 'basta-mode-heading', id: 'basta-mode-title' }, 'Elige tu modo'),
      el('p', { class: 'basta-mode-sub' }, 'Elige uno y mira lo que trae tu ronda.'),
    );

    const radios = MODE_LIST.map((info) =>
      el(
        'button',
        {
          class: `basta-seg-opt basta-seg-opt--${info.id}`,
          type: 'button',
          role: 'radio',
          'data-mode': info.id,
          'aria-checked': info.id === mode ? 'true' : 'false',
          tabindex: info.id === mode ? '0' : '-1',
          onclick: () => selectMode(info.id, { user: true }),
        },
        el(
          'span',
          { class: 'basta-seg-head' },
          el('span', { class: 'basta-seg-title' }, info.name),
          el('span', { class: 'basta-seg-check', 'aria-hidden': 'true' }, icons.check('ic')),
        ),
        el('span', { class: 'basta-seg-sub' }, info.line),
      ),
    );

    const group = el(
      'div',
      {
        class: 'basta-segmented',
        role: 'radiogroup',
        'aria-labelledby': 'basta-mode-title',
        'aria-orientation': 'horizontal',
        onkeydown: onGroupKeydown,
      },
      radios,
    );

    const rememberText = el('span', {}, '');
    const rememberChip = el(
      'p',
      { class: 'basta-remember-chip', hidden: true },
      iconNode(historySvg),
      rememberText,
    );

    const previewPill = el('span', { class: 'basta-p-pill' }, '');
    const previewTitle = el('h2', { class: 'basta-p-title', id: 'basta-preview-title' }, '');
    const previewLine = el('p', { class: 'basta-p-line' }, '');
    const sampleLine = el('p', { class: 'basta-sample-line' }, SAMPLE_LINE);
    const previewBody = el('div', { class: 'basta-p-body' });
    const letterHint = el(
      'p',
      { class: 'basta-letter-hint' },
      el('span', { class: 'basta-letter-tile', 'aria-hidden': 'true' }, '?'),
      el('span', {}, LETTER_HINT),
    );
    const preview = el(
      'section',
      {
        class: 'basta-preview',
        id: 'basta-preview',
        'data-mode': mode,
        'aria-labelledby': 'basta-preview-title',
      },
      el(
        'div',
        { class: 'basta-p-top' },
        el('span', { class: 'basta-p-kicker' }, 'Así queda tu ronda'),
        previewPill,
      ),
      previewTitle,
      previewLine,
      sampleLine,
      previewBody,
      letterHint,
    );

    const dockHint = el('p', { class: 'start-hint basta-mode-hint', role: 'status' }, '');
    const playBtn = el(
      'button',
      {
        class: 'basta-start-btn',
        id: 'basta-play',
        type: 'button',
        onclick: () => startRound(),
      },
      el('span', { class: 'basta-start-ic', 'aria-hidden': 'true' }, icons.edit('ic')),
      el('span', { class: 'basta-start-copy' }, 'Jugar'),
      el('span', { class: 'basta-start-go', 'aria-hidden': 'true' }, icons.arrowRight('ic')),
    );
    const dock = el('footer', { class: 'dock basta-dock basta-mode-dock' }, dockHint, playBtn);
    const statusMsg = el('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' }, '');

    modeRefs = {
      radios,
      preview,
      previewBody,
      previewPill,
      previewTitle,
      previewLine,
      sampleLine,
      rememberChip,
      rememberText,
      dockHint,
      playBtn,
      statusMsg,
      shuffleBtn: null,
    };

    root.replaceChildren(
      el(
        'main',
        { class: 'screen basta-screen has-dock basta-mode-screen', 'data-game': 'basta' },
        topbar,
        el('div', { class: 'stage' }, head, group, rememberChip, preview),
        dock,
        statusMsg,
      ),
    );
    paintMode();
  }

  // ---- Round screen --------------------------------------------------------

  function blockCardAnswer(key, input) {
    const current = state?.answers?.[key];
    const prior = typeof current === 'string' && !isCardLike(current) ? current : '';
    if (input) input.value = prior;
    if (state?.answers) state.answers[key] = prior;
    if (refs) refs.cardWarning = true;
    update();
  }

  function buildAnswerRow(category, index, categories) {
    const inputId = `f-${category.key}`;
    const hintId = `hint-${category.key}`;
    const input = el('input', {
      class: 'basta-answer',
      id: inputId,
      'data-cat': category.key,
      type: 'text',
      inputmode: 'text',
      placeholder: `Con ${state.letter}…`,
      maxlength: '24',
      autocomplete: 'off',
      autocapitalize: 'words',
      spellcheck: 'false',
      enterkeyhint: index === categories.length - 1 ? 'done' : 'next',
      'aria-describedby': hintId,
      oninput: () => {
        if (isCardLike(input.value)) {
          blockCardAnswer(category.key, input);
          return;
        }
        if (refs) refs.cardWarning = false;
        state.answers[category.key] = input.value;
        update();
      },
      onblur: () => {
        if (isCardLike(input.value)) blockCardAnswer(category.key, input);
      },
      onkeydown: (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        const next = categories[index + 1];
        if (next) rows.get(next.key)?.input.focus();
        else input.blur();
      },
    });
    guardCardPaste(input, () => blockCardAnswer(category.key, input));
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
    view = 'round';
    rows = new Map();
    refs = { rows, clock: null, clockText: null, banner: null, cardWarning: false };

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
          for (const category of state.categories) {
            const entry = rows.get(category.key);
            if (entry && isCardLike(entry.input.value)) blockCardAnswer(category.key, entry.input);
          }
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
        { class: 'screen basta-screen has-dock', 'data-game': 'basta' },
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
    if (refs.cardWarning) refs.dockHint.textContent = CARD_WARNING;
    else if (ready) refs.dockHint.textContent = '¡Todo listo! Grita BASTA';
    else if (missing === 1) refs.dockHint.textContent = 'Te falta 1 categoría';
    else if (missing > 1) refs.dockHint.textContent = `Faltan ${missing} categorías`;
    else refs.dockHint.textContent = `Revisa las respuestas: deben empezar con ${state.letter}`;
  }

  function renderEnd() {
    stopTimer();
    view = 'end';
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
          demoNext = false;
          sample = drawSample(mode, rng);
          renderMode();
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
        { class: 'screen basta-screen has-dock', 'data-game': 'basta' },
        topbarParts.bar,
        el('div', { class: 'stage' }, endHead, sheet),
        el('footer', { class: 'dock basta-dock' }, againBtn),
      ),
    );
  }

  renderMode();
  return {
    stop: stopTimer,
    getState: () => {
      const base = { screen: view, mode };
      if (!state) return { ...base, sample: sample.slice() };
      return {
        ...base,
        ...state,
        categories: state.categories.slice(),
        sample: sample.slice(),
        answers: { ...state.answers },
      };
    },
  };
}

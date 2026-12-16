// Basta — pure round rules (no DOM): categories, letter pick, answer
// validation and the 10 s "someone shouted BASTA" warning helper.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORIES,
  ROUND_CATEGORY_COUNT,
  LETTERS,
  BANNER_SECONDS,
  BANNER_MESSAGE,
  pickLetter,
  startsWithLetter,
  validateAnswers,
  canCallBasta,
  bannerRemaining,
  formatClock,
} from '../src/games/basta/basta.js';
import { drawCategories } from '../src/games/basta/categories.js';

const M_ANSWERS = {
  nombre: 'Mariana',
  apellido: 'Morales',
  lugar: 'México',
  fruto: 'Mango',
  animal: 'Mapache',
  cosa: 'Mochila',
};

test('CATEGORIES has the six classic categories in the exact order and words', () => {
  assert.deepEqual(
    CATEGORIES.map((category) => category.label),
    ['Nombre', 'Apellido', 'Lugar', 'Flor o fruto', 'Animal', 'Cosa'],
  );
  assert.deepEqual(
    CATEGORIES.map((category) => category.key),
    ['nombre', 'apellido', 'lugar', 'fruto', 'animal', 'cosa'],
  );
  assert.equal(CATEGORIES.length, 6);
});

test('LETTERS excludes hard initials and covers the Spanish alphabet once', () => {
  for (const hard of ['K', 'W', 'X', 'Y', 'Ñ', 'Q', 'Z']) {
    assert.ok(!LETTERS.includes(hard), `${hard} must not be a round letter`);
  }
  for (const letter of LETTERS) {
    assert.match(letter, /^[A-Z]$/);
    assert.notEqual(letter, 'Ñ', 'Ñ is its own letter, not accented N');
  }
  assert.equal(new Set(LETTERS).size, LETTERS.length, 'no repeated letters');
  assert.ok(LETTERS.includes('A') && LETTERS.includes('M') && LETTERS.includes('S'));
});

test('pickLetter uses the rng once and maps 0 / middle / 1 to the alphabet bounds', () => {
  let calls = 0;
  const first = pickLetter(() => {
    calls += 1;
    return 0;
  });
  assert.equal(first, LETTERS[0]);
  assert.equal(calls, 1, 'rng called once');
  assert.equal(pickLetter(() => 0.5), LETTERS[Math.floor(0.5 * LETTERS.length)]);
  assert.equal(pickLetter(() => 1), LETTERS[LETTERS.length - 1], 'boundary clamps to last letter');
  for (const value of [0, 0.01, 0.33, 0.99, 1]) {
    assert.ok(LETTERS.includes(pickLetter(() => value)), `rng ${value} picks a valid letter`);
  }
});

test('startsWithLetter trims, ignores case and accents, and ignores leading spaces', () => {
  assert.equal(startsWithLetter('Álvaro', 'A'), true);
  assert.equal(startsWithLetter('  Álvaro', 'A'), true);
  assert.equal(startsWithLetter('álvaro', 'a'), true);
  assert.equal(startsWithLetter('Mango', 'M'), true);
  assert.equal(startsWithLetter('  mango  ', 'm'), true);
  assert.equal(startsWithLetter('Alvaro', 'Á'), true, 'accent-insensitive letter too');
  assert.equal(startsWithLetter('Mango', 'N'), false);
});

test('startsWithLetter rejects empty, whitespace-only, non-strings and missing letters', () => {
  assert.equal(startsWithLetter('', 'M'), false);
  assert.equal(startsWithLetter('   ', 'M'), false);
  assert.equal(startsWithLetter(null, 'M'), false);
  assert.equal(startsWithLetter(undefined, 'M'), false);
  assert.equal(startsWithLetter('Mango', ''), false);
  assert.equal(startsWithLetter('Mango', null), false);
});

test('startsWithLetter does not fold Ñ into N (it is a separate Spanish letter)', () => {
  assert.equal(startsWithLetter('Ñandú', 'N'), false);
  assert.equal(startsWithLetter('Ñandú', 'Ñ'), true);
});

test('validateAnswers reports ok, empty and wrongLetter for every category', () => {
  const valid = validateAnswers(M_ANSWERS, 'M');
  for (const category of CATEGORIES) {
    assert.deepEqual(valid[category.key], { ok: true, empty: false, wrongLetter: false });
  }

  const mixed = validateAnswers(
    {
      ...M_ANSWERS,
      nombre: '   ',
      apellido: 'López',
      fruto: '',
      animal: 'Camaleón',
    },
    'M',
  );
  assert.deepEqual(mixed.nombre, { ok: false, empty: true, wrongLetter: false });
  assert.deepEqual(mixed.apellido, { ok: false, empty: false, wrongLetter: true });
  assert.deepEqual(mixed.lugar, { ok: true, empty: false, wrongLetter: false });
  assert.deepEqual(mixed.fruto, { ok: false, empty: true, wrongLetter: false });
  assert.deepEqual(mixed.animal, { ok: false, empty: false, wrongLetter: true });
  assert.deepEqual(mixed.cosa, { ok: true, empty: false, wrongLetter: false });
});

test('validateAnswers treats missing answers as empty and accepts accents/case/leading spaces', () => {
  const missing = validateAnswers({}, 'M');
  for (const category of CATEGORIES) {
    assert.deepEqual(missing[category.key], { ok: false, empty: true, wrongLetter: false });
  }
  const none = validateAnswers(undefined, 'M');
  for (const category of CATEGORIES) {
    assert.deepEqual(none[category.key], { ok: false, empty: true, wrongLetter: false });
  }

  const accented = validateAnswers(
    {
      nombre: '  mónica',
      apellido: 'morales',
      lugar: 'MÉXICO',
      fruto: 'MANGO',
      animal: ' mapache',
      cosa: 'Mochila',
    },
    'M',
  );
  for (const category of CATEGORIES) {
    assert.equal(accented[category.key].ok, true, `${category.key} valid`);
  }

  const withA = validateAnswers({ ...M_ANSWERS, nombre: '  Álvaro' }, 'A');
  assert.equal(withA.nombre.ok, true, 'Álvaro starts with A');
});

test('validateAnswers accepts an array in CATEGORIES order', () => {
  const array = validateAnswers(
    ['Mariana', 'Morales', 'México', 'Mango', 'Mapache', 'Mochila'],
    'M',
  );
  for (const category of CATEGORIES) assert.equal(array[category.key].ok, true);
});

test('validateAnswers and canCallBasta take the round category list (10 drawn categories)', () => {
  assert.equal(ROUND_CATEGORY_COUNT, 10);
  const round = drawCategories(ROUND_CATEGORY_COUNT, () => 0.5);
  const answers = Object.fromEntries(round.map((category, index) => [category.key, `M${index}`]));

  const report = validateAnswers(answers, 'M', round);
  assert.equal(Object.keys(report).length, 10);
  for (const category of round) {
    assert.deepEqual(report[category.key], { ok: true, empty: false, wrongLetter: false });
  }
  assert.equal(canCallBasta(answers, 'M', round), true);

  const oneMissing = { ...answers, [round[9].key]: '' };
  assert.equal(canCallBasta(oneMissing, 'M', round), false, '9/10 filled');
  assert.equal(validateAnswers(oneMissing, 'M', round)[round[9].key].empty, true);

  const oneWrong = { ...answers, [round[4].key]: 'Casa' };
  assert.equal(canCallBasta(oneWrong, 'M', round), false, 'one starts with the wrong letter');
  assert.equal(validateAnswers(oneWrong, 'M', round)[round[4].key].wrongLetter, true);

  const asArray = validateAnswers(round.map((_, index) => `M${index}`), 'M', round);
  for (const category of round) assert.equal(asArray[category.key].ok, true);
});

test('canCallBasta requires all six filled and starting with the round letter', () => {
  assert.equal(canCallBasta(M_ANSWERS, 'M'), true);
  assert.equal(canCallBasta({ ...M_ANSWERS, cosa: '' }, 'M'), false, '5/6 filled');
  assert.equal(canCallBasta({ ...M_ANSWERS, cosa: '   ' }, 'M'), false, 'whitespace-only is empty');
  assert.equal(canCallBasta({ ...M_ANSWERS, animal: 'Camaleón' }, 'M'), false, 'one starts with the wrong letter');
  assert.equal(canCallBasta({ ...M_ANSWERS, nombre: '  Álvaro' }, 'A'), false, 'one valid for A is not enough');
  assert.equal(canCallBasta({}, 'M'), false);
  assert.equal(canCallBasta(null, 'M'), false);
});

test('the BASTA banner helper counts 10 seconds down to 0', () => {
  assert.equal(BANNER_SECONDS, 10);
  assert.equal(BANNER_MESSAGE, '¡Alguien gritó BASTA! Te quedan 10 s');

  assert.equal(bannerRemaining(1000, 1000), 10);
  assert.equal(bannerRemaining(1000, 1999), 10, 'still 10 while the first second is running');
  assert.equal(bannerRemaining(1000, 2000), 9);
  assert.equal(bannerRemaining(1000, 10000), 1);
  assert.equal(bannerRemaining(1000, 11000), 0);
  assert.equal(bannerRemaining(1000, 20000), 0, 'never goes negative');
  assert.equal(bannerRemaining(1000, 0), 10, 'clamps a clock before the start to 10');
});

test('formatClock renders m:ss for the topbar timer', () => {
  assert.equal(formatClock(42), '0:42');
  assert.equal(formatClock(10), '0:10');
  assert.equal(formatClock(65), '1:05');
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(-5), '0:00');
});

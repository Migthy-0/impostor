import test from 'node:test';
import assert from 'node:assert/strict';
import { guardCardPaste, isCardLike } from '../src/shared/text-privacy.js';

const groups = Array(4).fill('0000');

test('long payment-like digit runs are blocked even inside text and before name truncation', () => {
  for (const separator of ['', ' ', '-', '\u00a0']) {
    const value = groups.join(separator);
    assert.equal(isCardLike(`Tema ${value} fin`), true);
    assert.equal(isCardLike(value.slice(0, 16)), true);
  }
  assert.equal(isCardLike('0'.repeat(12)), true);
  for (const value of ['0'.repeat(11), 'Ale123', 'Jugador99', 'Migthy-0', '']) {
    assert.equal(isCardLike(value), false);
  }
});

test('paste and autofill are intercepted before maxlength can truncate them', () => {
  const input = new EventTarget();
  let blocked = 0;
  guardCardPaste(input, () => blocked++);
  for (const type of ['paste', 'beforeinput']) {
    for (const [value, accepted] of [[groups.join('-'), false], ['Ale123', true]]) {
      const event = new Event(type, { cancelable: true });
      if (type === 'paste') event.clipboardData = { getData: () => value };
      else event.data = value;
      assert.equal(input.dispatchEvent(event), accepted);
    }
  }
  assert.equal(blocked, 2);
});

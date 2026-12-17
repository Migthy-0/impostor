export const CARD_WARNING = 'Por seguridad, no escribas números de tarjeta aquí.';

// A 16-character nickname field may truncate a grouped number to 12 digits.
// Detect the shape, not the checksum: incomplete or mistyped numbers are private too.
export function isCardLike(value) {
  return typeof value === 'string' && /\p{Nd}{12}/u.test(value.replace(/[\s\p{Pd}]/gu, ''));
}

// Inspect only the current insertion. Some autofill events cannot be cancelled,
// so callers also check the final value before saving or sending it.
export function guardCardPaste(input, onBlocked) {
  function check(event) {
    const text = event.clipboardData?.getData('text/plain') ?? event.data;
    if (!isCardLike(text)) return;
    event.preventDefault();
    onBlocked();
  }
  input.addEventListener('paste', check);
  input.addEventListener('beforeinput', check);
}

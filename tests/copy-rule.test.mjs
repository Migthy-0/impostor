import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Standing copy rule (S10): the word «host» must never be user-visible anywhere
 * in the app. This guard parses the real source (comments and code skipped) and
 * inspects every string literal that can reach the UI, plus CSS `content:` text
 * and astro markup. Internal identifiers, class names, SQL columns, RPC names
 * and comments stay untouched and are never flagged.
 */

const SRC_DIR = fileURLToPath(new URL('../src', import.meta.url));
const HOST_WORD = /\bhost\b/i;

function listFiles(dir, exts) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...listFiles(full, exts));
    else if (exts.some((ext) => full.endsWith(ext))) out.push(full);
  }
  return out;
}

const REGEX_PREFIX = new Set([
  '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '~', '^', '<', '>',
]);

/** True when a `/` at this point starts a regex literal instead of a division. */
function startsRegex(prev) {
  return prev === '' || REGEX_PREFIX.has(prev);
}

/**
 * Extract every string literal (single, double and template static chunks) that
 * looks like user-visible copy. Never returns comments, regex literals, class
 * lists, SQL column selections or the internal `mode: 'host'` navigation param.
 */
function extractCopyStrings(source) {
  const found = [];
  let i = 0;
  let prev = '';

  const push = (raw, at, offset = 0) => {
    const context = source.slice(Math.max(0, at - 40 - offset), at + offset);
    const text = raw.trim();
    if (!text || !HOST_WORD.test(text)) return;
    // Lowercase class lists / hooks («btn ghost back», «player-ticket--host»).
    if (/^[a-z0-9_-]+(\s+[a-z0-9_-]+)*$/.test(text) && text !== 'host') return;
    // Internal navigation mode parameter, never displayed.
    if (text === 'host' && /mode:\s*$/.test(context)) return;
    found.push({ value: text, line: lineAt(source, at) });
  };

  const lineAt = (src, index) => src.slice(0, index).split('\n').length;

  const readQuoted = (quote) => {
    const start = i;
    i += 1;
    let raw = '';
    while (i < source.length) {
      const ch = source[i];
      if (ch === '\\') { raw += source[i + 1] ?? ''; i += 2; continue; }
      if (ch === quote) { i += 1; break; }
      raw += ch;
      i += 1;
    }
    push(raw, start);
    prev = ')';
  };

  const readTemplate = () => {
    i += 1; // opening backtick
    let chunk = '';
    let chunkStart = i;
    while (i < source.length) {
      const ch = source[i];
      if (ch === '\\') { chunk += source[i + 1] ?? ''; i += 2; continue; }
      if (ch === '`') {
        push(chunk, chunkStart);
        i += 1;
        prev = ')';
        return;
      }
      if (ch === '$' && source[i + 1] === '{') {
        push(chunk, chunkStart);
        chunk = '';
        i += 2;
        scanCode('}'); // strings inside the expression can reach the UI too
        chunkStart = i;
        continue;
      }
      chunk += ch;
      i += 1;
    }
  };

  const readRegex = () => {
    i += 1;
    let inClass = false;
    while (i < source.length) {
      const ch = source[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === '[') inClass = true;
      else if (ch === ']') inClass = false;
      else if (ch === '/' && !inClass) { i += 1; break; }
      i += 1;
    }
    while (i < source.length && /[a-z]/i.test(source[i])) i += 1;
    prev = ')';
  };

  /** Scan code until an optional closing brace (template expressions). */
  function scanCode(stopAtBrace = null) {
    let depth = 0;
    while (i < source.length) {
      const ch = source[i];
      const next = source[i + 1];
      if (stopAtBrace && ch === '}' && depth === 0) { i += 1; return; }
      if (ch === '/' && next === '/') {
        while (i < source.length && source[i] !== '\n') i += 1;
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
        i += 2;
        continue;
      }
      if (ch === "'" || ch === '"') { readQuoted(ch); continue; }
      if (ch === '`') { readTemplate(); continue; }
      if (ch === '/' && startsRegex(prev)) { readRegex(); continue; }
      if (ch === '{') depth += 1;
      if (ch === '}' && depth > 0) depth -= 1;
      if (!/\s/.test(ch)) prev = ch;
      i += 1;
    }
  }

  scanCode();
  return found;
}

function copyViolations(file) {
  const source = readFileSync(file, 'utf8');
  const rel = relative(join(SRC_DIR, '..'), file);
  const strings = extractCopyStrings(source);
  const violations = strings.map((s) => `${rel}:${s.line}: «${s.value}»`);

  if (file.endsWith('.css')) {
    for (const match of source.matchAll(/content:\s*(['"])((?:\\.|(?!\1).)*?)\1/g)) {
      if (HOST_WORD.test(match[2])) {
        const line = source.slice(0, match.index).split('\n').length;
        violations.push(`${rel}:${line}: CSS content «${match[2]}»`);
      }
    }
  }

  if (file.endsWith('.astro') || file.endsWith('.html')) {
    const stripped = source
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
    for (const attr of stripped.matchAll(/\b(aria-label|title|placeholder|alt|content)\s*=\s*(["'])((?:\\.|(?!\2).)*?)\2/g)) {
      if (HOST_WORD.test(attr[3])) {
        const line = stripped.slice(0, attr.index).split('\n').length;
        violations.push(`${rel}:${line}: attribute ${attr[1]} «${attr[3]}»`);
      }
    }
    for (const text of stripped.replace(/<[^>]+>/g, ' ').split(/\s{2,}|\n/)) {
      if (HOST_WORD.test(text)) {
        violations.push(`${rel}: text «${text.trim().slice(0, 60)}»`);
      }
    }
  }

  return violations;
}

test('the word «host» never appears in user-visible copy across the app', () => {
  const files = [
    ...listFiles(SRC_DIR, ['.js', '.css']),
    ...listFiles(join(SRC_DIR, 'pages'), ['.astro', '.html']),
    ...listFiles(join(SRC_DIR, 'layouts'), ['.astro', '.html']),
  ];
  const violations = files.flatMap(copyViolations);
  assert.deepEqual(violations, [], `user-visible «host» copy must be rewritten:\n${violations.join('\n')}`);
});

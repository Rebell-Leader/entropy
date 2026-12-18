/**
 * Rules X2 and X3 of docs/08 §5: length/shape and banned-word static checks
 * for controller source. Pure; never evaluates source.
 */

export const MAX_SOURCE_LENGTH = 8000;

export const BANNED_WORDS = [
  'eval',
  'Function',
  'constructor',
  'prototype',
  '__proto__',
  'import',
  'require',
  'globalThis',
  'self',
  'window',
  'document',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'Worker',
  'postMessage',
  'setTimeout',
  'setInterval',
  'Date',
  'performance',
  'crypto',
  'random',
  'async',
  'await',
  'while',
  'do',
  'new',
  'this',
];

const BANNED_RE = new RegExp(`\\b(?:${BANNED_WORDS.join('|')})\\b`, 'g');

export type StaticCheckResult = { ok: true } | { ok: false; reason: string };

export function staticCheck(source: string): StaticCheckResult {
  if (source.length > MAX_SOURCE_LENGTH) {
    return { ok: false, reason: `source exceeds ${MAX_SOURCE_LENGTH} characters` };
  }
  if (source.indexOf('`') >= 0) {
    return { ok: false, reason: 'banned: template literal' };
  }

  const code = stripCommentsAndStrings(source);

  BANNED_RE.lastIndex = 0;
  const banned = BANNED_RE.exec(code);
  if (banned !== null) {
    return { ok: false, reason: `banned word: ${banned[0]}` };
  }

  const shapeError = checkDecideShape(code);
  if (shapeError !== null) return { ok: false, reason: shapeError };
  return { ok: true };
}

/** Replace comments and string literals with spaces (keeping newlines). */
function stripCommentsAndStrings(source: string): string {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      out += '  ';
      i += 2;
      while (i < source.length && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < source.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += ' ';
      i += 1;
      while (i < source.length) {
        const current = source[i]!;
        if (current === '\\') {
          out += ' ';
          i += 1;
          if (i < source.length) {
            out += source[i] === '\n' ? '\n' : ' ';
            i += 1;
          }
          continue;
        }
        out += current === '\n' ? '\n' : ' ';
        i += 1;
        if (current === quote) break;
      }
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function checkDecideShape(code: string): string | null {
  const decideMatches = code.match(/\bfunction\s+decide\s*\(/g) ?? [];
  if (decideMatches.length !== 1) {
    return 'expected exactly one function decide(obs)';
  }

  let i = skipWhitespace(code, 0);
  if (!matchWord(code, i, 'function')) {
    return 'expected exactly one top-level function decide(obs)';
  }
  i = skipWhitespace(code, i + 'function'.length);
  if (!matchWord(code, i, 'decide')) {
    return 'expected exactly one top-level function decide(obs)';
  }
  i = skipWhitespace(code, i + 'decide'.length);
  if (code[i] !== '(') return 'expected function decide(obs)';
  i = skipWhitespace(code, i + 1);
  if (!matchWord(code, i, 'obs')) return 'function decide must take only obs';
  i = skipWhitespace(code, i + 'obs'.length);
  if (code[i] !== ')') return 'function decide must take only obs';
  i = skipWhitespace(code, i + 1);
  if (code[i] !== '{') return 'expected function decide(obs) body';

  i += 1;
  let depth = 1;
  while (i < code.length && depth > 0) {
    if (code[i] === '{') depth += 1;
    else if (code[i] === '}') depth -= 1;
    i += 1;
  }
  if (depth !== 0) return 'unterminated function decide(obs)';

  i = skipWhitespace(code, i);
  if (i < code.length) return 'unexpected top-level statement';
  return null;
}

function skipWhitespace(code: string, start: number): number {
  let i = start;
  while (i < code.length && isWhitespace(code[i]!)) i += 1;
  return i;
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v';
}

function isIdentifierChar(ch: string): boolean {
  return (
    (ch >= 'a' && ch <= 'z') ||
    (ch >= 'A' && ch <= 'Z') ||
    (ch >= '0' && ch <= '9') ||
    ch === '_' ||
    ch === '$'
  );
}

function matchWord(code: string, index: number, word: string): boolean {
  if (!code.startsWith(word, index)) return false;
  const before = index > 0 ? code[index - 1]! : '';
  const after = code[index + word.length] ?? '';
  if (before !== '' && isIdentifierChar(before)) return false;
  if (after !== '' && isIdentifierChar(after)) return false;
  return true;
}

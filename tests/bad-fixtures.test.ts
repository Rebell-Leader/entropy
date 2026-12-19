/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

const FIXTURES = [
  'throws',
  'hangs',
  'nondeterministic',
  'bad_output',
  'banned_word',
  'escape_template',
  'escape_global',
  'escape_generator',
  'assign_bad',
] as const;

const fixtureSources = import.meta.glob('../server/fixtures/controllers/*.js', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function fixtureSource(name: (typeof FIXTURES)[number]): string {
  const source = fixtureSources[`../server/fixtures/controllers/${name}.js`];
  if (source === undefined) throw new Error(`missing fixture ${name}.js`);
  return source;
}

function stripCommentsAndStrings(source: string): string {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i]!;
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < source.length) {
        const current = source[i]!;
        if (current === '\\') {
          i += 2;
          continue;
        }
        i += 1;
        if (current === quote) break;
      }
      out += ' ';
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

const BANNED = [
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

const BANNED_RE = new RegExp(`\\b(?:${BANNED.join('|')})\\b`, 'g');

describe('bad fixture controllers (WP2 step 3, docs/08 §7)', () => {
  it('all five bad fixture files exist and are within the X2 length limit', () => {
    for (const name of FIXTURES) {
      const source = fixtureSource(name);
      expect(source.length).toBeGreaterThan(0);
      expect(source.length).toBeLessThanOrEqual(8000);
    }
  });

  it('each bad fixture has exactly one top-level function decide(obs)', () => {
    for (const name of FIXTURES) {
      const code = stripCommentsAndStrings(fixtureSource(name));
      const decideMatches = code.match(/\bfunction\s+decide\s*\(\s*obs\s*\)/g) ?? [];
      expect(decideMatches, `${name}.js decide count`).toHaveLength(1);
    }
  });

  it('throws, hangs, nondeterministic and bad_output pass X3 so they reach their later rejection rule', () => {
    for (const name of ['throws', 'hangs', 'nondeterministic', 'bad_output'] as const) {
      const code = stripCommentsAndStrings(fixtureSource(name));
      const matches = code.match(BANNED_RE);
      expect(matches, `${name}.js banned words`).toBeNull();
    }
  });

  it('banned_word contains a banned word outside comments and strings (X3)', () => {
    const code = stripCommentsAndStrings(fixtureSource('banned_word'));
    const matches = code.match(BANNED_RE) ?? [];
    expect(matches.length).toBeGreaterThan(0);
    expect(matches).toContain('fetch');
  });

  it('each bad fixture has the shape matching its rejection rule X5–X8', () => {
    expect(stripCommentsAndStrings(fixtureSource('throws'))).toMatch(/\bthrow\b/);
    expect(stripCommentsAndStrings(fixtureSource('hangs'))).toMatch(/\bfor\s*\(\s*;\s*;\s*\)/);
    expect(stripCommentsAndStrings(fixtureSource('nondeterministic'))).toMatch(/\bdecide\.calls\b/);
    expect(stripCommentsAndStrings(fixtureSource('bad_output'))).toMatch(/\breturn null\b/);
    expect(stripCommentsAndStrings(fixtureSource('assign_bad'))).toMatch(/function\s+assign\s*\(/);
    expect(stripCommentsAndStrings(fixtureSource('assign_bad'))).toMatch(/obs\.tick\s*>\s*2400/);
  });
});

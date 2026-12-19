/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { staticCheck } from '../src/search';

const fixtureSources = import.meta.glob('../server/fixtures/controllers/*.js', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function fixtureSource(name: string): string {
  const source = fixtureSources[`../server/fixtures/controllers/${name}.js`];
  if (source === undefined) throw new Error(`missing fixture ${name}.js`);
  return source;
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

describe('staticCheck (WP3 step 2, rules X2 and X3)', () => {
  it('accepts the three good fixtures and the four later-rejected bad fixtures', () => {
    for (const name of [
      'default',
      'congestion',
      'backup_guard',
      'dispatch_example',
      'assign_bad',
      'throws',
      'hangs',
      'nondeterministic',
      'bad_output',
    ]) {
      expect(staticCheck(fixtureSource(name)), `${name}.js`).toEqual({ ok: true });
    }
  });

  it('rejects banned_word.js and names fetch in the reason', () => {
    const result = staticCheck(fixtureSource('banned_word'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('fetch');
  });

  it('rejects sources longer than 8,000 characters and accepts exactly 8,000', () => {
    const base = 'function decide(obs) { return {}; }';
    const exact = base + ' '.repeat(8000 - base.length);
    expect(exact.length).toBe(8000);
    expect(staticCheck(exact)).toEqual({ ok: true });

    const tooLong = base + ' '.repeat(8001 - base.length);
    expect(tooLong.length).toBe(8001);
    expect(staticCheck(tooLong).ok).toBe(false);
  });

  it('requires exactly one top-level function decide(obs) and no other top-level statements', () => {
    const invalid = [
      '',
      'function other(obs) { return {}; }',
      'function decide(x) { return {}; }',
      'function decide() { return {}; }',
      'function decide(obs, extra) { return {}; }',
      'async function decide(obs) { return {}; }',
      'function decide(obs) { return {}; } function helper(obs) { return {}; }',
      'var x = 1; function decide(obs) { return {}; }',
      'function decide(obs) { return {}; };',
      'function decide(obs) { return {}; } var x = 1;',
      'function decide(obs) { return {}; } // ok\n;',
    ];
    for (const source of invalid) {
      expect(staticCheck(source).ok, source).toBe(false);
    }
  });

  it('allows decide plus one optional assign and rejects a third top-level function', () => {
    const valid = [
      'function decide(obs) { return {}; } function assign(unit, options, obs) { return null; }',
      'function assign(unit, options, obs) { return null; } function decide(obs) { return {}; }',
    ];
    for (const source of valid) expect(staticCheck(source)).toEqual({ ok: true });
    const invalid = [
      'function decide(obs) { return {}; } function assign(unit, options) { return null; }',
      'function decide(obs) { return {}; } function assign(unit, options, obs) { return null; } function extra() {}',
      'function decide(obs) { return {}; } function assign(unit, options, obs) { return null; } function assign(unit, options, obs) { return null; }',
      'function assign(unit, options, obs) { return null; }',
    ];
    for (const source of invalid) expect(staticCheck(source).ok, source).toBe(false);
  });

  it('allows whitespace/comments around the declaration and nested helpers inside the body', () => {
    const valid = [
      '  \n /* header */ function decide ( obs ) { return {}; } // tail\n',
      'function decide(obs) { function helper() { return {}; } return helper(); }',
      "function decide(obs) { return { note: '}' }; }",
      '/* function other() {} */ function decide(obs) { return "window fetch eval"; }',
    ];
    for (const source of valid) {
      expect(staticCheck(source), source).toEqual({ ok: true });
    }
  });

  it('rejects every banned word as a word and names it in the reason', () => {
    for (const word of BANNED) {
      const source = `function decide(obs) { var ${word} = 1; return {}; }`;
      const result = staticCheck(source);
      expect(result.ok, word).toBe(false);
      if (!result.ok) expect(result.reason).toContain(word);
    }
  });

  it('rejects any backtick with reason "banned: template literal"', () => {
    const sources = [
      'function decide(obs) { return `${obs.tick}`; }',
      'function decide(obs) { return {}; } /* ` */',
      'function decide(obs) { var x = `text`; return {}; }',
    ];
    for (const source of sources) {
      expect(staticCheck(source)).toEqual({ ok: false, reason: 'banned: template literal' });
    }
  });

  it('ignores banned words inside comments and strings and does not match substrings', () => {
    const source = [
      '// fetch window eval new Date()',
      '/* while (true) { document.self } */',
      'function decide(obs) {',
      "  var documentCount = 1;",
      "  var selfie = 'random crypto performance';",
      '  return { note: "constructor prototype __proto__" };',
      '}',
    ].join('\n');
    expect(staticCheck(source)).toEqual({ ok: true });
  });
});

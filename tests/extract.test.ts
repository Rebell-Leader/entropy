import { describe, expect, it } from 'vitest';
import { extractProposal } from '../server/extract';

describe('proposal extraction (WP4 step 4)', () => {
  it('extracts a normal fenced block and both header comments', () => {
    const text = [
      '```js',
      '// DIAGNOSIS: central bridge closed',
      '// EXPECT: exports recover',
      'function decide(obs) {',
      '  return {};',
      '}',
      '```',
    ].join('\n');
    const result = extractProposal(text);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposal.diagnosis).toBe('central bridge closed');
      expect(result.proposal.expect).toBe('exports recover');
      expect(result.proposal.code).toContain('function decide(obs)');
      expect(result.proposal.code).toContain('// DIAGNOSIS: central bridge closed');
    }
  });

  it('rejects text with no fenced block as no_code', () => {
    expect(extractProposal('Sorry, I cannot write that controller.')).toEqual({
      ok: false,
      reason: 'no_code',
    });
    expect(extractProposal('```js\nfunction decide(obs) { return {}; }')).toEqual({
      ok: false,
      reason: 'no_code',
    });
  });

  it('takes only the first fenced block when there are two', () => {
    const text = [
      '```js',
      '// DIAGNOSIS: first controller',
      '// EXPECT: first result',
      'function decide(obs) { return { backup: { enabled: true, minBatteryPct: 40 } }; }',
      '```',
      'And here is another one:',
      '```js',
      '// DIAGNOSIS: second controller',
      '// EXPECT: second result',
      'function decide(obs) { return null; }',
      '```',
    ].join('\n');
    const result = extractProposal(text);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposal.diagnosis).toBe('first controller');
      expect(result.proposal.expect).toBe('first result');
      expect(result.proposal.code).toContain('minBatteryPct: 40');
      expect(result.proposal.code).not.toContain('second controller');
    }
  });

  it('ignores prose before and after the fenced block', () => {
    const text = [
      'Sure! Here is the fix for the closure:',
      '',
      '```javascript',
      '// DIAGNOSIS: prose tolerant',
      '// EXPECT: code extracted',
      'function decide(obs) {',
      '  return {};',
      '}',
      '```',
      '',
      'Let me know if you want another variant.',
    ].join('\n');
    const result = extractProposal(text);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.proposal.diagnosis).toBe('prose tolerant');
      expect(result.proposal.expect).toBe('code extracted');
      expect(result.proposal.code.startsWith('// DIAGNOSIS: prose tolerant')).toBe(true);
      expect(result.proposal.code.endsWith('}')).toBe(true);
      expect(result.proposal.code).not.toContain('Sure!');
      expect(result.proposal.code).not.toContain('Let me know');
    }
  });
});

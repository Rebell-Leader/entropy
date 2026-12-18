import type { Proposal } from '../src/contracts';

export type ExtractionResult =
  | { ok: true; proposal: Proposal }
  | { ok: false; reason: 'no_code' };

/**
 * Take the first fenced code block from model output (anything else ignored)
 * and read the DIAGNOSIS/EXPECT header comments (docs/08 §6).
 */
export function extractProposal(text: string): ExtractionResult {
  const match = text.match(/```[^\n]*\r?\n([\s\S]*?)```/);
  if (match === null) return { ok: false, reason: 'no_code' };
  const code = match[1]!.replace(/\r\n/g, '\n').trim();
  const lines = code.split('\n');
  let diagnosis = '';
  let expect = '';
  const scanLines = Math.min(lines.length, 5);
  for (let i = 0; i < scanLines; i++) {
    const line = lines[i]!.trim();
    const diagnosisMatch = line.match(/^\/\/\s*DIAGNOSIS:\s*(.*)$/);
    if (diagnosisMatch !== null) diagnosis = diagnosisMatch[1]!.trim();
    const expectMatch = line.match(/^\/\/\s*EXPECT:\s*(.*)$/);
    if (expectMatch !== null) expect = expectMatch[1]!.trim();
  }
  return {
    ok: true,
    proposal: {
      code,
      diagnosis: diagnosis.slice(0, 200),
      expect: expect.slice(0, 120),
    },
  };
}

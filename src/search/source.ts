// Strip line and block comments while preserving string literals.
export function stripComments(source: string): string {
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
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < source.length) {
        const current = source[i]!;
        if (current === '\\') {
          out += current;
          if (i + 1 < source.length) out += source[i + 1]!;
          i += 2;
          continue;
        }
        out += current;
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

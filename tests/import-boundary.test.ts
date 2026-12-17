/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

const sources = import.meta.glob('../src/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

type ModuleName =
  | 'contracts'
  | 'sim'
  | 'scenarios'
  | 'search'
  | 'hosts'
  | 'web'
  | 'server'
  | 'experiments';

const allowedTargets: Record<ModuleName, ModuleName[]> = {
  contracts: ['contracts'],
  sim: ['contracts', 'sim'],
  scenarios: ['contracts', 'sim', 'scenarios'],
  search: ['contracts', 'sim', 'search'],
  hosts: ['contracts', 'sim', 'scenarios', 'search', 'hosts'],
  web: ['contracts', 'sim', 'scenarios', 'search', 'hosts', 'web'],
  server: ['contracts', 'server'],
  experiments: ['contracts', 'sim', 'scenarios', 'search', 'hosts', 'server', 'experiments'],
};

const allowedExternal: Partial<Record<ModuleName, string[]>> = {
  contracts: ['zod'],
  sim: [],
  scenarios: [],
  search: [],
};

function moduleOf(path: string): ModuleName | null {
  const normalized = path.replace(/\\/g, '/');
  const match = normalized.match(/(?:^|\/)src\/([^/]+)(?:\/|$)/);
  if (match) return match[1] as ModuleName;
  const serverMatch = normalized.match(/(?:^|\/)server(?:\/|$)/);
  if (serverMatch) return 'server';
  const expMatch = normalized.match(/(?:^|\/)experiments(?:\/|$)/);
  if (expMatch) return 'experiments';
  return null;
}

function stripSource(source: string, keepStrings: boolean): string {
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
      const start = i;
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
      out += keepStrings ? source.slice(start, i) : ' ';
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function stripCommentsAndStrings(source: string): string {
  return stripSource(source, false);
}

function importSpecifiers(source: string): string[] {
  const withoutComments = stripSource(source, true);
  const specs: string[] = [];
  const fromPattern = /\b(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = fromPattern.exec(withoutComments)) !== null) specs.push(match[1]!);
  const dynamicPattern = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((match = dynamicPattern.exec(withoutComments)) !== null) specs.push(match[1]!);
  return specs;
}

function normalizePath(baseFile: string, spec: string): string {
  const parts = baseFile.replace(/\\/g, '/').split('/');
  parts.pop();
  for (const segment of spec.split('/')) {
    if (segment === '.' || segment === '') continue;
    if (segment === '..') parts.pop();
    else parts.push(segment);
  }
  return parts.join('/');
}

function isWorkerFile(path: string): boolean {
  return path.replace(/\\/g, '/').endsWith('.worker.ts');
}

function compileImportViolations(entries: [string, string][]): string[] {
  const errors: string[] = [];
  for (const [file, source] of entries) {
    if (isWorkerFile(file)) continue;
    for (const spec of importSpecifiers(source)) {
      if (!spec.startsWith('.')) continue;
      const target = normalizePath(file, spec).replace(/\\/g, '/');
      if (/(?:^|\/)src\/hosts\/compile(?:\.ts)?$/.test(target)) {
        errors.push(`${file}: may not import compile.ts (only *.worker.ts)`);
      }
    }
  }
  return errors;
}

describe('import boundary (docs/03 §2)', () => {
  const entries = Object.entries(sources);

  it('discovers source files', () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it('every module imports only its allowed internal modules and packages', () => {
    const errors: string[] = [];
    for (const [file, source] of entries) {
      const moduleName = moduleOf(file);
      if (moduleName === null) continue;
      const allowed = allowedTargets[moduleName];
      const externalAllowed = allowedExternal[moduleName];

      for (const spec of importSpecifiers(source)) {
        if (spec.startsWith('.')) {
          const target = normalizePath(file, spec);
          const targetModule = moduleOf(target);
          if (targetModule === null) {
            errors.push(`${file}: unresolved relative import ${spec}`);
          } else if (!allowed.includes(targetModule)) {
            errors.push(`${file}: ${moduleName} may not import ${targetModule} (${spec})`);
          }
        } else if (externalAllowed !== undefined) {
          const packageName = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!;
          if (!externalAllowed.includes(packageName)) {
            errors.push(`${file}: ${moduleName} may not import package ${packageName}`);
          }
        }
      }
    }
    expect(errors).toEqual([]);
  });

  it('sim and search are pure: no window, document, Date, Math.random, performance or timers', () => {
    const errors: string[] = [];
    const forbidden = /\b(window|document|Date|performance|setTimeout|setInterval|setImmediate|queueMicrotask|fetch|XMLHttpRequest|WebSocket|eval|Function)\b/g;
    for (const [file, source] of entries) {
      const moduleName = moduleOf(file);
      if (moduleName !== 'sim' && moduleName !== 'search') continue;
      const code = stripCommentsAndStrings(source);
      let match: RegExpExecArray | null;
      while ((match = forbidden.exec(code)) !== null) {
        errors.push(`${file}: forbidden identifier ${match[1]}`);
      }
      if (/\bMath\s*\.\s*random\b/.test(code)) {
        errors.push(`${file}: forbidden Math.random`);
      }
    }
    expect(errors).toEqual([]);
  });

  it('compile.ts exists and is imported only from *.worker.ts files (X4)', () => {
    const compileEntries = entries.filter(([file]) =>
      file.replace(/\\/g, '/').endsWith('src/hosts/compile.ts'),
    );
    expect(compileEntries).toHaveLength(1);
    expect(compileImportViolations(entries)).toEqual([]);
  });

  it('compile import guard rejects a non-worker import and allows a worker import', () => {
    const synthetic: [string, string][] = [
      ['../src/hosts/compile.ts', 'export function compileController(source: string) { return source; }'],
      ['../src/search/evil.ts', "import { compileController } from '../hosts/compile';"],
      [
        '../src/hosts/NodeRolloutHost.worker.ts',
        "import { compileController } from './compile';",
      ],
    ];
    expect(compileImportViolations(synthetic)).toEqual([
      '../src/search/evil.ts: may not import compile.ts (only *.worker.ts)',
    ]);
  });
});

import type { Assign, CompiledController, Decide } from '../contracts';

/**
 * Rule X4 (docs/08 §5): the only place controller source is compiled.
 * Importable only from `*.worker.ts` files (enforced by tests/import-boundary).
 */

const FIXED_SHADOW_NAMES = [
  'Function',
  'constructor',
  'prototype',
  '__proto__',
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
  'Math',
];

const GLOBAL_ALLOWLIST = new Set([
  'Object',
  'Array',
  'Number',
  'String',
  'Boolean',
  'JSON',
  'Math',
  'isFinite',
  'isNaN',
  'parseInt',
  'parseFloat',
  'undefined',
  'NaN',
  'Infinity',
]);

const RESERVED_PARAMETER_NAMES = new Set([
  'arguments',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'eval',
  'export',
  'extends',
  'finally',
  'for',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'let',
  'new',
  'package',
  'private',
  'protected',
  'public',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
]);

const SHADOW_NAMES = buildShadowNames();

function buildShadowNames(): string[] {
  const names = new Set<string>(FIXED_SHADOW_NAMES);
  let target: object | null = globalThis;
  while (target !== null) {
    const ownNames = Object.getOwnPropertyNames(target);
    for (let i = 0; i < ownNames.length; i++) {
      const name = ownNames[i]!;
      if (!isValidParameterName(name)) continue;
      if (GLOBAL_ALLOWLIST.has(name) && FIXED_SHADOW_NAMES.indexOf(name) < 0) continue;
      names.add(name);
    }
    target = Object.getPrototypeOf(target);
  }
  return Array.from(names);
}

function isValidParameterName(name: string): boolean {
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) return false;
  return !RESERVED_PARAMETER_NAMES.has(name);
}

const SAFE_MATH = createSafeMath();

function createSafeMath(): Record<string, unknown> {
  const math: Record<string, unknown> = {};
  const source = Math as unknown as Record<string, unknown>;
  const names = Object.getOwnPropertyNames(Math);
  for (let i = 0; i < names.length; i++) {
    const name = names[i]!;
    if (name === 'random') continue;
    math[name] = source[name];
  }
  return Object.freeze(math);
}

function shadowValues(): unknown[] {
  const values: unknown[] = [];
  for (let i = 0; i < SHADOW_NAMES.length; i++) {
    values.push(SHADOW_NAMES[i] === 'Math' ? SAFE_MATH : undefined);
  }
  return values;
}

let constructorsDisabled = false;

function disableConstructorPrototypes(): void {
  if (constructorsDisabled) return;
  const prototypes: object[] = [
    Function.prototype,
    Object.getPrototypeOf(function* () {}),
    Object.getPrototypeOf(async function () {}),
    Object.getPrototypeOf(async function* () {}),
  ];
  for (let i = 0; i < prototypes.length; i++) {
    try {
      Object.defineProperty(prototypes[i]!, 'constructor', {
        value: undefined,
        writable: false,
        enumerable: false,
        configurable: true,
      });
    } catch {
      // If a prototype is frozen, the remaining shadows still apply.
    }
  }
  constructorsDisabled = true;
}

/**
 * Compile controller source inside a worker realm and return its `decide`
 * and optional `assign`. Static check (X2/X3) and smoke tests are the
 * caller's responsibility.
 */
export function compileController(source: string): CompiledController {
  disableConstructorPrototypes();
  const body =
    '"use strict";' +
    source +
    ';return { decide: decide, assign: typeof assign === "function" ? assign : undefined };';
  const factory = new Function(...SHADOW_NAMES, body) as (...values: unknown[]) => unknown;
  const compiled = factory(...shadowValues()) as {
    decide?: unknown;
    assign?: unknown;
  } | null;
  if (compiled === null || typeof compiled.decide !== 'function') {
    throw new Error('controller did not define decide');
  }
  return {
    decide: compiled.decide as Decide,
    assign: typeof compiled.assign === 'function' ? (compiled.assign as Assign) : undefined,
  };
}

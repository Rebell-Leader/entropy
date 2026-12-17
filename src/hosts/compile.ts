import type { Decide } from '../contracts';

/**
 * Rule X4 (docs/08 §5): the only place controller source is compiled.
 * Importable only from `*.worker.ts` files (enforced by tests/import-boundary).
 */

const SHADOW_NAMES = [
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

let constructorDisabled = false;

function disableFunctionPrototypeConstructor(): void {
  if (constructorDisabled) return;
  const proto = Function.prototype as unknown as { constructor?: unknown };
  try {
    proto.constructor = undefined;
  } catch {
    // If the property cannot be changed, the remaining shadows still apply.
  }
  constructorDisabled = true;
}

/**
 * Compile controller source inside a worker realm and return its `decide`.
 * Static check (X2/X3) and smoke tests are the caller's responsibility.
 */
export function compileController(source: string): Decide {
  disableFunctionPrototypeConstructor();
  const body = '"use strict";' + source + ';return decide;';
  const factory = new Function(...SHADOW_NAMES, body) as (...values: unknown[]) => unknown;
  const decide = factory(...shadowValues());
  if (typeof decide !== 'function') {
    throw new Error('controller did not define decide');
  }
  return decide as Decide;
}

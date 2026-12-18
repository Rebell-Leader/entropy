declare const process: {
  env: Record<string, string | undefined>;
  argv: string[];
  cwd(): string;
  loadEnvFile?(path?: string): void;
};

declare module 'node:fs' {
  export function mkdirSync(path: string | URL, options?: { recursive?: boolean }): void;
  export function appendFileSync(path: string | URL, data: string, encoding?: 'utf8'): void;
}

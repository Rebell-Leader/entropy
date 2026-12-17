declare module 'node:worker_threads' {
  export interface WorkerOptions {
    workerData?: unknown;
    execArgv?: string[];
  }

  export class Worker {
    constructor(filename: string | URL, options?: WorkerOptions);
    on(event: string, listener: (...args: any[]) => void): void;
    postMessage(value: unknown): void;
    terminate(): Promise<void>;
  }

  export interface ParentPort {
    postMessage(value: unknown): void;
    on(event: string, listener: (...args: any[]) => void): void;
  }

  export const parentPort: ParentPort | null;
  export const workerData: unknown;
}

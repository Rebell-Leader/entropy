export interface WorkerMessageEvent {
  data: unknown;
}

export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  addEventListener(type: 'message', listener: (event: WorkerMessageEvent) => void): void;
  addEventListener(type: 'error', listener: (event: unknown) => void): void;
}

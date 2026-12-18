import { compileController } from '../hosts/compile';
import { replayRunLog, type ReplayResult, type RunLogRecord } from './replay-core';

interface WorkerScope {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

interface ReplayRequest {
  id: number;
  records: RunLogRecord[];
}

const scope = globalThis as unknown as WorkerScope;

scope.onmessage = (event) => {
  const request = event.data as ReplayRequest;
  let result: ReplayResult;
  try {
    result = replayRunLog(request.records, compileController);
  } catch (error) {
    result = {
      ok: false,
      checked: 0,
      mismatches: [],
      message: `replay error: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  scope.postMessage({ id: request.id, result });
};

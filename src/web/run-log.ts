import { replayRunLog, type ReplayResult, type RunLogRecord } from './replay-core';
import { useUiStore } from './store';

const ENGINE_VERSION = '0.1.0';

let records: RunLogRecord[] = [];

export function resetRunLog(seed: number, provider: string): void {
  records = [
    {
      type: 'run.start',
      scenarioId: 'split-river',
      scenarioVersion: 1,
      engineVersion: ENGINE_VERSION,
      seed,
      provider,
    },
  ];
  useUiStore.getState().setRunLogCount(records.length);
  useUiStore.getState().setReplayState('idle', null);
}

export function appendRunLog(record: RunLogRecord): void {
  records.push(record);
  useUiStore.getState().setRunLogCount(records.length);
}

export function getRunLogRecords(): RunLogRecord[] {
  return records.slice();
}

export function downloadRunLog(): void {
  if (typeof document === 'undefined') return;
  const text = records.map((record) => JSON.stringify(record)).join('\n') + '\n';
  const blob = new Blob([text], { type: 'application/x-ndjson' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `entropy-run-${Date.now()}.jsonl`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function replayClientRunLog(): Promise<ReplayResult> {
  const snapshot = records.slice();
  useUiStore.getState().setReplayState('replaying', 'verifying checksums…');
  try {
    const result =
      typeof Worker !== 'undefined'
        ? await replayInWorker(snapshot)
        : replayRunLog(snapshot);
    useUiStore
      .getState()
      .setReplayState(
        result.ok ? 'ok' : 'failed',
        result.ok ? `replay ok · ${result.message}` : `replay failed: ${result.message}`,
      );
    return result;
  } catch (error) {
    const result: ReplayResult = {
      ok: false,
      checked: 0,
      mismatches: [],
      message: error instanceof Error ? error.message : String(error),
    };
    useUiStore.getState().setReplayState('failed', `replay failed: ${result.message}`);
    return result;
  }
}

function replayInWorker(recordsToReplay: RunLogRecord[]): Promise<ReplayResult> {
  return new Promise<ReplayResult>((resolve, reject) => {
    const worker = new Worker(new URL('./Replay.worker.ts', import.meta.url), {
      type: 'module',
    });
    const id = Date.now();
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error('replay timeout'));
    }, 5000);
    worker.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as { id: number; result: ReplayResult };
      if (message.id !== id) return;
      clearTimeout(timer);
      worker.terminate();
      resolve(message.result);
    });
    worker.addEventListener('error', (event: ErrorEvent) => {
      clearTimeout(timer);
      worker.terminate();
      reject(new Error(event.message || 'replay worker error'));
    });
    worker.postMessage({ id, records: recordsToReplay });
  });
}

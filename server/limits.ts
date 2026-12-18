export interface LimitsOptions {
  dailyTokenBudget?: number;
  rateLimit?: number;
  rateWindowMs?: number;
}

export interface Limits {
  allowRequest(ip: string, now: number): boolean;
  canSpend(now: number): boolean;
  recordTokens(tokens: number, now: number): void;
}

const DEFAULT_RATE_LIMIT = 30;
const DEFAULT_RATE_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_DAILY_TOKEN_BUDGET = 3_191_400;

/** In-memory per-IP sliding-window limit and daily token budget. */
export function createLimits(options: LimitsOptions = {}): Limits {
  const dailyBudget = options.dailyTokenBudget ?? DEFAULT_DAILY_TOKEN_BUDGET;
  const rateLimit = options.rateLimit ?? DEFAULT_RATE_LIMIT;
  const rateWindowMs = options.rateWindowMs ?? DEFAULT_RATE_WINDOW_MS;
  const requests = new Map<string, number[]>();
  let dayKey = '';
  let spent = 0;

  const ensureDay = (now: number): void => {
    const key = new Date(now).toISOString().slice(0, 10);
    if (key !== dayKey) {
      dayKey = key;
      spent = 0;
    }
  };

  return {
    allowRequest(ip: string, now: number): boolean {
      const cutoff = now - rateWindowMs;
      const previous = requests.get(ip) ?? [];
      const recent: number[] = [];
      for (let i = 0; i < previous.length; i++) {
        if (previous[i]! > cutoff) recent.push(previous[i]!);
      }
      if (recent.length >= rateLimit) {
        requests.set(ip, recent);
        return false;
      }
      recent.push(now);
      requests.set(ip, recent);
      return true;
    },
    canSpend(now: number): boolean {
      ensureDay(now);
      return dailyBudget > 0 && spent < dailyBudget;
    },
    recordTokens(tokens: number, now: number): void {
      ensureDay(now);
      if (Number.isFinite(tokens) && tokens > 0) {
        spent += Math.floor(tokens);
      }
    },
  };
}

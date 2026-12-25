import type { ModelClient, ModelEvent, ModelRequest } from './types';

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const TRANSIENT = /\b(429|500|502|503|504)\b|rate.?limit|quota|resource.?exhausted|unavailable|overloaded|timed? ?out|ECONNRESET|fetch failed/i;

export function isTransient(error: unknown): boolean {
  const status = (error as { status?: number; code?: number } | null)?.status ?? (error as { code?: number } | null)?.code;
  if (typeof status === 'number' && [429, 500, 502, 503, 504].includes(status)) return true;
  return TRANSIENT.test(error instanceof Error ? error.message : String(error));
}

/**
 * Retries a model call that failed with a temporary error (rate limit, overload) before it
 * produced anything. Once text has been streamed it never retries, so nothing is said twice.
 */
export function withRetry(model: ModelClient, options: RetryOptions = {}): ModelClient {
  const attempts = options.attempts ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 1500;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  return {
    name: model.name,
    async *generate(request: ModelRequest): AsyncGenerator<ModelEvent> {
      for (let attempt = 1; ; attempt++) {
        let yielded = false;
        try {
          for await (const event of model.generate(request)) {
            yielded = true;
            yield event;
          }
          return;
        } catch (error) {
          if (yielded || attempt >= attempts || !isTransient(error) || request.signal?.aborted) throw error;
          await sleep(baseDelayMs * 2 ** (attempt - 1));
        }
      }
    },
  };
}

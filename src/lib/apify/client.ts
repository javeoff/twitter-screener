const API = 'https://api.apify.com/v2';

export type ActorRunResult<T> = {
  runId: string;
  status: string;
  items: T[];
  costUsd: number;
};

export class ApifyError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ApifyError';
  }
}

function token(): string {
  const t = process.env.APIFY_TOKEN;
  if (!t) throw new ApifyError('APIFY_TOKEN не задан');
  return t;
}

async function apifyFetch(path: string, init?: RequestInit): Promise<any> {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${API}${path}${sep}token=${encodeURIComponent(token())}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) },
  });
  const body = await res.text();
  if (!res.ok) {
    throw new ApifyError(`Apify ${res.status} на ${path}: ${body.slice(0, 400)}`, res.status);
  }
  return body ? JSON.parse(body) : null;
}

const TERMINAL = new Set(['SUCCEEDED', 'FAILED', 'ABORTED', 'TIMED-OUT']);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Запускает актор, дожидается конца и возвращает элементы датасета вместе
 * с фактической стоимостью прогона. Стоимость нужна для учёта бюджета,
 * поэтому не используем run-sync-get-dataset-items — он её не отдаёт.
 */
export async function runActor<T = unknown>(
  actorId: string,
  input: unknown,
  opts: { timeoutSecs?: number; memoryMbytes?: number; maxItems?: number } = {},
): Promise<ActorRunResult<T>> {
  const timeoutSecs = opts.timeoutSecs ?? 180;
  const params = new URLSearchParams({ timeout: String(timeoutSecs), waitForFinish: '60' });
  if (opts.memoryMbytes) params.set('memory', String(opts.memoryMbytes));

  const actorPath = actorId.replace('/', '~');
  let run = (
    await apifyFetch(`/acts/${actorPath}/runs?${params.toString()}`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  ).data;

  const deadline = Date.now() + (timeoutSecs + 30) * 1000;
  while (!TERMINAL.has(run.status)) {
    if (Date.now() > deadline) {
      throw new ApifyError(`Прогон ${run.id} не завершился за ${timeoutSecs}s (статус ${run.status})`);
    }
    await sleep(3000);
    run = (await apifyFetch(`/actor-runs/${run.id}`)).data;
  }

  if (run.status !== 'SUCCEEDED') {
    // Датасет мог частично наполниться до падения — забираем что есть.
    const partial = await fetchItems<T>(run.defaultDatasetId, opts.maxItems);
    if (partial.length === 0) {
      throw new ApifyError(`Прогон ${run.id} завершился со статусом ${run.status}`);
    }
    return { runId: run.id, status: run.status, items: partial, costUsd: run.usageTotalUsd ?? 0 };
  }

  const items = await fetchItems<T>(run.defaultDatasetId, opts.maxItems);
  return { runId: run.id, status: run.status, items, costUsd: run.usageTotalUsd ?? 0 };
}

async function fetchItems<T>(datasetId: string, limit?: number): Promise<T[]> {
  const params = new URLSearchParams({ clean: 'true', format: 'json' });
  if (limit) params.set('limit', String(limit));
  const items = await apifyFetch(`/datasets/${datasetId}/items?${params.toString()}`);
  return Array.isArray(items) ? (items as T[]) : [];
}

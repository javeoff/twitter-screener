import { tick } from '../lib/scheduler';
import { sql } from '../lib/db/index';

/**
 * Долгоживущий воркер: раз в минуту проверяет, каким источникам подошёл срок.
 * Альтернатива — внешний cron, дёргающий POST /api/cron/tick.
 */
const INTERVAL_MS = 60_000;
let stopping = false;
let running = false;

async function once(): Promise<void> {
  if (running) return; // предыдущий тик ещё идёт — пропускаем
  running = true;
  try {
    const result = await tick();
    for (const r of result.ran) {
      const o = r.outcome;
      const status = o.error ? `ОШИБКА: ${o.error}` : `постов ${o.itemsFetched}, новых ${o.itemsNew}, сигналов ${o.signalsCreated}, $${o.costUsd.toFixed(4)}`;
      console.log(`[tick] ${r.name} — ${status}`);
    }
    if (result.alertsSent > 0) console.log(`[tick] отправлено сигналов в алерты: ${result.alertsSent}`);
    for (const e of result.alertErrors) console.error(`[alert] ${e}`);
  } catch (err) {
    console.error('[tick] упал:', err);
  } finally {
    running = false;
  }
}

async function main(): Promise<void> {
  console.log('worker запущен, интервал проверки 60s');
  await once();
  const timer = setInterval(() => {
    if (!stopping) void once();
  }, INTERVAL_MS);

  const shutdown = async () => {
    stopping = true;
    clearInterval(timer);
    await sql.end({ timeout: 5 });
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();

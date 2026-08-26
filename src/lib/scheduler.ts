import { and, eq, lte } from 'drizzle-orm';
import { db } from './db/index';
import { sources } from './db/schema';
import { runSource, type RunOutcome } from './pipeline';
import { dispatchAlerts } from './alerts/index';

export type TickResult = {
  ran: { sourceId: number; name: string; outcome: RunOutcome }[];
  alertsSent: number;
  alertErrors: string[];
};

/**
 * Один тик планировщика: прогнать все источники, у которых подошёл срок,
 * затем разослать алерты. Идемпотентен — безопасно дёргать хоть каждую минуту.
 */
export async function tick(): Promise<TickResult> {
  const due = await db
    .select()
    .from(sources)
    .where(and(eq(sources.enabled, true), lte(sources.nextRunAt, new Date())));

  const ran: TickResult['ran'] = [];
  // Последовательно: параллельные прогоны акторов легко упираются в лимиты Apify.
  for (const source of due) {
    const outcome = await runSource(source);
    ran.push({ sourceId: source.id, name: source.name, outcome });
  }

  const alerts = await dispatchAlerts();
  return { ran, alertsSent: alerts.sent, alertErrors: alerts.errors };
}

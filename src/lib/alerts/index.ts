import { and, desc, eq, gt, gte, inArray } from 'drizzle-orm';
import { db } from '../db/index';
import { accounts, alertChannels, alertRules, posts, signals, sources } from '../db/schema';
import type { AlertChannel } from '../db/schema';
import { sendDiscord } from './discord';
import { sendEmail } from './email';
import { sendWebhook } from './webhook';
import type { AlertItem, AlertPayload } from './types';

export type { AlertItem, AlertPayload } from './types';

const MAX_ITEMS = 25;
const MAX_WINDOW_MS = 7 * 24 * 3600_000;

const digestGapMinutes = { instant: 0, hourly: 60, daily: 1440 } as const;

export function appUrl(): string {
  return (process.env.APP_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

/**
 * Прогоняет все включённые правила. Каждое правило помнит собственный
 * lastFiredAt, поэтому одно и то же событие может уйти в несколько каналов,
 * и добавление правила задним числом не поднимает старые сигналы.
 */
export async function dispatchAlerts(): Promise<{ sent: number; errors: string[] }> {
  const rules = await db
    .select({ rule: alertRules, channel: alertChannels })
    .from(alertRules)
    .innerJoin(alertChannels, eq(alertRules.channelId, alertChannels.id))
    .where(and(eq(alertRules.enabled, true), eq(alertChannels.enabled, true)));

  let sent = 0;
  const errors: string[] = [];

  for (const { rule, channel } of rules) {
    const now = Date.now();
    const gap = Math.max(digestGapMinutes[rule.digest], rule.throttleMinutes);
    if (rule.lastFiredAt && now - rule.lastFiredAt.getTime() < gap * 60_000) continue;

    const since = new Date(
      Math.max(rule.lastFiredAt?.getTime() ?? rule.createdAt.getTime(), now - MAX_WINDOW_MS),
    );

    const items = await collectItems(rule.sourceId, rule.minScore, since);
    if (items.length === 0) continue;

    const payload: AlertPayload = { ruleName: rule.name, items, appUrl: appUrl() };
    try {
      await deliver(channel, payload);
      await db.update(alertRules).set({ lastFiredAt: new Date() }).where(eq(alertRules.id, rule.id));
      await db
        .update(signals)
        .set({ alerted: true })
        .where(inArray(signals.id, items.map((i) => i.signalId)));
      sent += items.length;
    } catch (err) {
      errors.push(`${rule.name} → ${channel.name}: ${err instanceof Error ? err.message : err}`);
    }
  }

  return { sent, errors };
}

async function collectItems(
  sourceId: number | null,
  minScore: number,
  since: Date,
): Promise<AlertItem[]> {
  const where = [gt(signals.createdAt, since), gte(signals.score, minScore)];
  if (sourceId !== null) where.push(eq(signals.sourceId, sourceId));

  const rows = await db
    .select({
      signalId: signals.id,
      score: signals.score,
      reason: signals.aiReason,
      sourceName: sources.name,
      handle: accounts.handle,
      followers: accounts.followers,
      postUrl: posts.url,
      text: posts.text,
      postedAt: posts.postedAt,
    })
    .from(signals)
    .innerJoin(sources, eq(signals.sourceId, sources.id))
    .innerJoin(posts, eq(signals.postId, posts.id))
    .innerJoin(accounts, eq(posts.authorId, accounts.id))
    .where(and(...where))
    .orderBy(desc(signals.score), desc(signals.createdAt))
    .limit(MAX_ITEMS);

  return rows;
}

export async function deliver(channel: AlertChannel, payload: AlertPayload): Promise<void> {
  switch (channel.type) {
    case 'discord': {
      if (!channel.config.webhookUrl) throw new Error('у канала не задан webhookUrl');
      return sendDiscord(channel.config.webhookUrl, payload);
    }
    case 'email': {
      if (!channel.config.to) throw new Error('у канала не задан адрес получателя');
      return sendEmail(channel.config.to, payload);
    }
    case 'webhook': {
      if (!channel.config.url) throw new Error('у канала не задан url');
      return sendWebhook(channel.config.url, channel.config.secret, payload);
    }
  }
}

/** Тестовая отправка из админки — проверить, что канал вообще работает. */
export async function sendTest(channel: AlertChannel): Promise<void> {
  await deliver(channel, {
    ruleName: 'Тестовый алерт',
    appUrl: appUrl(),
    items: [
      {
        signalId: 0,
        sourceName: 'проверка канала',
        score: 0.87,
        handle: 'example',
        followers: 4200,
        postUrl: 'https://x.com/example/status/1',
        text: 'Если вы это видите — канал настроен правильно.',
        reason: 'Тестовое сообщение из twitter-screener.',
        postedAt: new Date(),
      },
    ],
  });
}

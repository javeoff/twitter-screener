'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { alertChannels, alertRules, signals, sources, watchedAccounts } from '@/lib/db/schema';
import { defaultConfig, type ChannelConfig, type SourceConfig } from '@/lib/types';
import { runSource } from '@/lib/pipeline';
import { dispatchAlerts, sendTest } from '@/lib/alerts';

const str = (fd: FormData, key: string): string => String(fd.get(key) ?? '').trim();
const int = (fd: FormData, key: string, fallback: number): number => {
  const n = Number(str(fd, key));
  return Number.isFinite(n) ? n : fallback;
};
const bool = (fd: FormData, key: string): boolean => fd.get(key) === 'on' || fd.get(key) === 'true';
/** Списки в формах вводятся построчно или через запятую. */
const list = (fd: FormData, key: string): string[] =>
  str(fd, key)
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);

export async function createSource(fd: FormData): Promise<void> {
  const kind = str(fd, 'kind') === 'search' ? 'search' : 'accounts';
  const name = str(fd, 'name') || (kind === 'accounts' ? 'Новый список аккаунтов' : 'Новый поиск');
  const [row] = await db
    .insert(sources)
    .values({
      name,
      kind,
      intervalMinutes: Math.max(1, int(fd, 'intervalMinutes', 10)),
      config: defaultConfig(kind),
      nextRunAt: new Date(),
    })
    .returning();
  redirect(`/sources/${row.id}`);
}

export async function updateSource(fd: FormData): Promise<void> {
  const id = int(fd, 'id', 0);
  const [existing] = await db.select().from(sources).where(eq(sources.id, id));
  if (!existing) return;

  const config: SourceConfig = {
    ...existing.config,
    filters: {
      anyTerms: list(fd, 'anyTerms'),
      allTerms: list(fd, 'allTerms'),
      excludeTerms: list(fd, 'excludeTerms'),
      minLikes: Math.max(0, int(fd, 'minLikes', 0)),
      minAuthorFollowers: Math.max(0, int(fd, 'minAuthorFollowers', 0)),
      maxAuthorFollowers: str(fd, 'maxAuthorFollowers') ? int(fd, 'maxAuthorFollowers', 0) : null,
      includeReplies: bool(fd, 'includeReplies'),
      includeRetweets: bool(fd, 'includeRetweets'),
      languages: list(fd, 'languages').map((l) => l.toLowerCase()),
    },
    ai: {
      enabled: bool(fd, 'aiEnabled'),
      brief: str(fd, 'aiBrief'),
      minScore: Math.min(1, Math.max(0, Number(str(fd, 'aiMinScore')) || 0.5)),
    },
  };

  if (existing.kind === 'accounts') {
    config.accounts = {
      maxItemsPerRun: Math.max(10, int(fd, 'maxItemsPerRun', 200)),
      lookbackHours: Math.max(1, int(fd, 'lookbackHours', 24)),
    };
  } else {
    config.search = {
      queries: str(fd, 'queries').split('\n').map((q) => q.trim()).filter(Boolean),
      maxItemsPerRun: Math.max(10, int(fd, 'maxItemsPerRun', 100)),
      lookbackHours: Math.max(1, int(fd, 'lookbackHours', 12)),
    };
  }

  await db
    .update(sources)
    .set({
      name: str(fd, 'name') || existing.name,
      intervalMinutes: Math.max(1, int(fd, 'intervalMinutes', existing.intervalMinutes)),
      enabled: bool(fd, 'enabled'),
      config,
    })
    .where(eq(sources.id, id));

  revalidatePath(`/sources/${id}`);
  revalidatePath('/sources');
}

export async function deleteSource(fd: FormData): Promise<void> {
  await db.delete(sources).where(eq(sources.id, int(fd, 'id', 0)));
  redirect('/sources');
}

export async function runSourceNow(fd: FormData): Promise<void> {
  const id = int(fd, 'id', 0);
  const [row] = await db.select().from(sources).where(eq(sources.id, id));
  if (!row) return;
  await runSource(row);
  await dispatchAlerts();
  revalidatePath(`/sources/${id}`);
  revalidatePath('/');
}

export async function addAccounts(fd: FormData): Promise<void> {
  const sourceId = int(fd, 'sourceId', 0);
  const handles = list(fd, 'handles')
    .map((h) => h.replace(/^@/, '').replace(/^https?:\/\/(x|twitter)\.com\//i, '').split(/[/?]/)[0])
    .map((h) => h.toLowerCase())
    .filter((h) => /^[a-z0-9_]{1,15}$/.test(h));

  if (handles.length > 0) {
    await db
      .insert(watchedAccounts)
      .values(handles.map((handle) => ({ sourceId, handle })))
      .onConflictDoNothing({ target: [watchedAccounts.sourceId, watchedAccounts.handle] });
  }
  revalidatePath(`/sources/${sourceId}`);
}

export async function removeAccount(fd: FormData): Promise<void> {
  const id = int(fd, 'id', 0);
  const sourceId = int(fd, 'sourceId', 0);
  await db.delete(watchedAccounts).where(eq(watchedAccounts.id, id));
  revalidatePath(`/sources/${sourceId}`);
}

export async function setSignalStatus(fd: FormData): Promise<void> {
  const status = str(fd, 'status');
  if (status !== 'new' && status !== 'saved' && status !== 'dismissed') return;
  await db.update(signals).set({ status }).where(eq(signals.id, int(fd, 'id', 0)));
  revalidatePath('/');
}

export async function createChannel(fd: FormData): Promise<void> {
  const type = str(fd, 'type');
  if (type !== 'discord' && type !== 'email' && type !== 'webhook') return;
  const config: ChannelConfig =
    type === 'discord'
      ? { webhookUrl: str(fd, 'webhookUrl') }
      : type === 'email'
        ? { to: str(fd, 'to') }
        : { url: str(fd, 'url'), secret: str(fd, 'secret') || undefined };

  await db.insert(alertChannels).values({ name: str(fd, 'name') || type, type, config });
  revalidatePath('/alerts');
}

export async function deleteChannel(fd: FormData): Promise<void> {
  await db.delete(alertChannels).where(eq(alertChannels.id, int(fd, 'id', 0)));
  revalidatePath('/alerts');
}

export async function testChannel(fd: FormData): Promise<void> {
  const [channel] = await db
    .select()
    .from(alertChannels)
    .where(eq(alertChannels.id, int(fd, 'id', 0)));
  if (channel) await sendTest(channel);
  revalidatePath('/alerts');
}

export async function createRule(fd: FormData): Promise<void> {
  const digest = str(fd, 'digest');
  const sourceId = str(fd, 'sourceId');
  await db.insert(alertRules).values({
    name: str(fd, 'name') || 'Правило',
    sourceId: sourceId ? Number(sourceId) : null,
    channelId: int(fd, 'channelId', 0),
    minScore: Math.min(1, Math.max(0, Number(str(fd, 'minScore')) || 0)),
    digest: digest === 'hourly' || digest === 'daily' ? digest : 'instant',
    throttleMinutes: Math.max(0, int(fd, 'throttleMinutes', 0)),
  });
  revalidatePath('/alerts');
}

export async function deleteRule(fd: FormData): Promise<void> {
  await db.delete(alertRules).where(eq(alertRules.id, int(fd, 'id', 0)));
  revalidatePath('/alerts');
}

export async function toggleRule(fd: FormData): Promise<void> {
  const id = int(fd, 'id', 0);
  await db
    .update(alertRules)
    .set({ enabled: !bool(fd, 'current') })
    .where(eq(alertRules.id, id));
  revalidatePath('/alerts');
}

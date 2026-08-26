import { and, asc, desc, eq, gte, ilike, or, sql } from 'drizzle-orm';
import { db } from './db/index';
import {
  accounts,
  alertChannels,
  alertRules,
  posts,
  runs,
  signals,
  sources,
  watchedAccounts,
} from './db/schema';

export type FeedFilters = {
  sourceId?: number;
  status?: 'new' | 'saved' | 'dismissed';
  minScore?: number;
  q?: string;
  limit?: number;
};

export async function listFeed(f: FeedFilters = {}) {
  const where = [];
  if (f.sourceId) where.push(eq(signals.sourceId, f.sourceId));
  if (f.status) where.push(eq(signals.status, f.status));
  if (f.minScore) where.push(gte(signals.score, f.minScore));
  if (f.q) {
    const like = `%${f.q}%`;
    where.push(or(ilike(posts.text, like), ilike(accounts.handle, like)));
  }

  return db
    .select({
      id: signals.id,
      score: signals.score,
      breakdown: signals.breakdown,
      aiReason: signals.aiReason,
      status: signals.status,
      createdAt: signals.createdAt,
      sourceId: sources.id,
      sourceName: sources.name,
      postId: posts.id,
      postUrl: posts.url,
      text: posts.text,
      lang: posts.lang,
      postedAt: posts.postedAt,
      likeCount: posts.likeCount,
      replyCount: posts.replyCount,
      retweetCount: posts.retweetCount,
      handle: accounts.handle,
      authorName: accounts.name,
      bio: accounts.bio,
      followers: accounts.followers,
      avatar: accounts.profilePicture,
      website: accounts.website,
    })
    .from(signals)
    .innerJoin(sources, eq(signals.sourceId, sources.id))
    .innerJoin(posts, eq(signals.postId, posts.id))
    .innerJoin(accounts, eq(posts.authorId, accounts.id))
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(signals.score), desc(signals.createdAt))
    .limit(f.limit ?? 100);
}

export type FeedRow = Awaited<ReturnType<typeof listFeed>>[number];

export async function listSources() {
  // Считаем отдельными группировками, а не коррелированными подзапросами:
  // drizzle рендерит колонки внутри raw-подзапроса без префикса таблицы,
  // и `signals.source_id = sources.id` молча превращается в сравнение с signals.id.
  const [rows, signalCounts, accountCounts] = await Promise.all([
    db.select().from(sources).orderBy(asc(sources.id)),
    db
      .select({
        sourceId: signals.sourceId,
        total: sql<number>`count(*)::int`,
        fresh: sql<number>`count(*) filter (where ${signals.status} = 'new')::int`,
      })
      .from(signals)
      .groupBy(signals.sourceId),
    db
      .select({ sourceId: watchedAccounts.sourceId, total: sql<number>`count(*)::int` })
      .from(watchedAccounts)
      .groupBy(watchedAccounts.sourceId),
  ]);

  const bySource = new Map(signalCounts.map((c) => [c.sourceId, c]));
  const byAccounts = new Map(accountCounts.map((c) => [c.sourceId, c.total]));

  return rows.map((source) => ({
    source,
    accountCount: byAccounts.get(source.id) ?? 0,
    signalCount: bySource.get(source.id)?.total ?? 0,
    newCount: bySource.get(source.id)?.fresh ?? 0,
  }));
}

export async function getSource(id: number) {
  const [row] = await db.select().from(sources).where(eq(sources.id, id));
  return row ?? null;
}

export async function listWatched(sourceId: number) {
  return db
    .select()
    .from(watchedAccounts)
    .where(eq(watchedAccounts.sourceId, sourceId))
    .orderBy(asc(watchedAccounts.handle));
}

export async function listRuns(sourceId: number, limit = 15) {
  return db
    .select()
    .from(runs)
    .where(eq(runs.sourceId, sourceId))
    .orderBy(desc(runs.startedAt))
    .limit(limit);
}

export async function listChannels() {
  return db.select().from(alertChannels).orderBy(asc(alertChannels.id));
}

export async function listRules() {
  return db
    .select({ rule: alertRules, channel: alertChannels, source: sources })
    .from(alertRules)
    .innerJoin(alertChannels, eq(alertRules.channelId, alertChannels.id))
    .leftJoin(sources, eq(alertRules.sourceId, sources.id))
    .orderBy(asc(alertRules.id));
}

export async function stats() {
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      fresh: sql<number>`count(*) filter (where ${signals.status} = 'new')::int`,
      last24h: sql<number>`count(*) filter (where ${signals.createdAt} > now() - interval '24 hours')::int`,
    })
    .from(signals);
  const [cost] = await db
    .select({
      spent24h: sql<number>`coalesce(sum(${runs.costUsd}) filter (where ${runs.startedAt} > now() - interval '24 hours'), 0)::float`,
    })
    .from(runs);
  return { ...row, spent24h: cost?.spent24h ?? 0 };
}

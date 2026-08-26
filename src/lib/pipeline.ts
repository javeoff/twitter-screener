import { and, eq, inArray, sql as raw } from 'drizzle-orm';
import { db } from './db/index';
import { accounts, posts, runs, seenPosts, signals, sources, watchedAccounts } from './db/schema';
import type { Source } from './db/schema';
import { fetchAccountPosts, fetchSearchPosts, type FetchResult } from './apify/tweetScraper';
import { combine, match } from './matcher';
import { aiAvailable, scorePosts } from './ai';
import type { NormalizedPost } from './types';

export type RunOutcome = {
  runId: number;
  itemsFetched: number;
  itemsNew: number;
  signalsCreated: number;
  costUsd: number;
  error?: string;
};

/**
 * Один прогон источника: забрать посты → отсеять виденные → правила → AI → сигналы.
 * Всё чтение, никаких действий в X: система только отбирает посты.
 */
export async function runSource(source: Source): Promise<RunOutcome> {
  const [run] = await db.insert(runs).values({ sourceId: source.id }).returning();
  let fetched: FetchResult = { posts: [], runId: '', costUsd: 0 };

  try {
    fetched = await fetchForSource(source);
    const result = await ingest(source, fetched.posts);

    await db
      .update(runs)
      .set({
        status: 'ok',
        apifyRunId: fetched.runId || null,
        itemsFetched: fetched.posts.length,
        itemsNew: result.itemsNew,
        signalsCreated: result.created.length,
        rejected: result.rejected,
        costUsd: fetched.costUsd,
        finishedAt: new Date(),
      })
      .where(eq(runs.id, run.id));

    await scheduleNext(source, null);

    return {
      runId: run.id,
      itemsFetched: fetched.posts.length,
      itemsNew: result.itemsNew,
      signalsCreated: result.created.length,
      costUsd: fetched.costUsd,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db
      .update(runs)
      .set({ status: 'error', error: message, costUsd: fetched.costUsd, finishedAt: new Date() })
      .where(eq(runs.id, run.id));
    await scheduleNext(source, message);
    return {
      runId: run.id,
      itemsFetched: 0,
      itemsNew: 0,
      signalsCreated: 0,
      costUsd: fetched.costUsd,
      error: message,
    };
  }
}

async function scheduleNext(source: Source, error: string | null): Promise<void> {
  // Сломавшийся источник опрашиваем вчетверо реже, пока не починится.
  const minutes = error ? source.intervalMinutes * 4 : source.intervalMinutes;
  await db
    .update(sources)
    .set({
      lastRunAt: new Date(),
      nextRunAt: new Date(Date.now() + minutes * 60_000),
      lastError: error,
    })
    .where(eq(sources.id, source.id));
}

async function fetchForSource(source: Source): Promise<FetchResult> {
  const cfg = source.config;
  const f = cfg.filters;

  if (source.kind === 'accounts') {
    const watched = await db
      .select()
      .from(watchedAccounts)
      .where(and(eq(watchedAccounts.sourceId, source.id), eq(watchedAccounts.enabled, true)));
    const handles = watched.map((w) => w.handle);
    const a = cfg.accounts ?? { maxItemsPerRun: 200, lookbackHours: 24 };
    return fetchAccountPosts(handles, {
      maxItems: a.maxItemsPerRun,
      lookbackHours: a.lookbackHours,
      languages: f.languages,
      includeReplies: f.includeReplies,
      includeRetweets: f.includeRetweets,
    });
  }

  const s = cfg.search ?? { queries: [], maxItemsPerRun: 100, lookbackHours: 12 };
  return fetchSearchPosts(s.queries, {
    maxItems: s.maxItemsPerRun,
    lookbackHours: s.lookbackHours,
    languages: f.languages,
    includeReplies: f.includeReplies,
    includeRetweets: f.includeRetweets,
  });
}

/** Сколько постов отсеялось и по какой причине — иначе «постов 9, сигналов 0» ничего не объясняет. */
export type RejectionCounts = Record<string, number>;

export type IngestResult = { itemsNew: number; created: number[]; rejected: RejectionCounts };

/** Сохраняет посты и создаёт сигналы для тех, что прошли отбор. */
export async function ingest(source: Source, incoming: NormalizedPost[]): Promise<IngestResult> {
  const rejected: RejectionCounts = {};
  const reject = (reason: string) => {
    rejected[reason] = (rejected[reason] ?? 0) + 1;
  };

  if (incoming.length === 0) return { itemsNew: 0, created: [], rejected };

  // Один и тот же твит может прийти дважды в рамках одного прогона.
  const unique = [...new Map(incoming.map((p) => [p.id, p])).values()];

  // Дедуп по всем виденным постам, а не только по ставшим сигналами:
  // иначе отсеянные возвращались бы каждый прогон и снова шли в AI-оценку.
  const seen = await db
    .select({ postId: seenPosts.postId })
    .from(seenPosts)
    .where(and(eq(seenPosts.sourceId, source.id), inArray(seenPosts.postId, unique.map((p) => p.id))));
  const seenIds = new Set(seen.map((s) => s.postId));
  const fresh = unique.filter((p) => !seenIds.has(p.id));
  if (seenIds.size > 0) rejected['уже были'] = seenIds.size;
  if (fresh.length === 0) return { itemsNew: 0, created: [], rejected };

  await persist(fresh);
  await db
    .insert(seenPosts)
    .values(fresh.map((p) => ({ sourceId: source.id, postId: p.id })))
    .onConflictDoNothing();
  await touchWatched(source, fresh);

  const passed: { post: NormalizedPost; m: Extract<ReturnType<typeof match>, { passed: true }> }[] = [];
  for (const post of fresh) {
    const m = match(post, source.config.filters);
    if (m.passed) passed.push({ post, m });
    else reject(m.reason);
  }
  if (passed.length === 0) return { itemsNew: fresh.length, created: [], rejected };

  const ai = source.config.ai;
  const verdicts =
    ai.enabled && aiAvailable()
      ? await scorePosts(passed.map((p) => p.post), ai.brief)
      : passed.map(() => null);

  const rows = passed
    .map((p, i) => {
      const verdict = verdicts[i];
      if (ai.enabled && verdict && verdict.score < ai.minScore) {
        reject(`AI ниже порога ${ai.minScore}`);
        return null;
      }
      const aiScore = verdict?.score ?? null;
      return {
        sourceId: source.id,
        postId: p.post.id,
        score: combine(p.m.breakdown.rule, aiScore),
        breakdown: { ...p.m.breakdown, ai: aiScore },
        aiReason: verdict?.reason ?? null,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (rows.length === 0) return { itemsNew: fresh.length, created: [], rejected };

  const inserted = await db
    .insert(signals)
    .values(rows)
    .onConflictDoNothing({ target: [signals.sourceId, signals.postId] })
    .returning({ id: signals.id });

  return { itemsNew: fresh.length, created: inserted.map((r) => r.id), rejected };
}

async function persist(list: NormalizedPost[]): Promise<void> {
  const authors = [...new Map(list.map((p) => [p.author.id, p.author])).values()];
  await db
    .insert(accounts)
    .values(
      authors.map((a) => ({
        id: a.id,
        handle: a.handle,
        name: a.name,
        bio: a.bio,
        followers: a.followers,
        following: a.following,
        verified: a.verified,
        profilePicture: a.profilePicture,
        website: a.website,
        location: a.location,
        updatedAt: new Date(),
      })),
    )
    .onConflictDoUpdate({
      target: accounts.id,
      set: {
        handle: raw`excluded.handle`,
        name: raw`excluded.name`,
        bio: raw`excluded.bio`,
        followers: raw`excluded.followers`,
        following: raw`excluded.following`,
        verified: raw`excluded.verified`,
        profilePicture: raw`excluded.profile_picture`,
        website: raw`excluded.website`,
        location: raw`excluded.location`,
        updatedAt: new Date(),
      },
    });

  await db
    .insert(posts)
    .values(
      list.map((p) => ({
        id: p.id,
        url: p.url,
        text: p.text,
        lang: p.lang,
        authorId: p.author.id,
        conversationId: p.conversationId,
        isReply: p.isReply,
        isRetweet: p.isRetweet,
        isQuote: p.isQuote,
        likeCount: p.likeCount,
        retweetCount: p.retweetCount,
        replyCount: p.replyCount,
        quoteCount: p.quoteCount,
        viewCount: p.viewCount,
        postedAt: p.createdAt,
        raw: p.raw,
      })),
    )
    .onConflictDoUpdate({
      target: posts.id,
      set: {
        likeCount: raw`excluded.like_count`,
        retweetCount: raw`excluded.retweet_count`,
        replyCount: raw`excluded.reply_count`,
        quoteCount: raw`excluded.quote_count`,
        viewCount: raw`excluded.view_count`,
      },
    });
}

/** Отмечает, когда отслеживаемый аккаунт последний раз что-то публиковал. */
async function touchWatched(source: Source, list: NormalizedPost[]): Promise<void> {
  if (source.kind !== 'accounts') return;
  const latest = new Map<string, Date>();
  for (const p of list) {
    const key = p.author.handle.toLowerCase();
    const known = latest.get(key);
    if (!known || p.createdAt > known) latest.set(key, p.createdAt);
  }
  for (const [handle, at] of latest) {
    await db
      .update(watchedAccounts)
      .set({ lastPostAt: at })
      .where(and(eq(watchedAccounts.sourceId, source.id), eq(watchedAccounts.handle, handle)));
  }
}

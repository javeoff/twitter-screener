import { runActor } from './client';
import type { NormalizedAccount, NormalizedPost } from '../types';

/**
 * Адаптер над актором чтения твитов. Всё, что выше этого модуля, не знает,
 * какой именно актор используется — поменять поставщика можно через
 * APIFY_TWEET_ACTOR или добавив второй адаптер с тем же интерфейсом.
 *
 * По умолчанию: apidojo/tweet-scraper (поиск, посты профилей, 40+ фильтров).
 */
function actorId(): string {
  return process.env.APIFY_TWEET_ACTOR ?? 'apidojo~tweet-scraper';
}

export type FetchResult = { posts: NormalizedPost[]; runId: string; costUsd: number };

type Params = {
  maxItems: number;
  lookbackHours: number;
  languages: string[];
  includeReplies: boolean;
  includeRetweets: boolean;
};

/** Дата в формате, который понимает advanced search актора (YYYY-MM-DD). */
function sinceDate(lookbackHours: number): string {
  const d = new Date(Date.now() - lookbackHours * 3600_000);
  return d.toISOString().slice(0, 10);
}

function baseInput(p: Params) {
  return {
    maxItems: p.maxItems,
    sort: 'Latest',
    start: sinceDate(p.lookbackHours),
    // Актор принимает один код языка; при нескольких фильтруем уже у себя.
    ...(p.languages.length === 1 ? { tweetLanguage: p.languages[0] } : {}),
  };
}

/** Свежие посты перечисленных аккаунтов. Один прогон на весь список — так дешевле. */
export async function fetchAccountPosts(handles: string[], p: Params): Promise<FetchResult> {
  if (handles.length === 0) return { posts: [], runId: '', costUsd: 0 };
  const res = await runActor<RawTweet>(
    actorId(),
    { ...baseInput(p), twitterHandles: handles.map((h) => h.replace(/^@/, '')) },
    { maxItems: p.maxItems },
  );
  return { posts: res.items.map(normalize).filter(isPost), runId: res.runId, costUsd: res.costUsd };
}

/** Посты по поисковым запросам. Поддерживается синтаксис advanced search X. */
export async function fetchSearchPosts(queries: string[], p: Params): Promise<FetchResult> {
  if (queries.length === 0) return { posts: [], runId: '', costUsd: 0 };
  const terms = queries.map((q) => {
    const parts = [q];
    if (!p.includeRetweets && !/-filter:retweets/.test(q)) parts.push('-filter:retweets');
    if (!p.includeReplies && !/-filter:replies/.test(q)) parts.push('-filter:replies');
    return parts.join(' ');
  });
  const res = await runActor<RawTweet>(
    actorId(),
    { ...baseInput(p), searchTerms: terms },
    { maxItems: p.maxItems },
  );
  return { posts: res.items.map(normalize).filter(isPost), runId: res.runId, costUsd: res.costUsd };
}

function isPost(p: NormalizedPost | null): p is NormalizedPost {
  return p !== null;
}

type RawTweet = Record<string, any>;

function num(...vals: unknown[]): number {
  for (const v of vals) if (typeof v === 'number' && Number.isFinite(v)) return v;
  return 0;
}

function str(...vals: unknown[]): string | null {
  for (const v of vals) if (typeof v === 'string' && v.trim() !== '') return v;
  return null;
}

/** Приводит сырой элемент датасета к единому формату. Поля у акторов различаются. */
export function normalize(raw: RawTweet): NormalizedPost | null {
  const id = str(raw.id, raw.id_str, raw.tweetId, raw.rest_id);
  const author = raw.author ?? raw.user ?? {};
  const authorId = str(author.id, author.id_str, author.rest_id, author.userName);
  const text = str(raw.text, raw.full_text, raw.fullText);
  if (!id || !authorId || text === null) return null;

  const created = raw.createdAt ?? raw.created_at ?? raw.date;
  const postedAt = created ? new Date(created) : new Date();
  if (Number.isNaN(postedAt.getTime())) return null;

  const handle = (str(author.userName, author.screen_name, author.username) ?? authorId).replace(/^@/, '');

  const account: NormalizedAccount = {
    id: authorId,
    handle,
    name: str(author.name),
    bio: str(author.description, author.bio, author.rawDescription),
    followers: num(author.followers, author.followersCount, author.followers_count),
    following: num(author.following, author.followingCount, author.friends_count),
    verified: Boolean(author.isVerified || author.isBlueVerified || author.verified),
    profilePicture: str(author.profilePicture, author.profile_image_url_https),
    website: str(author.url, author.website, author.expandedUrl),
    location: str(author.location),
  };

  return {
    id,
    url: str(raw.url, raw.twitterUrl) ?? `https://x.com/${handle}/status/${id}`,
    text,
    lang: str(raw.lang, raw.language),
    createdAt: postedAt,
    conversationId: str(raw.conversationId, raw.conversation_id_str),
    isReply: Boolean(raw.isReply ?? raw.is_reply ?? raw.inReplyToId),
    isRetweet: Boolean(raw.isRetweet ?? raw.is_retweet ?? raw.retweeted_status),
    isQuote: Boolean(raw.isQuote ?? raw.is_quote),
    likeCount: num(raw.likeCount, raw.favorite_count, raw.favoriteCount),
    retweetCount: num(raw.retweetCount, raw.retweet_count),
    replyCount: num(raw.replyCount, raw.reply_count),
    quoteCount: num(raw.quoteCount, raw.quote_count),
    viewCount: num(raw.viewCount, raw.views, raw.view_count),
    author: account,
    raw,
  };
}

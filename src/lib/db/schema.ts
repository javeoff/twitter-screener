import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { ChannelConfig, ScoreBreakdown, SourceConfig } from '../types';

export const sourceKindEnum = pgEnum('source_kind', ['accounts', 'search']);
export const signalStatusEnum = pgEnum('signal_status', ['new', 'saved', 'dismissed']);
export const channelTypeEnum = pgEnum('channel_type', ['discord', 'email', 'webhook']);
export const digestEnum = pgEnum('digest_mode', ['instant', 'hourly', 'daily']);
export const runStatusEnum = pgEnum('run_status', ['running', 'ok', 'error']);

/**
 * Источник = один настроенный список: либо список отслеживаемых аккаунтов,
 * либо список поисковых запросов. Алерты вешаются на источник.
 */
export const sources = pgTable('sources', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  kind: sourceKindEnum('kind').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  intervalMinutes: integer('interval_minutes').notNull().default(10),
  config: jsonb('config').$type<SourceConfig>().notNull(),
  lastRunAt: timestamp('last_run_at', { withTimezone: true }),
  nextRunAt: timestamp('next_run_at', { withTimezone: true }).notNull().defaultNow(),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Аккаунты, добавленные админом в источник типа accounts. */
export const watchedAccounts = pgTable(
  'watched_accounts',
  {
    id: serial('id').primaryKey(),
    sourceId: integer('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    handle: text('handle').notNull(),
    note: text('note'),
    enabled: boolean('enabled').notNull().default(true),
    lastPostAt: timestamp('last_post_at', { withTimezone: true }),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('watched_accounts_source_handle_idx').on(t.sourceId, t.handle)],
);

/** Профили авторов. Общие на весь инстанс — за один профиль платим один раз. */
export const accounts = pgTable('accounts', {
  id: text('id').primaryKey(),
  handle: text('handle').notNull(),
  name: text('name'),
  bio: text('bio'),
  followers: integer('followers').notNull().default(0),
  following: integer('following').notNull().default(0),
  verified: boolean('verified').notNull().default(false),
  profilePicture: text('profile_picture'),
  website: text('website'),
  location: text('location'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Посты. Общие на инстанс, дедуп по id твита. */
export const posts = pgTable(
  'posts',
  {
    id: text('id').primaryKey(),
    url: text('url').notNull(),
    text: text('text').notNull(),
    lang: text('lang'),
    authorId: text('author_id')
      .notNull()
      .references(() => accounts.id),
    conversationId: text('conversation_id'),
    isReply: boolean('is_reply').notNull().default(false),
    isRetweet: boolean('is_retweet').notNull().default(false),
    isQuote: boolean('is_quote').notNull().default(false),
    likeCount: integer('like_count').notNull().default(0),
    retweetCount: integer('retweet_count').notNull().default(0),
    replyCount: integer('reply_count').notNull().default(0),
    quoteCount: integer('quote_count').notNull().default(0),
    viewCount: integer('view_count').notNull().default(0),
    postedAt: timestamp('posted_at', { withTimezone: true }).notNull(),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    raw: jsonb('raw'),
  },
  (t) => [index('posts_posted_at_idx').on(t.postedAt)],
);

/** Сигнал = пост, отобранный конкретным источником, с баллом и разбором. */
export const signals = pgTable(
  'signals',
  {
    id: serial('id').primaryKey(),
    sourceId: integer('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    score: doublePrecision('score').notNull(),
    breakdown: jsonb('breakdown').$type<ScoreBreakdown>().notNull(),
    aiReason: text('ai_reason'),
    status: signalStatusEnum('status').notNull().default('new'),
    alerted: boolean('alerted').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('signals_source_post_idx').on(t.sourceId, t.postId),
    index('signals_created_at_idx').on(t.createdAt),
    index('signals_status_idx').on(t.status),
  ],
);

/**
 * Что источник уже видел — независимо от того, стал ли пост сигналом.
 * Без этого отсеянные посты приходили бы заново каждый прогон и каждый раз
 * заново уходили в AI-оценку, то есть в деньги.
 */
export const seenPosts = pgTable(
  'seen_posts',
  {
    sourceId: integer('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    postId: text('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sourceId, t.postId] })],
);

export const alertChannels = pgTable('alert_channels', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  type: channelTypeEnum('type').notNull(),
  config: jsonb('config').$type<ChannelConfig>().notNull(),
  enabled: boolean('enabled').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Правило: какие сигналы какого источника и куда отправлять. */
export const alertRules = pgTable('alert_rules', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  /** null = правило действует на все источники. */
  sourceId: integer('source_id').references(() => sources.id, { onDelete: 'cascade' }),
  channelId: integer('channel_id')
    .notNull()
    .references(() => alertChannels.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
  minScore: doublePrecision('min_score').notNull().default(0),
  digest: digestEnum('digest').notNull().default('instant'),
  /** Не чаще одного раза в N минут (для instant). */
  throttleMinutes: integer('throttle_minutes').notNull().default(0),
  lastFiredAt: timestamp('last_fired_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** История прогонов: аудит, стоимость и диагностика сломавшихся источников. */
export const runs = pgTable(
  'runs',
  {
    id: serial('id').primaryKey(),
    sourceId: integer('source_id')
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' }),
    status: runStatusEnum('status').notNull().default('running'),
    apifyRunId: text('apify_run_id'),
    itemsFetched: integer('items_fetched').notNull().default(0),
    itemsNew: integer('items_new').notNull().default(0),
    signalsCreated: integer('signals_created').notNull().default(0),
    /** Причина отсева → сколько постов: показывается в истории прогонов. */
    rejected: jsonb('rejected').$type<Record<string, number>>(),
    costUsd: doublePrecision('cost_usd').notNull().default(0),
    error: text('error'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [index('runs_source_started_idx').on(t.sourceId, t.startedAt)],
);

export type Source = typeof sources.$inferSelect;
export type WatchedAccount = typeof watchedAccounts.$inferSelect;
export type Signal = typeof signals.$inferSelect;
export type Post = typeof posts.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type AlertChannel = typeof alertChannels.$inferSelect;
export type AlertRule = typeof alertRules.$inferSelect;
export type Run = typeof runs.$inferSelect;

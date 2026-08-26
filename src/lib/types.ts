/** Конфигурация одного источника. Хранится в sources.config (jsonb). */

/** Фильтры применяются к уже скачанным постам, до скоринга. */
export type SourceFilters = {
  /** Пост проходит, если содержит хотя бы один из терминов. Пусто = не проверяем. */
  anyTerms: string[];
  /** Пост проходит, только если содержит все термины. */
  allTerms: string[];
  /** Пост отбрасывается, если содержит любой из терминов. */
  excludeTerms: string[];
  minLikes: number;
  minAuthorFollowers: number;
  /** Отсечь слишком крупные аккаунты — они редко отвечают. null = без ограничения. */
  maxAuthorFollowers: number | null;
  includeReplies: boolean;
  includeRetweets: boolean;
  /** Коды языков, например ['en','ru']. Пусто = любой. */
  languages: string[];
};

export type SourceAi = {
  enabled: boolean;
  /** Бриф продукта: под него модель оценивает релевантность поста. */
  brief: string;
  /** Посты с AI-оценкой ниже порога отбрасываются. */
  minScore: number;
};

export type AccountsSourceConfig = {
  /** Дескать «сколько твитов забрать за прогон» — общий бюджет на весь список. */
  maxItemsPerRun: number;
  /** За какой период назад просить посты при первом прогоне. */
  lookbackHours: number;
};

export type SearchSourceConfig = {
  /** Поисковые запросы X. Поддерживается синтаксис advanced search. */
  queries: string[];
  maxItemsPerRun: number;
  lookbackHours: number;
};

export type SourceConfig = {
  accounts?: AccountsSourceConfig;
  search?: SearchSourceConfig;
  filters: SourceFilters;
  ai: SourceAi;
};

export const defaultFilters = (): SourceFilters => ({
  anyTerms: [],
  allTerms: [],
  excludeTerms: [],
  minLikes: 0,
  minAuthorFollowers: 0,
  maxAuthorFollowers: null,
  includeReplies: false,
  includeRetweets: false,
  languages: [],
});

export const defaultAi = (): SourceAi => ({ enabled: false, brief: '', minScore: 0.5 });

export const defaultConfig = (kind: 'accounts' | 'search'): SourceConfig => ({
  ...(kind === 'accounts'
    ? { accounts: { maxItemsPerRun: 200, lookbackHours: 24 } }
    : { search: { queries: [], maxItemsPerRun: 100, lookbackHours: 12 } }),
  filters: defaultFilters(),
  ai: defaultAi(),
});

/** Из чего сложился балл сигнала — показывается в карточке ленты. */
export type ScoreBreakdown = {
  rule: number;
  terms: string[];
  freshness: number;
  reach: number;
  engagement: number;
  ai: number | null;
};

export type ChannelConfig = {
  /** discord */
  webhookUrl?: string;
  /** email */
  to?: string;
  /** webhook */
  url?: string;
  secret?: string;
};

/** Нормализованный пост — единый формат независимо от того, какой актор его принёс. */
export type NormalizedPost = {
  id: string;
  url: string;
  text: string;
  lang: string | null;
  createdAt: Date;
  conversationId: string | null;
  isReply: boolean;
  isRetweet: boolean;
  isQuote: boolean;
  likeCount: number;
  retweetCount: number;
  replyCount: number;
  quoteCount: number;
  viewCount: number;
  author: NormalizedAccount;
  raw: unknown;
};

export type NormalizedAccount = {
  id: string;
  handle: string;
  name: string | null;
  bio: string | null;
  followers: number;
  following: number;
  verified: boolean;
  profilePicture: string | null;
  website: string | null;
  location: string | null;
};

import { db } from './index';
import { sources, watchedAccounts } from './schema';
import { defaultConfig } from '../types';

/**
 * Демонстрационный конфиг на примере docsbook.io. Показывает обе фичи:
 * список отслеживаемых аккаунтов и список поисковых запросов.
 * Под другой продукт меняются только тексты — код не трогается.
 */
const BRIEF = `Docsbook превращает GitHub-репозиторий в документационный сайт: markdown из репо →
задеплоенные доки с поиском, AI-чатом по документации, аналитикой читателей и авто-переводами.
Клиенты: основатели и разработчики dev-tools, API, SDK, open-source библиотек; DevRel и
technical writers в командах 2-50 человек с публичным GitHub и слабой документацией.
Не клиенты: крупные корпорации с готовым docs-стеком, нетехнические продукты.`;

export type SeedResult = { created: string[]; skipped: boolean };

/** Идемпотентно: если источники уже есть, ничего не делает. */
export async function seed(): Promise<SeedResult> {
  const existing = await db.select({ id: sources.id }).from(sources).limit(1);
  if (existing.length > 0) return { created: [], skipped: true };

  const accountsConfig = defaultConfig('accounts');
  accountsConfig.filters.languages = ['en'];
  accountsConfig.filters.minAuthorFollowers = 100;
  accountsConfig.ai = { enabled: false, brief: BRIEF, minScore: 0.5 };

  const [watchSource] = await db
    .insert(sources)
    .values({
      name: 'Конкуренты и ниша — новые посты',
      kind: 'accounts',
      intervalMinutes: 10,
      config: accountsConfig,
      nextRunAt: new Date(),
    })
    .returning();

  await db
    .insert(watchedAccounts)
    .values(
      ['mintlify', 'gitbookio', 'readmeio', 'docusaurus'].map((handle) => ({
        sourceId: watchSource.id,
        handle,
      })),
    )
    .onConflictDoNothing();

  const searchConfig = defaultConfig('search');
  searchConfig.search = {
    queries: [
      '("what do you use for docs" OR "documentation tool" OR "docs platform" OR "how do you host docs") lang:en',
      '(mintlify OR gitbook OR readme.io OR docusaurus) (expensive OR slow OR alternative OR "switching from") lang:en',
      '("migrating from" OR "moving off" OR replacing) (mintlify OR gitbook OR readme.io) lang:en',
      '("we\'re hiring" OR "hiring a") ("technical writer" OR devrel OR "developer experience") lang:en',
    ],
    maxItemsPerRun: 100,
    lookbackHours: 12,
  };
  searchConfig.filters.languages = ['en'];
  searchConfig.filters.minAuthorFollowers = 100;
  searchConfig.filters.excludeTerms = ['giveaway', 'airdrop', 'promo code'];
  searchConfig.ai = { enabled: false, brief: BRIEF, minScore: 0.55 };

  const [searchSource] = await db
    .insert(sources)
    .values({
      name: 'Поиск: намерение сменить доки',
      kind: 'search',
      intervalMinutes: 20,
      config: searchConfig,
      nextRunAt: new Date(),
    })
    .returning();

  return { created: [watchSource.name, searchSource.name], skipped: false };
}

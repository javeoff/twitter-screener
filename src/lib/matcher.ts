import type { NormalizedPost, ScoreBreakdown, SourceFilters } from './types';

export type MatchResult =
  | { passed: false; reason: string }
  | { passed: true; terms: string[]; breakdown: ScoreBreakdown; score: number };

/** Регистронезависимый поиск термина. Термин из одного слова ищется по границам слова. */
function contains(haystack: string, term: string): boolean {
  const t = term.trim().toLowerCase();
  if (!t) return false;
  if (/^[a-z0-9_#@]+$/i.test(t)) {
    const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9_])${escaped}([^a-z0-9_]|$)`, 'i').test(haystack);
  }
  return haystack.includes(t);
}

/**
 * Дешёвый детерминированный отбор: сначала правила, и только выжившие посты
 * имеет смысл отдавать в LLM. Экономит основную часть расходов на скоринге.
 */
export function match(post: NormalizedPost, f: SourceFilters): MatchResult {
  const hay = post.text.toLowerCase();

  if (!f.includeReplies && post.isReply) return { passed: false, reason: 'реплай' };
  if (!f.includeRetweets && post.isRetweet) return { passed: false, reason: 'ретвит' };
  if (f.languages.length > 0 && (!post.lang || !f.languages.includes(post.lang))) {
    return { passed: false, reason: `язык ${post.lang ?? '?'}` };
  }
  if (post.likeCount < f.minLikes) return { passed: false, reason: 'мало лайков' };
  if (post.author.followers < f.minAuthorFollowers) {
    return { passed: false, reason: 'мало подписчиков у автора' };
  }
  if (f.maxAuthorFollowers !== null && post.author.followers > f.maxAuthorFollowers) {
    return { passed: false, reason: 'слишком крупный аккаунт' };
  }
  const excluded = f.excludeTerms.find((t) => contains(hay, t));
  if (excluded) return { passed: false, reason: `стоп-слово «${excluded}»` };

  const missing = f.allTerms.find((t) => !contains(hay, t));
  if (missing) return { passed: false, reason: `нет обязательного «${missing}»` };

  const hits = f.anyTerms.filter((t) => contains(hay, t));
  if (f.anyTerms.length > 0 && hits.length === 0) {
    return { passed: false, reason: 'нет ни одного ключевого слова' };
  }
  const terms = [...new Set([...hits, ...f.allTerms.filter((t) => contains(hay, t))])];

  const ageHours = (Date.now() - post.createdAt.getTime()) / 3600_000;
  // Окно ответа: чем свежее пост, тем выше шанс, что ответ вообще увидят.
  const freshness = ageHours < 1 ? 0.2 : ageHours < 3 ? 0.15 : ageHours < 12 ? 0.1 : ageHours < 24 ? 0.05 : 0;
  const reach = Math.min(0.15, Math.log10(Math.max(post.author.followers, 1)) / 40);
  const engagement = Math.min(
    0.1,
    Math.log10(1 + post.likeCount + post.retweetCount * 2 + post.replyCount) / 30,
  );
  const termScore = f.anyTerms.length === 0 && f.allTerms.length === 0 ? 0.15 : Math.min(0.25, 0.09 * terms.length);

  const rule = Math.min(1, 0.3 + termScore + freshness + reach + engagement);
  const breakdown: ScoreBreakdown = { rule, terms, freshness, reach, engagement, ai: null };
  return { passed: true, terms, breakdown, score: rule };
}

/** Итоговый балл: без AI это правило, с AI — взвешенная смесь. */
export function combine(rule: number, ai: number | null): number {
  if (ai === null) return rule;
  return Math.round((0.35 * rule + 0.65 * ai) * 1000) / 1000;
}

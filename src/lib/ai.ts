import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { NormalizedPost } from './types';

const Verdict = z.object({
  index: z.number().int(),
  score: z.number().min(0).max(1),
  reason: z.string(),
});
const Verdicts = z.object({ verdicts: z.array(Verdict) });

export type AiVerdict = { score: number; reason: string };

const SYSTEM = `Ты — фильтр релевантности для аутрич-CRM в X (Twitter).
Тебе дают бриф продукта и пачку постов. Для каждого поста оцени, насколько он является
хорошим поводом ответить автору от лица этого продукта.

Шкала score:
1.0  автор прямо ищет решение, которое даёт продукт, либо жалуется на проблему, которую продукт закрывает
0.7  автор в целевой аудитории и тема смежная — ответ будет уместен
0.4  тема совпадает, но повода написать нет
0.1  не по теме, реклама, новость без автора-человека, тред-ботовский контент
0.0  мусор

reason — одно предложение по-русски: почему такая оценка и за что зацепиться в ответе.
Отвечай ровно одним объектом на каждый пост, поле index обязано совпадать с номером поста.`;

let cached: Anthropic | null = null;
function client(): Anthropic {
  if (!cached) cached = new Anthropic();
  return cached;
}

export function aiAvailable(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

/**
 * Оценивает пачку постов одним запросом. Возвращает массив той же длины,
 * что и вход; на неудачу — null на позиции, чтобы вызывающий откатился к правилам.
 */
export async function scorePosts(
  posts: NormalizedPost[],
  brief: string,
  batchSize = 10,
): Promise<(AiVerdict | null)[]> {
  const out: (AiVerdict | null)[] = new Array(posts.length).fill(null);
  if (posts.length === 0 || !aiAvailable()) return out;

  for (let offset = 0; offset < posts.length; offset += batchSize) {
    const batch = posts.slice(offset, offset + batchSize);
    const rendered = batch
      .map((p, i) => {
        const age = Math.round((Date.now() - p.createdAt.getTime()) / 60_000);
        return [
          `### Пост ${i}`,
          `Автор: @${p.author.handle} (${p.author.followers} подписчиков)`,
          `Био автора: ${p.author.bio ?? '—'}`,
          `Возраст: ${age} мин · лайков ${p.likeCount} · ответов ${p.replyCount}`,
          `Текст: ${p.text}`,
        ].join('\n');
      })
      .join('\n\n');

    try {
      const response = await client().messages.parse({
        model: process.env.ANTHROPIC_MODEL ?? 'claude-opus-5',
        max_tokens: 8000,
        system: SYSTEM,
        messages: [
          { role: 'user', content: `# Бриф продукта\n${brief}\n\n# Посты\n${rendered}` },
        ],
        output_config: { effort: 'low', format: zodOutputFormat(Verdicts) },
      });
      for (const v of response.parsed_output?.verdicts ?? []) {
        if (v.index >= 0 && v.index < batch.length) {
          out[offset + v.index] = { score: v.score, reason: v.reason };
        }
      }
    } catch (err) {
      // Сбой скоринга не должен ронять прогон: источник отработает на правилах.
      console.error('[ai] batch failed:', err instanceof Error ? err.message : err);
    }
  }
  return out;
}

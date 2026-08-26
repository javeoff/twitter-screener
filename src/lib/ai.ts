import { z } from 'zod';
import type { NormalizedPost } from './types';

/**
 * AI-оценка релевантности через OpenRouter.
 * Модель задаётся OPENROUTER_MODEL, по умолчанию openai/gpt-5.6-sol.
 */
const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_MODEL = 'openai/gpt-5.6-sol';

const Verdicts = z.object({
  verdicts: z.array(
    z.object({
      index: z.number().int(),
      score: z.number().min(0).max(1),
      reason: z.string(),
    }),
  ),
});

/** Схема для structured outputs — модель обязана вернуть ровно эту форму. */
const JSON_SCHEMA = {
  name: 'relevance_verdicts',
  strict: true,
  schema: {
    type: 'object',
    properties: {
      verdicts: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            index: { type: 'integer' },
            score: { type: 'number' },
            reason: { type: 'string' },
          },
          required: ['index', 'score', 'reason'],
          additionalProperties: false,
        },
      },
    },
    required: ['verdicts'],
    additionalProperties: false,
  },
} as const;

const SYSTEM = `Ты — фильтр релевантности для аутрич-CRM в X (Twitter).
Тебе дают бриф продукта и пачку постов. Для каждого поста оцени, насколько он является
хорошим поводом ответить автору от лица этого продукта.

Шкала score:
1.0  автор прямо ищет решение, которое даёт продукт, либо жалуется на проблему, которую продукт закрывает
0.7  автор в целевой аудитории и тема смежная — ответ будет уместен
0.4  тема совпадает, но повода написать нет
0.1  не по теме, реклама, новость без автора-человека, ботовский контент
0.0  мусор

reason — одно предложение по-русски: почему такая оценка и за что зацепиться в ответе.
Верни ровно один объект на каждый пост, поле index обязано совпадать с номером поста.`;

export type AiVerdict = { score: number; reason: string };

export function aiAvailable(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY);
}

export function aiModel(): string {
  return process.env.OPENROUTER_MODEL || DEFAULT_MODEL;
}

/** Снимает обёртку ```json ... ```, если модель проигнорировала structured output. */
function stripFences(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  return (fenced ? fenced[1] : text).trim();
}

async function complete(userContent: string): Promise<string> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      'content-type': 'application/json',
      // OpenRouter показывает их в статистике аккаунта — помогает понять, что тратит бюджет.
      'http-referer': process.env.APP_BASE_URL ?? 'https://twitter-screener.local',
      'x-title': 'twitter-screener',
    },
    body: JSON.stringify({
      model: aiModel(),
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: userContent },
      ],
      response_format: { type: 'json_schema', json_schema: JSON_SCHEMA },
      temperature: 0,
    }),
  });

  const body = await res.text();
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${body.slice(0, 300)}`);

  const parsed = JSON.parse(body);
  // OpenRouter кладёт ошибки провайдера в тело успешного ответа.
  if (parsed.error) throw new Error(`OpenRouter: ${JSON.stringify(parsed.error).slice(0, 300)}`);

  const content = parsed.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || content.trim() === '') {
    throw new Error('OpenRouter вернул пустой ответ');
  }
  return content;
}

function render(posts: NormalizedPost[]): string {
  return posts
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
    try {
      const content = await complete(`# Бриф продукта\n${brief}\n\n# Посты\n${render(batch)}`);
      const result = Verdicts.safeParse(JSON.parse(stripFences(content)));
      if (!result.success) {
        console.error('[ai] неожиданная форма ответа:', result.error.message.slice(0, 200));
        continue;
      }
      for (const v of result.data.verdicts) {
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

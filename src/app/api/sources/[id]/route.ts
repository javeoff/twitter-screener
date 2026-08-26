import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { sources } from '@/lib/db/schema';

export const dynamic = 'force-dynamic';

/** GET /api/sources/:id — источник целиком, вместе с конфигом. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const [source] = await db.select().from(sources).where(eq(sources.id, Number(id)));
  if (!source) return NextResponse.json({ error: 'источник не найден' }, { status: 404 });
  return NextResponse.json(source);
}

/**
 * PATCH /api/sources/:id — правка источника из интеграций.
 * Принимает только безопасные поля; config сливается поверх текущего,
 * чтобы частичное обновление не затирало остальные настройки.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const [source] = await db.select().from(sources).where(eq(sources.id, Number(id)));
  if (!source) return NextResponse.json({ error: 'источник не найден' }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'ожидается JSON' }, { status: 400 });
  }

  const patch: Partial<typeof source> = {};
  if (typeof body.name === 'string' && body.name.trim()) patch.name = body.name.trim();
  if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
  if (typeof body.intervalMinutes === 'number' && body.intervalMinutes >= 1) {
    patch.intervalMinutes = Math.floor(body.intervalMinutes);
  }

  if (body.config && typeof body.config === 'object') {
    const incoming = body.config as Record<string, unknown>;
    patch.config = {
      ...source.config,
      ...incoming,
      filters: { ...source.config.filters, ...(incoming.filters as object) },
      ai: { ...source.config.ai, ...(incoming.ai as object) },
    };
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: 'нечего менять' }, { status: 400 });
  }

  const [updated] = await db.update(sources).set(patch).where(eq(sources.id, source.id)).returning();
  return NextResponse.json(updated);
}

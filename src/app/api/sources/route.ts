import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sources, watchedAccounts } from '@/lib/db/schema';
import { defaultConfig } from '@/lib/types';
import { listSources } from '@/lib/queries';

export const dynamic = 'force-dynamic';

export async function GET() {
  const rows = await listSources();
  return NextResponse.json({
    sources: rows.map(({ source, accountCount, signalCount, newCount }) => ({
      id: source.id,
      name: source.name,
      kind: source.kind,
      enabled: source.enabled,
      intervalMinutes: source.intervalMinutes,
      lastRunAt: source.lastRunAt,
      nextRunAt: source.nextRunAt,
      lastError: source.lastError,
      accountCount,
      signalCount,
      newCount,
    })),
  });
}

/**
 * POST /api/sources — создать источник из интеграции.
 * body: { name, kind: 'accounts' | 'search', intervalMinutes?, config?, handles? }
 * config сливается поверх дефолтного, handles применимы только к kind: 'accounts'.
 */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'ожидается JSON' }, { status: 400 });
  }

  const kind = body.kind === 'search' ? 'search' : body.kind === 'accounts' ? 'accounts' : null;
  if (!kind) return NextResponse.json({ error: "kind: 'accounts' | 'search'" }, { status: 400 });
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null;
  if (!name) return NextResponse.json({ error: 'нужно name' }, { status: 400 });

  const base = defaultConfig(kind);
  const incoming = (body.config ?? {}) as Record<string, unknown>;
  const config = {
    ...base,
    ...incoming,
    filters: { ...base.filters, ...(incoming.filters as object) },
    ai: { ...base.ai, ...(incoming.ai as object) },
  };

  const interval = typeof body.intervalMinutes === 'number' ? Math.max(1, Math.floor(body.intervalMinutes)) : 10;
  const [source] = await db
    .insert(sources)
    .values({ name, kind, intervalMinutes: interval, config, nextRunAt: new Date() })
    .returning();

  if (kind === 'accounts' && Array.isArray(body.handles)) {
    const handles = body.handles
      .filter((h): h is string => typeof h === 'string')
      .map((h) => h.replace(/^@/, '').toLowerCase())
      .filter((h) => /^[a-z0-9_]{1,15}$/.test(h));
    if (handles.length > 0) {
      await db
        .insert(watchedAccounts)
        .values(handles.map((handle) => ({ sourceId: source.id, handle })))
        .onConflictDoNothing();
    }
  }

  return NextResponse.json(source, { status: 201 });
}

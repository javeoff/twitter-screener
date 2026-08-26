import { NextResponse } from 'next/server';
import { seed } from '@/lib/db/seedData';

export const dynamic = 'force-dynamic';

/**
 * Создаёт пару примеров источников, чтобы после развёртывания было с чем работать.
 * Идемпотентно: если источники уже есть, ничего не меняет.
 */
export async function POST() {
  try {
    const result = await seed();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

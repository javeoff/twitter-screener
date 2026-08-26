import { NextResponse } from 'next/server';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * Применяет миграции к базе, на которую указывает DATABASE_URL.
 * Нужен, чтобы разворачивание на Vercel не требовало запуска чего-либо локально.
 * Идемпотентен: уже применённые миграции пропускаются.
 * Доступ — как у остального API: basic auth админки или Bearer CRON_SECRET.
 */
export async function POST() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    return NextResponse.json({ ok: false, error: 'DATABASE_URL не задан' }, { status: 400 });
  }

  // Отдельное подключение с max: 1 — миграции не должны делить пул с приложением.
  const sql = postgres(url, { max: 1 });
  try {
    await migrate(drizzle(sql), { migrationsFolder: 'drizzle' });
    return NextResponse.json({ ok: true, message: 'Миграции применены' });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

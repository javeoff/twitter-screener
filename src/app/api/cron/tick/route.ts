import { NextResponse } from 'next/server';
import { tick } from '@/lib/scheduler';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Точка входа для внешнего планировщика: Vercel Cron, GitHub Actions, системный cron.
 * Альтернатива долгоживущему воркеру (`npm run worker`).
 * Защищено CRON_SECRET через middleware: Authorization: Bearer <secret>.
 * Vercel Cron ходит GET и сам подставляет этот заголовок.
 */
async function handle() {
  try {
    const result = await tick();
    return NextResponse.json({
      ok: true,
      ran: result.ran.map((r) => ({ source: r.name, ...r.outcome })),
      alertsSent: result.alertsSent,
      alertErrors: result.alertErrors,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}

export const GET = handle;
export const POST = handle;

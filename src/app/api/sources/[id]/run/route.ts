import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { sources } from '@/lib/db/schema';
import { runSource } from '@/lib/pipeline';
import { dispatchAlerts } from '@/lib/alerts';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** POST /api/sources/:id/run — принудительный прогон одного источника. */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const [source] = await db.select().from(sources).where(eq(sources.id, Number(id)));
  if (!source) return NextResponse.json({ error: 'источник не найден' }, { status: 404 });

  const outcome = await runSource(source);
  const alerts = await dispatchAlerts();
  return NextResponse.json({ ...outcome, alertsSent: alerts.sent, alertErrors: alerts.errors });
}

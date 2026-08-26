import { NextResponse } from 'next/server';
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

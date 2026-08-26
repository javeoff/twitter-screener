import { NextResponse, type NextRequest } from 'next/server';
import { listFeed } from '@/lib/queries';

export const dynamic = 'force-dynamic';

/** GET /api/signals?source=1&status=new&min=0.7&q=docs&limit=50 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const status = p.get('status');
  const rows = await listFeed({
    sourceId: p.get('source') ? Number(p.get('source')) : undefined,
    status: status === 'new' || status === 'saved' || status === 'dismissed' ? status : undefined,
    minScore: p.get('min') ? Number(p.get('min')) : undefined,
    q: p.get('q') ?? undefined,
    limit: Math.min(500, Number(p.get('limit')) || 100),
  });
  return NextResponse.json({ count: rows.length, signals: rows });
}

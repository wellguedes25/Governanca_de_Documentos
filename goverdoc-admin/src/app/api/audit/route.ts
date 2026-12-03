import { NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/session';
import { listAdminAuditLogs } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const limit = Number(searchParams.get('limit') || 100);
  const logs = await listAdminAuditLogs(limit);

  return NextResponse.json({
    logs: logs.map((l) => ({
      ...l,
      createdAt: l.createdAt.toISOString(),
    })),
  });
}

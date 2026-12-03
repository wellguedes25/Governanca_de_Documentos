import { NextResponse } from 'next/server';
import { requireAuth, requireRoles } from '@/lib/auth-guard';
import { extractClientIp, queryAuditLogs, recordAuditLog } from '@/lib/audit-log';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireRoles(['ADMIN', 'AUDITOR_LGPD']);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const result = await queryAuditLogs({
      action: searchParams.get('action') || undefined,
      username: searchParams.get('username') || undefined,
      resourceRef: searchParams.get('resourceRef') || undefined,
      startDate: searchParams.get('startDate') || undefined,
      endDate: searchParams.get('endDate') || undefined,
      page: Number(searchParams.get('page') || 1),
      pageSize: Number(searchParams.get('pageSize') || 50),
    });
    return NextResponse.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao consultar trilha de auditoria.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    if (body?.action !== 'EXPORT_EXCEL') {
      return NextResponse.json(
        { error: 'Ação de auditoria não permitida via cliente.' },
        { status: 400 }
      );
    }

    await recordAuditLog({
      userId: auth.session.userId,
      username: auth.session.username,
      role: auth.session.role,
      ipAddress: extractClientIp(request),
      action: 'EXPORT_EXCEL',
      resourceType: typeof body.resourceType === 'string' ? body.resourceType.slice(0, 60) : 'EXPORT',
      resourceRef: typeof body.resourceRef === 'string' ? body.resourceRef.slice(0, 200) : null,
      reason: typeof body.reason === 'string' ? body.reason.slice(0, 300) : null,
      metadata:
        body.metadata && typeof body.metadata === 'object' && !Array.isArray(body.metadata)
          ? (body.metadata as Record<string, unknown>)
          : null,
    });

    return NextResponse.json({ recorded: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao registrar evento de auditoria.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

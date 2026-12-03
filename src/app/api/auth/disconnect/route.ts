import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/session';
import { getServerSession } from '@/lib/auth-guard';
import { extractClientIp, recordAuditLog } from '@/lib/audit-log';

export async function POST(request: Request) {
  const session = await getServerSession();
  if (session) {
    await recordAuditLog({
      userId: session.userId,
      username: session.username,
      role: session.role,
      ipAddress: extractClientIp(request),
      action: 'LOGOUT',
      resourceType: 'AUTH',
      resourceRef: `CONN:${session.connectionId}`,
    });
  }

  const response = NextResponse.json({ success: true });
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}

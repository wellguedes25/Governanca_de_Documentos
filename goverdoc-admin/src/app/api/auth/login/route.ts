import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { adminUsers } from '@/db/schema';
import { ensureAdminDatabaseReady, getDb } from '@/db';
import { decryptSecret, verifyPassword, verifyTotpCode } from '@/lib/crypto';
import { normalizeAdminRole } from '@/lib/rbac';
import {
  ADMIN_SESSION_COOKIE_NAME,
  ADMIN_SESSION_DURATION_MS,
  createAdminSessionToken,
  getAdminSession,
} from '@/lib/session';
import {
  buildRateLimitKey,
  checkLoginRateLimit,
  clearLoginAttempts,
  recordFailedLogin,
} from '@/lib/rate-limit';
import { extractClientIp, recordAdminAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET() {
  const session = await getAdminSession();
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({ authenticated: true, user: session });
}

export async function POST(request: Request) {
  try {
    await ensureAdminDatabaseReady();
    const body = (await request.json()) as {
      username?: string;
      password?: string;
      totpCode?: string;
    };

    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const totpCode = String(body.totpCode || '').trim();
    const ip = extractClientIp(request);
    const rateKey = buildRateLimitKey(ip, username);

    const rateCheck = checkLoginRateLimit(rateKey);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: `Muitas tentativas inválidas. Tente novamente em ${Math.ceil(rateCheck.retryAfterSeconds / 60)} min.`,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateCheck.retryAfterSeconds) },
        }
      );
    }

    if (!username || !password) {
      return NextResponse.json({ error: 'Informe usuário e senha.' }, { status: 400 });
    }

    const db = getDb();
    const rows = await db
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.username, username))
      .limit(1);

    const user = rows[0];
    if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
      recordFailedLogin(rateKey);
      await recordAdminAudit({
        actorUsername: username || 'desconhecido',
        actorRole: 'ANON',
        action: 'AUTH_LOGIN_FAILED',
        targetType: 'AUTH',
        ipAddress: ip,
      });
      return NextResponse.json({ error: 'Usuário ou senha inválidos.' }, { status: 401 });
    }

    if (user.totpEnabled && user.totpSecret) {
      if (!totpCode) {
        return NextResponse.json(
          { requiresTotp: true, error: 'Informe o código 2FA do autenticador.' },
          { status: 401 }
        );
      }
      const secret = decryptSecret(user.totpSecret);
      if (!verifyTotpCode(secret, totpCode)) {
        recordFailedLogin(rateKey);
        return NextResponse.json(
          { requiresTotp: true, error: 'Código 2FA inválido ou expirado.' },
          { status: 401 }
        );
      }
    }

    clearLoginAttempts(rateKey);
    const role = normalizeAdminRole(user.role);
    const token = await createAdminSessionToken({
      userId: user.id,
      username: user.username,
      name: user.name,
      role,
      mustChangePassword: user.mustChangePassword,
    });

    await recordAdminAudit({
      actorUsername: user.username,
      actorRole: role,
      action: 'AUTH_LOGIN_SUCCESS',
      targetType: 'AUTH',
      targetId: user.id,
      ipAddress: ip,
    });

    const response = NextResponse.json({
      success: true,
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        role,
        mustChangePassword: user.mustChangePassword,
      },
    });

    response.cookies.set(ADMIN_SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' && !request.url.startsWith('http://localhost'),
      path: '/',
      maxAge: Math.floor(ADMIN_SESSION_DURATION_MS / 1000),
    });

    return response;
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro interno ao autenticar.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const session = await getAdminSession();
  if (session) {
    await recordAdminAudit({
      actorUsername: session.username,
      actorRole: session.role,
      action: 'AUTH_LOGOUT',
      targetType: 'AUTH',
      targetId: session.userId,
      ipAddress: extractClientIp(request),
    });
  }
  const response = NextResponse.json({ success: true });
  response.cookies.delete(ADMIN_SESSION_COOKIE_NAME);
  return response;
}

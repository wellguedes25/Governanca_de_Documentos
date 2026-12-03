import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifySessionToken, SESSION_COOKIE_NAME, type SessionData } from '@/lib/session';
import type { UserRole } from '@/lib/rbac';

export async function getServerSession(): Promise<SessionData | null> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    const session = await verifySessionToken(token);
    if (!session || !session.userId) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export async function requireAuth(): Promise<
  | { session: SessionData; errorResponse?: never }
  | { session?: never; errorResponse: NextResponse }
> {
  const session = await getServerSession();
  if (!session) {
    return {
      errorResponse: NextResponse.json(
        {
          error: 'Sessão não autorizada ou expirada.',
          code: 'UNAUTHENTICATED',
          message: 'Realize a conexão no portal antes de consultar dados.',
        },
        { status: 401 }
      ),
    };
  }
  return { session };
}

export async function requireRoles(
  allowed: UserRole[]
): Promise<
  | { session: SessionData; errorResponse?: never }
  | { session?: never; errorResponse: NextResponse }
> {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth;

  if (!allowed.includes(auth.session.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Seu perfil de acesso não possui permissão para esta operação.' },
        { status: 403 }
      ),
    };
  }

  return { session: auth.session };
}

export async function requireAdmin(): Promise<
  | { session: SessionData; errorResponse?: never }
  | { session?: never; errorResponse: NextResponse }
> {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth;

  if (auth.session.role !== 'ADMIN') {
    return {
      errorResponse: NextResponse.json(
        { error: 'Acesso restrito a administradores.' },
        { status: 403 }
      ),
    };
  }

  return { session: auth.session };
}

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-guard';
import { buildTotpUri, generateTotpSecret } from '@/lib/totp';
import { disableUserTotp, enableUserTotp, getUsers, verifyUserTotp } from '@/lib/users';
import { extractClientIp, recordAuditLog } from '@/lib/audit-log';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const action = String(body?.action || '').toUpperCase();
    const clientIp = extractClientIp(request);

    if (action === 'SETUP') {
      const users = await getUsers();
      const localUser = users.find((u) => u.id === auth.session.userId);
      if (!localUser) {
        return NextResponse.json(
          { error: '2FA TOTP está disponível apenas para contas locais (contas SSO/AD utilizam o provedor corporativo).' },
          { status: 400 }
        );
      }

      const secret = generateTotpSecret();
      const otpauthUri = buildTotpUri(secret, auth.session.username);
      return NextResponse.json({ secret, otpauthUri });
    }

    if (action === 'ENABLE') {
      const secret = String(body?.secret || '').trim();
      const code = String(body?.code || '').trim();
      if (!secret || !code) {
        return NextResponse.json(
          { error: 'Informe a chave secreta e o código de 6 dígitos para ativar o 2FA.' },
          { status: 400 }
        );
      }

      const user = await enableUserTotp(auth.session.userId, secret, code);
      await recordAuditLog({
        userId: auth.session.userId,
        username: auth.session.username,
        role: auth.session.role,
        ipAddress: clientIp,
        action: 'USER_MUTATION',
        resourceType: 'USER_2FA',
        resourceRef: `ENABLE_2FA:${user.username}`,
      });

      return NextResponse.json({ success: true, user });
    }

    if (action === 'DISABLE') {
      const targetUserId = body?.targetUserId ? String(body.targetUserId) : auth.session.userId;
      const isSelf = targetUserId === auth.session.userId;

      if (!isSelf && auth.session.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Apenas administradores podem desativar o 2FA de outro usuário.' },
          { status: 403 }
        );
      }

      if (isSelf) {
        const code = String(body?.code || '').trim();
        const valid = await verifyUserTotp(auth.session.username, code);
        if (!valid) {
          return NextResponse.json(
            { error: 'Informe o código 2FA atual (6 dígitos) para desativar a proteção.' },
            { status: 401 }
          );
        }
      }

      const user = await disableUserTotp(targetUserId);
      await recordAuditLog({
        userId: auth.session.userId,
        username: auth.session.username,
        role: auth.session.role,
        ipAddress: clientIp,
        action: 'USER_MUTATION',
        resourceType: 'USER_2FA',
        resourceRef: `DISABLE_2FA:${user.username}`,
      });

      return NextResponse.json({ success: true, user });
    }

    return NextResponse.json({ error: 'Ação 2FA inválida.' }, { status: 400 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao processar 2FA TOTP.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

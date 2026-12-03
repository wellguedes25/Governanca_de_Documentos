import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  exchangeAndVerifyOidcCode,
  isOidcEnabled,
  OIDC_TX_COOKIE_NAME,
  verifyOidcTransactionCookie,
} from '@/lib/auth-oidc';
import { getData } from '@/lib/storage';
import { DEMO_CONNECTION, DEMO_CONNECTION_ID } from '@/lib/demo-mock';
import { createSessionToken, SESSION_COOKIE_NAME, SESSION_DURATION_MS } from '@/lib/session';
import { extractClientIp, recordAuditLog } from '@/lib/audit-log';

export const dynamic = 'force-dynamic';

function redirectWithSsoError(requestUrl: string, message: string): NextResponse {
  const target = new URL('/connect', requestUrl);
  target.searchParams.set('ssoError', message);
  const res = NextResponse.redirect(target);
  res.cookies.delete(OIDC_TX_COOKIE_NAME);
  return res;
}

export async function GET(request: Request) {
  const clientIp = extractClientIp(request);

  if (!isOidcEnabled()) {
    return redirectWithSsoError(request.url, 'Provedor OIDC não configurado.');
  }

  try {
    const { searchParams } = new URL(request.url);
    const idpError = searchParams.get('error_description') || searchParams.get('error');
    if (idpError) {
      await recordAuditLog({
        username: 'oidc-sso',
        ipAddress: clientIp,
        action: 'LOGIN_FAIL',
        resourceType: 'AUTH_OIDC',
        resourceRef: 'CALLBACK',
        reason: idpError.slice(0, 300),
      });
      return redirectWithSsoError(request.url, idpError);
    }

    const code = searchParams.get('code') || '';
    const state = searchParams.get('state') || '';
    const cookieStore = await cookies();
    const tx = verifyOidcTransactionCookie(cookieStore.get(OIDC_TX_COOKIE_NAME)?.value);

    if (!code || !state || !tx || tx.state !== state) {
      await recordAuditLog({
        username: 'oidc-sso',
        ipAddress: clientIp,
        action: 'LOGIN_FAIL',
        resourceType: 'AUTH_OIDC',
        resourceRef: 'STATE_MISMATCH',
        reason: 'Transação OIDC expirada ou state inválido.',
      });
      return redirectWithSsoError(request.url, 'Sessão de autenticação SSO expirada ou inválida.');
    }

    const ssoUser = await exchangeAndVerifyOidcCode({
      code,
      codeVerifier: tx.codeVerifier,
      expectedNonce: tx.nonce,
      requestUrl: request.url,
    });

    const data = await getData();
    const realConnections = (data.connections || []).filter((c) => c.id !== DEMO_CONNECTION_ID);
    const activeConn =
      realConnections.find((c) => c.id === data.activeConnectionId) || realConnections[0];

    const connectionId = activeConn?.id || DEMO_CONNECTION_ID;
    const connectionName = activeConn?.name || DEMO_CONNECTION.name;
    const defaultVersion: 'V2' | 'V3' = process.env.DEFAULT_DOC_VERSION === 'V2' ? 'V2' : 'V3';

    const sessionToken = await createSessionToken({
      userId: ssoUser.id,
      username: ssoUser.username,
      userName: ssoUser.name,
      role: ssoUser.role,
      connectionId,
      connectionName,
      version: defaultVersion,
      mustChangePassword: false,
    });

    await recordAuditLog({
      userId: ssoUser.id,
      username: ssoUser.username,
      role: ssoUser.role,
      ipAddress: clientIp,
      action: 'LOGIN',
      resourceType: 'AUTH_OIDC',
      resourceRef: `CONN:${connectionId}|${defaultVersion}`,
      metadata: {
        authProvider: 'OIDC',
        groups: ssoUser.groups,
      },
    });

    const destination = new URL(tx.redirectPath || '/dashboard', request.url);
    const response = NextResponse.redirect(destination);
    response.cookies.delete(OIDC_TX_COOKIE_NAME);
    response.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: Math.floor(SESSION_DURATION_MS / 1000),
    });
    return response;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro desconhecido no callback OIDC.';
    await recordAuditLog({
      username: 'oidc-sso',
      ipAddress: clientIp,
      action: 'LOGIN_FAIL',
      resourceType: 'AUTH_OIDC',
      resourceRef: 'EXCEPTION',
      reason: message.slice(0, 300),
    });
    return redirectWithSsoError(request.url, message);
  }
}

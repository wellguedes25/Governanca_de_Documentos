import { NextResponse } from 'next/server';
import {
  buildOidcAuthorizationUrl,
  createOidcTransactionCookie,
  isOidcEnabled,
  OIDC_TX_COOKIE_NAME,
} from '@/lib/auth-oidc';
import { isFeatureLicensed } from '@/lib/license';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (!isFeatureLicensed('sso')) {
    return NextResponse.redirect(
      new URL('/connect?ssoError=SSO+corporativo+nao+habilitado+na+licenca+ativa.', request.url)
    );
  }
  if (!isOidcEnabled()) {
    return NextResponse.redirect(
      new URL('/connect?ssoError=Provedor+SSO+OIDC+nao+esta+habilitado+neste+servidor.', request.url)
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const redirectPath = searchParams.get('redirect') || '/dashboard';
    const { tx, cookieValue } = createOidcTransactionCookie(redirectPath);
    const authUrl = await buildOidcAuthorizationUrl(tx, request.url);

    const response = NextResponse.redirect(authUrl);
    response.cookies.set(OIDC_TX_COOKIE_NAME, cookieValue, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 600,
    });
    return response;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Falha ao iniciar fluxo OIDC.';
    return NextResponse.redirect(
      new URL(`/connect?ssoError=${encodeURIComponent(msg)}`, request.url)
    );
  }
}

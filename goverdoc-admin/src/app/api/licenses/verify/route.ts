import { NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/session';
import { verifyLicenseToken } from '@/lib/licensing';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json()) as { token?: string; publicKeyPem?: string };
    const result = verifyLicenseToken(body.token || '', body.publicKeyPem);
    return NextResponse.json({ result });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Erro ao validar token.' },
      { status: 400 }
    );
  }
}

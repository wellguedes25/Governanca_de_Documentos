import { NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/session';
import { canManageKeys } from '@/lib/rbac';
import {
  generateEd25519Keypair,
  getPublicKeyPemFromPrivate,
  isSigningKeyConfigured,
} from '@/lib/licensing';
import { extractClientIp, recordAdminAudit } from '@/lib/audit';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!isSigningKeyConfigured()) {
    return NextResponse.json({ configured: false, publicKeyPem: null, publicKeySingleLine: null });
  }

  try {
    const pub = getPublicKeyPemFromPrivate();
    return NextResponse.json({
      configured: true,
      publicKeyPem: pub,
      publicKeySingleLine: pub.replace(/\n/g, '\\n'),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { configured: false, error: err instanceof Error ? err.message : 'Chave inválida' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) return auth.response;

  if (!canManageKeys(auth.session.role)) {
    return NextResponse.json(
      { error: 'Apenas SUPER_ADMIN pode gerar pares de chaves Ed25519.' },
      { status: 403 }
    );
  }

  const pair = generateEd25519Keypair();

  await recordAdminAudit({
    actorUsername: auth.session.username,
    actorRole: auth.session.role,
    action: 'LICENSE_KEYPAIR_GENERATE',
    targetType: 'KEYPAIR',
    ipAddress: extractClientIp(request),
  });

  return NextResponse.json(pair);
}

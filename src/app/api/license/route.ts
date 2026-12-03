import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth-guard';
import { getLicenseStatus } from '@/lib/license';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const status = getLicenseStatus();
  return NextResponse.json({
    state: status.state,
    enforced: status.enforced,
    daysRemaining: status.daysRemaining,
    graceDaysRemaining: status.graceDaysRemaining,
    message: status.message,
    license: status.payload
      ? {
          licenseId: status.payload.licenseId,
          customerName: status.payload.customerName,
          cnpj: status.payload.cnpj,
          tier: status.payload.tier,
          maxHospitals: status.payload.maxHospitals,
          features: status.payload.features,
          issuedAt: status.payload.issuedAt,
          expiresAt: status.payload.expiresAt,
        }
      : null,
  });
}

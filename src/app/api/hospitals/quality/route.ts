import { NextResponse } from 'next/server';
import { getData } from '@/lib/storage';
import { executeQuery } from '@/lib/oracle';
import { requireAuth } from '@/lib/auth-guard';

function getDefaultSlaQuery(isV3: boolean): string {
  const schema = isV3 ? 'EDITOR.EDITOR_DOCUMENTO' : 'DBAMV.EDITOR_DOCUMENTO';
  return `
SELECT 
    CASE 
        WHEN (PDC.DH_FECHAMENTO - PDC.DH_CRIACAO) * 24 <= 2 THEN '0-2h'
        WHEN (PDC.DH_FECHAMENTO - PDC.DH_CRIACAO) * 24 <= 6 THEN '2-6h'
        WHEN (PDC.DH_FECHAMENTO - PDC.DH_CRIACAO) * 24 <= 12 THEN '6-12h'
        WHEN (PDC.DH_FECHAMENTO - PDC.DH_CRIACAO) * 24 <= 24 THEN '12-24h'
        ELSE 'Mais de 24h'
    END AS FAIXA_SLA,
    COUNT(1) AS TOTAL
FROM 
    DBAMV.PW_DOCUMENTO_CLINICO PDC
JOIN 
    DBAMV.PW_EDITOR_CLINICO PEC ON PEC.CD_DOCUMENTO_CLINICO = PDC.CD_DOCUMENTO_CLINICO
JOIN 
    ${schema} ED ON TO_CHAR(ED.CD_DOCUMENTO) = TO_CHAR(PEC.CD_DOCUMENTO)
JOIN 
    DBAMV.ATENDIME A ON A.CD_ATENDIMENTO = PDC.CD_ATENDIMENTO
WHERE 
    A.CD_MULTI_EMPRESA = :ID
    AND PDC.TP_STATUS = 'ASSINADO'
    AND ED.CD_TIPO_ITEM = 13
    AND PDC.DH_CRIACAO >= TRUNC(SYSDATE) - 30
GROUP BY 
    CASE 
        WHEN (PDC.DH_FECHAMENTO - PDC.DH_CRIACAO) * 24 <= 2 THEN '0-2h'
        WHEN (PDC.DH_FECHAMENTO - PDC.DH_CRIACAO) * 24 <= 6 THEN '2-6h'
        WHEN (PDC.DH_FECHAMENTO - PDC.DH_CRIACAO) * 24 <= 12 THEN '6-12h'
        WHEN (PDC.DH_FECHAMENTO - PDC.DH_CRIACAO) * 24 <= 24 THEN '12-24h'
        ELSE 'Mais de 24h'
    END
`;
}

export async function GET(request: Request) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const hospitalId = searchParams.get('id');
  const version = (searchParams.get('version') || 'V2').toUpperCase();
  const isV3 = version === 'V3';

  if (!hospitalId) {
    return NextResponse.json({ error: 'Hospital ID is required' }, { status: 400 });
  }

  const data = await getData();
  const activeConn = data.connections.find(c => String(c.id) === String(data.activeConnectionId));

  if (!activeConn) {
    return NextResponse.json({ error: 'Nenhuma conexao ativa encontrada.' }, { status: 400 });
  }

  const force = searchParams.get('force') === 'true';

  try {
    const slaSql = (isV3 && (data as any).analyticQueriesV3?.slaAssinatura)
      ? (data as any).analyticQueriesV3.slaAssinatura
      : (data.analyticQueries?.slaAssinatura || getDefaultSlaQuery(isV3));

    const numericHospitalId = isNaN(Number(hospitalId)) ? hospitalId : Number(hospitalId);
    const binds = /:ID\b/i.test(slaSql) ? { ID: numericHospitalId } : {};

    const slaRes = await executeQuery(activeConn, slaSql, binds, { ttlSeconds: 600, forceRefresh: force });

    return NextResponse.json({
      sla: slaRes || [],
      versionApplied: isV3 ? 'V3' : 'V2'
    });
  } catch (error) {
    const err = error as Error;
    console.error('Error fetching quality indicators:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
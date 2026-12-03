import fs from 'fs';
import path from 'path';
import { and, desc, eq, gte, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import {
  ensureDatabaseReady,
  getDb,
  isDatabaseConfigured,
  similarityAuditResults,
} from '@/db';

export interface SimilarityAuditRecord {
  connectionId: string;
  engine: 'V2' | 'V3';
  cdAtendimento: number;
  cdDocumento: number;
  dsDocumento: string | null;
  identificadorFiltro: string;
  dhFechamento: Date;
  cdPrestador: number | null;
  nmPrestador: string | null;
  cdEmpresa: number | null;
  nmEmpresa: string | null;
  leito: string | null;
  unidade: string | null;
  grauSimilaridade: number;
}

export interface SimilarityScopeItem {
  docId: number;
  fieldIds: string[];
}

interface FallbackRecord extends Omit<SimilarityAuditRecord, 'dhFechamento'> {
  dhFechamento: string;
}

function getFallbackFilePath(): string {
  return path.join(process.cwd(), 'data', 'similarity-audit.json');
}

function computeWindowCutoff(auditDays: number): Date {
  const cutoff = new Date();
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - auditDays);
  return cutoff;
}

function formatDateIso(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatRowForUi(row: {
  cdAtendimento: number;
  cdDocumento: number;
  dsDocumento: string | null;
  identificadorFiltro: string;
  dhFechamento: Date;
  cdPrestador: number | null;
  nmPrestador: string | null;
  leito: string | null;
  unidade: string | null;
  grauSimilaridade: number;
  cdEmpresa: number | null;
  nmEmpresa: string | null;
}): Record<string, unknown> {
  return {
    ATENDIMENTO: row.cdAtendimento,
    DOCUMENTO: row.cdDocumento,
    NOME_DOCUMENTO: row.dsDocumento || `Documento ${row.cdDocumento}`,
    IDENTIFICADOR: row.identificadorFiltro,
    DATA_HORA_ISO: formatDateIso(row.dhFechamento),
    DATA_HORA: row.dhFechamento.toISOString(),
    PRESTADOR: row.cdPrestador,
    NOME_PRESTADOR: row.nmPrestador,
    LEITO: row.leito,
    UNIDADE: row.unidade,
    SCORE: row.grauSimilaridade,
    CD_EMPRESA: row.cdEmpresa,
    NOME_EMPRESA: row.nmEmpresa,
  };
}

function matchesScope(
  docId: number,
  fieldIdentifier: string,
  items: SimilarityScopeItem[]
): boolean {
  if (items.length === 0) return true;
  const upperField = fieldIdentifier.trim().toUpperCase();
  return items.some((item) => {
    if (item.docId !== docId) return false;
    if (item.fieldIds.length === 0) return true;
    return item.fieldIds.includes(upperField);
  });
}

function readFallbackRecords(): FallbackRecord[] {
  const filePath = getFallbackFilePath();
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = fs.readFileSync(filePath, 'utf-8').trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FallbackRecord[]) : [];
  } catch (err) {
    console.error('[SimilarityStore] Erro ao ler fallback similarity-audit.json:', err);
    return [];
  }
}

function writeFallbackRecords(records: FallbackRecord[]): void {
  const filePath = getFallbackFilePath();
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, JSON.stringify(records), 'utf-8');
}

export async function replaceSimilarityResults(params: {
  connectionId: string;
  engine: 'V2' | 'V3';
  auditDays: number;
  items: SimilarityScopeItem[];
  records: SimilarityAuditRecord[];
}): Promise<number> {
  const { connectionId, engine, auditDays, items, records } = params;
  const cutoff = computeWindowCutoff(auditDays);

  if (isDatabaseConfigured()) {
    await ensureDatabaseReady();
    const db = getDb();
    const CHUNK_SIZE = 200;

    await db.transaction(async (tx) => {
      const conditions: SQL[] = [
        eq(similarityAuditResults.connectionId, connectionId),
        eq(similarityAuditResults.engine, engine),
        gte(similarityAuditResults.dhFechamento, cutoff),
      ];

      if (items.length > 0) {
        const scopeFilters: SQL[] = items.map((item) => {
          if (item.fieldIds.length > 0) {
            return and(
              eq(similarityAuditResults.cdDocumento, item.docId),
              inArray(
                sql`upper(${similarityAuditResults.identificadorFiltro})`,
                item.fieldIds.map((f) => f.toUpperCase())
              )
            )!;
          }
          return eq(similarityAuditResults.cdDocumento, item.docId);
        });
        const orExpr = or(...scopeFilters);
        if (orExpr) conditions.push(orExpr);
      }

      await tx.delete(similarityAuditResults).where(and(...conditions));

      for (let i = 0; i < records.length; i += CHUNK_SIZE) {
        const slice = records.slice(i, i + CHUNK_SIZE);
        await tx.insert(similarityAuditResults).values(
          slice.map((rec) => ({
            connectionId: rec.connectionId,
            engine: rec.engine,
            cdAtendimento: rec.cdAtendimento,
            cdDocumento: rec.cdDocumento,
            dsDocumento: rec.dsDocumento,
            identificadorFiltro: rec.identificadorFiltro,
            dhFechamento: rec.dhFechamento,
            cdPrestador: rec.cdPrestador,
            nmPrestador: rec.nmPrestador,
            cdEmpresa: rec.cdEmpresa,
            nmEmpresa: rec.nmEmpresa,
            leito: rec.leito,
            unidade: rec.unidade,
            grauSimilaridade: rec.grauSimilaridade,
            dtProcessamento: new Date(),
          }))
        );
      }
    });

    return records.length;
  }

  const existing = readFallbackRecords();
  const kept = existing.filter((row) => {
    if (row.connectionId !== connectionId || row.engine !== engine) return true;
    const rowDate = new Date(row.dhFechamento);
    if (rowDate < cutoff) return true;
    return !matchesScope(row.cdDocumento, row.identificadorFiltro, items);
  });

  const serialized: FallbackRecord[] = records.map((r) => ({
    ...r,
    dhFechamento: r.dhFechamento.toISOString(),
  }));
  writeFallbackRecords([...kept, ...serialized]);
  return records.length;
}

export async function querySimilarityResults(params: {
  connectionId: string;
  engine?: string;
  cdDocumento: number;
  identificador: string;
  dataIni: string;
  dataFim: string;
  cdEmpresa?: number | null;
}): Promise<Record<string, unknown>[]> {
  const startDate = new Date(`${params.dataIni}T00:00:00`);
  const endDate = new Date(`${params.dataFim}T00:00:00`);
  endDate.setDate(endDate.getDate() + 1);

  const upperField = String(params.identificador || '').trim().toUpperCase();

  if (isDatabaseConfigured()) {
    await ensureDatabaseReady();
    const db = getDb();
    const conditions: SQL[] = [
      eq(similarityAuditResults.connectionId, params.connectionId),
      eq(similarityAuditResults.cdDocumento, params.cdDocumento),
      eq(sql`upper(${similarityAuditResults.identificadorFiltro})`, upperField),
      gte(similarityAuditResults.dhFechamento, startDate),
      lte(similarityAuditResults.dhFechamento, endDate),
    ];

    if (params.engine === 'V2' || params.engine === 'V3') {
      conditions.push(eq(similarityAuditResults.engine, params.engine));
    }
    if (params.cdEmpresa !== undefined && params.cdEmpresa !== null && !Number.isNaN(params.cdEmpresa)) {
      conditions.push(eq(similarityAuditResults.cdEmpresa, params.cdEmpresa));
    }

    const rows = await db
      .select()
      .from(similarityAuditResults)
      .where(and(...conditions))
      .orderBy(
        desc(similarityAuditResults.cdAtendimento),
        desc(similarityAuditResults.dhFechamento)
      );

    return rows.map((r) => formatRowForUi(r));
  }

  const all = readFallbackRecords();
  return all
    .filter((row) => {
      if (row.connectionId !== params.connectionId) return false;
      if (params.engine && (params.engine === 'V2' || params.engine === 'V3') && row.engine !== params.engine) {
        return false;
      }
      if (Number(row.cdDocumento) !== Number(params.cdDocumento)) return false;
      if (String(row.identificadorFiltro || '').trim().toUpperCase() !== upperField) return false;
      const dt = new Date(row.dhFechamento);
      if (dt < startDate || dt > endDate) return false;
      if (
        params.cdEmpresa !== undefined &&
        params.cdEmpresa !== null &&
        !Number.isNaN(params.cdEmpresa) &&
        Number(row.cdEmpresa) !== Number(params.cdEmpresa)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (b.cdAtendimento !== a.cdAtendimento) return b.cdAtendimento - a.cdAtendimento;
      return new Date(b.dhFechamento).getTime() - new Date(a.dhFechamento).getTime();
    })
    .map((row) =>
      formatRowForUi({
        ...row,
        dhFechamento: new Date(row.dhFechamento),
      })
    );
}

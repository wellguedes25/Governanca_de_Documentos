import fs from 'fs';
import util from 'util';
import { getData, saveData, DbConnection, HospitalMapping } from './storage';
import { decrypt } from './encryption';
import { queryCache, generateCacheKey } from './cache';
import { isDemoConnection, executeDemoQuery } from './demo-mock';
import { applyPeriodMacro, DEFAULT_PERIOD_DAYS, type PeriodFilter } from './period';

function ensureNodeUtilCompatForOracle(): void {
  const utilCompat = util as typeof util & { isDate?: (value: unknown) => value is Date };
  if (typeof utilCompat.isDate !== 'function') {
    utilCompat.isDate = (value: unknown): value is Date => util.types.isDate(value);
  }
}

let cachedOracleDb: any = null;
export async function loadOracleDb(): Promise<any> {
  ensureNodeUtilCompatForOracle();
  if (!cachedOracleDb) {
    // Carrega driver nativo sob demanda para evitar erro em ambientes sem Oracle ou no Modo Demonstração
    // @ts-expect-error - oracledb types may not be fully resolved in build env
    const mod = await import('oracledb');
    const instance = (mod as any)?.default ?? mod;
    if (instance?.CLOB && Array.isArray(instance.fetchAsString)) {
      if (!instance.fetchAsString.includes(instance.CLOB)) {
        instance.fetchAsString = [...instance.fetchAsString, instance.CLOB];
      }
    } else if (instance?.CLOB) {
      instance.fetchAsString = [instance.CLOB];
    }
    cachedOracleDb = instance;
  }
  return cachedOracleDb;
}

interface CustomPool {
  currentAlias?: string;
  activeHospitals?: HospitalMapping[];
  close(timeout: number): Promise<void>;
  getConnection(): Promise<any>;
  poolMin?: number;
  poolMax?: number;
}

// Tipagem explícita do global em vez de `global as any` — mais seguro em multi-worker
declare global {
  var oraclePool: CustomPool | undefined;
  var clientInitialized: boolean | undefined;
  var __oracleShutdownRegistered: boolean | undefined;
}

export function generateAcronym(name: string): string {
  if (!name) return 'UNID';
  const normalized = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  
  const stopWords = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'EM', 'PARA', 'COM', 'A', 'O', 'AS', 'OS']);
  const words = normalized.split(/[^A-Z0-9]+/).filter(w => w.length > 0);
  
  if (words.length === 0) return 'UNID';
  if (words.length === 1) {
    return words[0].substring(0, 4);
  }
  
  const relevantWords = words.filter(w => !stopWords.has(w));
  const wordsToUse = relevantWords.length > 0 ? relevantWords : words;
  
  let acronym = wordsToUse.map(w => w.charAt(0)).join('');
  
  if (acronym.length < 2 && wordsToUse[0].length > 1) {
    acronym = wordsToUse[0].substring(0, 3);
  }
  
  return acronym.substring(0, 6);
}

async function fetchActiveHospitals(pool: CustomPool): Promise<HospitalMapping[]> {
  let conn;
  try {
    const oracledb = await loadOracleDb();
    conn = await pool.getConnection();
    const result = await conn.execute(
      `SELECT CD_MULTI_EMPRESA, DS_MULTI_EMPRESA FROM DBAMV.MULTI_EMPRESAS WHERE SN_ATIVO = 'S' ORDER BY CD_MULTI_EMPRESA`,
      [],
      { outFormat: oracledb.OUT_FORMAT_OBJECT }
    );
    const rows = (result.rows || []) as Array<{ CD_MULTI_EMPRESA: number; DS_MULTI_EMPRESA: string }>;
    return rows.map(row => {
      const id = row.CD_MULTI_EMPRESA;
      const nome = row.DS_MULTI_EMPRESA;
      const sigla = generateAcronym(nome);
      return {
        id,
        nome,
        sigla,
        ativo: true
      };
    });
  } catch (err) {
    console.error('[Oracle] Erro ao buscar empresas ativas:', err);
    return [];
  } finally {
    if (conn) {
      try {
        await conn.close();
      } catch {}
    }
  }
}

// Handler de shutdown gracioso — fecha o pool ao encerrar o servidor
// Garante que conexões Oracle não fiquem abertas após hot-reload ou SIGTERM
export async function resetOraclePool(): Promise<void> {
  if (globalThis.oraclePool) {
    try {
      console.log('[Oracle] Resetando pool de conexões Oracle...');
      await globalThis.oraclePool.close(5);
      globalThis.oraclePool = undefined;
      console.log('[Oracle] Pool resetado com sucesso.');
    } catch (err) {
      console.error('[Oracle] Erro ao resetar pool Oracle:', err);
      globalThis.oraclePool = undefined;
    }
  }
}

if (typeof process !== 'undefined' && !globalThis.__oracleShutdownRegistered) {
  const closePool = async () => {
    await resetOraclePool();
  };
  process.on('SIGTERM', closePool);
  process.on('SIGINT', closePool);
  // Flag para evitar múltiplos registros em hot-reloads
  globalThis.__oracleShutdownRegistered = true;
}

async function initOracle() {
  if (!globalThis.clientInitialized) {
    try {
      const oracledb = await loadOracleDb();
      const data = await getData();
      const configuredLibDir = (process.env.ORACLE_CLIENT_PATH || data.oracleClientPath || '').trim();
      const forceThickMode = process.env.ORACLE_THICK_MODE === 'true';
      const shouldUseThick = forceThickMode || (configuredLibDir.length > 0 && fs.existsSync(configuredLibDir));

      if (!shouldUseThick) {
        globalThis.clientInitialized = true;
        console.log('✅ Oracle Driver pronto em Thin Mode (node-oracledb v6 — sem Instant Client obrigatório).');
        return;
      }

      if (forceThickMode && (!configuredLibDir || !fs.existsSync(configuredLibDir))) {
        throw new Error(
          `ORACLE_THICK_MODE=true exige um Instant Client válido em ORACLE_CLIENT_PATH (caminho atual: "${configuredLibDir || 'não definido'}").`
        );
      }

      console.log(`Attempting to initialize Oracle Client (Thick Mode) with libDir: ${configuredLibDir}`);
      oracledb.initOracleClient({ libDir: configuredLibDir });
      globalThis.clientInitialized = true;
      console.log('✅ Oracle Client initialized successfully (Thick Mode).');
    } catch (err) {
      const error = err as Error;
      // NJS-011 / NJS-077: já inicializado em hot-reloads — comportamento esperado
      if (error.message.includes('NJS-011') || error.message.includes('NJS-077')) {
        globalThis.clientInitialized = true;
        return;
      }
      console.error('❌ Error initializing Oracle Client:', error.message);
      throw new Error(`Falha crítica ao carregar Oracle Client: ${error.message}`);
    }
  }
}

function normalizeConnectString(connectString: string): string {
  // Normalização: converte host:port:SID para host:port/service_name (Easy Connect)
  const parts = connectString.split(':');
  if (parts.length === 3 && !connectString.includes('/')) {
    return `${parts[0]}:${parts[1]}/${parts[2]}`;
  }
  return connectString;
}

/**
 * Obtém ou cria o pool de conexões para a conexão ativa.
 * Gerencia a destruição do pool anterior se a conexão mudar.
 */
export async function getPool(connection: DbConnection): Promise<CustomPool> {
  await initOracle();

  const alias = connection.id;
  const connectString = normalizeConnectString(connection.connectString);
  const decryptedPassword = decrypt(connection.password || '');

  // Reutiliza pool existente se for da mesma conexão
  if (globalThis.oraclePool && globalThis.oraclePool.currentAlias === alias) {
    return globalThis.oraclePool;
  }

  // Fecha pool antigo antes de criar um novo
  if (globalThis.oraclePool) {
    console.log(`[Oracle] Closing old pool (${globalThis.oraclePool.currentAlias}) to switch to ${alias}`);
    try {
      await globalThis.oraclePool.close(5);
    } catch (err) {
      console.error('[Oracle] Error closing old pool:', err);
    }
  }

  console.log(`[Oracle] Creating new pool for: ${connection.name} (${alias})`);
  const oracledb = await loadOracleDb();
  const pool = await oracledb.createPool({
    user: connection.user,
    password: decryptedPassword,
    connectString: connectString,
    poolMin: 2,
    poolMax: 15,
    poolIncrement: 2,
    poolTimeout: 60,
    poolPingInterval: 1, // Valida conexões ociosas há > 1s antes de usar, descartando sessões mortas
    stmtCacheSize: 60,
  }) as CustomPool;

  pool.currentAlias = alias;

  try {
    // Busca as empresas ativas dinamicamente
    console.log(`[Oracle] Fetching active companies dynamically for connection: ${connection.name}`);
    const dbHospitals = await fetchActiveHospitals(pool);
    pool.activeHospitals = dbHospitals;
    console.log(`[Oracle] Active companies loaded from database: ${dbHospitals.map(h => `${h.sigla} (${h.id})`).join(', ')}`);

    // Sincroniza com o storage.json
    const storageData = await getData();
    const existingMappings = storageData.hospitalsMapping || [];
    const updatedMappings: HospitalMapping[] = [];
    let changed = false;

    dbHospitals.forEach((dbH, idx) => {
      const match = existingMappings.find(h => h.id === dbH.id);
      if (match) {
        const validSigla = (match.sigla && match.sigla.trim()) ? match.sigla.trim() : (dbH.sigla || generateAcronym(dbH.nome));
        updatedMappings.push({
          id: dbH.id,
          nome: dbH.nome,
          sigla: validSigla,
          ativo: match.ativo
        });
        if (match.nome !== dbH.nome || match.sigla !== validSigla) {
          changed = true;
        }
      } else {
        // Se for uma nova conexão ou empresa nova, ativa por padrão apenas a primeira empresa
        // para não poluir a interface com dezenas de colunas automáticas
        const defaultAtivo = existingMappings.length === 0 ? idx === 0 : false;
        updatedMappings.push({
          ...dbH,
          sigla: dbH.sigla || generateAcronym(dbH.nome),
          ativo: defaultAtivo
        });
        changed = true;
      }
    });

    // Se houve alguma empresa removida do banco, removemos também do storage para limpar lixo
    if (existingMappings.length !== updatedMappings.length) {
      changed = true;
    }

    if (changed) {
      storageData.hospitalsMapping = updatedMappings;
      await saveData(storageData);
      console.log('[Oracle] storage.json hospitalsMapping updated successfully.');
    }
  } catch (syncErr) {
    console.error('[Oracle] Error synchronizing active companies in getPool:', syncErr);
  }

  globalThis.oraclePool = pool;
  return pool;
}

/**
 * Garante que apenas instruções de leitura (SELECT / WITH) sejam executadas pelo portal.
 */
export function assertReadOnlySql(sql: string): void {
  const withoutComments = String(sql || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\r\n]*/g, ' ')
    .trim();

  if (!/^\s*(SELECT|WITH)\b/i.test(withoutComments)) {
    throw new Error('Operação bloqueada por política de segurança Read-Only: apenas consultas SELECT são permitidas.');
  }

  const withoutStringLiterals = withoutComments.replace(/'(?:''|[^'])*'/g, "''");
  if (/\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|GRANT|REVOKE|MERGE|CREATE)\b/i.test(withoutStringLiterals)) {
    throw new Error('Operação bloqueada por política de segurança Read-Only: apenas consultas SELECT são permitidas.');
  }
}

export function normalizeRowKeys(rows: any[] | undefined): any[] {
  if (!rows || !Array.isArray(rows)) return [];
  return rows.map(row => {
    if (!row || typeof row !== 'object') return row;
    const cleanRow: Record<string, any> = {};
    for (const [k, v] of Object.entries(row)) {
      let cleanKey = k.replace(/"/g, '').trim();
      if (cleanKey === 'CÃ“DIGO' || cleanKey === 'CODIGO' || cleanKey === 'CD_DOCUMENTO') {
        cleanKey = 'CÓDIGO';
      } else if (cleanKey === 'ÃšLTIMO USO' || cleanKey === 'ULTIMO USO' || cleanKey === 'LTIMO USO') {
        cleanKey = 'ÚLTIMO USO';
      } else if (cleanKey === 'NM_TITULO' || cleanKey === 'DS_DOCUMENTO') {
        cleanKey = 'NOME';
      }
      cleanRow[cleanKey] = v;
    }
    return cleanRow;
  });
}

export async function executeQuery(
  connection: DbConnection, 
  sql: string, 
  binds: Record<string, unknown> | unknown[] = {},
  options?: { ttlSeconds?: number, forceRefresh?: boolean, periodDays?: number, period?: PeriodFilter }
): Promise<any[]> {
  assertReadOnlySql(sql);

  const periodInput = options?.period ?? options?.periodDays ?? DEFAULT_PERIOD_DAYS;
  const periodSql = applyPeriodMacro(sql, periodInput);

  if (isDemoConnection(connection)) {
    return executeDemoQuery(periodSql, binds);
  }
  let conn;
  try {
    if (!periodSql) {
      throw new Error('A query SQL fornecida é nula ou indefinida. Verifique o arquivo storage.json.');
    }

    const pool = await getPool(connection);

    // Process SQL Macros for dynamic hospitals
    let finalSql = periodSql;
    const data = await getData();
    
    // Mescla os dados do banco (pool) com as preferências de ativação/siglas do storage.json
    const dbHospitals = pool.activeHospitals || [];
    let activeHospitals: HospitalMapping[] = [];
    const configuredMappings = data.hospitalsMapping || [];
    const hasConfigured = configuredMappings.length > 0;

    if (dbHospitals.length > 0) {
      activeHospitals = dbHospitals.map((dbH, idx) => {
        const match = configuredMappings.find(h => h.id === dbH.id);
        const sigla = (match?.sigla && match.sigla.trim()) ? match.sigla.trim() : (dbH.sigla || generateAcronym(dbH.nome));
        // Se já existem configurações salvas no storage, só ativa o que estiver com ativo === true
        const ativo = match ? Boolean(match.ativo) : (!hasConfigured && idx === 0);
        return {
          id: dbH.id,
          nome: dbH.nome,
          sigla,
          ativo
        };
      }).filter(h => h.ativo);
    } else {
      activeHospitals = configuredMappings.filter(h => h.ativo).map(h => ({
        ...h,
        sigla: (h.sigla && h.sigla.trim()) ? h.sigla.trim() : generateAcronym(h.nome)
      }));
    }
    
    // Legacy support for older variables if any still exist
    if (finalSql.includes(':EMPRESAS_ATIVAS')) {
      const idsString = activeHospitals.length > 0 ? activeHospitals.map((h: HospitalMapping) => h.id).join(', ') : '-1';
      finalSql = finalSql.replace(/:EMPRESAS_ATIVAS/g, idsString);
    }
    if (finalSql.includes(':DECODE_EMPRESAS')) {
      const decodeSequence = activeHospitals.length > 0 ? activeHospitals.map((h: HospitalMapping) => `${h.id}, '${h.sigla}'`).join(', ') : "0, 'N/A'";
      finalSql = finalSql.replace(/:DECODE_EMPRESAS/g, decodeSequence);
    }

    const decodeSnippet = activeHospitals.flatMap((h: HospitalMapping) => [h.id, `'${h.sigla}'`]).join(',');

    // Parameterized DYNAMIC_HOSPITALS_DECODE(col) macro
    const decodeParamRegex = /\/\*\s*DYNAMIC_HOSPITALS_DECODE\(([^)]+)\)\s*\*\//gi;
    finalSql = finalSql.replace(decodeParamRegex, (match, col) => {
      return decodeSnippet ? `Decode(${col}, ${decodeSnippet})` : "'NO_HOSPITALS'";
    });

    // New DYNAMIC_HOSPITALS_* macros
    if (finalSql.includes('/* DYNAMIC_HOSPITALS_PIVOT */')) {
      const pivotSnippet = activeHospitals.map((h: HospitalMapping) => `MAX(CASE WHEN CD_MULTI_EMPRESA = ${h.id} THEN '1' ELSE '0' END) AS "${h.sigla}"`).join(', ');
      // If no active hospitals, we still need a valid column for Oracle
      finalSql = finalSql.replace(/\/\* DYNAMIC_HOSPITALS_PIVOT \*\//g, pivotSnippet || "'1' AS \"NO_HOSPITALS\"");
    }
    
    if (finalSql.includes('/* DYNAMIC_HOSPITALS_DECODE */')) {
      // If no active hospitals, default to 'NO_HOSPITALS'
      finalSql = finalSql.replace(/\/\*\s*DYNAMIC_HOSPITALS_DECODE\s*\*\/(?:\s*AS\s+EMPRESA)?/gi, decodeSnippet ? `Decode(NVL(PA.CD_MULTI_EMPRESA, PAE.CD_MULTI_EMPRESA),${decodeSnippet}) AS EMPRESA` : "'NO_HOSPITALS' AS EMPRESA");
    }
    
    if (finalSql.includes('/* DYNAMIC_HOSPITALS_IN */')) {
      const inSnippet = activeHospitals.map((h: HospitalMapping) => h.id).join(', ');
      // IN () is invalid in Oracle. We must provide at least one value. '-1' or 'NULL' works if no IDs exist.
      finalSql = finalSql.replace(/\/\* DYNAMIC_HOSPITALS_IN \*\//g, inSnippet || "-1");
    }

    // Remove ponto e vírgula final se houver
    const cleanSql = finalSql.trim().replace(/;$/, '');

    // Verifica o cache DEPOIS das macros para garantir que mudanças de empresas reflitam na chave de cache
    const cacheKey = generateCacheKey(connection.id, cleanSql, binds);
    if (options?.ttlSeconds && options.ttlSeconds > 0 && !options?.forceRefresh) {
      const cached = queryCache.get<any[]>(cacheKey);
      if (cached !== undefined) {
        console.log(`[Oracle Cache Hit] Returning cached result for query.`);
        return cached;
      }
    }

    conn = await pool.getConnection();

    const oracledb = await loadOracleDb();
    const start = Date.now();
    const result = await conn.execute(cleanSql, binds, {
      outFormat: oracledb.OUT_FORMAT_OBJECT,
      prefetchRows: 100,
      fetchArraySize: 100,
    });
    const elapsed = Date.now() - start;

    if (elapsed > 5000) {
      console.warn(`[Oracle] Slow query (${elapsed}ms): ${cleanSql.substring(0, 100)}...`);
    }

    const rows = normalizeRowKeys(result.rows as any[]);

    // Save to cache if requested
    if (options?.ttlSeconds && options.ttlSeconds > 0) {
      queryCache.set(cacheKey, rows, options.ttlSeconds);
    }

    return rows;
  } catch (err) {
    console.error('[Oracle] Database error:', err);
    // Se a sessão foi morta ou a conexão caiu, limpa o pool para que a próxima tentativa abra conexões limpas
    const errMsg = String((err as any)?.message || '');
    if (
      errMsg.includes('ORA-00028') ||
      errMsg.includes('ORA-28') ||
      errMsg.includes('DPI-1080') ||
      errMsg.includes('ORA-03113') ||
      errMsg.includes('ORA-03114') ||
      errMsg.includes('NJS-003')
    ) {
      console.warn('[Oracle] Sessão ou conexão morta identificada. Resetando o pool de conexões...');
      if (globalThis.oraclePool) {
        try {
          await globalThis.oraclePool.close(2);
        } catch {
          // ignore
        }
        globalThis.oraclePool = undefined;
      }
    }
    throw err;
  } finally {
    if (conn) {
      try {
        await conn.close();
      } catch (err) {
        console.error('[Oracle] Error returning connection to pool:', err);
      }
    }
  }
}

export async function testConnection(connection: DbConnection) {
  if (isDemoConnection(connection)) {
    return { success: true };
  }
  await initOracle();
  let conn;
  try {
    const oracledb = await loadOracleDb();
    const connectString = normalizeConnectString(connection.connectString);
    const decryptedPassword = decrypt(connection.password || '');
    conn = await oracledb.getConnection({
      user: connection.user,
      password: decryptedPassword,
      connectString: connectString,
    });
    return { success: true };
  } catch (err) {
    const error = err as Error;
    return { success: false, error: error.message };
  } finally {
    if (conn) {
      try {
        await conn.close();
      } catch {}
    }
  }
}

/** Retorna o status atual do pool para o healthcheck da Sidebar */
export function getPoolStatus(): { active: boolean; alias?: string; poolMin?: number; poolMax?: number } {
  if (!globalThis.oraclePool) {
    return { active: false };
  }
  const pool = globalThis.oraclePool;
  return {
    active: true,
    alias: pool.currentAlias,
    poolMin: pool.poolMin,
    poolMax: pool.poolMax,
  };
}

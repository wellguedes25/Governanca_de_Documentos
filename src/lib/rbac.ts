export type UserRole = 'ADMIN' | 'AUDITOR_LGPD' | 'ANALISTA' | 'VISUALIZADOR';

export const ALL_USER_ROLES: UserRole[] = [
  'ADMIN',
  'AUDITOR_LGPD',
  'ANALISTA',
  'VISUALIZADOR',
];

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Administrador',
  AUDITOR_LGPD: 'Auditor LGPD / DPO',
  ANALISTA: 'Analista Clínico',
  VISUALIZADOR: 'Visualizador (Somente Leitura)',
};

export function normalizeUserRole(raw: unknown, fallback: UserRole = 'ANALISTA'): UserRole {
  const val = String(raw ?? '').trim().toUpperCase();
  if (val === 'ADMIN') return 'ADMIN';
  if (val === 'AUDITOR_LGPD') return 'AUDITOR_LGPD';
  if (val === 'ANALISTA') return 'ANALISTA';
  if (val === 'VISUALIZADOR') return 'VISUALIZADOR';
  return fallback;
}

export function canAccessAdmin(role: UserRole | null | undefined): boolean {
  return role === 'ADMIN';
}

export function canAccessAuditLogs(role: UserRole | null | undefined): boolean {
  return role === 'ADMIN' || role === 'AUDITOR_LGPD';
}

export function canViewClinicalText(role: UserRole | null | undefined): boolean {
  return role === 'ADMIN' || role === 'AUDITOR_LGPD' || role === 'ANALISTA';
}

export function canMutateOperational(role: UserRole | null | undefined): boolean {
  return role === 'ADMIN' || role === 'ANALISTA';
}

function parseGroupEnvList(envValue: string | undefined): string[] {
  if (!envValue) return [];
  return envValue
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function extractGroupNames(rawGroup: string): string[] {
  const normalized = String(rawGroup || '').trim().toLowerCase();
  if (!normalized) return [];
  const results = [normalized];
  const cnMatch = normalized.match(/^cn=([^,]+)/i);
  if (cnMatch && cnMatch[1]) {
    results.push(cnMatch[1].trim());
  }
  return results;
}

export function mapCorporateGroupsToRole(groups: string[]): UserRole {
  const adminGroups = parseGroupEnvList(process.env.SSO_GROUP_ADMIN);
  const auditorGroups = parseGroupEnvList(process.env.SSO_GROUP_AUDITOR_LGPD);
  const analystGroups = parseGroupEnvList(process.env.SSO_GROUP_ANALISTA);
  const defaultRole = normalizeUserRole(process.env.SSO_DEFAULT_ROLE, 'VISUALIZADOR');

  const normalizedCandidates = new Set<string>();
  for (const g of groups || []) {
    for (const token of extractGroupNames(g)) {
      normalizedCandidates.add(token);
    }
  }

  if (adminGroups.some((g) => normalizedCandidates.has(g))) {
    return 'ADMIN';
  }
  if (auditorGroups.some((g) => normalizedCandidates.has(g))) {
    return 'AUDITOR_LGPD';
  }
  if (analystGroups.some((g) => normalizedCandidates.has(g))) {
    return 'ANALISTA';
  }
  return defaultRole;
}

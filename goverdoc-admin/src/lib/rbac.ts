export const ADMIN_ROLES = ['SUPER_ADMIN', 'COMERCIAL', 'IMPLANTACAO', 'LEITURA'] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  COMERCIAL: 'Comercial',
  IMPLANTACAO: 'Implantação',
  LEITURA: 'Leitura',
};

export const ADMIN_ROLE_DESCRIPTIONS: Record<AdminRole, string> = {
  SUPER_ADMIN: 'Controle total: equipe, chaves Ed25519, licenças anuais, revogação e releases GHCR.',
  COMERCIAL: 'Cadastra hospitais, emite licenças POC (até 30 dias) e baixa Kits POC.',
  IMPLANTACAO: 'Baixa Kits de implantação, acessa tokens GHCR e valida tokens em suporte.',
  LEITURA: 'Acompanha contratos, vencimentos e trilha de auditoria sem realizar alterações.',
};

export function normalizeAdminRole(role?: string | null): AdminRole {
  const upper = String(role || '').trim().toUpperCase();
  if (upper === 'SUPER_ADMIN' || upper === 'COMERCIAL' || upper === 'IMPLANTACAO' || upper === 'LEITURA') {
    return upper;
  }
  return 'LEITURA';
}

export function canManageTeam(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN';
}

export function canManageKeys(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN';
}

export function canManageReleases(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN';
}

export function canManageTokens(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN';
}

export function canReadTokens(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN' || role === 'IMPLANTACAO' || role === 'COMERCIAL';
}

export function canEditCustomers(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN' || role === 'COMERCIAL';
}

export function canDeleteCustomers(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN';
}

export function canIssueLicense(role: AdminRole, licenseType: 'POC' | 'ANUAL', days: number): boolean {
  if (role === 'SUPER_ADMIN') return true;
  if (role === 'COMERCIAL') {
    return licenseType === 'POC' && days >= 1 && days <= 30;
  }
  return false;
}

export function canRevokeLicense(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN';
}

export function canDownloadKit(role: AdminRole): boolean {
  return role === 'SUPER_ADMIN' || role === 'COMERCIAL' || role === 'IMPLANTACAO';
}

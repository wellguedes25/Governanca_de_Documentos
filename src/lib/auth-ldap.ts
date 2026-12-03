import { Client } from 'ldapts';
import { mapCorporateGroupsToRole, type UserRole } from '@/lib/rbac';

export interface LdapAuthResult {
  found: boolean;
  authenticated: boolean;
  user?: {
    id: string;
    username: string;
    name: string;
    role: UserRole;
    groups: string[];
  };
}

export function isLdapEnabled(): boolean {
  return (
    process.env.LDAP_ENABLED === 'true' &&
    Boolean((process.env.LDAP_URL || '').trim()) &&
    Boolean((process.env.LDAP_BASE_DN || '').trim())
  );
}

/**
 * Escapa caracteres especiais conforme RFC 4515 para evitar LDAP Injection
 */
export function escapeLdapFilterValue(input: string): string {
  return String(input || '').replace(/[\\*()\0]/g, (ch) => {
    const code = ch.charCodeAt(0).toString(16).padStart(2, '0');
    return `\\${code}`;
  });
}

function getValidatedLdapUrl(): string {
  const url = (process.env.LDAP_URL || '').trim();
  if (!url) throw new Error('LDAP_URL não configurada.');

  if (
    process.env.NODE_ENV === 'production' &&
    !url.toLowerCase().startsWith('ldaps://') &&
    process.env.LDAP_ALLOW_INSECURE !== 'true'
  ) {
    throw new Error(
      'Em produção, LDAP_URL deve usar ldaps:// (TLS). Defina LDAP_ALLOW_INSECURE=true apenas se estiver em rede isolada.'
    );
  }
  return url;
}

export async function authenticateLdapUser(
  username: string,
  password: string
): Promise<LdapAuthResult> {
  const cleanUser = String(username || '').trim();
  if (!cleanUser || !password) {
    return { found: false, authenticated: false };
  }

  const url = getValidatedLdapUrl();
  const baseDn = (process.env.LDAP_BASE_DN || '').trim();
  const bindDn = (process.env.LDAP_BIND_DN || '').trim();
  const bindPassword = process.env.LDAP_BIND_PASSWORD || '';
  const filterTemplate =
    (process.env.LDAP_USER_FILTER || '').trim() ||
    '(&(objectClass=user)(sAMAccountName={{username}}))';

  const escapedUser = escapeLdapFilterValue(cleanUser);
  const filter = filterTemplate.replace(/\{\{username\}\}/g, escapedUser);

  const rejectUnauthorized = process.env.LDAP_TLS_REJECT_UNAUTHORIZED !== 'false';
  const tlsOptions = url.toLowerCase().startsWith('ldaps://')
    ? { rejectUnauthorized }
    : undefined;

  const serviceClient = new Client({
    url,
    timeout: 8000,
    connectTimeout: 8000,
    tlsOptions,
  });

  let userDn = '';
  let displayName = cleanUser;
  let groups: string[] = [];

  try {
    if (bindDn) {
      await serviceClient.bind(bindDn, bindPassword);
    }

    const { searchEntries } = await serviceClient.search(baseDn, {
      scope: 'sub',
      filter,
      attributes: ['dn', 'cn', 'displayName', 'sAMAccountName', 'memberOf'],
      sizeLimit: 2,
    });

    if (!searchEntries || searchEntries.length === 0) {
      return { found: false, authenticated: false };
    }

    const entry = searchEntries[0];
    userDn = String(entry.dn || '');
    if (!userDn) {
      return { found: false, authenticated: false };
    }

    const rawDisplay = entry.displayName || entry.cn || cleanUser;
    displayName = Array.isArray(rawDisplay) ? String(rawDisplay[0]) : String(rawDisplay);

    const rawMemberOf = entry.memberOf;
    if (Array.isArray(rawMemberOf)) {
      groups = rawMemberOf.map((g) => String(g)).filter(Boolean);
    } else if (typeof rawMemberOf === 'string' && rawMemberOf.trim()) {
      groups = [rawMemberOf.trim()];
    }
  } finally {
    try {
      await serviceClient.unbind();
    } catch {
      // ignore unbind errors
    }
  }

  const userClient = new Client({
    url,
    timeout: 8000,
    connectTimeout: 8000,
    tlsOptions,
  });

  try {
    await userClient.bind(userDn, password);
    const normalizedUsername = cleanUser.toLowerCase();
    const role = mapCorporateGroupsToRole(groups);
    return {
      found: true,
      authenticated: true,
      user: {
        id: `ldap:${normalizedUsername}`,
        username: normalizedUsername,
        name: displayName,
        role,
        groups,
      },
    };
  } catch {
    return { found: true, authenticated: false };
  } finally {
    try {
      await userClient.unbind();
    } catch {
      // ignore unbind errors
    }
  }
}

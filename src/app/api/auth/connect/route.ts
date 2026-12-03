import { NextResponse } from 'next/server';
import { getData, saveData } from '@/lib/storage';
import { testConnection, resetOraclePool } from '@/lib/oracle';
import { clearQueryCache } from '@/lib/cache';
import { createSessionToken, SESSION_COOKIE_NAME, SESSION_DURATION_MS } from '@/lib/session';
import { formatDatabaseError } from '@/lib/error-formatter';
import { isDemoConnection, DEMO_CONNECTION, DEMO_CONNECTION_ID } from '@/lib/demo-mock';
import { encrypt } from '@/lib/encryption';
import { authenticateUser, verifyUserTotp } from '@/lib/users';
import { getServerSession } from '@/lib/auth-guard';
import { extractClientIp, recordAuditLog } from '@/lib/audit-log';
import { getOidcProviderName, isOidcEnabled } from '@/lib/auth-oidc';
import { authenticateLdapUser, isLdapEnabled } from '@/lib/auth-ldap';
import type { UserRole } from '@/lib/rbac';
import {
  buildLoginRateLimitKey,
  checkLoginRateLimit,
  recordFailedLogin,
  clearLoginAttempts,
} from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function isDemoModeEnabled(): boolean {
  const flag = process.env.ENABLE_DEMO_MODE;
  if (flag === 'true') return true;
  if (flag === 'false') return false;
  return process.env.NODE_ENV !== 'production';
}

function rateLimitedResponse(retryAfterSeconds: number): NextResponse {
  return NextResponse.json(
    {
      error: `Muitas tentativas de autenticação falhas. Tente novamente em ${Math.ceil(retryAfterSeconds / 60)} minuto(s).`,
      code: 'RATE_LIMITED',
      retryAfterSeconds,
    },
    {
      status: 429,
      headers: { 'Retry-After': String(retryAfterSeconds) },
    }
  );
}

type CredentialCheckResult =
  | {
      ok: true;
      provider: 'LOCAL' | 'LDAP';
      user: {
        id: string;
        username: string;
        name: string;
        role: UserRole;
        mustChangePassword?: boolean;
        totpEnabled?: boolean;
      };
      groups?: string[];
    }
  | {
      ok: false;
      requiresTotp?: boolean;
      reason: string;
      message: string;
    };

async function authenticateCredentials(
  usernameRaw: unknown,
  passwordRaw: unknown,
  totpCodeRaw?: unknown
): Promise<CredentialCheckResult> {
  const username = String(usernameRaw || '').trim();
  const password = String(passwordRaw || '');
  const totpCode = String(totpCodeRaw || '').trim();

  if (!username || !password) {
    return {
      ok: false,
      reason: 'MISSING_CREDENTIALS',
      message: 'Usuário ou senha inválidos, ou conta inativa.',
    };
  }

  if (isLdapEnabled() && username.toLowerCase() !== 'admin') {
    try {
      const ldapRes = await authenticateLdapUser(username, password);
      if (ldapRes.found) {
        if (!ldapRes.authenticated || !ldapRes.user) {
          return {
            ok: false,
            reason: 'LDAP_INVALID_CREDENTIALS',
            message: 'Credenciais inválidas no Active Directory / LDAP.',
          };
        }
        return {
          ok: true,
          provider: 'LDAP',
          user: {
            id: ldapRes.user.id,
            username: ldapRes.user.username,
            name: ldapRes.user.name,
            role: ldapRes.user.role,
            mustChangePassword: false,
            totpEnabled: false,
          },
          groups: ldapRes.user.groups,
        };
      }
    } catch (ldapErr) {
      console.error('[Auth/LDAP] Erro ao consultar Active Directory:', ldapErr);
    }
  }

  const authUser = await authenticateUser(username, password);
  if (!authUser) {
    return {
      ok: false,
      reason: 'INVALID_CREDENTIALS',
      message: 'Usuário ou senha inválidos, ou conta inativa.',
    };
  }

  if (authUser.totpEnabled) {
    if (!totpCode) {
      return {
        ok: false,
        requiresTotp: true,
        reason: 'TOTP_REQUIRED',
        message: 'Informe o código 2FA (6 dígitos) do aplicativo autenticador.',
      };
    }

    const validTotp = await verifyUserTotp(authUser.username, totpCode);
    if (!validTotp) {
      return {
        ok: false,
        requiresTotp: true,
        reason: 'INVALID_TOTP',
        message: 'Código 2FA inválido ou expirado.',
      };
    }
  }

  return {
    ok: true,
    provider: 'LOCAL',
    user: authUser,
  };
}

export async function GET() {
  try {
    const [data, session] = await Promise.all([getData(), getServerSession()]);
    const isAuthenticated = Boolean(session);

    const connectionsList = (data.connections || []).map((conn) => {
      const base = {
        id: conn.id,
        name: conn.name,
        isDemo: isDemoConnection(conn),
      };
      if (!isAuthenticated) {
        return base;
      }
      const hostDisplay = conn.connectString ? conn.connectString.split('/')[0] : 'Oracle Host';
      return {
        ...base,
        user: conn.user,
        host: hostDisplay,
      };
    });

    return NextResponse.json({
      connections: connectionsList,
      defaultActiveId: data.activeConnectionId || connectionsList[0]?.id || null,
      demoEnabled: isDemoModeEnabled(),
      oidcEnabled: isOidcEnabled(),
      oidcProviderName: getOidcProviderName(),
      ldapEnabled: isLdapEnabled(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();

    if (body.action === 'DEMO_ACCESS') {
      if (!isDemoModeEnabled()) {
        return NextResponse.json(
          { error: 'O Modo Demonstração (Sandbox) está desabilitado neste ambiente de produção.' },
          { status: 403 }
        );
      }

      const docVersion: 'V2' | 'V3' = body.version === 'V2' ? 'V2' : 'V3';
      try {
        const data = await getData();
        if (data.activeConnectionId !== DEMO_CONNECTION_ID) {
          data.activeConnectionId = DEMO_CONNECTION_ID;
          await saveData(data);
          clearQueryCache();
          await resetOraclePool();
        }
      } catch (persistErr) {
        console.warn('[Auth/Connect] Aviso ao persistir modo sandbox em storage:', persistErr);
      }

      const token = await createSessionToken({
        userId: 'usr-demo-guest',
        username: 'visitante',
        userName: 'Visitante Demo',
        role: 'ANALISTA',
        connectionId: DEMO_CONNECTION_ID,
        connectionName: DEMO_CONNECTION.name,
        version: docVersion,
      });

      const response = NextResponse.json({
        success: true,
        user: {
          id: 'usr-demo-guest',
          username: 'visitante',
          name: 'Visitante Demo',
          role: 'ANALISTA',
        },
        connection: {
          id: DEMO_CONNECTION_ID,
          name: DEMO_CONNECTION.name,
        },
        version: docVersion,
      });

      response.cookies.set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: Math.floor(SESSION_DURATION_MS / 1000),
      });

      return response;
    }

    if (body.action === 'LOGIN') {
      const rlKey = buildLoginRateLimitKey(request, body.username);
      const clientIp = extractClientIp(request);
      const limit = checkLoginRateLimit(rlKey);
      if (!limit.allowed) {
        return rateLimitedResponse(limit.retryAfterSeconds);
      }

      const authResult = await authenticateCredentials(
        body.username,
        body.password,
        body.totpCode
      );

      if (!authResult.ok) {
        if (authResult.reason === 'TOTP_REQUIRED') {
          return NextResponse.json(
            {
              success: false,
              requiresTotp: true,
              error: authResult.message,
            },
            { status: 401 }
          );
        }

        const failed = recordFailedLogin(rlKey);
        await recordAuditLog({
          username: String(body.username || 'desconhecido'),
          ipAddress: clientIp,
          action: 'LOGIN_FAIL',
          resourceType: 'AUTH',
          resourceRef: 'LOGIN',
          reason: !failed.allowed ? 'RATE_LIMITED' : authResult.reason,
        });
        if (!failed.allowed) {
          return rateLimitedResponse(failed.retryAfterSeconds);
        }
        return NextResponse.json(
          {
            success: false,
            requiresTotp: Boolean(authResult.requiresTotp),
            error: authResult.message,
          },
          { status: 401 }
        );
      }

      clearLoginAttempts(rlKey);
      await recordAuditLog({
        userId: authResult.user.id,
        username: authResult.user.username,
        role: authResult.user.role,
        ipAddress: clientIp,
        action: 'LOGIN',
        resourceType: 'AUTH',
        resourceRef: 'LOGIN_PRECHECK',
        metadata: { authProvider: authResult.provider },
      });
      return NextResponse.json({
        success: true,
        provider: authResult.provider,
        user: {
          id: authResult.user.id,
          username: authResult.user.username,
          name: authResult.user.name,
          role: authResult.user.role,
          mustChangePassword: Boolean(authResult.user.mustChangePassword),
        },
      });
    }

    if (body.action === 'CREATE_CONNECTION') {
      const rlKey = buildLoginRateLimitKey(request, body.authUsername);
      const limit = checkLoginRateLimit(rlKey);
      if (!limit.allowed) {
        return rateLimitedResponse(limit.retryAfterSeconds);
      }

      const authUser = await authenticateUser(body.authUsername, body.authPassword);
      if (!authUser) {
        const failed = recordFailedLogin(rlKey);
        if (!failed.allowed) {
          return rateLimitedResponse(failed.retryAfterSeconds);
        }
        return NextResponse.json(
          { error: 'Autenticação de usuário necessária para cadastrar conexões.' },
          { status: 401 }
        );
      }
      clearLoginAttempts(rlKey);

      if (authUser.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Apenas administradores podem cadastrar novas conexões Oracle.' },
          { status: 403 }
        );
      }

      const name = String(body.name || '').trim();
      const user = String(body.user || '').trim();
      const password = String(body.password || '');
      const connectString = String(body.connectString || '').trim();

      if (!name || !user || !password || !connectString) {
        return NextResponse.json(
          { error: 'Preencha Nome, Usuário, Senha e Connect String para cadastrar a conexão.' },
          { status: 400 }
        );
      }

      const data = await getData();
      const newConn = {
        id: `conn-${Date.now()}`,
        name,
        user,
        password: encrypt(password),
        connectString,
      };

      data.connections = [...(data.connections || []), newConn];
      data.activeConnectionId = newConn.id;
      await saveData(data);

      const hostDisplay = newConn.connectString.split('/')[0] || 'Oracle Host';
      return NextResponse.json({
        success: true,
        connection: {
          id: newConn.id,
          name: newConn.name,
          user: newConn.user,
          host: hostDisplay,
          isDemo: false,
        },
      });
    }

    const { connectionId, version, username, password, totpCode } = body;

    const rlKey = buildLoginRateLimitKey(request, username);
    const clientIp = extractClientIp(request);
    const limit = checkLoginRateLimit(rlKey);
    if (!limit.allowed) {
      return rateLimitedResponse(limit.retryAfterSeconds);
    }

    const authResult = await authenticateCredentials(username, password, totpCode);
    if (!authResult.ok) {
      if (authResult.reason === 'TOTP_REQUIRED') {
        return NextResponse.json(
          {
            success: false,
            requiresTotp: true,
            error: authResult.message,
          },
          { status: 401 }
        );
      }

      const failed = recordFailedLogin(rlKey);
      await recordAuditLog({
        username: String(username || 'desconhecido'),
        ipAddress: clientIp,
        action: 'LOGIN_FAIL',
        resourceType: 'AUTH',
        resourceRef: String(connectionId || 'CONNECT'),
        reason: !failed.allowed ? 'RATE_LIMITED' : authResult.reason,
      });
      if (!failed.allowed) {
        return rateLimitedResponse(failed.retryAfterSeconds);
      }
      return NextResponse.json(
        {
          success: false,
          requiresTotp: Boolean(authResult.requiresTotp),
          error: authResult.message,
        },
        { status: 401 }
      );
    }
    clearLoginAttempts(rlKey);

    if (!connectionId) {
      return NextResponse.json({ error: 'Nenhuma conexão foi selecionada.' }, { status: 400 });
    }

    const docVersion: 'V2' | 'V3' = version === 'V2' ? 'V2' : 'V3';
    const data = await getData();
    const connection = data.connections.find((c) => c.id === connectionId);

    if (!connection) {
      return NextResponse.json({ error: 'Conexão informada não foi encontrada no cadastro.' }, { status: 404 });
    }

    // Executa handshake de teste de conexão com o banco Oracle
    console.log(`[Auth/Connect] Validando conexão com o Oracle: ${connection.name} (${connection.connectString})...`);
    const testResult = await testConnection(connection);

    if (!testResult.success) {
      console.warn(`[Auth/Connect] Falha ao testar conexão ${connection.name}:`, testResult.error);
      const friendly = formatDatabaseError(testResult.error);
      return NextResponse.json(
        {
          success: false,
          error: friendly.message,
          friendlyError: friendly,
        },
        { status: 502 }
      );
    }

    // Se OK, define como conexão ativa
    let changed = false;
    if (data.activeConnectionId !== connection.id) {
      data.activeConnectionId = connection.id;
      changed = true;
    }

    // Se o storage tiver apenas hospitais de demonstração (901, 902), limpa para o banco real carregar suas empresas
    const hasOnlyDemoHospitals =
      (data.hospitalsMapping || []).length > 0 &&
      (data.hospitalsMapping || []).every((h) => h.id === 901 || h.id === 902);
    if (hasOnlyDemoHospitals) {
      data.hospitalsMapping = [];
      changed = true;
    }

    if (changed) {
      await saveData(data);
      clearQueryCache();
      await resetOraclePool();
    }

    const mustChangePassword = Boolean(authResult.user.mustChangePassword);

    // Cria o token assinado de sessão com os dados do usuário autenticado
    const token = await createSessionToken({
      userId: authResult.user.id,
      username: authResult.user.username,
      userName: authResult.user.name,
      role: authResult.user.role,
      connectionId: connection.id,
      connectionName: connection.name,
      version: docVersion,
      mustChangePassword,
    });

    const response = NextResponse.json({
      success: true,
      user: {
        id: authResult.user.id,
        username: authResult.user.username,
        name: authResult.user.name,
        role: authResult.user.role,
        mustChangePassword,
      },
      connection: {
        id: connection.id,
        name: connection.name,
      },
      version: docVersion,
    });

    // Define cookie HttpOnly persistente
    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: Math.floor(SESSION_DURATION_MS / 1000),
    });

    await recordAuditLog({
      userId: authResult.user.id,
      username: authResult.user.username,
      role: authResult.user.role,
      ipAddress: clientIp,
      action: 'LOGIN',
      resourceType: 'AUTH',
      resourceRef: `CONN:${connection.id}|${docVersion}`,
      metadata: {
        connectionName: connection.name,
        version: docVersion,
        authProvider: authResult.provider,
        groups: authResult.groups,
      },
    });

    return response;
  } catch (err: unknown) {
    console.error('[Auth/Connect] Erro interno:', err);
    const friendly = formatDatabaseError(err);
    return NextResponse.json(
      {
        success: false,
        error: friendly.message,
        friendlyError: friendly,
      },
      { status: 500 }
    );
  }
}

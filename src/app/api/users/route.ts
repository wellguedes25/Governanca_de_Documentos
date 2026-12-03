import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth-guard';
import { createUser, deleteUser, getPublicUsers, updateUser } from '@/lib/users';
import { normalizeUserRole } from '@/lib/rbac';
import { extractClientIp, recordAuditLog } from '@/lib/audit-log';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  return NextResponse.json({ users: await getPublicUsers() });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    const user = await createUser({
      username: body.username,
      name: body.name,
      password: body.password,
      role: normalizeUserRole(body.role, 'ANALISTA'),
      active: body.active !== undefined ? Boolean(body.active) : true,
    });

    await recordAuditLog({
      userId: auth.session.userId,
      username: auth.session.username,
      role: auth.session.role,
      ipAddress: extractClientIp(request),
      action: 'USER_MUTATION',
      resourceType: 'USER',
      resourceRef: `CREATE:${user.username}`,
      metadata: { targetRole: user.role },
    });

    return NextResponse.json({ user, users: await getPublicUsers() }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao cadastrar usuário.';
    return NextResponse.json(
      { error: message },
      { status: 400 }
    );
  }
}

export async function PUT(request: Request) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const body = await request.json();
    if (!body.id) {
      return NextResponse.json({ error: 'ID do usuário é obrigatório.' }, { status: 400 });
    }

    const user = await updateUser(String(body.id), {
      name: body.name,
      role: body.role ? normalizeUserRole(body.role, 'ANALISTA') : undefined,
      active: body.active !== undefined ? Boolean(body.active) : undefined,
      password: body.password ? String(body.password) : undefined,
    });

    await recordAuditLog({
      userId: auth.session.userId,
      username: auth.session.username,
      role: auth.session.role,
      ipAddress: extractClientIp(request),
      action: 'USER_MUTATION',
      resourceType: 'USER',
      resourceRef: `UPDATE:${user.username}`,
      metadata: { targetRole: user.role, active: user.active, passwordChanged: Boolean(body.password) },
    });

    return NextResponse.json({ user, users: await getPublicUsers() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao atualizar usuário.';
    return NextResponse.json(
      { error: message },
      { status: 400 }
    );
  }
}

export async function DELETE(request: Request) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) {
      return NextResponse.json({ error: 'Parâmetro id é obrigatório.' }, { status: 400 });
    }

    await deleteUser(id, auth.session?.userId);
    await recordAuditLog({
      userId: auth.session.userId,
      username: auth.session.username,
      role: auth.session.role,
      ipAddress: extractClientIp(request),
      action: 'USER_MUTATION',
      resourceType: 'USER',
      resourceRef: `DELETE:${id}`,
    });
    return NextResponse.json({ users: await getPublicUsers() });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao remover usuário.';
    return NextResponse.json(
      { error: message },
      { status: 400 }
    );
  }
}

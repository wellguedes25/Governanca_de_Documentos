import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { eq } from 'drizzle-orm';
import { appUsers, ensureDatabaseReady, getDb, isDatabaseConfigured } from '@/db';
import { normalizeUserRole, type UserRole } from '@/lib/rbac';
import { decrypt, encrypt } from '@/lib/encryption';
import { verifyTotpCode } from '@/lib/totp';

export type { UserRole };

export interface AppUser {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  active: boolean;
  mustChangePassword?: boolean;
  totpEnabled?: boolean;
  totpSecret?: string | null;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export type PublicAppUser = Omit<AppUser, 'passwordHash' | 'totpSecret'>;

const TRIVIAL_PASSWORDS = new Set([
  'admin123',
  'analista123',
  '123456',
  '12345678',
  '123456789',
  'password',
  'password1',
  'qwerty123',
  'goverdoc',
  'goverdoc123',
]);

function getUsersFilePath(): string {
  return path.join(process.cwd(), 'data', 'users.json');
}

function ensureDataDir() {
  const dir = path.dirname(getUsersFilePath());
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function validateStrongPassword(password: string): void {
  if (!password || password.length < 8) {
    throw new Error('A senha deve possuir ao menos 8 caracteres.');
  }
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    throw new Error('A senha deve conter ao menos uma letra e um número.');
  }
  if (TRIVIAL_PASSWORDS.has(password.trim().toLowerCase())) {
    throw new Error('Esta senha é muito comum e não é permitida pela política de segurança.');
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;

  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

function buildSeedUsers(): AppUser[] {
  const now = new Date().toISOString();
  const envPassword = (process.env.DEFAULT_ADMIN_PASSWORD || '').trim();
  let adminPassword = envPassword;

  if (!adminPassword) {
    adminPassword = crypto.randomBytes(12).toString('base64url');
    console.warn(
      `[Users] Bootstrap inicial: usuário "admin" criado com senha aleatória temporária: ${adminPassword} (troca obrigatória após login).`
    );
  }

  return [
    {
      id: 'usr-admin-seed',
      username: 'admin',
      name: 'Administrador Goverdoc',
      role: 'ADMIN',
      active: true,
      mustChangePassword: true,
      totpEnabled: false,
      totpSecret: null,
      passwordHash: hashPassword(adminPassword),
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function readLegacyUsersFile(): AppUser[] | null {
  const filePath = getUsersFilePath();
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf-8').trim();
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    return (parsed as AppUser[]).map((u) => ({
      ...u,
      role: normalizeUserRole(u.role, 'ANALISTA'),
      totpEnabled: Boolean(u.totpEnabled),
      totpSecret: u.totpSecret ?? null,
    }));
  } catch (err) {
    console.error('[Users] Erro ao ler users.json:', err);
    return null;
  }
}

function saveUsersFile(users: AppUser[]) {
  ensureDataDir();
  fs.writeFileSync(getUsersFilePath(), JSON.stringify(users, null, 2), 'utf-8');
}

function rowToAppUser(row: typeof appUsers.$inferSelect): AppUser {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    role: normalizeUserRole(row.role, 'ANALISTA'),
    active: row.active,
    mustChangePassword: row.mustChangePassword,
    totpEnabled: Boolean(row.totpEnabled),
    totpSecret: row.totpSecret ?? null,
    passwordHash: row.passwordHash,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getUsers(): Promise<AppUser[]> {
  if (isDatabaseConfigured()) {
    await ensureDatabaseReady();
    const db = getDb();
    const existing = await db.select().from(appUsers);
    if (existing.length > 0) {
      return existing.map(rowToAppUser);
    }

    const legacy = readLegacyUsersFile();
    const initialList = legacy && legacy.length > 0 ? legacy : buildSeedUsers();

    await db
      .insert(appUsers)
      .values(
        initialList.map((u) => ({
          id: u.id,
          username: u.username.toLowerCase(),
          name: u.name,
          role: normalizeUserRole(u.role, 'ANALISTA'),
          active: Boolean(u.active),
          mustChangePassword: Boolean(u.mustChangePassword),
          totpEnabled: Boolean(u.totpEnabled),
          totpSecret: u.totpSecret ?? null,
          passwordHash: u.passwordHash,
          createdAt: u.createdAt ? new Date(u.createdAt) : new Date(),
          updatedAt: u.updatedAt ? new Date(u.updatedAt) : new Date(),
        }))
      )
      .onConflictDoNothing();

    const seeded = await db.select().from(appUsers);
    return seeded.map(rowToAppUser);
  }

  ensureDataDir();
  const legacy = readLegacyUsersFile();
  if (!legacy) {
    const seed = buildSeedUsers();
    saveUsersFile(seed);
    return seed;
  }
  return legacy;
}

export function toPublicUser(user: AppUser): PublicAppUser {
  const { passwordHash, totpSecret, ...rest } = user;
  void passwordHash;
  void totpSecret;
  return {
    ...rest,
    totpEnabled: Boolean(rest.totpEnabled),
  };
}

export async function getPublicUsers(): Promise<PublicAppUser[]> {
  const users = await getUsers();
  return users.map(toPublicUser);
}

export async function authenticateUser(
  username: string,
  password: string
): Promise<PublicAppUser | null> {
  const normalized = String(username || '').trim().toLowerCase();
  if (!normalized || !password) return null;

  const users = await getUsers();
  const found = users.find((u) => u.username.toLowerCase() === normalized);
  if (!found || !found.active) return null;

  if (!verifyPassword(password, found.passwordHash)) {
    return null;
  }

  return toPublicUser(found);
}

export async function verifyUserTotp(username: string, code: string): Promise<boolean> {
  const normalized = String(username || '').trim().toLowerCase();
  if (!normalized || !code) return false;

  const users = await getUsers();
  const found = users.find((u) => u.username.toLowerCase() === normalized);
  if (!found || !found.active || !found.totpEnabled || !found.totpSecret) {
    return false;
  }

  const plainSecret = decrypt(found.totpSecret);
  return verifyTotpCode(plainSecret, code);
}

export async function enableUserTotp(
  userId: string,
  plainSecret: string,
  code: string
): Promise<PublicAppUser> {
  if (!verifyTotpCode(plainSecret, code)) {
    throw new Error('Código 2FA inválido ou expirado. Verifique o horário do dispositivo e tente novamente.');
  }

  const users = await getUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) {
    throw new Error('Usuário local não encontrado para ativar 2FA.');
  }

  const encryptedSecret = encrypt(plainSecret);
  const now = new Date();
  const updated: AppUser = {
    ...users[idx],
    totpEnabled: true,
    totpSecret: encryptedSecret,
    updatedAt: now.toISOString(),
  };

  if (isDatabaseConfigured()) {
    const db = getDb();
    await db
      .update(appUsers)
      .set({
        totpEnabled: true,
        totpSecret: encryptedSecret,
        updatedAt: now,
      })
      .where(eq(appUsers.id, userId));
    return toPublicUser(updated);
  }

  const nextList = [...users];
  nextList[idx] = updated;
  saveUsersFile(nextList);
  return toPublicUser(updated);
}

export async function disableUserTotp(userId: string): Promise<PublicAppUser> {
  const users = await getUsers();
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) {
    throw new Error('Usuário não encontrado.');
  }

  const now = new Date();
  const updated: AppUser = {
    ...users[idx],
    totpEnabled: false,
    totpSecret: null,
    updatedAt: now.toISOString(),
  };

  if (isDatabaseConfigured()) {
    const db = getDb();
    await db
      .update(appUsers)
      .set({
        totpEnabled: false,
        totpSecret: null,
        updatedAt: now,
      })
      .where(eq(appUsers.id, userId));
    return toPublicUser(updated);
  }

  const nextList = [...users];
  nextList[idx] = updated;
  saveUsersFile(nextList);
  return toPublicUser(updated);
}

export async function createUser(input: {
  username: string;
  name: string;
  password: string;
  role: UserRole;
  active?: boolean;
}): Promise<PublicAppUser> {
  const username = String(input.username || '').trim().toLowerCase();
  const name = String(input.name || '').trim();
  const password = String(input.password || '');
  const role: UserRole = normalizeUserRole(input.role, 'ANALISTA');

  if (!username || username.length < 3) {
    throw new Error('O nome de usuário deve possuir ao menos 3 caracteres.');
  }
  if (!/^[a-z0-9._-]+$/.test(username)) {
    throw new Error('O usuário deve conter apenas letras minúsculas, números, ponto, traço ou sublinhado.');
  }
  if (!name) {
    throw new Error('O nome completo é obrigatório.');
  }
  validateStrongPassword(password);

  const users = await getUsers();
  if (users.some((u) => u.username.toLowerCase() === username)) {
    throw new Error(`Já existe um usuário cadastrado com o login "${username}".`);
  }

  const now = new Date();
  const created: AppUser = {
    id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    username,
    name,
    role,
    active: input.active !== undefined ? Boolean(input.active) : true,
    mustChangePassword: false,
    totpEnabled: false,
    totpSecret: null,
    passwordHash: hashPassword(password),
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  if (isDatabaseConfigured()) {
    const db = getDb();
    await db.insert(appUsers).values({
      id: created.id,
      username: created.username,
      name: created.name,
      role: created.role,
      active: created.active,
      mustChangePassword: false,
      totpEnabled: false,
      totpSecret: null,
      passwordHash: created.passwordHash,
      createdAt: now,
      updatedAt: now,
    });
    return toPublicUser(created);
  }

  saveUsersFile([...users, created]);
  return toPublicUser(created);
}

export async function updateUser(
  id: string,
  input: {
    name?: string;
    role?: UserRole;
    active?: boolean;
    password?: string;
  }
): Promise<PublicAppUser> {
  const users = await getUsers();
  const idx = users.findIndex((u) => u.id === id);
  if (idx === -1) {
    throw new Error('Usuário não encontrado.');
  }

  const current = users[idx];
  const nextRole: UserRole = input.role ? normalizeUserRole(input.role, current.role) : current.role;
  const nextActive = input.active !== undefined ? Boolean(input.active) : current.active;

  // Impedir remoção/desativação do último administrador ativo
  if (current.role === 'ADMIN' && (nextRole !== 'ADMIN' || !nextActive)) {
    const remainingActiveAdmins = users.filter(
      (u) => u.id !== id && u.role === 'ADMIN' && u.active
    ).length;
    if (remainingActiveAdmins === 0) {
      throw new Error('Não é possível rebaixar ou desativar o único administrador ativo do sistema.');
    }
  }

  const hasPasswordUpdate = typeof input.password === 'string' && input.password.length > 0;
  if (hasPasswordUpdate) {
    validateStrongPassword(input.password!);
  }

  const now = new Date();
  const updated: AppUser = {
    ...current,
    name: input.name !== undefined ? String(input.name).trim() || current.name : current.name,
    role: nextRole,
    active: nextActive,
    mustChangePassword: hasPasswordUpdate ? false : current.mustChangePassword,
    passwordHash: hasPasswordUpdate ? hashPassword(input.password!) : current.passwordHash,
    updatedAt: now.toISOString(),
  };

  if (isDatabaseConfigured()) {
    const db = getDb();
    await db
      .update(appUsers)
      .set({
        name: updated.name,
        role: updated.role,
        active: updated.active,
        mustChangePassword: Boolean(updated.mustChangePassword),
        passwordHash: updated.passwordHash,
        updatedAt: now,
      })
      .where(eq(appUsers.id, id));
    return toPublicUser(updated);
  }

  const nextList = [...users];
  nextList[idx] = updated;
  saveUsersFile(nextList);
  return toPublicUser(updated);
}

export async function deleteUser(id: string, requesterUserId?: string): Promise<void> {
  if (requesterUserId && id === requesterUserId) {
    throw new Error('Você não pode excluir o usuário que está atualmente conectado.');
  }

  const users = await getUsers();
  const target = users.find((u) => u.id === id);
  if (!target) {
    throw new Error('Usuário não encontrado.');
  }

  if (target.role === 'ADMIN' && target.active) {
    const otherActiveAdmins = users.filter(
      (u) => u.id !== id && u.role === 'ADMIN' && u.active
    ).length;
    if (otherActiveAdmins === 0) {
      throw new Error('Não é possível excluir o único administrador ativo do sistema.');
    }
  }

  if (isDatabaseConfigured()) {
    const db = getDb();
    await db.delete(appUsers).where(eq(appUsers.id, id));
    return;
  }

  const nextList = users.filter((u) => u.id !== id);
  saveUsersFile(nextList);
}

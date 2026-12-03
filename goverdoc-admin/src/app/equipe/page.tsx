'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Plus, ShieldCheck, Trash2, Users } from 'lucide-react';
import { AdminShell, type CurrentAdminUser } from '@/components/AdminShell';
import { ADMIN_ROLES, ADMIN_ROLE_DESCRIPTIONS, canManageTeam, type AdminRole } from '@/lib/rbac';

interface TeamUser {
  id: string;
  username: string;
  name: string;
  email: string | null;
  role: AdminRole;
  active: boolean;
  totpEnabled: boolean;
}

interface AuditItem {
  id: number;
  actorUsername: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export default function EquipePage() {
  const [user, setUser] = useState<CurrentAdminUser | null>(null);
  const [team, setTeam] = useState<TeamUser[]>([]);
  const [logs, setLogs] = useState<AuditItem[]>([]);
  const [newUser, setNewUser] = useState({
    username: '',
    name: '',
    email: '',
    password: '',
    role: 'COMERCIAL' as AdminRole,
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Meu 2FA e Senha
  const [newPassword, setNewPassword] = useState('');
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpConfirmCode, setTotpConfirmCode] = useState('');

  const loadAll = useCallback(async () => {
    const [uRes, aRes] = await Promise.all([fetch('/api/users'), fetch('/api/audit?limit=80')]);
    if (uRes.ok) {
      const uj = (await uRes.json()) as { users?: TeamUser[] };
      setTeam(uj.users || []);
    }
    if (aRes.ok) {
      const aj = (await aRes.json()) as { logs?: AuditItem[] };
      setLogs(aj.logs || []);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => {
      void loadAll();
    });
  }, [loadAll]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newUser),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMsg({ ok: false, text: json.error || 'Erro ao criar usuário.' });
      return;
    }
    setNewUser({ username: '', name: '', email: '', password: '', role: 'COMERCIAL' });
    setMsg({ ok: true, text: 'Membro da equipe criado com sucesso.' });
    await loadAll();
  }

  async function handleChangeMyPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setMsg(null);
    const res = await fetch('/api/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: user.userId, password: newPassword }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMsg({ ok: false, text: json.error || 'Erro ao alterar senha.' });
      return;
    }
    setNewPassword('');
    setMsg({ ok: true, text: 'Sua senha foi atualizada.' });
  }

  async function handleSetup2fa() {
    const res = await fetch('/api/users/2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'setup' }),
    });
    if (res.ok) {
      const json = (await res.json()) as { secret: string; otpauthUri: string };
      setTotpSetup(json);
    }
  }

  async function handleConfirm2fa(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/users/2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'confirm', code: totpConfirmCode }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setMsg({ ok: false, text: json.error || 'Código inválido.' });
      return;
    }
    setTotpSetup(null);
    setTotpConfirmCode('');
    setMsg({ ok: true, text: '2FA TOTP ativado para sua conta!' });
    await loadAll();
  }

  async function handleDeleteUser(id: string, username: string) {
    if (!confirm(`Remover usuário "${username}"?`)) return;
    const res = await fetch(`/api/users?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) await loadAll();
  }

  const isTeamAdmin = user ? canManageTeam(user.role) : false;

  return (
    <AdminShell onUserLoaded={setUser}>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <Users className="h-6 w-6 text-lime-400" />
          Equipe RBAC, 2FA & Auditoria
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Controle de acesso por perfil (Super Admin, Comercial, Implantação, Leitura) e histórico imutável.
        </p>
      </div>

      {msg && (
        <div
          className={`mb-4 rounded-lg border px-4 py-2 text-xs ${
            msg.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        {/* Minha conta: senha + 2FA */}
        <div className="rounded-xl border border-slate-800 bg-[#0d131d] p-5 space-y-5">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-lime-400" />
            Minha Segurança (Senha & 2FA TOTP)
          </h2>

          <form onSubmit={handleChangeMyPassword} className="flex gap-2">
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Nova senha forte (mín. 8 caract. + número)"
              className="flex-1 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs cursor-pointer"
            >
              Alterar Senha
            </button>
          </form>

          <div className="border-t border-slate-800 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-300">Autenticação em 2 Fatores (Google Authenticator / Authy)</span>
              <button
                type="button"
                onClick={() => void handleSetup2fa()}
                className="px-3 py-1.5 rounded-lg bg-lime-400 text-slate-950 font-bold text-xs cursor-pointer inline-flex items-center gap-1"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Configurar 2FA
              </button>
            </div>

            {totpSetup && (
              <form onSubmit={handleConfirm2fa} className="mt-3 p-3 rounded-lg bg-slate-900 border border-slate-700 space-y-2 text-xs">
                <div className="text-slate-300">
                  Chave secreta manual: <code className="font-mono text-lime-300">{totpSetup.secret}</code>
                </div>
                <div className="text-[11px] font-mono text-slate-400 break-all">{totpSetup.otpauthUri}</div>
                <div className="flex gap-2 pt-1">
                  <input
                    required
                    maxLength={6}
                    value={totpConfirmCode}
                    onChange={(e) => setTotpConfirmCode(e.target.value)}
                    placeholder="Código 6 dígitos"
                    className="w-36 rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-white font-mono"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded bg-emerald-500 text-slate-950 font-bold cursor-pointer"
                  >
                    Confirmar 2FA
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Cadastrar membro equipe */}
        {isTeamAdmin && (
          <div className="rounded-xl border border-slate-800 bg-[#0d131d] p-5">
            <h2 className="text-sm font-bold text-white mb-4">Adicionar Usuário Interno</h2>
            <form onSubmit={handleCreateUser} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={newUser.username}
                  onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                  placeholder="usuario"
                  className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                />
                <input
                  required
                  value={newUser.name}
                  onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                  placeholder="Nome completo"
                  className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  type="password"
                  value={newUser.password}
                  onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                  placeholder="Senha inicial forte"
                  className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                />
                <select
                  value={newUser.role}
                  onChange={(e) => setNewUser({ ...newUser, role: e.target.value as AdminRole })}
                  className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                >
                  {ADMIN_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div className="text-[11px] text-slate-400">{ADMIN_ROLE_DESCRIPTIONS[newUser.role]}</div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-lime-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Criar Membro
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Tabela Equipe */}
      <div className="rounded-xl border border-slate-800 bg-[#0d131d] overflow-x-auto mb-8">
        <div className="px-5 py-3 border-b border-slate-800 text-xs font-bold text-white">
          Membros da Equipe
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900/60 text-slate-400 uppercase tracking-wider">
            <tr>
              <th className="px-5 py-2.5">Usuário</th>
              <th className="px-4 py-2.5">Perfil</th>
              <th className="px-4 py-2.5">2FA</th>
              <th className="px-5 py-2.5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {team.map((m) => (
              <tr key={m.id}>
                <td className="px-5 py-2.5">
                  <span className="font-semibold text-white">{m.name}</span>{' '}
                  <span className="text-slate-400">(@{m.username})</span>
                </td>
                <td className="px-4 py-2.5">
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-semibold">
                    {m.role}
                  </span>
                </td>
                <td className="px-4 py-2.5">
                  {m.totpEnabled ? (
                    <span className="text-emerald-400 font-semibold">Ativo</span>
                  ) : (
                    <span className="text-slate-500">Inativo</span>
                  )}
                </td>
                <td className="px-5 py-2.5 text-right">
                  {isTeamAdmin && m.id !== user?.userId && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteUser(m.id, m.username)}
                      className="p-1 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Auditoria Interna */}
      <div className="rounded-xl border border-slate-800 bg-[#0d131d] overflow-x-auto">
        <div className="px-5 py-3 border-b border-slate-800 text-xs font-bold text-white">
          Trilha de Auditoria do Control Plane
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900/60 text-slate-400 uppercase tracking-wider">
            <tr>
              <th className="px-5 py-2.5">Data/Hora</th>
              <th className="px-4 py-2.5">Operador</th>
              <th className="px-4 py-2.5">Ação</th>
              <th className="px-4 py-2.5">Alvo</th>
              <th className="px-4 py-2.5">IP</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {logs.map((l) => (
              <tr key={l.id}>
                <td className="px-5 py-2 text-slate-400">
                  {new Date(l.createdAt).toLocaleString('pt-BR')}
                </td>
                <td className="px-4 py-2 text-white">
                  {l.actorUsername} <span className="text-slate-500">({l.actorRole})</span>
                </td>
                <td className="px-4 py-2 font-mono text-lime-300">{l.action}</td>
                <td className="px-4 py-2 text-slate-300">
                  {l.targetType} {l.targetId ? `· ${l.targetId}` : ''}
                </td>
                <td className="px-4 py-2 font-mono text-slate-400">{l.ipAddress || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}

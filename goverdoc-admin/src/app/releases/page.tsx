'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Key, PackageCheck, Plus, Trash2 } from 'lucide-react';
import { AdminShell, type CurrentAdminUser } from '@/components/AdminShell';
import { canManageReleases, canManageTokens } from '@/lib/rbac';

interface ReleaseItem {
  id: string;
  tag: string;
  imageRef: string;
  notes: string | null;
  isDefault: boolean;
  createdAt: string;
}

interface TokenItem {
  id: string;
  label: string;
  registryUser: string;
  tokenPreview: string;
  active: boolean;
  expiresAt: string | null;
}

export default function ReleasesPage() {
  const [user, setUser] = useState<CurrentAdminUser | null>(null);
  const [releases, setReleases] = useState<ReleaseItem[]>([]);
  const [tokens, setTokens] = useState<TokenItem[]>([]);
  const [relForm, setRelForm] = useState({ tag: '', imageRef: '', notes: '', isDefault: false });
  const [tokForm, setTokForm] = useState({
    label: '',
    registryUser: '',
    token: '',
    expiresAt: '',
  });
  const [msg, setMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [rRes, tRes] = await Promise.all([fetch('/api/releases'), fetch('/api/ghcr-tokens')]);
    if (rRes.ok) {
      const rj = (await rRes.json()) as { releases?: ReleaseItem[] };
      setReleases(rj.releases || []);
    }
    if (tRes.ok) {
      const tj = (await tRes.json()) as { tokens?: TokenItem[] };
      setTokens(tj.tokens || []);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => {
      void loadAll();
    });
  }, [loadAll]);

  async function handleAddRelease(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch('/api/releases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(relForm),
    });
    if (res.ok) {
      setRelForm({ tag: '', imageRef: '', notes: '', isDefault: false });
      setMsg('Release cadastrada.');
      await loadAll();
    }
  }

  async function setDefaultRelease(id: string) {
    await fetch('/api/releases', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, isDefault: true }),
    });
    await loadAll();
  }

  async function handleAddToken(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    const res = await fetch('/api/ghcr-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tokForm),
    });
    if (res.ok) {
      setTokForm({ label: '', registryUser: '', token: '', expiresAt: '' });
      setMsg('Token GHCR criptografado e armazenado com AES-256-GCM.');
      await loadAll();
    }
  }

  async function deleteToken(id: string) {
    await fetch(`/api/ghcr-tokens?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadAll();
  }

  const isRelAdmin = user ? canManageReleases(user.role) : false;
  const isTokAdmin = user ? canManageTokens(user.role) : false;

  return (
    <AdminShell onUserLoaded={setUser}>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <PackageCheck className="h-6 w-6 text-lime-400" />
          Releases Docker & Cofre GHCR
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Configure as imagens publicadas no GHCR e tokens temporários <code className="font-mono">read:packages</code>{' '}
          embutidos automaticamente nos Kits <code className="font-mono">.zip</code>.
        </p>
      </div>

      {msg && (
        <div className="mb-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-4 py-2 text-xs text-emerald-300">
          {msg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Releases */}
        <div className="rounded-xl border border-slate-800 bg-[#0d131d] p-5 space-y-4">
          <h2 className="text-sm font-bold text-white">Versões da Imagem (GHCR)</h2>
          {isRelAdmin && (
            <form onSubmit={handleAddRelease} className="space-y-2.5 border-b border-slate-800 pb-4">
              <div className="grid grid-cols-3 gap-2">
                <input
                  required
                  value={relForm.tag}
                  onChange={(e) => setRelForm({ ...relForm, tag: e.target.value })}
                  placeholder="v1.1.0"
                  className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                />
                <input
                  required
                  value={relForm.imageRef}
                  onChange={(e) => setRelForm({ ...relForm, imageRef: e.target.value })}
                  placeholder="ghcr.io/wellguedes25/goverdoc-pro:v1.1.0"
                  className="col-span-2 rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white font-mono"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs text-slate-300 flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={relForm.isDefault}
                    onChange={(e) => setRelForm({ ...relForm, isDefault: e.target.checked })}
                  />
                  Definir como padrão nos Kits
                </label>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-lime-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar Release
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2">
            {releases.map((r) => (
              <div
                key={r.id}
                className="rounded-lg bg-slate-900/80 border border-slate-800 p-3 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white flex items-center gap-2">
                    <span>{r.tag}</span>
                    {r.isDefault && (
                      <span className="px-1.5 py-0.5 rounded bg-lime-400/20 text-lime-300 text-[10px]">
                        PADRÃO
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 truncate">{r.imageRef}</div>
                </div>
                {isRelAdmin && !r.isDefault && (
                  <button
                    type="button"
                    onClick={() => void setDefaultRelease(r.id)}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 shrink-0 cursor-pointer inline-flex items-center gap-1"
                  >
                    <Check className="h-3 w-3" />
                    Tornar Padrão
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Cofre GHCR Tokens */}
        <div className="rounded-xl border border-slate-800 bg-[#0d131d] p-5 space-y-4">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Key className="h-4 w-4 text-sky-400" />
            Tokens Temporários GHCR (AES-256-GCM)
          </h2>

          {isTokAdmin && (
            <form onSubmit={handleAddToken} className="space-y-2.5 border-b border-slate-800 pb-4">
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  value={tokForm.label}
                  onChange={(e) => setTokForm({ ...tokForm, label: e.target.value })}
                  placeholder="Rótulo (ex.: Token POC Q4)"
                  className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                />
                <input
                  required
                  value={tokForm.registryUser}
                  onChange={(e) => setTokForm({ ...tokForm, registryUser: e.target.value })}
                  placeholder="Usuário GitHub (ex.: wellguedes25)"
                  className="rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white"
                />
              </div>
              <input
                required
                type="password"
                value={tokForm.token}
                onChange={(e) => setTokForm({ ...tokForm, token: e.target.value })}
                placeholder="ghp_... (PAT apenas com escopo read:packages)"
                className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white font-mono"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-lime-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Salvar Token Criptografado
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2">
            {tokens.length === 0 ? (
              <div className="text-xs text-slate-400 py-4 text-center">
                Nenhum token GHCR cadastrado. Os Kits usarão modo offline <code className="font-mono">.tar.gz</code>.
              </div>
            ) : (
              tokens.map((t) => (
                <div
                  key={t.id}
                  className="rounded-lg bg-slate-900/80 border border-slate-800 p-3 flex items-center justify-between"
                >
                  <div>
                    <div className="text-xs font-bold text-white">{t.label}</div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {t.registryUser} · {t.tokenPreview}
                    </div>
                  </div>
                  {isTokAdmin && (
                    <button
                      type="button"
                      onClick={() => void deleteToken(t.id)}
                      className="p-1.5 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}

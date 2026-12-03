'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Download, KeyRound, Plus, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { AdminShell, type CurrentAdminUser } from '@/components/AdminShell';
import {
  canDeleteCustomers,
  canDownloadKit,
  canEditCustomers,
  canIssueLicense,
} from '@/lib/rbac';

interface CustomerItem {
  id: string;
  name: string;
  tradeName: string | null;
  cnpj: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  oracleVersion: string;
  mvVersion: string;
  status: string;
  notes: string | null;
  latestLicense: {
    id: string;
    licenseId: string;
    licenseType: string;
    tier: string;
    maxHospitals: number;
    expiresAt: string;
    revokedAt: string | null;
  } | null;
}

interface ReleaseItem {
  id: string;
  tag: string;
  imageRef: string;
  isDefault: boolean;
}

interface TokenItem {
  id: string;
  label: string;
  tokenPreview: string;
  active: boolean;
}

export default function ClientesPage() {
  const [user, setUser] = useState<CurrentAdminUser | null>(null);
  const [customers, setCustomers] = useState<CustomerItem[]>([]);
  const [releases, setReleases] = useState<ReleaseItem[]>([]);
  const [tokens, setTokens] = useState<TokenItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modal Cadastro Cliente
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    name: '',
    cnpj: '',
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    oracleVersion: '19c',
    mvVersion: 'Editor 3.0',
    status: 'LEAD',
    notes: '',
  });

  // Modal Kit Download
  const [kitModalCustomer, setKitModalCustomer] = useState<CustomerItem | null>(null);
  const [selectedReleaseId, setSelectedReleaseId] = useState('');
  const [selectedTokenId, setSelectedTokenId] = useState('');
  const [downloading, setDownloading] = useState(false);

  const loadData = useCallback(async () => {
    const [custRes, relRes, tokRes] = await Promise.all([
      fetch('/api/customers'),
      fetch('/api/releases'),
      fetch('/api/ghcr-tokens'),
    ]);
    if (custRes.ok) {
      const json = (await custRes.json()) as { customers?: CustomerItem[] };
      setCustomers(json.customers || []);
    }
    if (relRes.ok) {
      const json = (await relRes.json()) as { releases?: ReleaseItem[] };
      const list = json.releases || [];
      setReleases(list);
      const def = list.find((r) => r.isDefault) || list[0];
      if (def) setSelectedReleaseId((prev) => prev || def.id);
    }
    if (tokRes.ok) {
      const json = (await tokRes.json()) as { tokens?: TokenItem[] };
      const list = (json.tokens || []).filter((t) => t.active);
      setTokens(list);
      if (list[0]) setSelectedTokenId((prev) => prev || list[0].id);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => {
      void loadData();
    });
  }, [loadData]);

  async function handleCreateCustomer(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch('/api/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: 'err', text: json.error || 'Erro ao cadastrar hospital.' });
      return;
    }
    setShowCreate(false);
    setForm({
      name: '',
      cnpj: '',
      contactName: '',
      contactEmail: '',
      contactPhone: '',
      oracleVersion: '19c',
      mvVersion: 'Editor 3.0',
      status: 'LEAD',
      notes: '',
    });
    setFeedback({ type: 'ok', text: 'Hospital cadastrado com sucesso.' });
    await loadData();
  }

  async function handleQuickLicense(customerId: string, licenseType: 'POC' | 'ANUAL') {
    setFeedback(null);
    const res = await fetch('/api/licenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId,
        licenseType,
        tier: licenseType === 'POC' ? 'PRO' : 'ENTERPRISE',
        days: licenseType === 'POC' ? 30 : 365,
        gracePeriodDays: licenseType === 'POC' ? 5 : 15,
        maxHospitals: licenseType === 'POC' ? 3 : 0,
      }),
    });
    const json = (await res.json()) as { license?: { licenseId: string }; error?: string };
    if (!res.ok) {
      setFeedback({ type: 'err', text: json.error || 'Falha ao emitir licença.' });
      return;
    }
    setFeedback({
      type: 'ok',
      text: `Licença ${json.license?.licenseId || ''} (${licenseType}) emitida com sucesso!`,
    });
    await loadData();
  }

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Remover o hospital "${name}" e todo seu histórico de licenças?`)) return;
    const res = await fetch(`/api/customers?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      setFeedback({ type: 'ok', text: `Hospital "${name}" removido.` });
      await loadData();
    }
  }

  async function handleDownloadKit(e: React.FormEvent) {
    e.preventDefault();
    if (!kitModalCustomer) return;
    setDownloading(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/kit/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: kitModalCustomer.id,
          releaseId: selectedReleaseId || undefined,
          ghcrTokenId: selectedTokenId || undefined,
        }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error || 'Falha ao gerar Kit ZIP.');
      }
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] || 'kit-goverdoc.zip';
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setKitModalCustomer(null);
      setFeedback({ type: 'ok', text: `Kit ${filename} baixado com sucesso.` });
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao baixar Kit.' });
    } finally {
      setDownloading(false);
    }
  }

  const filtered = customers.filter((c) => {
    const matchesSearch =
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      c.cnpj.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || c.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const canEdit = user ? canEditCustomers(user.role) : false;
  const canDelete = user ? canDeleteCustomers(user.role) : false;
  const canKit = user ? canDownloadKit(user.role) : false;
  const canAnnual = user ? canIssueLicense(user.role, 'ANUAL', 365) : false;
  const canPoc = user ? canIssueLicense(user.role, 'POC', 30) : false;

  return (
    <AdminShell onUserLoaded={setUser}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Building2 className="h-6 w-6 text-lime-400" />
            Hospitais & Kits de Implantação
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Gerencie clientes MV, emita licenças POC/Anual e baixe o pacote turnkey em 1 clique.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-lime-400 hover:bg-lime-300 text-slate-950 font-bold text-sm cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Novo Hospital
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`mb-4 rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-col sm:flex-row gap-3 mb-5">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome do hospital ou CNPJ..."
            className="w-full rounded-lg bg-[#0d131d] border border-slate-800 pl-9 pr-3 py-2 text-sm text-white"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg bg-[#0d131d] border border-slate-800 px-3 py-2 text-sm text-white"
        >
          <option value="ALL">Todos os status</option>
          <option value="LEAD">LEAD</option>
          <option value="POC">POC</option>
          <option value="ATIVO">ATIVO</option>
          <option value="CANCELADO">CANCELADO</option>
        </select>
      </div>

      {/* Tabela */}
      <div className="rounded-xl border border-slate-800 bg-[#0d131d] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900/60 text-slate-400 uppercase tracking-wider">
            <tr>
              <th className="px-5 py-3">Hospital / CNPJ</th>
              <th className="px-4 py-3">Ambiente MV</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Última Licença</th>
              <th className="px-5 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-slate-400">
                  Nenhum hospital encontrado.
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-900/40">
                  <td className="px-5 py-3">
                    <div className="font-semibold text-white">{c.name}</div>
                    <div className="text-[11px] text-slate-400 font-mono">{c.cnpj}</div>
                    {c.contactName && (
                      <div className="text-[11px] text-slate-500">
                        {c.contactName} {c.contactEmail ? `· ${c.contactEmail}` : ''}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-300">
                    <div>{c.mvVersion}</div>
                    <div className="text-[11px] text-slate-500">Oracle {c.oracleVersion}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-semibold">
                      {c.status}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {c.latestLicense ? (
                      <div>
                        <div className="font-mono text-slate-200">
                          {c.latestLicense.licenseId} ({c.latestLicense.licenseType})
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {c.latestLicense.tier} · até{' '}
                          {new Date(c.latestLicense.expiresAt).toLocaleDateString('pt-BR')}
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-500">Sem licença</span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                      {canPoc && (
                        <button
                          type="button"
                          onClick={() => void handleQuickLicense(c.id, 'POC')}
                          className="px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-lime-300 font-semibold cursor-pointer inline-flex items-center gap-1"
                          title="Emitir licença POC 30 dias"
                        >
                          <KeyRound className="h-3 w-3" />
                          POC 30d
                        </button>
                      )}
                      {canAnnual && (
                        <button
                          type="button"
                          onClick={() => void handleQuickLicense(c.id, 'ANUAL')}
                          className="px-2.5 py-1.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-semibold cursor-pointer inline-flex items-center gap-1"
                          title="Emitir / Renovar licença Anual 365 dias"
                        >
                          <RefreshCw className="h-3 w-3" />
                          +365d
                        </button>
                      )}
                      {canKit && c.latestLicense && (
                        <button
                          type="button"
                          onClick={() => setKitModalCustomer(c)}
                          className="px-2.5 py-1.5 rounded bg-lime-400 hover:bg-lime-300 text-slate-950 font-bold cursor-pointer inline-flex items-center gap-1"
                        >
                          <Download className="h-3 w-3" />
                          Kit .zip
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(c.id, c.name)}
                          className="p-1.5 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300 cursor-pointer"
                          title="Excluir"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Criar Cliente */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#0d131d] p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-white">Cadastrar Hospital</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreateCustomer} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Razão Social / Nome *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">CNPJ *</label>
                  <input
                    required
                    value={form.cnpj}
                    onChange={(e) => setForm({ ...form, cnpj: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Oracle</label>
                  <select
                    value={form.oracleVersion}
                    onChange={(e) => setForm({ ...form, oracleVersion: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  >
                    <option value="19c">19c (Thin Mode)</option>
                    <option value="12c">12c (Thin Mode)</option>
                    <option value="21c">21c+ (Thin Mode)</option>
                    <option value="11g">11g (Thick Mode)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Contato TI</label>
                  <input
                    value={form.contactName}
                    onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">E-mail</label>
                  <input
                    type="email"
                    value={form.contactEmail}
                    onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-lg border border-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-lime-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  Salvar Hospital
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Baixar Kit */}
      {kitModalCustomer && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0d131d] p-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-white">Baixar Kit Turnkey (.zip)</h3>
              <button
                type="button"
                onClick={() => setKitModalCustomer(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-400 mb-4">
              Hospital: <strong className="text-white">{kitModalCustomer.name}</strong>
            </p>
            <form onSubmit={handleDownloadKit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Versão (Release)</label>
                <select
                  value={selectedReleaseId}
                  onChange={(e) => setSelectedReleaseId(e.target.value)}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                >
                  {releases.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.tag} — {r.imageRef}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                  Credencial GHCR embutida no instalador
                </label>
                <select
                  value={selectedTokenId}
                  onChange={(e) => setSelectedTokenId(e.target.value)}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                >
                  <option value="">Nenhuma (implantação via .tar.gz offline)</option>
                  {tokens.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} ({t.tokenPreview})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setKitModalCustomer(null)}
                  className="px-4 py-2 rounded-lg border border-slate-700 text-xs text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={downloading}
                  className="px-4 py-2 rounded-lg bg-lime-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  {downloading ? 'Compactando...' : 'Baixar Kit .zip'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}

'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  KeyRound,
  Plus,
  Rocket,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AdminShell, type CurrentAdminUser } from '@/components/AdminShell';
import { canDownloadKit, canIssueLicense } from '@/lib/rbac';

interface DashboardData {
  signingConfigured: boolean;
  kpis: {
    totalCustomers: number;
    activePocs: number;
    activeAnnuals: number;
    inGracePeriod: number;
    expiredCount: number;
  };
  expiringSoon: Array<{
    licenseId: string;
    customerId: string;
    customerName: string;
    cnpj: string;
    licenseType: string;
    tier: string;
    expiresAt: string;
    daysLeft: number;
    state: 'EXPIRING_SOON' | 'GRACE_PERIOD' | 'EXPIRED';
  }>;
  releases: Array<{ id: string; tag: string; imageRef: string; isDefault: boolean }>;
}

interface GhcrTokenItem {
  id: string;
  label: string;
  registryUser: string;
  tokenPreview: string;
  active: boolean;
}

export default function DashboardPage() {
  const [user, setUser] = useState<CurrentAdminUser | null>(null);
  const [data, setData] = useState<DashboardData | null>(null);
  const [tokens, setTokens] = useState<GhcrTokenItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal Nova POC em 1 Clique
  const [showPocModal, setShowPocModal] = useState(false);
  const [pocForm, setPocForm] = useState({
    name: '',
    cnpj: '',
    contactName: '',
    contactEmail: '',
    oracleVersion: '19c',
    mvVersion: 'Editor 3.0',
    days: 30,
    maxHospitals: 3,
    releaseId: '',
    ghcrTokenId: '',
  });
  const [pocBusy, setPocBusy] = useState(false);
  const [pocError, setPocError] = useState<string | null>(null);
  const [pocSuccess, setPocSuccess] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, tokRes] = await Promise.all([fetch('/api/dashboard'), fetch('/api/ghcr-tokens')]);
      if (dashRes.ok) {
        const dashJson = (await dashRes.json()) as DashboardData;
        setData(dashJson);
        const defRel = dashJson.releases.find((r) => r.isDefault) || dashJson.releases[0];
        if (defRel) {
          setPocForm((prev) => ({ ...prev, releaseId: prev.releaseId || defRel.id }));
        }
      }
      if (tokRes.ok) {
        const tokJson = (await tokRes.json()) as { tokens?: GhcrTokenItem[] };
        const activeTokens = (tokJson.tokens || []).filter((t) => t.active);
        setTokens(activeTokens);
        if (activeTokens[0]) {
          setPocForm((prev) => ({ ...prev, ghcrTokenId: prev.ghcrTokenId || activeTokens[0].id }));
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => {
      void loadAll();
    });
  }, [loadAll]);

  async function triggerKitDownload(payload: {
    customerId?: string;
    licenseId?: string;
    releaseId?: string;
    ghcrTokenId?: string;
  }) {
    const res = await fetch('/api/kit/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errJson = (await res.json()) as { error?: string };
      throw new Error(errJson.error || 'Falha ao gerar Kit ZIP.');
    }
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="([^"]+)"/);
    const filename = match?.[1] || 'kit-goverdoc-poc.zip';
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleOneClickPoc(e: React.FormEvent) {
    e.preventDefault();
    setPocError(null);
    setPocSuccess(null);
    setPocBusy(true);
    try {
      // 1. Cria cliente
      const custRes = await fetch('/api/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: pocForm.name,
          cnpj: pocForm.cnpj,
          contactName: pocForm.contactName,
          contactEmail: pocForm.contactEmail,
          oracleVersion: pocForm.oracleVersion,
          mvVersion: pocForm.mvVersion,
          status: 'POC',
        }),
      });
      const custJson = (await custRes.json()) as { customer?: { id: string }; error?: string };
      if (!custRes.ok || !custJson.customer) {
        throw new Error(custJson.error || 'Falha ao cadastrar hospital.');
      }

      // 2. Emite licença POC
      const licRes = await fetch('/api/licenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerId: custJson.customer.id,
          licenseType: 'POC',
          tier: 'PRO',
          days: pocForm.days,
          gracePeriodDays: 5,
          maxHospitals: pocForm.maxHospitals,
          features: { similaridade: true, sso: true, aiOllama: true, ha: false },
          notes: 'Gerada via fluxo rápido Nova POC em 1 Clique',
        }),
      });
      const licJson = (await licRes.json()) as { license?: { id: string; licenseId: string }; error?: string };
      if (!licRes.ok || !licJson.license) {
        throw new Error(licJson.error || 'Falha ao emitir licença POC.');
      }

      // 3. Baixa o Kit Turnkey (.zip)
      await triggerKitDownload({
        licenseId: licJson.license.id,
        releaseId: pocForm.releaseId || undefined,
        ghcrTokenId: pocForm.ghcrTokenId || undefined,
      });

      setPocSuccess(
        `Hospital criado, licença ${licJson.license.licenseId} emitida e Kit .zip baixado! Envie o .zip ao cliente.`
      );
      setPocForm((prev) => ({ ...prev, name: '', cnpj: '', contactName: '', contactEmail: '' }));
      await loadAll();
    } catch (err: unknown) {
      setPocError(err instanceof Error ? err.message : 'Erro no fluxo de POC.');
    } finally {
      setPocBusy(false);
    }
  }

  const canPoc = user ? canIssueLicense(user.role, 'POC', 30) : false;
  const canDownload = user ? canDownloadKit(user.role) : false;

  return (
    <AdminShell onUserLoaded={setUser}>
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-white">Visão Geral Comercial & Licenças</h1>
          <p className="text-sm text-slate-400 mt-1">
            Emita licenças offline Ed25519 e gere Kits prontos de implantação em 1 clique.
          </p>
        </div>

        {canPoc && (
          <button
            type="button"
            onClick={() => {
              setPocError(null);
              setPocSuccess(null);
              setShowPocModal(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-lime-400 hover:bg-lime-300 text-slate-950 font-bold text-sm transition cursor-pointer shadow-lg shadow-lime-400/10"
          >
            <Rocket className="h-4 w-4" />
            Nova POC em 1 Clique (.zip)
          </button>
        )}
      </div>

      {data && !data.signingConfigured && (
        <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-amber-200">
                Chave Privada Ed25519 ainda não configurada
              </div>
              <p className="text-xs text-amber-300/80 mt-0.5">
                Configure <code className="font-mono">GOVERDOC_LICENSE_PRIVATE_KEY</code> no Coolify para assinar
                licenças e gerar Kits POC.
              </p>
            </div>
          </div>
          <Link
            href="/licencas"
            className="px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-bold text-xs whitespace-nowrap text-center"
          >
            Gerar Par Ed25519 Agora
          </Link>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
        <KpiCard
          title="Hospitais"
          value={loading ? '—' : String(data?.kpis.totalCustomers ?? 0)}
          icon={<Building2 className="h-4 w-4 text-sky-400" />}
          subtitle="Base cadastrada"
        />
        <KpiCard
          title="POCs Ativas"
          value={loading ? '—' : String(data?.kpis.activePocs ?? 0)}
          icon={<Clock className="h-4 w-4 text-lime-400" />}
          subtitle="Avaliações em curso"
        />
        <KpiCard
          title="Contratos Ativos"
          value={loading ? '—' : String(data?.kpis.activeAnnuals ?? 0)}
          icon={<CheckCircle2 className="h-4 w-4 text-emerald-400" />}
          subtitle="Licenças anuais"
        />
        <KpiCard
          title="Em Carência"
          value={loading ? '—' : String(data?.kpis.inGracePeriod ?? 0)}
          icon={<AlertTriangle className="h-4 w-4 text-amber-400" />}
          subtitle="Renovação urgente"
        />
        <KpiCard
          title="Expiradas"
          value={loading ? '—' : String(data?.kpis.expiredCount ?? 0)}
          icon={<KeyRound className="h-4 w-4 text-red-400" />}
          subtitle="Aguardando renovação"
        />
      </div>

      {/* Alertas de Vencimento */}
      <div className="rounded-xl border border-slate-800 bg-[#0d131d] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-white">Alertas de Vencimento & Carência</h2>
            <p className="text-xs text-slate-400">
              POCs vencendo em 7 dias, contratos em 30 dias e licenças em carência/expiradas.
            </p>
          </div>
          <Link href="/clientes" className="text-xs font-semibold text-lime-400 hover:underline">
            Ver todos os hospitais →
          </Link>
        </div>

        {!data || data.expiringSoon.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            Nenhum vencimento crítico no momento. Clique em <strong>Nova POC em 1 Clique</strong> para iniciar uma avaliação.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/60 text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3">Hospital</th>
                  <th className="px-4 py-3">Licença</th>
                  <th className="px-4 py-3">Tipo / Plano</th>
                  <th className="px-4 py-3">Vencimento</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {data.expiringSoon.map((item) => (
                  <tr key={item.licenseId} className="hover:bg-slate-900/40">
                    <td className="px-5 py-3">
                      <div className="font-semibold text-white">{item.customerName}</div>
                      <div className="text-[11px] text-slate-400 font-mono">{item.cnpj}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300">{item.licenseId}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-medium">
                        {item.licenseType} · {item.tier}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {new Date(item.expiresAt).toLocaleDateString('pt-BR')}
                    </td>
                    <td className="px-4 py-3">
                      {item.state === 'EXPIRED' ? (
                        <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-300 border border-red-500/30 font-semibold">
                          Expirada
                        </span>
                      ) : item.state === 'GRACE_PERIOD' ? (
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-semibold">
                          Carência
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-semibold">
                          Vence em {item.daysLeft}d
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {canDownload && (
                        <button
                          type="button"
                          onClick={() => void triggerKitDownload({ customerId: item.customerId })}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Kit .zip
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Nova POC em 1 Clique */}
      {showPocModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-[#0d131d] p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Plus className="h-5 w-5 text-lime-400" />
                <h3 className="text-lg font-bold text-white">Nova POC em 1 Clique</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPocModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-400 mb-4">
              Cadastra o hospital, assina uma licença POC em Ed25519 e baixa o <code className="font-mono">.zip</code>{' '}
              pronto com <code className="font-mono">instalar-linux.sh</code>, <code className="font-mono">.env</code>{' '}
              e <code className="font-mono">SQL</code>.
            </p>

            <form onSubmit={handleOneClickPoc} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Nome do Hospital *</label>
                  <input
                    required
                    value={pocForm.name}
                    onChange={(e) => setPocForm({ ...pocForm, name: e.target.value })}
                    placeholder="Hospital Santa Clara"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">CNPJ *</label>
                  <input
                    required
                    value={pocForm.cnpj}
                    onChange={(e) => setPocForm({ ...pocForm, cnpj: e.target.value })}
                    placeholder="12.345.678/0001-90"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Contato TI / DPO</label>
                  <input
                    value={pocForm.contactName}
                    onChange={(e) => setPocForm({ ...pocForm, contactName: e.target.value })}
                    placeholder="Nome do responsável"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">E-mail</label>
                  <input
                    type="email"
                    value={pocForm.contactEmail}
                    onChange={(e) => setPocForm({ ...pocForm, contactEmail: e.target.value })}
                    placeholder="ti@hospital.com.br"
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Oracle</label>
                  <select
                    value={pocForm.oracleVersion}
                    onChange={(e) => setPocForm({ ...pocForm, oracleVersion: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-sm text-white"
                  >
                    <option value="19c">19c (Thin)</option>
                    <option value="12c">12c (Thin)</option>
                    <option value="21c">21c+ (Thin)</option>
                    <option value="11g">11g (Thick)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">MV Editor</label>
                  <select
                    value={pocForm.mvVersion}
                    onChange={(e) => setPocForm({ ...pocForm, mvVersion: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-sm text-white"
                  >
                    <option value="Editor 3.0">Editor 3.0</option>
                    <option value="Editor 2.0">Editor 2.0</option>
                    <option value="Híbrido V2/V3">Híbrido V2/V3</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Dias POC</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={pocForm.days}
                    onChange={(e) => setPocForm({ ...pocForm, days: Number(e.target.value) })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Máx. Unid.</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={pocForm.maxHospitals}
                    onChange={(e) => setPocForm({ ...pocForm, maxHospitals: Number(e.target.value) })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Versão Docker (Release)</label>
                  <select
                    value={pocForm.releaseId}
                    onChange={(e) => setPocForm({ ...pocForm, releaseId: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-sm text-white"
                  >
                    {(data?.releases || []).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.tag} {r.isDefault ? '(Padrão)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                    Token GHCR no instalador (opcional)
                  </label>
                  <select
                    value={pocForm.ghcrTokenId}
                    onChange={(e) => setPocForm({ ...pocForm, ghcrTokenId: e.target.value })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-sm text-white"
                  >
                    <option value="">Sem token (imagem .tar.gz offline)</option>
                    {tokens.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label} ({t.tokenPreview})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {pocError && (
                <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-300">
                  {pocError}
                </div>
              )}
              {pocSuccess && (
                <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-300">
                  {pocSuccess}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPocModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={pocBusy}
                  className="px-4 py-2 rounded-lg bg-lime-400 hover:bg-lime-300 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {pocBusy ? 'Gerando Kit...' : 'Criar POC + Baixar Kit .zip'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AdminShell>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  icon,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-[#0d131d] p-4">
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span className="font-semibold">{title}</span>
        {icon}
      </div>
      <div className="text-2xl font-bold text-white mt-2">{value}</div>
      <div className="text-[11px] text-slate-500 mt-0.5">{subtitle}</div>
    </div>
  );
}

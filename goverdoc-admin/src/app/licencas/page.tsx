'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Ban, CheckCircle2, Copy, Download, KeyRound, ShieldCheck } from 'lucide-react';
import { AdminShell, type CurrentAdminUser } from '@/components/AdminShell';
import { canDownloadKit, canIssueLicense, canManageKeys, canRevokeLicense } from '@/lib/rbac';

interface CustomerOption {
  id: string;
  name: string;
  cnpj: string;
}

interface LicenseItem {
  id: string;
  licenseId: string;
  customerId: string;
  customerName: string;
  cnpj: string;
  licenseType: string;
  tier: string;
  maxHospitals: number;
  expiresAt: string;
  revokedAt: string | null;
  issuedBy: string;
  token: string;
}

interface VerificationResponse {
  valid: boolean;
  state: string;
  daysRemaining: number | null;
  message: string;
  payload: Record<string, unknown> | null;
}

export default function LicencasPage() {
  const [user, setUser] = useState<CurrentAdminUser | null>(null);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [licenses, setLicenses] = useState<LicenseItem[]>([]);
  const [keyStatus, setKeyStatus] = useState<{
    configured: boolean;
    publicKeySingleLine: string | null;
  } | null>(null);
  const [generatedPair, setGeneratedPair] = useState<{
    privateKeySingleLine: string;
    publicKeySingleLine: string;
  } | null>(null);

  const [issueForm, setIssueForm] = useState({
    customerId: '',
    licenseType: 'POC' as 'POC' | 'ANUAL',
    tier: 'PRO' as 'STANDARD' | 'PRO' | 'ENTERPRISE',
    days: 30,
    gracePeriodDays: 5,
    maxHospitals: 3,
    similaridade: true,
    sso: true,
    aiOllama: true,
    ha: false,
  });
  const [issueMsg, setIssueMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Validador
  const [verifyInput, setVerifyInput] = useState('');
  const [verifyResult, setVerifyResult] = useState<VerificationResponse | null>(null);

  const loadAll = useCallback(async () => {
    const [custRes, licRes, keyRes] = await Promise.all([
      fetch('/api/customers'),
      fetch('/api/licenses'),
      fetch('/api/licenses/keygen'),
    ]);
    if (custRes.ok) {
      const cj = (await custRes.json()) as { customers?: CustomerOption[] };
      const list = cj.customers || [];
      setCustomers(list);
      if (list[0]) {
        setIssueForm((prev) => ({ ...prev, customerId: prev.customerId || list[0].id }));
      }
    }
    if (licRes.ok) {
      const lj = (await licRes.json()) as { licenses?: LicenseItem[] };
      setLicenses(lj.licenses || []);
    }
    if (keyRes.ok) {
      const kj = (await keyRes.json()) as { configured: boolean; publicKeySingleLine: string | null };
      setKeyStatus(kj);
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => {
      void loadAll();
    });
  }, [loadAll]);

  async function handleIssue(e: React.FormEvent) {
    e.preventDefault();
    setIssueMsg(null);
    const res = await fetch('/api/licenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId: issueForm.customerId,
        licenseType: issueForm.licenseType,
        tier: issueForm.tier,
        days: issueForm.days,
        gracePeriodDays: issueForm.gracePeriodDays,
        maxHospitals: issueForm.maxHospitals,
        features: {
          similaridade: issueForm.similaridade,
          sso: issueForm.sso,
          aiOllama: issueForm.aiOllama,
          ha: issueForm.ha,
        },
      }),
    });
    const json = (await res.json()) as { license?: { licenseId: string }; error?: string };
    if (!res.ok) {
      setIssueMsg({ ok: false, text: json.error || 'Falha ao assinar licença.' });
      return;
    }
    setIssueMsg({ ok: true, text: `Licença ${json.license?.licenseId} assinada em Ed25519!` });
    await loadAll();
  }

  async function handleRevoke(id: string, licenseId: string) {
    if (!confirm(`Marcar licença ${licenseId} como revogada no histórico?`)) return;
    const res = await fetch('/api/licenses', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    if (res.ok) await loadAll();
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/licenses/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: verifyInput }),
    });
    const json = (await res.json()) as { result?: VerificationResponse };
    if (json.result) setVerifyResult(json.result);
  }

  async function handleGenerateKeypair() {
    const res = await fetch('/api/licenses/keygen', { method: 'POST' });
    if (res.ok) {
      const pair = (await res.json()) as {
        privateKeySingleLine: string;
        publicKeySingleLine: string;
      };
      setGeneratedPair(pair);
    }
  }

  function downloadLicenseFile(licenseId: string, token: string) {
    const blob = new Blob([token + '\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `license-${licenseId}.key`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function downloadKitFromLicense(licenseId: string) {
    const res = await fetch('/api/kit/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseId }),
    });
    if (!res.ok) return;
    const disp = res.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="([^"]+)"/);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = match?.[1] || 'kit-goverdoc.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const canIssuePoc = user ? canIssueLicense(user.role, 'POC', 30) : false;
  const canIssueAnnual = user ? canIssueLicense(user.role, 'ANUAL', 365) : false;
  const canKeys = user ? canManageKeys(user.role) : false;
  const canRevoke = user ? canRevokeLicense(user.role) : false;
  const canKit = user ? canDownloadKit(user.role) : false;

  return (
    <AdminShell onUserLoaded={setUser}>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <KeyRound className="h-6 w-6 text-lime-400" />
          Licenciamento Offline Ed25519
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Assinatura criptográfica offline, validador de tokens em suporte e chave mestra.
        </p>
      </div>

      {/* Painel Chave Ed25519 */}
      {canKeys && (
        <div className="mb-6 rounded-xl border border-slate-800 bg-[#0d131d] p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Chave Mestra Ed25519 ({keyStatus?.configured ? 'Configurada' : 'Não configurada'})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                A chave pública é embutida automaticamente nos Kits <code className="font-mono">.zip</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleGenerateKeypair()}
              className="px-3 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-white cursor-pointer"
            >
              Gerar Novo Par Ed25519
            </button>
          </div>

          {keyStatus?.publicKeySingleLine && (
            <div className="mt-3 p-3 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-between gap-3">
              <code className="text-[11px] font-mono text-emerald-300 truncate">
                GOVERDOC_LICENSE_PUBLIC_KEY=&quot;{keyStatus.publicKeySingleLine}&quot;
              </code>
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(keyStatus.publicKeySingleLine || '')}
                className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar Pública
              </button>
            </div>
          )}

          {generatedPair && (
            <div className="mt-4 p-4 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-2 text-xs">
              <div className="font-bold text-amber-300">
                Novo par gerado! Cole a PRIVATE KEY abaixo nas Environment Variables do Coolify (Goverdoc Admin):
              </div>
              <div className="p-2 rounded bg-slate-950 font-mono text-[11px] text-amber-200 break-all">
                GOVERDOC_LICENSE_PRIVATE_KEY={generatedPair.privateKeySingleLine}
              </div>
              <div className="p-2 rounded bg-slate-950 font-mono text-[11px] text-emerald-200 break-all">
                GOVERDOC_LICENSE_PUBLIC_KEY={generatedPair.publicKeySingleLine}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        {/* Emissor */}
        {(canIssuePoc || canIssueAnnual) && (
          <div className="rounded-xl border border-slate-800 bg-[#0d131d] p-5">
            <h2 className="text-sm font-bold text-white mb-4">Emitir Nova Licença</h2>
            <form onSubmit={handleIssue} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-400 mb-1">Hospital</label>
                <select
                  required
                  value={issueForm.customerId}
                  onChange={(e) => setIssueForm({ ...issueForm, customerId: e.target.value })}
                  className="w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white"
                >
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.cnpj})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Tipo</label>
                  <select
                    value={issueForm.licenseType}
                    onChange={(e) => {
                      const t = e.target.value as 'POC' | 'ANUAL';
                      setIssueForm({
                        ...issueForm,
                        licenseType: t,
                        days: t === 'POC' ? 30 : 365,
                        gracePeriodDays: t === 'POC' ? 5 : 15,
                      });
                    }}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-sm text-white"
                  >
                    <option value="POC">POC</option>
                    {canIssueAnnual && <option value="ANUAL">ANUAL</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Tier</label>
                  <select
                    value={issueForm.tier}
                    onChange={(e) =>
                      setIssueForm({
                        ...issueForm,
                        tier: e.target.value as 'STANDARD' | 'PRO' | 'ENTERPRISE',
                      })
                    }
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-sm text-white"
                  >
                    <option value="STANDARD">STANDARD</option>
                    <option value="PRO">PRO</option>
                    <option value="ENTERPRISE">ENTERPRISE</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Dias</label>
                  <input
                    type="number"
                    min={1}
                    max={canIssueAnnual ? 1825 : 30}
                    value={issueForm.days}
                    onChange={(e) => setIssueForm({ ...issueForm, days: Number(e.target.value) })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1">Unidades</label>
                  <input
                    type="number"
                    min={0}
                    value={issueForm.maxHospitals}
                    onChange={(e) => setIssueForm({ ...issueForm, maxHospitals: Number(e.target.value) })}
                    className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 text-sm text-white"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-slate-300 pt-1">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={issueForm.similaridade}
                    onChange={(e) => setIssueForm({ ...issueForm, similaridade: e.target.checked })}
                  />
                  Similaridade
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={issueForm.sso}
                    onChange={(e) => setIssueForm({ ...issueForm, sso: e.target.checked })}
                  />
                  SSO (OIDC/LDAP)
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={issueForm.aiOllama}
                    onChange={(e) => setIssueForm({ ...issueForm, aiOllama: e.target.checked })}
                  />
                  IA Ollama
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={issueForm.ha}
                    onChange={(e) => setIssueForm({ ...issueForm, ha: e.target.checked })}
                  />
                  HA
                </label>
              </div>
              {issueMsg && (
                <div
                  className={`rounded-lg px-3 py-2 text-xs ${
                    issueMsg.ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/15 text-red-300'
                  }`}
                >
                  {issueMsg.text}
                </div>
              )}
              <button
                type="submit"
                className="w-full py-2.5 rounded-lg bg-lime-400 hover:bg-lime-300 text-slate-950 font-bold text-xs cursor-pointer"
              >
                Assinar Licença Ed25519
              </button>
            </form>
          </div>
        )}

        {/* Validador */}
        <div className="rounded-xl border border-slate-800 bg-[#0d131d] p-5">
          <h2 className="text-sm font-bold text-white mb-4">Inspetor de Token (Suporte)</h2>
          <form onSubmit={handleVerify} className="space-y-3">
            <textarea
              rows={4}
              value={verifyInput}
              onChange={(e) => setVerifyInput(e.target.value)}
              placeholder="Cole aqui um token GVD1.<payload>.<assinatura> enviado pelo hospital..."
              className="w-full rounded-lg bg-slate-900 border border-slate-700 p-3 text-xs font-mono text-white"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs cursor-pointer"
            >
              Verificar Assinatura Ed25519
            </button>
          </form>
          {verifyResult && (
            <div
              className={`mt-4 rounded-lg border p-3 text-xs ${
                verifyResult.valid
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-300'
              }`}
            >
              <div className="font-bold flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                {verifyResult.state} — {verifyResult.message}
              </div>
              {verifyResult.payload && (
                <pre className="mt-2 text-[11px] font-mono text-slate-200 overflow-x-auto">
                  {JSON.stringify(verifyResult.payload, null, 2)}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Histórico de Licenças */}
      <div className="rounded-xl border border-slate-800 bg-[#0d131d] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-900/60 text-slate-400 uppercase tracking-wider">
            <tr>
              <th className="px-5 py-3">ID / Hospital</th>
              <th className="px-4 py-3">Tipo / Tier</th>
              <th className="px-4 py-3">Expiração</th>
              <th className="px-4 py-3">Emitida por</th>
              <th className="px-5 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {licenses.map((lic) => (
              <tr key={lic.id} className="hover:bg-slate-900/40">
                <td className="px-5 py-3">
                  <div className="font-mono font-bold text-white">{lic.licenseId}</div>
                  <div className="text-[11px] text-slate-400">
                    {lic.customerName} · {lic.cnpj}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-medium">
                    {lic.licenseType} · {lic.tier}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-300">
                  {new Date(lic.expiresAt).toLocaleDateString('pt-BR')}
                  {lic.revokedAt && (
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 text-[10px]">
                      REVOGADA
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-400">{lic.issuedBy}</td>
                <td className="px-5 py-3 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard.writeText(lic.token)}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      title="Copiar token"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadLicenseFile(lic.licenseId, lic.token)}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      title="Baixar license.key"
                    >
                      .key
                    </button>
                    {canKit && (
                      <button
                        type="button"
                        onClick={() => void downloadKitFromLicense(lic.id)}
                        className="px-2.5 py-1 rounded bg-lime-400 text-slate-950 font-bold cursor-pointer inline-flex items-center gap-1"
                      >
                        <Download className="h-3 w-3" />
                        Kit
                      </button>
                    )}
                    {canRevoke && !lic.revokedAt && (
                      <button
                        type="button"
                        onClick={() => void handleRevoke(lic.id, lic.licenseId)}
                        className="p-1 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-300 cursor-pointer"
                        title="Revogar"
                      >
                        <Ban className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}

"use client";

import React, { useCallback, useEffect, useState } from 'react';
import toast, { Toaster } from 'react-hot-toast';
import {
  ShieldCheck,
  Search,
  Download,
  RefreshCw,
  Eye,
  AlertTriangle,
  FileSpreadsheet,
  Activity,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { exportWorkbookToXlsx } from '@/lib/excel';
import type { AuditAction, AuditLogItem, AuditLogQueryResult } from '@/lib/audit-log';

const ACTION_LABELS: Record<AuditAction, string> = {
  LOGIN: 'Login realizado',
  LOGIN_FAIL: 'Falha de autenticação',
  LOGOUT: 'Logout / Encerramento',
  VIEW_CLINICAL_TEXT: 'Acesso a texto clínico',
  RUN_SIMILARITY: 'Execução NLP Similaridade',
  EXPORT_EXCEL: 'Exportação Excel (.xlsx)',
  SQL_EXECUTE: 'Execução SQL Ad-hoc',
  USER_MUTATION: 'Alteração de Usuário',
  CONFIG_CHANGE: 'Alteração de Configuração',
};

function getActionBadgeClass(action: AuditAction): string {
  switch (action) {
    case 'VIEW_CLINICAL_TEXT':
    case 'SQL_EXECUTE':
      return 'tone-warning border';
    case 'LOGIN_FAIL':
      return 'tone-danger border';
    case 'LOGIN':
    case 'RUN_SIMILARITY':
      return 'tone-success border';
    default:
      return 'border-[var(--border-strong)] bg-[var(--card-subtle)] text-[var(--foreground)]';
  }
}

export default function AuditoriaLgpdPage() {
  const [data, setData] = useState<AuditLogQueryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const [action, setAction] = useState<string>('ALL');
  const [username, setUsername] = useState<string>('');
  const [resourceRef, setResourceRef] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const pageSize = 30;

  const fetchLogs = useCallback(
    async (targetPage = page) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (action !== 'ALL') params.set('action', action);
        if (username.trim()) params.set('username', username.trim());
        if (resourceRef.trim()) params.set('resourceRef', resourceRef.trim());
        if (startDate) params.set('startDate', startDate);
        if (endDate) params.set('endDate', endDate);
        params.set('page', String(targetPage));
        params.set('pageSize', String(pageSize));

        const res = await fetch(`/api/audit-logs?${params.toString()}`);
        const json = (await res.json()) as AuditLogQueryResult & { error?: string };
        if (!res.ok) {
          throw new Error(json.error || 'Erro ao consultar logs de auditoria LGPD.');
        }
        setData(json);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Falha ao carregar trilha de auditoria.';
        toast.error(message);
      } finally {
        setLoading(false);
      }
    },
    [action, username, resourceRef, startDate, endDate, page]
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void fetchLogs(page);
      }
    });
    return () => {
      active = false;
    };
  }, [fetchLogs, page]);

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    if (page !== 1) {
      setPage(1);
    } else {
      fetchLogs(1);
    }
  };

  const handleClearFilters = () => {
    setAction('ALL');
    setUsername('');
    setResourceRef('');
    setStartDate('');
    setEndDate('');
    setPage(1);
  };

  const handleExport = async () => {
    if (!data || data.items.length === 0) {
      toast.error('Nenhum evento exibido para exportar.');
      return;
    }

    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (action !== 'ALL') params.set('action', action);
      if (username.trim()) params.set('username', username.trim());
      if (resourceRef.trim()) params.set('resourceRef', resourceRef.trim());
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      params.set('page', '1');
      params.set('pageSize', '200');

      const res = await fetch(`/api/audit-logs?${params.toString()}`);
      const json = (await res.json()) as AuditLogQueryResult;
      const itemsToExport = res.ok && Array.isArray(json.items) ? json.items : data.items;

      const rows = itemsToExport.map((item: AuditLogItem) => ({
        ID: item.id,
        Data_Hora: new Date(item.createdAt).toLocaleString('pt-BR'),
        Usuario: item.username,
        Perfil: item.role || '-',
        IP_Origem: item.ipAddress || '-',
        Acao: ACTION_LABELS[item.action] || item.action,
        Codigo_Acao: item.action,
        Tipo_Recurso: item.resourceType || '-',
        Referencia_Recurso: item.resourceRef || '-',
        Motivo_Justificativa: item.reason || '-',
        Metadados: item.metadata ? JSON.stringify(item.metadata) : '',
      }));

      await exportWorkbookToXlsx(
        `Goverdoc_Auditoria_LGPD_${new Date().toISOString().slice(0, 10)}.xlsx`,
        [{ name: 'Trilha_Auditoria_LGPD', rows }]
      );

      void fetch('/api/audit-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'EXPORT_EXCEL',
          resourceType: 'AUDITORIA_LGPD',
          resourceRef: `EXPORT:${rows.length}_EVENTOS`,
        }),
      });

      toast.success('Relatório de Auditoria LGPD exportado!');
    } catch (err) {
      console.error('Erro ao exportar auditoria LGPD:', err);
      toast.error('Falha ao gerar arquivo Excel.');
    } finally {
      setExporting(false);
    }
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const summary = data?.summary ?? {
    total: 0,
    clinicalViews: 0,
    failedLogins: 0,
    exports: 0,
  };

  return (
    <div className="flex flex-col space-y-5">
      <Toaster position="top-right" reverseOrder={false} />

      <div className="pb-3 border-b border-[var(--border)]">
        <PageHeader
          title="Trilha de Auditoria LGPD"
          subtitle="Registro imutável de acessos a conteúdos clínicos, autenticação, execuções SQL e exportações para conformidade DPO"
          icon={ShieldCheck}
          badge={
            <Badge
              variant="outline"
              className="text-[10px] font-bold px-2.5 py-0.5 rounded-full border-[var(--tint-olive-border)] bg-[var(--accent)] text-[var(--accent-ink)]"
            >
              Conformidade LGPD
            </Badge>
          }
          action={
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchLogs(page)}
                disabled={loading}
                className="gap-1.5"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                Atualizar
              </Button>
              <Button
                size="sm"
                onClick={handleExport}
                disabled={exporting || !data || data.items.length === 0}
                className="gap-1.5 bg-[var(--lime)] text-[var(--lime-ink)] hover:opacity-90"
              >
                <Download size={14} />
                {exporting ? 'Exportando...' : 'Exportar DPO (.xlsx)'}
              </Button>
            </div>
          }
        />
      </div>

      {/* KPIs de Conformidade */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="sylva-card p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Eventos no Filtro
            </p>
            <p className="text-2xl font-bold text-[var(--foreground)] mt-1">
              {summary.total.toLocaleString('pt-BR')}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl sylva-pill flex items-center justify-center text-[var(--accent-ink)]">
            <Activity size={18} />
          </div>
        </div>

        <div className="sylva-card p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Textos Clínicos Revelados
            </p>
            <p className="text-2xl font-bold text-[var(--foreground)] mt-1">
              {summary.clinicalViews.toLocaleString('pt-BR')}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl tone-warning border flex items-center justify-center">
            <Eye size={18} />
          </div>
        </div>

        <div className="sylva-card p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Falhas de Autenticação
            </p>
            <p className="text-2xl font-bold text-[var(--foreground)] mt-1">
              {summary.failedLogins.toLocaleString('pt-BR')}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl tone-danger border flex items-center justify-center">
            <AlertTriangle size={18} />
          </div>
        </div>

        <div className="sylva-card p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
              Exportações Excel
            </p>
            <p className="text-2xl font-bold text-[var(--foreground)] mt-1">
              {summary.exports.toLocaleString('pt-BR')}
            </p>
          </div>
          <div className="w-10 h-10 rounded-xl tone-success border flex items-center justify-center">
            <FileSpreadsheet size={18} />
          </div>
        </div>
      </div>

      {/* Filtros */}
      <form onSubmit={handleApplyFilters} className="sylva-card p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1">
              Ação Auditada
            </label>
            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                setPage(1);
              }}
              className="w-full h-9 px-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-[13px] text-[var(--foreground)]"
            >
              <option value="ALL">Todas as ações</option>
              {(Object.keys(ACTION_LABELS) as AuditAction[]).map((key) => (
                <option key={key} value={key}>
                  {ACTION_LABELS[key]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1">
              Usuário
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Ex.: admin, dr.silva"
              className="w-full h-9 px-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-[13px] text-[var(--foreground)]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1">
              Recurso / Atendimento
            </label>
            <input
              type="text"
              value={resourceRef}
              onChange={(e) => setResourceRef(e.target.value)}
              placeholder="Ex.: ATENDIMENTO:12345"
              className="w-full h-9 px-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-[13px] text-[var(--foreground)]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1">
              Data Inicial
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-9 px-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-[13px] text-[var(--foreground)]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)] mb-1">
              Data Final
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPage(1);
              }}
              className="w-full h-9 px-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-[var(--foreground)] text-[13px]"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClearFilters}
            className="gap-1.5"
          >
            <X size={13} />
            Limpar
          </Button>
          <Button type="submit" size="sm" className="gap-1.5">
            <Search size={13} />
            Filtrar Trilha
          </Button>
        </div>
      </form>

      {/* Tabela de Eventos */}
      <div className="sylva-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--card-subtle)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
                <th className="py-3 px-4 font-semibold">Data / Hora</th>
                <th className="py-3 px-4 font-semibold">Usuário</th>
                <th className="py-3 px-4 font-semibold">IP</th>
                <th className="py-3 px-4 font-semibold">Ação</th>
                <th className="py-3 px-4 font-semibold">Recurso / Alvo</th>
                <th className="py-3 px-4 font-semibold">Motivo / Justificativa</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-[13px]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[var(--muted)]">
                    Carregando registros de auditoria LGPD...
                  </td>
                </tr>
              ) : !data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[var(--muted)]">
                    Nenhum evento de auditoria encontrado para os filtros informados.
                  </td>
                </tr>
              ) : (
                data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--card-subtle)] transition-colors">
                    <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[12px] text-[var(--foreground-secondary)]">
                      {new Date(item.createdAt).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-semibold text-[var(--foreground)]">{item.username}</div>
                      {item.role && (
                        <span className="text-[10px] uppercase tracking-wider text-[var(--muted)]">
                          {item.role}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[12px] text-[var(--muted)]">
                      {item.ipAddress || '-'}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <Badge
                        variant="outline"
                        className={`text-[11px] font-medium ${getActionBadgeClass(item.action)}`}
                      >
                        {ACTION_LABELS[item.action] || item.action}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-4 max-w-[340px]">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                        {item.resourceType || '-'}
                      </div>
                      <div className="font-mono text-[12px] text-[var(--foreground)] break-all">
                        {item.resourceRef || '-'}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-[12px] text-[var(--foreground-secondary)] max-w-[260px]">
                      {item.reason || '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginação */}
        {data && data.total > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-[var(--border)] bg-[var(--card-subtle)] text-[12px] text-[var(--foreground-secondary)]">
            <span>
              Página <strong>{data.page}</strong> de <strong>{totalPages}</strong> —{' '}
              {data.total.toLocaleString('pt-BR')} registro(s)
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || loading}
              >
                <ChevronLeft size={14} />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || loading}
              >
                <ChevronRight size={14} />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

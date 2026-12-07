import Link from 'next/link';
import { ArrowLeft, ShieldCheck, Mail, Lock, Clock, FileCheck2, AlertTriangle } from 'lucide-react';
import { LEGAL_INFO } from '@/lib/legal';

export const metadata = {
  title: 'Política de Privacidade e LGPD | Goverdoc Pro',
  description:
    'Informações sobre tratamento de dados pessoais, bases legais, retenção, direitos do titular e contato do DPO no Goverdoc Pro.',
};

export default function PrivacidadePage() {
  return (
    <div className="min-h-screen sylva-canvas text-[var(--foreground)] py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/connect"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full sylva-pill text-xs font-semibold text-[var(--foreground-secondary)] hover:text-[var(--foreground)] transition-colors"
          >
            <ArrowLeft size={14} />
            <span>Voltar para o Login</span>
          </Link>

          <Link
            href="/termos"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full sylva-pill text-xs font-semibold text-[var(--accent-ink)] hover:brightness-105 transition-all"
          >
            <FileCheck2 size={14} />
            <span>Ver Termos de Uso</span>
          </Link>
        </div>

        <header className="sylva-card p-6 sm:p-8 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border tone-info text-[11px] font-bold uppercase tracking-wider">
            <ShieldCheck size={14} />
            <span>Conformidade LGPD • Lei nº 13.709/2018</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Política de Privacidade — {LEGAL_INFO.productName}
          </h1>
          <p className="text-xs text-[var(--muted)]">
            Última atualização: {LEGAL_INFO.lastUpdated} • Controlador:{' '}
            <strong className="text-[var(--foreground)]">{LEGAL_INFO.controllerName}</strong>
          </p>
        </header>

        <main className="space-y-5 text-sm leading-relaxed text-[var(--foreground-secondary)]">
          <section className="sylva-card p-6 space-y-2.5">
            <h2 className="text-base font-bold text-[var(--foreground)]">
              1. Controlador e Encarregado pelo Tratamento de Dados (DPO)
            </h2>
            <p>
              Esta política descreve como o <strong>{LEGAL_INFO.productName}</strong>, sob
              responsabilidade de <strong>{LEGAL_INFO.controllerName}</strong>, trata dados
              pessoais coletados na autenticação, operação de governança documental e trilha de
              auditoria. Em ambientes hospitalares implantados on-premise ou em nuvem privada, a
              instituição contratante atua como Controladora dos dados assistenciais do prontuário.
            </p>
            <div className="p-4 rounded-2xl bg-[var(--card-subtle)] border border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-[var(--foreground)]">{LEGAL_INFO.dpoName}</p>
                <p className="text-xs text-[var(--muted)]">
                  Canal oficial para dúvidas, solicitações de titulares e comunicações de LGPD
                </p>
              </div>
              <a
                href={`mailto:${LEGAL_INFO.dpoEmail}`}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-[var(--lime)] text-[var(--lime-ink)] text-xs font-bold shrink-0 hover:brightness-105 transition-all"
              >
                <Mail size={14} />
                <span>{LEGAL_INFO.dpoEmail}</span>
              </a>
            </div>
          </section>

          <section className="sylva-card p-6 space-y-3">
            <h2 className="text-base font-bold text-[var(--foreground)]">
              2. Dados Coletados, Finalidades e Bases Legais
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--foreground)]">
                    <th className="py-2.5 pr-4 font-bold">Categoria de Dado</th>
                    <th className="py-2.5 pr-4 font-bold">Finalidade</th>
                    <th className="py-2.5 font-bold">Base Legal (LGPD)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-[var(--foreground)]">
                      Credenciais e identificação (usuário/e-mail corporativo, perfil RBAC, 2FA)
                    </td>
                    <td className="py-3 pr-4">
                      Autenticação, controle de acesso por perfil e segregação de funções.
                    </td>
                    <td className="py-3">
                      Execução de contrato e legítimo interesse de segurança (Art. 7º, V e IX).
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-[var(--foreground)]">
                      Logs de auditoria e justificativas (timestamp, ação, motivo declarado)
                    </td>
                    <td className="py-3 pr-4">
                      Rastreabilidade de acessos, revelação de texto clínico e conformidade.
                    </td>
                    <td className="py-3">
                      Cumprimento de obrigação legal/regulatória e tutela da saúde (Art. 7º, II e
                      Art. 11, II, f).
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-[var(--foreground)]">
                      Metadados de formulários Oracle/MV e comparação clínica sob demanda
                    </td>
                    <td className="py-3 pr-4">
                      Governança de versões, regras SQL, dependências e auditoria de qualidade
                      assistencial.
                    </td>
                    <td className="py-3">
                      Tutela da saúde e execução de contrato com a instituição de saúde (Art. 11,
                      II, f).
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="sylva-card p-6 space-y-3">
            <h2 className="text-base font-bold text-[var(--foreground)] flex items-center gap-2">
              <Clock size={16} className="text-[var(--accent-ink)]" />
              <span>3. Prazos de Retenção por Tipo de Dado</span>
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
              <li>
                <strong>Sessão autenticada (cookie HttpOnly criptografado AES-256):</strong>{' '}
                expiração automática por inatividade ou encerramento imediato no logout.
              </li>
              <li>
                <strong>Trilha de auditoria LGPD (revelações clínicas, exportações e acessos):</strong>{' '}
                mantida pelo período mínimo de <strong>5 (cinco) anos</strong> ou conforme política
                de guarda documental da instituição hospitalar.
              </li>
              <li>
                <strong>Textos clínicos comparados na auditoria de similaridade:</strong> ocultos por
                padrão, carregados sob demanda após registro de motivo e não persistidos no
                navegador após o fechamento da visualização.
              </li>
              <li>
                <strong>Ambiente de Demonstração (Sandbox):</strong> utiliza exclusivamente dados
                100% fictícios, sem vínculo com pacientes ou instituições reais.
              </li>
            </ul>
          </section>

          <section className="sylva-card p-6 space-y-2.5">
            <h2 className="text-base font-bold text-[var(--foreground)] flex items-center gap-2">
              <Lock size={16} className="text-[var(--accent-ink)]" />
              <span>4. Direitos do Titular</span>
            </h2>
            <p className="text-xs sm:text-sm">
              Nos termos do Art. 18 da LGPD, o titular pode solicitar confirmação de existência de
              tratamento, acesso aos dados, correção de dados incompletos ou desatualizados,
              eliminação quando aplicável, informações sobre compartilhamento e revogação de
              consentimento pelo canal{' '}
              <a
                href={`mailto:${LEGAL_INFO.dpoEmail}`}
                className="font-semibold text-[var(--accent-ink)] underline"
              >
                {LEGAL_INFO.dpoEmail}
              </a>
              .
            </p>
          </section>

          <section className="sylva-card p-6 space-y-2.5">
            <h2 className="text-base font-bold text-[var(--foreground)] flex items-center gap-2">
              <AlertTriangle size={16} className="text-[var(--accent-ink)]" />
              <span>5. Segurança e Procedimento para Incidentes</span>
            </h2>
            <p className="text-xs sm:text-sm">
              Adotamos criptografia em trânsito (TLS), sessões HttpOnly com assinatura e
              criptografia AES-256, bloqueio SQL Read-Only na camada de conexão Oracle e registro
              auditável de acessos sensíveis. Em caso de suspeita ou confirmação de incidente de
              segurança envolvendo dados pessoais, o evento deve ser comunicado imediatamente ao
              DPO pelo e-mail{' '}
              <a
                href={`mailto:${LEGAL_INFO.dpoEmail}`}
                className="font-semibold text-[var(--accent-ink)] underline"
              >
                {LEGAL_INFO.dpoEmail}
              </a>{' '}
              para avaliação de risco, contenção técnica e eventual comunicação à ANPD e aos
              titulares nos prazos legais.
            </p>
          </section>
        </main>
      </div>
    </div>
  );
}

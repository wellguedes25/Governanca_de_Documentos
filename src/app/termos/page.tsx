import Link from 'next/link';
import { ArrowLeft, FileCheck2, ShieldCheck, Mail } from 'lucide-react';
import { LEGAL_INFO } from '@/lib/legal';

export const metadata = {
  title: 'Termos de Uso | Goverdoc Pro',
  description:
    'Condições de uso, responsabilidades de acesso, sigilo clínico e políticas operacionais do Goverdoc Pro.',
};

export default function TermosPage() {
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
            href="/privacidade"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full sylva-pill text-xs font-semibold text-[var(--accent-ink)] hover:brightness-105 transition-all"
          >
            <ShieldCheck size={14} />
            <span>Ver Política de Privacidade</span>
          </Link>
        </div>

        <header className="sylva-card p-6 sm:p-8 space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border tone-info text-[11px] font-bold uppercase tracking-wider">
            <FileCheck2 size={14} />
            <span>Condições de Uso da Plataforma</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            Termos de Uso — {LEGAL_INFO.productName}
          </h1>
          <p className="text-xs text-[var(--muted)]">
            Última atualização: {LEGAL_INFO.lastUpdated} • Responsável:{' '}
            <strong className="text-[var(--foreground)]">{LEGAL_INFO.controllerName}</strong>
          </p>
        </header>

        <main className="space-y-5 text-sm leading-relaxed text-[var(--foreground-secondary)]">
          <section className="sylva-card p-6 space-y-2.5">
            <h2 className="text-base font-bold text-[var(--foreground)]">1. Objeto e Escopo</h2>
            <p className="text-xs sm:text-sm">
              O <strong>{LEGAL_INFO.productName}</strong> é uma plataforma de governança técnica e
              clínica de documentos de prontuário eletrônico integrada a ambientes Oracle/MV. O
              acesso é destinado exclusivamente a profissionais autorizados pela instituição
              contratante ou a avaliadores no modo Demonstração (Sandbox).
            </p>
          </section>

          <section className="sylva-card p-6 space-y-2.5">
            <h2 className="text-base font-bold text-[var(--foreground)]">
              2. Credenciais, Perfis e Sigilo
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm">
              <li>
                As credenciais de acesso são individuais e intransferíveis, sujeitas a controle por
                perfil (RBAC) e autenticação multifator (2FA/SSO) quando habilitada.
              </li>
              <li>
                Toda revelação de conteúdo clínico na auditoria de similaridade exige justificativa
                explícita e é registrada de forma auditável.
              </li>
              <li>
                A camada de consulta ao banco Oracle opera sob política estrita de leitura
                (Read-Only), sendo vedado o uso da ferramenta para tentativa de alteração direta de
                registros assistenciais.
              </li>
            </ul>
          </section>

          <section className="sylva-card p-6 space-y-2.5">
            <h2 className="text-base font-bold text-[var(--foreground)]">
              3. Modo Demonstração (Sandbox)
            </h2>
            <p className="text-xs sm:text-sm">
              O ambiente de demonstração pública utiliza exclusivamente unidades, documentos,
              regras e registros clínicos fictícios para fins de avaliação funcional. Não insira
              dados reais de pacientes ou credenciais produtivas no ambiente sandbox.
            </p>
          </section>

          <section className="sylva-card p-6 space-y-2.5">
            <h2 className="text-base font-bold text-[var(--foreground)]">
              4. Privacidade e Contato
            </h2>
            <p className="text-xs sm:text-sm">
              O tratamento de dados pessoais é regido pela nossa{' '}
              <Link href="/privacidade" className="font-semibold text-[var(--accent-ink)] underline">
                Política de Privacidade
              </Link>
              . Solicitações institucionais, relatos de segurança ou contato com o DPO podem ser
              enviados para{' '}
              <a
                href={`mailto:${LEGAL_INFO.dpoEmail}`}
                className="inline-flex items-center gap-1 font-semibold text-[var(--accent-ink)] underline"
              >
                <Mail size={12} />
                <span>{LEGAL_INFO.dpoEmail}</span>
              </a>
              .
            </p>
          </section>
        </main>
      </div>
    </div>
  );
}

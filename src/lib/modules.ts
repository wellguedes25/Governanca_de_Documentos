export type AppModuleKey =
  | 'dashboard'
  | 'documentos'
  | 'perfis-clinicos'
  | 'migracao'
  | 'linhagem'
  | 'hospitais'
  | 'similaridade'
  | 'dependencias-bi';

export type EnabledPagesMap = Record<AppModuleKey, boolean>;

export interface AppModuleDefinition {
  key: AppModuleKey;
  href: string;
  label: string;
  description: string;
  defaultEnabled: boolean;
}

export const APP_MODULES: ReadonlyArray<AppModuleDefinition> = [
  {
    key: 'dashboard',
    href: '/dashboard',
    label: 'Visão Geral',
    description: 'Cockpit executivo, KPIs clínicos, Curva ABC e adesão.',
    defaultEnabled: true,
  },
  {
    key: 'documentos',
    href: '/documentos',
    label: 'Catálogo de Documentos',
    description: 'Matriz multi-empresa, versões, campos, regras e metadados.',
    defaultEnabled: true,
  },
  {
    key: 'perfis-clinicos',
    href: '/perfis-clinicos',
    label: 'Perfis Clínicos',
    description: 'Perfis assistenciais, árvore de módulos e parâmetros do PEP.',
    defaultEnabled: true,
  },
  {
    key: 'migracao',
    href: '/migracao',
    label: 'Governança de Migração',
    description: 'Esteira Kanban V2 Flex ➔ V3 HTML5 e backlog de conversão.',
    defaultEnabled: false,
  },
  {
    key: 'linhagem',
    href: '/linhagem',
    label: 'Linhagem Global',
    description: 'Grafo interativo de dependências SQL entre documentos.',
    defaultEnabled: true,
  },
  {
    key: 'hospitais',
    href: '/hospitais',
    label: 'Hospitais & Unidades',
    description: 'Produção clínica e SLA de assinatura por unidade MV.',
    defaultEnabled: true,
  },
  {
    key: 'similaridade',
    href: '/similaridade',
    label: 'Auditoria Similaridade',
    description: 'Motor NLP de detecção de cópia e cola em prontuários.',
    defaultEnabled: false,
  },
  {
    key: 'dependencias-bi',
    href: '/dependencias-bi',
    label: 'Dependências BI',
    description: 'Inventário de relatórios Power BI, views e indicadores.',
    defaultEnabled: true,
  },
];

export const DEFAULT_ENABLED_PAGES: EnabledPagesMap = APP_MODULES.reduce((acc, mod) => {
  acc[mod.key] = mod.defaultEnabled;
  return acc;
}, {} as EnabledPagesMap);

export function normalizeEnabledPages(
  input?: Partial<Record<string, unknown>> | null
): EnabledPagesMap {
  const result = { ...DEFAULT_ENABLED_PAGES };
  if (input && typeof input === 'object') {
    for (const mod of APP_MODULES) {
      const val = input[mod.key];
      if (typeof val === 'boolean') {
        result[mod.key] = val;
      }
    }
  }

  const anyEnabled = APP_MODULES.some((mod) => result[mod.key]);
  if (!anyEnabled) {
    result.dashboard = true;
  }
  return result;
}

export function getModuleByPath(pathname: string): AppModuleDefinition | undefined {
  return APP_MODULES.find(
    (mod) => pathname === mod.href || pathname.startsWith(`${mod.href}/`)
  );
}

export function getFirstEnabledRoute(map: EnabledPagesMap): string {
  const first = APP_MODULES.find((mod) => map[mod.key] !== false);
  return first ? first.href : '/dashboard';
}

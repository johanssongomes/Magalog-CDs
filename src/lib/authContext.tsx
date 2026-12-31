import React, { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import initialColaboradores from '../data/initialColaboradores.json'
import initialUsers from '../data/initialUsers.json'

export type UserRole = string

export interface ColaboradorData {
  cd?: string
  id: string
  contratado: string
  login?: string
  cpf?: string
  rg?: string
  sexo?: string
  cargoAnterior?: string
  cargo: string
  dataAdmissao?: string
  dataNascimento?: string
  situacaoSistema?: string
  status?: string
  possuiMedidas?: string
  possuiFeedback?: string
  idLider?: string
  nomeLider?: string
  setor?: string
  area?: string
  turno?: string
  ferias?: string
  codCentroCusto?: string
  centroDeCusto?: string
  gerencia?: string
  periodo45Dias?: string
  periodo90Dias?: string
  diaNiver?: string
  mesNiver?: string
  aniversario?: string
  novaIdade?: string
  tempoDeEmpresa?: string
  mesAdm?: string
  diaAdm?: string
  anoAdm?: string
  selos?: string[]
}

export const LISTA_AREAS_OPCOES = [
  'PLANEJAMENTO',
  'EXPEDIÇÃO',
  'RECEBIMENTO',
  'TRANSPORTE',
  'CONTROLE DE ESTOQUE',
  'REVERSA (DQS)',
  'APOIO (OUTRAS AREAS)',
  'GENRENCIA',
  'C&D'
] as const

export const LISTA_SITUACAO_SISTEMA_OPCOES = [
  'Em Atividade Normal',
  'Gozando Férias',
  'Auxílio-Doença',
  'Acidente do Trabalho',
  'Prorrogação Licença-Maternidade - Lei 11.770/08',
  'Licença Maternidade',
  'Licença Paternidade',
  'Afastamento Previdenciário',
  'Suspensão Contratual',
  'Demitido / Desligado'
] as const

export interface AppUserProfile {
  id: string
  user_id?: string
  colaborador_id?: string
  email: string
  name: string
  role: UserRole
  cargo?: string
  allowed_pages: string[]
  allowed_subpages?: string[]
  active: boolean
  password_hash?: string
  avatar_url?: string
  bio?: string
  phone?: string
  selos?: string[]
  dados_colaborador?: ColaboradorData
}

// Subpáginas do sistema catalogadas por página principal
export const AVAILABLE_SUBPAGES: { id: string; pageId: string; label: string }[] = [
  // Gestão 360° (PMTs e Módulos)
  { id: 'sub-pmt-expedicao', pageId: 'pmts', label: 'PMT Expedição' },
  { id: 'sub-pmt-expedicao-pg1', pageId: 'pmts', label: 'PMT Expedição • Pg 1' },
  { id: 'sub-pmt-expedicao-pg2', pageId: 'pmts', label: 'PMT Expedição • Pg 2' },
  { id: 'sub-pmt-expedicao-pg3', pageId: 'pmts', label: 'PMT Expedição • Pg 3' },
  { id: 'sub-pmt-expedicao-pg4', pageId: 'pmts', label: 'PMT Expedição • Pg 4' },
  { id: 'sub-pmt-recebimento', pageId: 'pmts', label: 'PMT Recebimento' },
  { id: 'sub-pmt-quadro', pageId: 'pmts', label: 'Quadro de Colaboradores' },
  { id: 'sub-pmt-promocionais', pageId: 'pmts', label: 'Itens Promocionais • NE/NO/CO' },
  { id: 'sub-pmt-tableau', pageId: 'pmts', label: 'Tableau Indicadores' },
  { id: 'sub-pmt-carteira-cds', pageId: 'pmts', label: 'Carteira CDs • Looker' },
  // NS (Nível de Serviço)
  { id: 'sub-pmt-ns', pageId: 'pmts', label: 'NS (Nível de Serviço)' },
  { id: 'sub-ns-cliente', pageId: 'pmts', label: 'NS • NS Cliente' },
  { id: 'sub-ns-base', pageId: 'pmts', label: 'NS • NS Base' },
  // NS Eclusa
  { id: 'sub-pmt-ns-eclusa', pageId: 'pmts', label: 'NS Eclusa (Módulo Completo)' },
  { id: 'sub-ns-eclusa-preventivo', pageId: 'pmts', label: 'NS Eclusa • Preventivo Eclusa' },
  { id: 'sub-ns-eclusa-base', pageId: 'pmts', label: 'NS Eclusa • NS Eclusa Base' },
  // NS 1P Tableau
  { id: 'sub-pmt-ns-1p-tableau', pageId: 'pmts', label: 'NS 1P Tableau (bi.luizalabs.com)' },
  { id: 'sub-pmt-ns-eclusa-tableau', pageId: 'pmts', label: 'NS 1P Eclusa Tableau (bi.luizalabs.com)' },
  // Sub-abas do Quadro
  { id: 'sub-quadro-dashboard', pageId: 'pmts', label: 'Quadro • Dashboard' },
  { id: 'sub-quadro-tt', pageId: 'pmts', label: 'Quadro TT (Base & Cadastro)' },
  { id: 'sub-quadro-bh', pageId: 'pmts', label: 'Quadro • Banco de Horas' },
  { id: 'sub-quadro-padu', pageId: 'pmts', label: 'Quadro • Controle PADU' },
  { id: 'sub-quadro-medio', pageId: 'pmts', label: 'Quadro Médio (Grade)' },
  { id: 'sub-apontamento', pageId: 'pmts', label: 'Quadro • Apontamento Diário' },
  // Gestão Orçamentária
  { id: 'sub-budget-visao_geral', pageId: 'budget', label: 'Orçamento • Visão Geral' },
  { id: 'sub-budget-orcamento_disponivel', pageId: 'budget', label: 'Orçamento • Disponível' },
  { id: 'sub-budget-despesas_realizadas', pageId: 'budget', label: 'Orçamento • Despesas Realizadas' },
  { id: 'sub-budget-compromissos_futuros', pageId: 'budget', label: 'Orçamento • Compromissos' },
  { id: 'sub-budget-previsto_x_realizado', pageId: 'budget', label: 'Orçamento • Previsto × Realizado' },
  { id: 'sub-budget-historico_mensal', pageId: 'budget', label: 'Orçamento • Histórico Mensal' },
  { id: 'sub-budget-cartao_corporativo', pageId: 'budget', label: 'Orçamento • Cartão Corporativo' },
  // Equipamentos
  { id: 'sub-catalog-dashboard', pageId: 'catalog', label: 'Equipamentos • Dashboard' },
  { id: 'sub-catalog-list', pageId: 'catalog', label: 'Equipamentos • Cadastrados' },
  { id: 'sub-catalog-maintenance', pageId: 'catalog', label: 'Equipamentos • Manutenções' },
  { id: 'sub-catalog-reports', pageId: 'catalog', label: 'Equipamentos • Relatórios' },
  // Central Operacional
  { id: 'sub-settings-p1', pageId: 'settings', label: 'Central • Visão Geral & Fluxo' },
  { id: 'sub-settings-p2', pageId: 'settings', label: 'Central • Docas & Expedição' },
  { id: 'sub-settings-p3', pageId: 'settings', label: 'Central • Métricas de Turno' },
  { id: 'sub-settings-p4', pageId: 'settings', label: 'Central • Auditoria' },
  { id: 'sub-settings-p5', pageId: 'settings', label: 'Central • Parâmetros & Configurações' },
  // Supply Lojas
  { id: 'sub-supply-painel', pageId: 'supply-lojas', label: 'Supply • Painel Supply' },
  { id: 'sub-supply-dashboard', pageId: 'supply-lojas', label: 'Supply • Dashboard' },
  { id: 'sub-supply-relatorio', pageId: 'supply-lojas', label: 'Supply • Relatório Supply' },
  // PCP J'S Martins (PCP Master)
  { id: 'sub-pcp-planejamento', pageId: 'pcp-js-martins', label: "PCP • Planejamento" },
  { id: 'sub-pcp-checkin-expedicao', pageId: 'pcp-js-martins', label: "PCP • Check in Expedição (Módulo Completo)" },
  { id: 'sub-pcp-checkin-expedicao-1', pageId: 'pcp-js-martins', label: "PCP • Check in Expedição • 1" },
  { id: 'sub-pcp-checkin-expedicao-2', pageId: 'pcp-js-martins', label: "PCP • Check in Expedição • 2" },
  { id: 'sub-pcp-checkin-expedicao-3', pageId: 'pcp-js-martins', label: "PCP • Check in Expedição • 3" },
  { id: 'sub-pcp-checkin-expedicao-4', pageId: 'pcp-js-martins', label: "PCP • Check in Expedição • 4" },
  { id: 'sub-pcp-programacao', pageId: 'pcp-js-martins', label: "PCP • Programação" },
  { id: 'sub-pcp-controle', pageId: 'pcp-js-martins', label: "PCP • Controle & Acompanhamento" },
  { id: 'sub-pcp-cadastros', pageId: 'pcp-js-martins', label: "PCP • Cadastros Auxiliares" },
  { id: 'sub-pcp-api-pcp', pageId: 'pcp-js-martins', label: "PCP • API PCP" },
  { id: 'sub-pcp-controle-carga', pageId: 'pcp-js-martins', label: "PCP • Cargas (Controle de Carga)" },
  { id: 'sub-pcp-entregas-tracking', pageId: 'pcp-js-martins', label: "PCP • Mobile Tracking (Entregas)" },
  { id: 'sub-pcp-rpp', pageId: 'pcp-js-martins', label: "PCP • R.P.P (Módulo Completo)" },
  { id: 'sub-pcp-rpp-preventivo', pageId: 'pcp-js-martins', label: "PCP • R.P.P • Picking Preventivo" },
  { id: 'sub-pcp-rpp-reverso', pageId: 'pcp-js-martins', label: "PCP • R.P.P • Picking Reverso" },
  { id: 'sub-pcp-rpp-estoque', pageId: 'pcp-js-martins', label: "PCP • R.P.P • Estoque" },
  { id: 'sub-pcp-san', pageId: 'pcp-js-martins', label: "PCP • SAN (Consulta Pedido San Diego)" },
  { id: 'sub-pcp-painel-cronograma', pageId: 'pcp-js-martins', label: "PCP • Planejamento • Painel Cronograma" },
  // Agenda & Reuniões
  { id: 'sub-agenda-overview', pageId: 'agenda', label: 'Agenda • Visão Geral' },
  { id: 'sub-agenda-calendar', pageId: 'agenda', label: 'Agenda • Calendário' },
  { id: 'sub-agenda-meetings', pageId: 'agenda', label: 'Agenda • Reuniões' },
  { id: 'sub-agenda-minutes', pageId: 'agenda', label: 'Agenda • Atas (ATAs)' },
  { id: 'sub-agenda-actions', pageId: 'agenda', label: 'Agenda • Planos de Ação' },
  { id: 'sub-agenda-events', pageId: 'agenda', label: 'Agenda • Eventos' },
  // Kanban
  { id: 'sub-kanban-painel', pageId: 'kanban', label: 'Kanban • Porta-Paletes CD 994' }
]

// Permissões padrão por cargo / senioridade
export const getDefaultPagesForCargo = (cargo: string): string[] => {
  const c = (cargo || '').trim().toUpperCase()
  if (c === 'ADMIN' || c === 'ADMINISTRADOR' || c.startsWith('ADMIN ') || c.endsWith(' ADMIN') || c.includes('DIRETOR')) {
    return ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'catalog', 'pmts', 'agenda', 'budget', 'inventory', 'settings', 'links', 'users', 'kanban']
  }
  if (c.includes('GERENTE')) {
    return ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'catalog', 'pmts', 'agenda', 'budget', 'inventory', 'links', 'kanban']
  }
  if (c.includes('COORDENADOR')) {
    return ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'catalog', 'pmts', 'agenda', 'budget', 'inventory', 'links', 'kanban']
  }
  if (c.includes('SUPERVISOR')) {
    return ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'catalog', 'pmts', 'agenda', 'inventory', 'links', 'kanban']
  }
  if (c.includes('LIDER') || c.includes('LÍDER')) {
    return ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'catalog', 'agenda', 'inventory', 'links', 'kanban']
  }
  if (c.includes('ANALISTA') || c.includes('CONSULTOR')) {
    return ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'pmts', 'agenda', 'inventory', 'links', 'kanban']
  }
  // Conferentes, Operadores, Assistentes, Médicos, etc.
  return ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'agenda', 'inventory', 'links']
}

// Subpáginas padrão por cargo (apenas das páginas às quais o cargo tem acesso)
export const getDefaultSubpagesForCargo = (cargo: string): string[] => {
  const allowedPages = getDefaultPagesForCargo(cargo)
  return AVAILABLE_SUBPAGES.filter(s => allowedPages.includes(s.pageId)).map(s => s.id)
}

export const DEFAULT_ROLE_PAGES: Record<string, string[]> = {
  admin: ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'catalog', 'pmts', 'agenda', 'budget', 'inventory', 'settings', 'links', 'users'],
  gerente: ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'catalog', 'pmts', 'agenda', 'budget', 'inventory', 'links'],
  coordenador: ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'catalog', 'pmts', 'agenda', 'budget', 'inventory', 'links'],
  supervisor: ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'catalog', 'pmts', 'agenda', 'inventory', 'links'],
  lider: ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'catalog', 'agenda', 'inventory', 'links'],
  bp: ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'pmts', 'agenda', 'inventory', 'links'],
  colaborador: ['dashboard', 'performance', 'supply-lojas', 'pcp-js-martins', 'agenda', 'inventory', 'links']
}

export const mapCargoToValidRole = (cargo: string): string => {
  const c = (cargo || '').trim().toUpperCase()
  if (c === 'ADMIN' || c === 'ADMINISTRADOR' || c.startsWith('ADMIN ') || c.endsWith(' ADMIN')) return 'admin'
  if (c.includes('GERENTE')) return 'gerente'
  if (c.includes('COORDENADOR')) return 'coordenador'
  if (c.includes('SUPERVISOR')) return 'supervisor'
  if (c.includes('LIDER') || c.includes('LÍDER')) return 'lider'
  if (c.includes('ANALISTA') || c.includes('CONSULTOR')) return 'bp'
  return 'colaborador'
}
export interface OnlineUser {
  id: string
  name: string
  email: string
  role: UserRole
  cargo?: string
  avatar_url?: string
  logged_at: string
  online_at: string
}

interface AuthContextType {
  user: AppUserProfile | null
  loading: boolean
  onlineUsers: OnlineUser[]
  recentUsers: OnlineUser[]
  login: (email: string, password: string) => Promise<{ error?: string }>
  logout: () => Promise<void>
  hasPermission: (pageId: string, subpageId?: string) => boolean
  refreshProfile: () => Promise<void>
  updateProfile: (updates: Partial<AppUserProfile>) => Promise<void>
}

const AuthContext = createContext<AuthContextType>({} as AuthContextType)

export async function triggerForceClientRefresh(
  mode: 'reload' | 'logout',
  requestedBy?: string
): Promise<{ success: boolean; error?: string }> {
  const version = Date.now()
  const now = new Date().toISOString()
  try {
    // Atualiza a versão local do próprio admin para não se derrubar ao clicar em 'reload'/'logout'
    try {
      localStorage.setItem('magalog_seen_force_version', String(version))
    } catch {}
    const { error } = await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: 'app_force_reload_version',
          value: JSON.stringify({
            version,
            mode,
            by: requestedBy || 'admin',
            updated_at: now,
          }),
          updated_at: now,
        },
        { onConflict: 'cell_key' }
      )
    if (error) return { success: false, error: error.message }
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao enviar comando global.' }
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AppUserProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [onlineUsers, setOnlineUsers] = useState<OnlineUser[]>([])
  const [recentUsers, setRecentUsers] = useState<OnlineUser[]>([])

  // Helper para persistência dedicada e imediata do avatar por e-mail no navegador
  const getStoredAvatar = (email?: string): string => {
    if (!email) return ''
    try {
      const clean = email.trim().toLowerCase()
      return localStorage.getItem(`magalog_avatar_${clean}`) || ''
    } catch {
      return ''
    }
  }

  const setStoredAvatar = (email: string | undefined, avatar: string | undefined) => {
    if (!email) return
    try {
      const clean = email.trim().toLowerCase()
      if (avatar) {
        localStorage.setItem(`magalog_avatar_${clean}`, avatar)
      }
    } catch { }
  }

  // Helper robusto para encontrar o colaborador correspondente na base por e-mail, login, nome ou id
  const findColaboradorMatch = (email?: string, name?: string, id?: string) => {
    const cleanMail = (email || '').toLowerCase().trim()
    const loginPrefix = cleanMail.split('@')[0]
    const cleanName = (name || '').toLowerCase().trim()

    // Caso especial mestre
    if (cleanMail === 'johansson.gomes@magazineluiza.com.br' || cleanMail === 'joh_gomes@magalog.com.br') {
      const matchMaster = (initialColaboradores as any[]).find(c => String(c.id) === '169959')
      if (matchMaster) return matchMaster
    }

    if (id) {
      const byId = (initialColaboradores as any[]).find(c => String(c.id) === String(id))
      if (byId) return byId
    }

    const byColab = (initialColaboradores as any[]).find(c => {
      const cId = String(c.id || '').trim()
      const cLogin = (c.login || '').toLowerCase().trim()
      const cContratado = (c.contratado || '').toLowerCase().trim()
      if (id && cId === String(id).trim()) return true
      if (cLogin && (cleanMail.includes(cLogin) || loginPrefix === cLogin || loginPrefix.includes(cLogin))) return true
      if (cleanName && cContratado && (cleanName === cContratado || cleanName.includes(cContratado) || cContratado.includes(cleanName))) return true
      return false
    })
    if (byColab) return byColab

    // Também verifica em initialUsers e no cache de usuários locais
    const userCandidates: any[] = []
    try {
      const localUsers = localStorage.getItem('magalog_users_list')
      if (localUsers) {
        userCandidates.push(...JSON.parse(localUsers))
      }
    } catch { }
    userCandidates.push(...(initialUsers as any[]))

    const byUser = userCandidates.find(u => {
      const uEmail = (u.email || '').toLowerCase().trim()
      const uLogin = (u.dados_colaborador?.login || uEmail.split('@')[0] || '').toLowerCase().trim()
      const uName = (u.name || u.dados_colaborador?.contratado || '').toLowerCase().trim()
      const uId = String(u.colaborador_id || u.id || '').trim()
      if (id && uId === String(id).trim()) return true
      if (uEmail && cleanMail && (uEmail === cleanMail || cleanMail.includes(uEmail) || uEmail.includes(cleanMail))) return true
      if (uLogin && (loginPrefix === uLogin || cleanMail.includes(uLogin))) return true
      if (cleanName && uName && (cleanName === uName || cleanName.includes(uName) || uName.includes(cleanName))) return true
      return false
    })

    if (byUser) {
      return {
        id: byUser.colaborador_id || byUser.id,
        contratado: byUser.name,
        cargo: byUser.cargo || byUser.dados_colaborador?.cargo || byUser.role,
        login: byUser.dados_colaborador?.login || byUser.email?.split('@')[0]
      }
    }

    return undefined
  }

  // Carregar sessão e perfil do Supabase
  const loadProfile = async (authUserId: string, authEmail: string) => {
    const cleanEmail = authEmail.trim().toLowerCase()
    const cachedAvatar = getStoredAvatar(cleanEmail)
    try {
      const { data, error } = await supabase
        .from('app_users')
        .select('*')
        .or(`user_id.eq.${authUserId},email.eq.${cleanEmail}`)
        .maybeSingle()

      // Buscar perfil conhecido da base inicial / cache local
      let knownUser: any = null
      try {
        const localUsers = localStorage.getItem('magalog_users_list')
        if (localUsers) {
          const parsed = JSON.parse(localUsers)
          knownUser = parsed.find((u: any) => (u.email || '').trim().toLowerCase() === cleanEmail)
        }
      } catch { }
      if (!knownUser) {
        knownUser = (initialUsers as any[]).find(u => (u.email || '').trim().toLowerCase() === cleanEmail)
      }

      if (data && !error) {
        const colabInfo = findColaboradorMatch(data.email, data.name || knownUser?.name, data.colaborador_id || knownUser?.colaborador_id || knownUser?.id)

        // Tenta buscar campos extras de perfil (foto, bio, phone)
        let extraProfile: any = null
        try {
          const profileStorageKey = `_user_extra_profile_${cleanEmail}`
          const { data: extraRow } = await supabase
            .from('performance_metrics')
            .select('value')
            .eq('cell_key', profileStorageKey)
            .maybeSingle()
          if (extraRow?.value) {
            extraProfile = JSON.parse(extraRow.value)
          }
        } catch { }

        const finalAvatar = data.avatar_url || extraProfile?.avatar_url || cachedAvatar || undefined
        if (finalAvatar) setStoredAvatar(cleanEmail, finalAvatar)

        const isInitialAdmin = cleanEmail.includes('admin') || cleanEmail.includes('joh_gomes') || cleanEmail === 'johansson.gomes@magazineluiza.com.br'

        // Resolução sólida do Cargo: prioriza colabInfo, conhecido, e nunca substitui um cargo especializado por "colaborador"
        let resolvedCargo = colabInfo?.cargo || knownUser?.cargo
        if (!resolvedCargo || resolvedCargo.toLowerCase() === 'colaborador') {
          if (data.cargo && data.cargo.toLowerCase() !== 'colaborador') {
            resolvedCargo = data.cargo
          } else if (data.role && data.role.toLowerCase() !== 'colaborador') {
            resolvedCargo = data.role
          } else if (isInitialAdmin) {
            resolvedCargo = 'COORDENADOR LOGISTICA'
          } else {
            resolvedCargo = colabInfo?.cargo || knownUser?.cargo || data.cargo || 'Colaborador'
          }
        }

        const resolvedColabId = colabInfo?.id || (isInitialAdmin ? '169959' : data.colaborador_id || knownUser?.colaborador_id || knownUser?.id || data.id)

        let resolvedRole = data.role
        if (!resolvedRole || resolvedRole.toLowerCase() === 'colaborador') {
          if (isInitialAdmin) {
            resolvedRole = 'admin'
          } else if (resolvedCargo && resolvedCargo.toLowerCase() !== 'colaborador') {
            resolvedRole = mapCargoToValidRole(resolvedCargo)
          } else {
            resolvedRole = 'colaborador'
          }
        }

        const resolvedAllowedSubpages = (Array.isArray(data.allowed_subpages) && data.allowed_subpages.length > 0)
          ? data.allowed_subpages
          : (Array.isArray(extraProfile?.allowed_subpages))
            ? extraProfile.allowed_subpages
            : (Array.isArray(knownUser?.allowed_subpages))
              ? knownUser.allowed_subpages
              : undefined

        const resolvedAllowedPages = (Array.isArray(data.allowed_pages) && data.allowed_pages.length > 0)
          ? data.allowed_pages
          : (Array.isArray(knownUser?.allowed_pages) && knownUser.allowed_pages.length > 0)
            ? knownUser.allowed_pages
            : getDefaultPagesForCargo(resolvedCargo)

        // Resolução sólida do Nome: nunca exibe apenas login/email prefix se houver nome completo cadastrado
        let resolvedName = data.name || colabInfo?.contratado || knownUser?.name
        if (!resolvedName || resolvedName.trim().toLowerCase() === cleanEmail.split('@')[0].toLowerCase() || resolvedName.trim().toLowerCase() === cleanEmail) {
          if (colabInfo?.contratado) {
            resolvedName = colabInfo.contratado
          } else if (knownUser?.name && knownUser.name.toLowerCase() !== cleanEmail.split('@')[0].toLowerCase()) {
            resolvedName = knownUser.name
          } else if (cleanEmail === 'johansson.gomes@magazineluiza.com.br' || cleanEmail === 'joh_gomes@magalog.com.br') {
            resolvedName = 'JOHANSSON MARTINS DE MENESES GOMES'
          }
        }

        const resolvedSelos = (Array.isArray(extraProfile?.selos) && extraProfile.selos.length > 0)
          ? extraProfile.selos
          : (Array.isArray(knownUser?.selos) && knownUser.selos.length > 0)
            ? knownUser.selos
            : (Array.isArray(data.selos) ? data.selos : [])

        const enriched: AppUserProfile = {
          ...data,
          name: resolvedName || data.name || cleanEmail.split('@')[0],
          avatar_url: finalAvatar,
          bio: data.bio || extraProfile?.bio,
          phone: data.phone || extraProfile?.phone,
          colaborador_id: resolvedColabId,
          cargo: resolvedCargo,
          role: resolvedRole as UserRole,
          allowed_pages: resolvedAllowedPages,
          allowed_subpages: resolvedAllowedSubpages,
          selos: resolvedSelos
        }
        localStorage.setItem('magalog_admin_session', JSON.stringify(enriched))
        setUser(enriched)
        return
      }

      // Se não existir registro no app_users, usa dados conhecidos ou fallback
      if (!knownUser) {
        try {
          const localUsers = localStorage.getItem('magalog_users_list')
          if (localUsers) {
            const parsed = JSON.parse(localUsers)
            knownUser = parsed.find((u: any) => (u.email || '').trim().toLowerCase() === cleanEmail)
          }
        } catch { }
        if (!knownUser) {
          knownUser = (initialUsers as any[]).find(u => (u.email || '').trim().toLowerCase() === cleanEmail)
        }
      }

      const colabInfo = findColaboradorMatch(cleanEmail, knownUser?.name, knownUser?.colaborador_id)

      const isMasterAdmin = cleanEmail === 'johansson.gomes@magazineluiza.com.br' || cleanEmail === 'joh_gomes@magalog.com.br'
      const isInitialAdmin = isMasterAdmin || cleanEmail.includes('admin')
      const determinedCargo = colabInfo?.cargo || knownUser?.cargo || (isInitialAdmin ? 'COORDENADOR LOGISTICA' : 'Colaborador')
      const determinedRole = isInitialAdmin ? 'admin' : (knownUser?.role ? mapCargoToValidRole(knownUser.role) : mapCargoToValidRole(determinedCargo))
      const determinedPages = knownUser?.allowed_pages || getDefaultPagesForCargo(determinedCargo)
      const determinedName = isMasterAdmin ? 'JOHANSSON MARTINS DE MENESES GOMES' : (colabInfo?.contratado || knownUser?.name || cleanEmail.split('@')[0])

      const fallbackAvatar = knownUser?.avatar_url || cachedAvatar || undefined
      if (fallbackAvatar) setStoredAvatar(cleanEmail, fallbackAvatar)

      const fallbackUser: AppUserProfile = {
        id: knownUser?.id || authUserId,
        user_id: authUserId,
        colaborador_id: colabInfo?.id || knownUser?.colaborador_id || knownUser?.id || authUserId,
        email: cleanEmail,
        name: determinedName,
        cargo: determinedCargo,
        role: determinedRole,
        allowed_pages: determinedPages,
        allowed_subpages: knownUser?.allowed_subpages,
        avatar_url: fallbackAvatar,
        active: knownUser?.active !== undefined ? knownUser.active : true
      }

      // Salva no Supabase app_users se possível
      try {
        await supabase.from('app_users').insert([fallbackUser])
      } catch {
        // Fallback local caso tabela ou permissão no Supabase falhe
      }
      setUser(fallbackUser)
    } catch (err) {
      console.warn('Erro ao carregar perfil:', err)
      const isMasterAdmin = cleanEmail === 'johansson.gomes@magazineluiza.com.br' || cleanEmail === 'joh_gomes@magalog.com.br'
      const isInitialAdmin = isMasterAdmin || cleanEmail.includes('admin')
      const fallbackRole = isInitialAdmin ? 'admin' : 'colaborador'
      setUser({
        id: authUserId,
        email: cleanEmail,
        name: isMasterAdmin ? 'JOHANSSON MARTINS DE MENESES GOMES' : cleanEmail.split('@')[0],
        role: fallbackRole,
        cargo: isInitialAdmin ? 'COORDENADOR LOGISTICA' : 'Colaborador',
        allowed_pages: DEFAULT_ROLE_PAGES[fallbackRole],
        avatar_url: cachedAvatar || undefined,
        active: true
      })
    }
  }

  // Atualizador central de estado do usuário
  const applyProfileUpdate = (updatedProfile: AppUserProfile | null) => {
    if (!updatedProfile || updatedProfile.active === false) {
      localStorage.removeItem('magalog_admin_session')
      setUser(null)
    } else {
      if (updatedProfile.avatar_url && updatedProfile.email) {
        setStoredAvatar(updatedProfile.email, updatedProfile.avatar_url)
      } else if (!updatedProfile.avatar_url && updatedProfile.email) {
        const cached = getStoredAvatar(updatedProfile.email)
        if (cached) updatedProfile.avatar_url = cached
      }
      try {
        localStorage.setItem('magalog_admin_session', JSON.stringify(updatedProfile))
      } catch (err) {
        console.warn('Quota exceeded on magalog_admin_session, storing without large avatar in session object:', err)
        // Se a sessão exceder localStorage, guarda na sessão sem estourar
        const trimmed = { ...updatedProfile, avatar_url: undefined }
        try {
          localStorage.setItem('magalog_admin_session', JSON.stringify(trimmed))
        } catch { }
      }
      setUser(updatedProfile)
    }
  }

  useEffect(() => {
    // 1. Restaurar sessão inicial do localStorage
    const localSession = localStorage.getItem('magalog_admin_session')
    if (localSession) {
      try {
        const parsed: AppUserProfile = JSON.parse(localSession)
        if (parsed.email && !parsed.avatar_url) {
          const cached = getStoredAvatar(parsed.email)
          if (cached) parsed.avatar_url = cached
        }
        const cleanMail = (parsed.email || '').trim().toLowerCase()
        if (cleanMail === 'johansson.gomes@magazineluiza.com.br' || cleanMail === 'joh_gomes@magalog.com.br') {
          parsed.name = 'JOHANSSON MARTINS DE MENESES GOMES'
          parsed.cargo = 'COORDENADOR LOGISTICA'
          parsed.role = 'admin'
        }
        setUser(parsed)
        setLoading(false)
      } catch { }
    }

    // 2. Verificar sessão atual no Supabase Auth ou restaurar com loadProfile
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        loadProfile(session.user.id, session.user.email || '')
      } else {
        const stored = localStorage.getItem('magalog_admin_session')
        if (stored) {
          try {
            const p = JSON.parse(stored)
            if (p?.email) {
              loadProfile(p.user_id || p.id, p.email)
            }
          } catch { }
        } else {
          setUser(null)
        }
      }
      setLoading(false)
    })

    // 3. Ouvinte de mudanças no Supabase Auth
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        loadProfile(session.user.id, session.user.email || '')
      } else if (!localStorage.getItem('magalog_admin_session')) {
        setUser(null)
      }
      setLoading(false)
    })

    // 4. Ouvinte Supabase Realtime para app_users
    const channel = supabase
      .channel('app_users_realtime_sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_users' },
        async (payload: any) => {
          const currentStored = localStorage.getItem('magalog_admin_session')
          if (!currentStored) return
          try {
            const currentObj = JSON.parse(currentStored)
            const row = payload.new

            if (row && (
              row.email?.toLowerCase() === currentObj.email?.toLowerCase() ||
              row.id === currentObj.id
            )) {
              if (row.active === false) {
                applyProfileUpdate(null)
                return
              }

              // Buscar extraProfile para subpáginas se necessário
              let extraProfile: any = null
              try {
                const profileStorageKey = `_user_extra_profile_${row.email?.trim().toLowerCase()}`
                const { data: extraRow } = await supabase
                  .from('performance_metrics')
                  .select('value')
                  .eq('cell_key', profileStorageKey)
                  .maybeSingle()
                if (extraRow?.value) extraProfile = JSON.parse(extraRow.value)
              } catch { }

              const colabInfo = findColaboradorMatch(row.email, row.name, row.colaborador_id)
              const resolvedSubpages = (Array.isArray(row.allowed_subpages) && row.allowed_subpages.length > 0)
                ? row.allowed_subpages
                : (Array.isArray(extraProfile?.allowed_subpages))
                  ? extraProfile.allowed_subpages
                  : currentObj.allowed_subpages

              const resolvedCargo = colabInfo?.cargo || (row.cargo && row.cargo.toLowerCase() !== 'colaborador' ? row.cargo : (currentObj.cargo && currentObj.cargo.toLowerCase() !== 'colaborador' ? currentObj.cargo : (row.cargo || row.role || 'Colaborador')))
              const resolvedRole = (row.role && row.role.toLowerCase() !== 'colaborador') ? row.role : (resolvedCargo && resolvedCargo.toLowerCase() !== 'colaborador' ? mapCargoToValidRole(resolvedCargo) : (row.role || 'colaborador'))

              const resolvedName = (colabInfo?.contratado && row.name && row.name.toLowerCase() === row.email.split('@')[0].toLowerCase())
                ? colabInfo.contratado
                : (row.name || colabInfo?.contratado || currentObj.name)

              const newProf: AppUserProfile = {
                id: row.id,
                user_id: row.user_id || currentObj.user_id,
                colaborador_id: colabInfo?.id || row.colaborador_id || currentObj.colaborador_id,
                email: row.email,
                name: resolvedName,
                role: resolvedRole as UserRole,
                cargo: resolvedCargo,
                allowed_pages: row.allowed_pages || currentObj.allowed_pages || [],
                allowed_subpages: resolvedSubpages,
                selos: extraProfile?.selos || row.selos || currentObj.selos || [],
                active: row.active,
                avatar_url: row.avatar_url || extraProfile?.avatar_url || currentObj.avatar_url,
                bio: row.bio || extraProfile?.bio || currentObj.bio,
                phone: row.phone || extraProfile?.phone || currentObj.phone
              }
              applyProfileUpdate(newProf)
            }
          } catch { }
        }
      )
      .subscribe()

    // 5. Polling rápido e confiável (a cada 2s) para garantir reflexo instantâneo independente de Realtime
    const interval = setInterval(async () => {
      const currentStored = localStorage.getItem('magalog_admin_session')
      if (!currentStored) return
      try {
        const u = JSON.parse(currentStored)
        const cleanEmail = (u?.email || '').trim().toLowerCase()
        const isMaster = cleanEmail === 'johansson.gomes@magazineluiza.com.br' || cleanEmail === 'joh_gomes@magalog.com.br'
        if (!cleanEmail || isMaster) return

        const [appUserRes, extraRes] = await Promise.all([
          supabase.from('app_users').select('*').ilike('email', cleanEmail).maybeSingle(),
          supabase.from('performance_metrics').select('value').eq('cell_key', `_user_extra_profile_${cleanEmail}`).maybeSingle()
        ])

        const latest = appUserRes.data
        let extraProfile: any = null
        if (extraRes.data?.value) {
          try { extraProfile = JSON.parse(extraRes.data.value) } catch { }
        }

        if (latest) {
          // Se foi desativado pelo administrador
          if (latest.active === false) {
            applyProfileUpdate(null)
            return
          }

          const resolvedSubpages = (Array.isArray(latest.allowed_subpages) && latest.allowed_subpages.length > 0)
            ? latest.allowed_subpages
            : (Array.isArray(extraProfile?.allowed_subpages))
              ? extraProfile.allowed_subpages
              : u.allowed_subpages

          // Checa se as páginas, subpáginas, role ou status mudaram
          const currentPages = (u.allowed_pages || []).slice().sort().join(',')
          const latestPages = (latest.allowed_pages || []).slice().sort().join(',')
          const currentSubpages = (u.allowed_subpages || []).slice().sort().join(',')
          const latestSubpages = (resolvedSubpages || []).slice().sort().join(',')

          if (currentPages !== latestPages || currentSubpages !== latestSubpages || u.role !== latest.role || u.active !== latest.active) {
            // Encontrar cargo real da planilha
            const colabInfo = findColaboradorMatch(latest.email, latest.name, latest.colaborador_id)
            const resolvedCargo = colabInfo?.cargo || (latest.cargo && latest.cargo.toLowerCase() !== 'colaborador' ? latest.cargo : (u.cargo && u.cargo.toLowerCase() !== 'colaborador' ? u.cargo : (latest.cargo || latest.role || 'Colaborador')))
            const resolvedRole = (latest.role && latest.role.toLowerCase() !== 'colaborador') ? latest.role : (resolvedCargo && resolvedCargo.toLowerCase() !== 'colaborador' ? mapCargoToValidRole(resolvedCargo) : (latest.role || 'colaborador'))

            const resolvedName = (colabInfo?.contratado && latest.name && latest.name.toLowerCase() === latest.email.split('@')[0].toLowerCase())
              ? colabInfo.contratado
              : (latest.name || colabInfo?.contratado || u.name)

            const newProf: AppUserProfile = {
              id: latest.id,
              user_id: latest.user_id || u.user_id,
              colaborador_id: colabInfo?.id || latest.colaborador_id || u.colaborador_id,
              email: latest.email,
              name: resolvedName,
              role: resolvedRole as UserRole,
              cargo: resolvedCargo,
              allowed_pages: latest.allowed_pages || u.allowed_pages || [],
              allowed_subpages: resolvedSubpages,
              selos: extraProfile?.selos || latest.selos || u.selos || [],
              active: latest.active,
              avatar_url: latest.avatar_url || extraProfile?.avatar_url || u.avatar_url,
              bio: latest.bio || extraProfile?.bio || u.bio,
              phone: latest.phone || extraProfile?.phone || u.phone
            }
            applyProfileUpdate(newProf)
          }
        }
      } catch { }
    }, 2000)

    // 6. Ouvinte de evento entre abas do mesmo navegador (storage event)
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'magalog_admin_session') {
        if (!e.newValue) {
          setUser(null)
        } else {
          try {
            setUser(JSON.parse(e.newValue))
          } catch { }
        }
      }
    }
    window.addEventListener('storage', handleStorageChange)

    return () => {
      subscription.unsubscribe()
      supabase.removeChannel(channel)
      clearInterval(interval)
      window.removeEventListener('storage', handleStorageChange)
    }
  }, [])

  // 7. Presença Online & Últimos Acessos via Cloudflare D1 (substitui Supabase Presence suspenso)
  useEffect(() => {
    if (!user) {
      setOnlineUsers([])
      setRecentUsers([])
      return
    }

    const cleanEmail = user.email.trim().toLowerCase()
    const presenceKey = `_presence_${cleanEmail}`
    const ONLINE_WINDOW_MS = 3 * 60 * 1000 // 3 minutos sem heartbeat = offline (vai para Últimos Acessos)

    let loginTime = sessionStorage.getItem(`login_time_${user.email}`)
    if (!loginTime) {
      loginTime = new Date().toISOString()
      sessionStorage.setItem(`login_time_${user.email}`, loginTime)
    }

    let cancelled = false

    const safeAvatarUrl = (raw?: string | null) => {
      if (!raw) return undefined
      return raw.startsWith('http://') || raw.startsWith('https://') ? raw : undefined
    }

    const sendHeartbeat = async () => {
      const nowIso = new Date().toISOString()
      const payload: OnlineUser = {
        id: user.id,
        name: user.name,
        email: cleanEmail,
        role: user.role,
        cargo: user.cargo || user.role,
        avatar_url: safeAvatarUrl(user.avatar_url || getStoredAvatar(user.email)),
        logged_at: loginTime!,
        online_at: nowIso,
      }
      try {
        await supabase.from('performance_metrics').upsert(
          {
            cell_key: presenceKey,
            value: JSON.stringify(payload),
            updated_at: nowIso,
          },
          { onConflict: 'cell_key' }
        )
      } catch {}
    }

    const fetchPresenceList = async () => {
      try {
        const { data, error } = await supabase
          .from('performance_metrics')
          .select('cell_key,value,updated_at')
          .like('cell_key', '_presence_%')

        if (cancelled || error || !Array.isArray(data)) return

        const nowMs = Date.now()
        const active: OnlineUser[] = []
        const recent: OnlineUser[] = []

        for (const row of data) {
          if (!row?.value) continue
          try {
            const p = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
            const em = String(p?.email || '').trim().toLowerCase()
            if (!em || em === 'osvaldo.sobrinho@magazineluiza.com.br') continue
            const colabInfo = (initialColaboradores as any[]).find(c =>
              (c.login && em.includes(c.login.toLowerCase())) ||
              (c.contratado && p.name && c.contratado.toLowerCase() === String(p.name).toLowerCase())
            )
            const entry: OnlineUser = {
              id: p.id || em,
              name: p.name || em.split('@')[0],
              email: em,
              role: p.role || 'colaborador',
              cargo: p.cargo || colabInfo?.cargo || p.role || 'colaborador',
              avatar_url: p.avatar_url || getStoredAvatar(em) || undefined,
              logged_at: p.logged_at || p.online_at || row.updated_at || new Date().toISOString(),
              online_at: p.online_at || row.updated_at || new Date().toISOString(),
            }
            const lastSeenMs = new Date(entry.online_at).getTime()
            if (em === cleanEmail || (!Number.isNaN(lastSeenMs) && nowMs - lastSeenMs <= ONLINE_WINDOW_MS)) {
              active.push(entry)
            } else {
              recent.push(entry)
            }
          } catch {}
        }

        // Garante o próprio usuário na lista de ativos
        if (!active.some(u => u.email === cleanEmail)) {
          active.unshift({
            id: user.id,
            name: user.name,
            email: cleanEmail,
            role: user.role,
            cargo: user.cargo || user.role,
            avatar_url: user.avatar_url || getStoredAvatar(user.email) || undefined,
            logged_at: loginTime!,
            online_at: new Date().toISOString(),
          })
        }

        active.sort((a, b) => new Date(b.online_at).getTime() - new Date(a.online_at).getTime())
        recent.sort((a, b) => new Date(b.online_at).getTime() - new Date(a.online_at).getTime())

        if (!cancelled) {
          setOnlineUsers(active)
          setRecentUsers(recent.slice(0, 30))
        }
      } catch {}
    }

    sendHeartbeat().then(() => fetchPresenceList())
    const heartbeatTimer = window.setInterval(sendHeartbeat, 45_000)
    const pollTimer = window.setInterval(fetchPresenceList, 20_000)

    return () => {
      cancelled = true
      window.clearInterval(heartbeatTimer)
      window.clearInterval(pollTimer)
    }
  }, [user?.email, user?.name, user?.role, user?.cargo, user?.id, user?.avatar_url])

  const login = async (email: string, password: string): Promise<{ error?: string }> => {
    try {
      setLoading(true)
      const cleanEmail = email.trim().toLowerCase()
      const cleanPass = password.trim()

      // 1. Verificação de Acesso Mestre / Primeiro Acesso
      const isMasterEmail = cleanEmail === 'johansson.gomes@magazineluiza.com.br' || cleanEmail === 'joh_gomes@magalog.com.br'
      if (isMasterEmail && (cleanPass === '12345' || cleanPass === '123456')) {
        // Tenta também cadastrar ou logar no Supabase silenciosamente
        try {
          await supabase.auth.signUp({
            email: cleanEmail,
            password: cleanPass,
            options: { data: { name: 'JOHANSSON MARTINS DE MENESES GOMES', role: 'admin' } }
          })
          await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password: cleanPass
          })
        } catch {
          // segue mesmo se offline
        }

        // Busca foto de perfil do banco se já existir cadastrada
        let remoteAvatar: string | undefined = getStoredAvatar(cleanEmail) || undefined
        try {
          const { data: avatarRow } = await supabase
            .from('performance_metrics')
            .select('value')
            .in('cell_key', [
              `_user_extra_profile_${cleanEmail}`,
              '_user_extra_profile_johansson.gomes@magazineluiza.com.br',
              '_user_extra_profile_joh_gomes@magalog.com.br'
            ])
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle()
          if (avatarRow?.value) {
            const p = JSON.parse(avatarRow.value)
            if (p?.avatar_url) {
              remoteAvatar = p.avatar_url
              setStoredAvatar(cleanEmail, remoteAvatar)
            }
          }
        } catch { }

        const adminMaster: AppUserProfile = {
          id: cleanEmail === 'joh_gomes@magalog.com.br' ? '169959' : 'admin-master',
          colaborador_id: '169959',
          email: cleanEmail,
          name: 'JOHANSSON MARTINS DE MENESES GOMES',
          cargo: 'COORDENADOR LOGISTICA',
          role: 'admin',
          allowed_pages: DEFAULT_ROLE_PAGES.admin,
          avatar_url: remoteAvatar,
          active: true
        }

        // Persiste registro mestre
        try {
          await supabase.from('app_users').upsert([adminMaster], { onConflict: 'email' })
        } catch { }

        localStorage.setItem('magalog_admin_session', JSON.stringify(adminMaster))
        setUser(adminMaster)
        return {}
      }

      // 2. Tentar autenticação no Supabase Auth
      let authUser = null
      const { data, error: authError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password: cleanPass
      })

      if (data?.user) {
        authUser = data.user
      }

      // 3. Fallback inteligente: buscar na tabela app_users
      // (funciona mesmo se a confirmação de e-mail do Supabase Auth estiver ativada)
      const { data: dbUser, error: dbError } = await supabase
        .from('app_users')
        .select('*')
        .ilike('email', cleanEmail)
        .maybeSingle()

      if (dbUser) {
        if (!dbUser.active) {
          setLoading(false)
          return { error: 'Este usuário está inativo no sistema. Procure o Administrador.' }
        }

        // Se autenticou no Auth OU a senha confere com a salva no cadastro
        const passwordMatches = dbUser.password_hash ? dbUser.password_hash === cleanPass : true
        if (authUser || passwordMatches) {
          // Buscar extraProfile para foto e subpáginas
          let extraProfile: any = null
          try {
            const profileStorageKey = `_user_extra_profile_${cleanEmail}`
            const { data: extraRow } = await supabase
              .from('performance_metrics')
              .select('value')
              .eq('cell_key', profileStorageKey)
              .maybeSingle()
            if (extraRow?.value) extraProfile = JSON.parse(extraRow.value)
          } catch { }

          const colabInfo = (initialColaboradores as any[]).find(c =>
            (c.login && cleanEmail.includes(c.login.toLowerCase())) ||
            (c.contratado && dbUser.name && c.contratado.toLowerCase() === dbUser.name.toLowerCase())
          )
          const resolvedCargo = colabInfo?.cargo || dbUser.cargo || (dbUser.role ? String(dbUser.role) : 'Colaborador')
          const resolvedRole = mapCargoToValidRole(dbUser.role || resolvedCargo)

          const resolvedAllowedSubpages = (Array.isArray(dbUser.allowed_subpages) && dbUser.allowed_subpages.length > 0)
            ? dbUser.allowed_subpages
            : (Array.isArray(extraProfile?.allowed_subpages))
              ? extraProfile.allowed_subpages
              : undefined

          const finalAvatar = dbUser.avatar_url || extraProfile?.avatar_url || getStoredAvatar(cleanEmail) || undefined

          const profile: AppUserProfile = {
            id: dbUser.id,
            user_id: dbUser.user_id || dbUser.id,
            colaborador_id: colabInfo?.id || dbUser.colaborador_id || dbUser.id,
            email: dbUser.email,
            name: dbUser.name,
            cargo: resolvedCargo,
            role: resolvedRole as UserRole,
            allowed_pages: dbUser.allowed_pages || getDefaultPagesForCargo(resolvedCargo),
            allowed_subpages: resolvedAllowedSubpages,
            avatar_url: finalAvatar,
            active: dbUser.active
          }

          localStorage.setItem('magalog_admin_session', JSON.stringify(profile))
          setUser(profile)
          return {}
        }
      }

      // 4. Fallback local: verificar no localStorage magalog_users_list ou initialUsers
      let localMatched: any = null
      const localUsersJson = localStorage.getItem('magalog_users_list')
      if (localUsersJson) {
        try {
          const localList: AppUserProfile[] = JSON.parse(localUsersJson)
          localMatched = localList.find(u => (u.email || '').toLowerCase() === cleanEmail)
        } catch { }
      }

      if (!localMatched) {
        localMatched = (initialUsers as any[]).find(u => (u.email || '').toLowerCase() === cleanEmail)
      }

      if (localMatched) {
        if (!localMatched.active) {
          setLoading(false)
          return { error: 'Este usuário está inativo no sistema. Procure o Administrador.' }
        }
        const passOk = localMatched.password_hash ? localMatched.password_hash === cleanPass : cleanPass === '123456'
        if (passOk) {
          const colabInfo = (initialColaboradores as any[]).find(c =>
            (c.login && cleanEmail.includes(c.login.toLowerCase())) ||
            (c.contratado && localMatched.name && c.contratado.toLowerCase() === localMatched.name.toLowerCase())
          )
          const resolvedCargo = localMatched.cargo || colabInfo?.cargo || 'Colaborador'
          const resolvedRole = mapCargoToValidRole(localMatched.role || resolvedCargo)

          const enrichedProfile: AppUserProfile = {
            ...localMatched,
            cargo: resolvedCargo,
            role: resolvedRole,
            colaborador_id: colabInfo?.id || localMatched.colaborador_id || localMatched.id,
            allowed_pages: localMatched.allowed_pages || getDefaultPagesForCargo(resolvedCargo),
            allowed_subpages: localMatched.allowed_subpages
          }

          localStorage.setItem('magalog_admin_session', JSON.stringify(enrichedProfile))
          setUser(enrichedProfile)
          return {}
        } else {
          setLoading(false)
          return { error: 'Senha incorreta para este usuário.' }
        }
      }

      if (authError && !dbUser) {
        setLoading(false)
        return { error: 'Credenciais inválidas. Verifique o e-mail e a senha informados.' }
      }

      if (dbUser && !authUser) {
        setLoading(false)
        return { error: 'Senha incorreta para este usuário.' }
      }

      if (authUser) {
        await loadProfile(authUser.id, authUser.email || email)
      }
      return {}
    } catch (err: any) {
      setLoading(false)
      return { error: err.message || 'Erro inesperado ao realizar login.' }
    } finally {
      setLoading(false)
    }
  }

  const logout = async () => {
    setLoading(true)
    localStorage.removeItem('magalog_admin_session')
    await supabase.auth.signOut()
    setUser(null)
    setLoading(false)
  }

  // Listener global de 'Forçar Atualização (F5)' / 'Derrubar Sessões (Logout)' acionado pelo Admin
  useEffect(() => {
    let active = true
    const checkForceVersion = async () => {
      try {
        const { data, error } = await supabase
          .from('performance_metrics')
          .select('value')
          .eq('cell_key', 'app_force_reload_version')
          .maybeSingle()
        if (!active || error || !data?.value) return
        const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value
        const remoteVer = Number(parsed?.version || 0)
        if (!remoteVer) return
        const localRaw = localStorage.getItem('magalog_seen_force_version')
        if (!localRaw) {
          localStorage.setItem('magalog_seen_force_version', String(remoteVer))
          return
        }
        const localVer = Number(localRaw || 0)
        if (remoteVer > localVer) {
          localStorage.setItem('magalog_seen_force_version', String(remoteVer))
          if (parsed?.mode === 'logout') {
            localStorage.removeItem('magalog_admin_session')
            try {
              await supabase.auth.signOut()
            } catch {}
          }
          window.location.reload()
        }
      } catch {}
    }

    checkForceVersion()
    const timer = window.setInterval(checkForceVersion, 60000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])

  const hasPermission = (pageId: string, subpageId?: string): boolean => {
    if (!user) return false
    // Página de Perfil Pessoal sempre permitida para todo usuário logado
    if (pageId === 'profile') return true

    // Acesso irrestrito apenas para o Admin Master do sistema
    if (
      user.id === 'admin-master' ||
      user.email === 'johansson.gomes@magazineluiza.com.br' ||
      user.email === 'joh_gomes@magalog.com.br'
    ) return true

    // Verifica permissão da página principal
    let pageAllowed = false
    if (Array.isArray(user.allowed_pages)) {
      pageAllowed = user.allowed_pages.includes(pageId)
    } else if (user.role === 'admin') {
      pageAllowed = true
    }

    if (!pageAllowed) return false

    // Se uma subpágina específica for consultada, verifica permissão nela
    if (subpageId) {
      if (user.role === 'admin') return true
      if (Array.isArray(user.allowed_subpages)) {
        return user.allowed_subpages.includes(subpageId)
      }
      // Se ainda não tiver restrição explícita de subpáginas definida, herda o acesso da página principal
      return true
    }

    return true
  }

  const refreshProfile = async () => {
    if (user) {
      await loadProfile(user.user_id || user.id, user.email)
    }
  }

  const updateProfile = async (updates: Partial<AppUserProfile>) => {
    if (!user) return
    const merged: AppUserProfile = {
      ...user,
      ...updates
    }
    applyProfileUpdate(merged)

    // Sincroniza no Supabase app_users se possível
    try {
      const dbPayload: any = {
        updated_at: new Date().toISOString()
      }
      if (updates.name !== undefined) dbPayload.name = updates.name
      if (updates.bio !== undefined) dbPayload.bio = updates.bio
      if (updates.phone !== undefined) dbPayload.phone = updates.phone
      if (updates.avatar_url !== undefined) dbPayload.avatar_url = updates.avatar_url
      if (updates.password_hash !== undefined) dbPayload.password_hash = updates.password_hash

      await supabase
        .from('app_users')
        .update(dbPayload)
        .eq('email', user.email)
    } catch (err) {
      console.warn('Aviso ao sincronizar perfil no Supabase:', err)
    }

    // Sincroniza também no armazenamento em nuvem de perfis estendidos (performance_metrics)
    try {
      const profileStorageKey = `_user_extra_profile_${user.email.toLowerCase().trim()}`
      await supabase
        .from('performance_metrics')
        .upsert({
          cell_key: profileStorageKey,
          value: JSON.stringify({
            avatar_url: merged.avatar_url,
            bio: merged.bio,
            phone: merged.phone,
            allowed_subpages: merged.allowed_subpages
          }),
          updated_at: new Date().toISOString()
        }, { onConflict: 'cell_key' })
    } catch { }
  }

  return (
    <AuthContext.Provider value={{ user, loading, onlineUsers, recentUsers, login, logout, hasPermission, refreshProfile, updateProfile }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)

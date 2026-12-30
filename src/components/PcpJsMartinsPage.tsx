import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  CalendarDays,
  Hammer,
  Clock,
  Layers,
  BarChart3,
  FileSpreadsheet,
  Cpu,
  Sparkles,
  Search,
  Filter,
  RefreshCw,
  UploadCloud,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Database,
  Building2,
  CheckCircle2,
  AlertCircle,
  Truck,
  Boxes,
  Package,
  Settings2,
  Plus,
  Trash2,
  Edit2,
  Save,
  X,
  Sliders,
  HelpCircle,
  Pin,
  PinOff,
  Menu,
  MapPin,
  Activity,
  Gauge,
  Compass,
  Target,
  Thermometer,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowUpDown,
  ArrowLeftRight,
  FileText,
  Tag,
  Zap,
  Globe,
  Link,
  LayoutGrid,
  Info,
  Ban,
  Check,
  ClipboardList,
  ClipboardCheck,
  Briefcase,
  Settings,
  ShoppingCart,
  Fuel,
  Building,
  Landmark,
  Store,
  Users,
  Box,
  Copy,
  Send,
  ShieldAlert
} from 'lucide-react'
import { toPng } from 'html-to-image'
import * as XLSX from 'xlsx'
import { supabase } from '../lib/supabase'
import {
  getPcpItemsReport,
  getAllPcpSummaryItems,
  getPcpPlanningCache,
  clearPcpPlanningCache,
  setPcpPlanningCache,
  forceClearAllPcpCaches,
  fetchPcpAuxParams,
  savePcpAuxParams,
  triggerOracleSync,
  getOracleSyncStatus,
  type OracleSyncStatus,
  type PcpItem
} from '../lib/pcpService'
import initialSampleRows from '../data/pcp_initial_sample.json'
import initialPlanningSummary from '../data/pcp_planning_summary.json'
import { INITIAL_MODAL_PARAMS, getTipoModal, type ModalParamItem } from '../data/pcp_modal_params'
import { INITIAL_FILIAL_ROTA_PARAMS, extractFrequenciaFromDestino, DIAS_SEMANA_SIGLAS, type FilialRotaParamItem } from '../data/pcp_filial_rotas_params'
import { INITIAL_CEP_ROTA_PARAMS, cleanCep, isGenericRoute, type CepRotaParamItem } from '../data/pcp_cep_rotas_params'
import {
  CEP_RANGES_LOGPLACE,
  CEP_RANGES_SEDEX,
  CEP_RANGES_CONTA_FRETE,
  findCepInRange
} from '../data/pcp_cep_ranges_params'
import { ApiPcpTab } from './ApiPcpTab'
import { ControleCargaTab } from './ControleCargaTab'
import { MobileEntregasTab } from './MobileEntregasTab'
import { RppTab } from './RppTab'
import { SanTab } from './SanTab'
import { CheckInExpedicaoTab } from './CheckInExpedicaoTab'
import { AbaAtrasoRulesModal } from './AbaAtrasoRulesModal'
import {
  AbaAtrasoDetailModal,
  type AbaAtrasoDetailRow,
  type AbaAtrasoDetailState,
} from './AbaAtrasoDetailModal'
import {
  DEFAULT_ABA_ATRASO_CONFIG,
  getAbaAtrasoConfig,
  evaluateAbaAtraso,
  type AbaAtrasoConfig,
} from '../lib/abaAtrasoRules'
import { PainelCronogramaPanel } from './PainelCronogramaPanel'
import { useAuth } from '../lib/authContext'
import { getGradeLotesCache, fetchGradeLotes } from '../lib/pcpCargaService'
import { fetchPcpApiManifest, fetchPcpApiChunk } from '../lib/pcpApiService'

// Mapeamento oficial da coluna STATUS para a descrição da Operação
export const STATUS_PEDIDO_MAP: Record<string, string> = {
  '1': 'NAO LIBERADO',
  '2': 'LIBERADO',
  '3': 'LOTE MONTADO',
  '4': 'LOTE EM SEPARACAO',
  '5': 'LOTE EM CONFERENCIA',
  '6': 'CONFERIDO AGUARDA FATURAMENTO',
  '7': 'STATUS NÃO DEFINIDO',
  '8': 'VENDA PENDETE SEFAZ',
  '9': 'BLOQUEADO EXPEDICAO'
}

export function getStatusPedidoDesc(rawStatus: any): string {
  if (rawStatus === null || rawStatus === undefined) return 'STATUS NÃO DEFINIDO'
  let key = String(rawStatus).trim()
  if (!key) return 'STATUS NÃO DEFINIDO'
  // Remove sufixo decimal se houver (ex: "4.0" -> "4")
  if (/^\d+\.0+$/.test(key)) {
    key = key.split('.')[0]
  }
  if (STATUS_PEDIDO_MAP[key]) return STATUS_PEDIDO_MAP[key]
  const upper = key.toUpperCase()
  const matchingValue = Object.values(STATUS_PEDIDO_MAP).find(v => v === upper)
  if (matchingValue) return matchingValue
  return key
}

// Definição das 53 Colunas Oficiais da Planilha PCP J'S MARTINS.xlsx + Coluna Auxiliar Dinâmica
export const PCP_COLUMNS: Array<{ key: keyof PcpItem; label: string; width?: string; align?: 'left' | 'center' | 'right'; type?: 'num' | 'cur' | 'date' | 'str' }> = [
  { key: 'filorig', label: 'FILORIG', width: 'w-20', align: 'center' },
  { key: 'codfil', label: 'CODFIL', width: 'w-20', align: 'center' },
  { key: 'filentrega', label: 'FILENTREGA', width: 'w-24', align: 'center' },
  { key: 'destino_calc', label: 'DESTINO (AUX)', width: 'w-48' },
  { key: 'regiao_calc', label: 'REGIÃO (AUX)', width: 'w-32', align: 'center' },
  { key: 'numlote', label: 'NUMLOTE', width: 'w-24' },
  { key: 'fllibfat', label: 'FLLIBFAT', width: 'w-20', align: 'center' },
  { key: 'tpnota', label: 'TPNOTA', width: 'w-20', align: 'center' },
  { key: 'numpedven', label: 'NUMPEDVEN', width: 'w-28' },
  { key: 'numpedcomp', label: 'NUMPEDCOMP', width: 'w-28' },
  { key: 'dtpedido', label: 'DTPEDIDO', width: 'w-24' },
  { key: 'dtentrega', label: 'DTENTREGA', width: 'w-24' },
  { key: 'dtlibfat', label: 'DTLIBFAT', width: 'w-24' },
  { key: 'preventrega', label: 'PREVENTREGA', width: 'w-24' },
  { key: 'item', label: 'ITEM', width: 'w-24' },
  { key: 'ibm', label: 'IBM', width: 'w-28' },
  { key: 'descricao', label: 'DESCRICAO', width: 'min-w-[260px]' },
  { key: 'ref', label: 'REF', width: 'w-28' },
  { key: 'fantasia', label: 'FANTASIA', width: 'w-36' },
  { key: 'qtcomp', label: 'QTCOMP', width: 'w-20', align: 'right', type: 'num' },
  { key: 'fisico', label: 'FISICO', width: 'w-20', align: 'right', type: 'num' },
  { key: 'resfis', label: 'RESFIS', width: 'w-20', align: 'right', type: 'num' },
  { key: 'logico', label: 'LOGICO', width: 'w-20', align: 'right', type: 'num' },
  { key: 'reslog', label: 'RESLOG', width: 'w-20', align: 'right', type: 'num' },
  { key: 'tecnico', label: 'TECNICO', width: 'w-20', align: 'right', type: 'num' },
  { key: 'futuro', label: 'FUTURO', width: 'w-20', align: 'right', type: 'num' },
  { key: 'transito', label: 'TRANSITO', width: 'w-20', align: 'right', type: 'num' },
  { key: 'status', label: 'STATUS', width: 'w-44' },
  { key: 'situacao', label: 'SITUACAO', width: 'w-28' },
  { key: 'linha', label: 'LINHA', width: 'w-44' },
  { key: 'linha_ajustada', label: 'LINHA_AJUSTADA', width: 'w-44' },
  { key: 'nucleo', label: 'NUCLEO', width: 'w-32' },
  { key: 'familia', label: 'FAMILIA', width: 'w-32' },
  { key: 'codrota', label: 'CODROTA', width: 'w-24' },
  { key: 'descricaorota', label: 'DESCRICAOROTA', width: 'w-48' },
  { key: 'codmodal', label: 'CODMODAL', width: 'w-24' },
  // COLUNA AUXILIAR DINÂMICA ALIMENTADA PELA ABA DE CADASTROS
  { key: 'modalidade_calc', label: 'MODALIDADE (AUX)', width: 'w-36', align: 'center' },
  { key: 'tipo_modal_calc', label: 'TIPO MODAL (AUX)', width: 'w-32', align: 'center' },
  { key: 'descricaomodal', label: 'DESCRICAOMODAL', width: 'w-36' },
  { key: 'status_operacao', label: 'STATUS_OPERACAO', width: 'w-32', align: 'center' },
  { key: 'operacao', label: 'OPERACAO', width: 'w-28' },
  { key: 'dtalter', label: 'DTALTER', width: 'w-24' },
  { key: 'cub_tot', label: 'CUB_TOT', width: 'w-24', align: 'right', type: 'num' },
  { key: 'pesoliq', label: 'PESOLIQ', width: 'w-24', align: 'right', type: 'num' },
  { key: 'precounit', label: 'PRECOUNIT', width: 'w-24', align: 'right', type: 'cur' },
  { key: 'vltotal', label: 'VLTOTAL', width: 'w-28', align: 'right', type: 'cur' },
  { key: 'qtped', label: 'QTPED', width: 'w-20', align: 'right', type: 'num' },
  { key: 'flag_estorno_caixa', label: 'FLAG_ESTORNO_CAIXA', width: 'w-28' },
  { key: 'n', label: 'N', width: 'w-16', align: 'center' },
  { key: 'turnoagendado', label: 'TURNOAGENDADO', width: 'w-24', align: 'center' },
  { key: 'dtentregaagendada', label: 'DTENTREGAAGENDADA', width: 'w-28' },
  { key: 'cod_vendedor', label: 'COD_VENDEDOR', width: 'w-24' },
  { key: 'prazo_entrega', label: 'PRAZO_ENTREGA', width: 'w-24' },
  { key: 'data_entrega_prevista', label: 'DATA_ENTREGA_PREVISTA', width: 'w-28' },
  { key: 'cep_entrega', label: 'CEP_ENTREGA', width: 'w-24' },
  { key: 'dt_hr_libfat', label: 'DT_HR_LIBFAT', width: 'w-28' },
  { key: 'faixa_dias_reduzida', label: 'FAIXA_DIAS_REDUZIDA', width: 'w-28' }
]

// Formata data para o padrão brasileiro (DD/MM/YYYY) ou prazo em dias
export const formatDateBR = (val: any): string => {
  if (!val && val !== 0) return '-'
  const str = String(val).trim()
  if (!str || str === 'null' || str === 'undefined' || str === '-') return '-'

  // Se já estiver no formato DD/MM/YYYY
  if (/^\d{2}\/\d{2}\/\d{4}/.test(str)) {
    return str.substring(0, 10)
  }

  // Formato ISO ou YYYY-MM-DD (ex: 2026-11-23 00:00:00 ou 2026-11-23T...)
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`
  }

  // Tentar parse via Date se for válida e não for puramente número
  if (!/^\d+(\.0+)?$/.test(str)) {
    const d = new Date(str)
    if (!isNaN(d.getTime())) {
      const dia = String(d.getDate()).padStart(2, '0')
      const mes = String(d.getMonth() + 1).padStart(2, '0')
      const ano = d.getFullYear()
      return `${dia}/${mes}/${ano}`
    }
  }

  // Se for apenas número de dias (ex: 10 ou 10.0)
  if (/^\d+(\.0+)?$/.test(str)) {
    return `${str.replace(/\.0+$/, '')} dias`
  }

  return str
}

// Converte qualquer valor de data/string para Date normalizado (00:00:00)
export function parseDateOnly(val: any): Date | null {
  if (!val && val !== 0) return null
  if (val instanceof Date) return new Date(val.getFullYear(), val.getMonth(), val.getDate())
  const str = String(val).trim()
  if (!str || str === 'null' || str === 'undefined' || str === '-') return null
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (isoMatch) return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
  const brMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (brMatch) return new Date(Number(brMatch[3]), Number(brMatch[2]) - 1, Number(brMatch[1]))
  if (!/^\d+(\.0+)?$/.test(str)) {
    const d = new Date(str)
    return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate())
  }
  return null
}

// Obtém a data de referência operacional ("Hoje") de forma resiliente
export function getOperationalReferenceDate(rows: any[]): Date {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (!rows || rows.length === 0) return today

  // Se o relógio do sistema estiver coerente com as datas da base (dentro de +/- 45 dias)
  for (let i = 0; i < Math.min(rows.length, 60); i++) {
    const d = parseDateOnly(rows[i].preventrega || rows[i].PREVENTREGA || rows[i].dtpedido || rows[i].DTPEDIDO)
    if (d && Math.abs(d.getTime() - today.getTime()) < 45 * 24 * 60 * 60 * 1000) {
      return today
    }
  }

  // Fallback para datasets históricos ou testes fora de época: seleciona a data mais recente da base
  let latest: Date | null = null
  for (const r of rows) {
    const d = parseDateOnly(r.preventrega || r.PREVENTREGA || r.dtpedido || r.DTPEDIDO)
    if (d && (!latest || d > latest)) {
      latest = d
    }
  }
  return latest || today
}

// Lista das faixas oficiais de prazo/SLA (inclui Bloqueado Expedição e Erro para agendamento em fins de semana)
export const PRAZO_FAIXAS = ['Vencido', 'Bloqueado', 'Erro', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D+'] as const

// Helper para calcular dias úteis (desconsiderando Sábado e Domingo)
export function countBusinessDays(startDate: Date, endDate: Date): number {
  const start = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate())
  const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate())

  if (end.getTime() < start.getTime()) {
    return -1 // Data no passado / Vencido
  }
  if (end.getTime() === start.getTime()) {
    return 0 // Mesmo dia (D0)
  }

  let businessDays = 0
  const cur = new Date(start)
  cur.setDate(cur.getDate() + 1)

  while (cur.getTime() <= end.getTime()) {
    const dayOfWeek = cur.getDay() // 0 = Domingo, 6 = Sábado
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      businessDays++
    }
    cur.setDate(cur.getDate() + 1)
  }

  return businessDays
}

// Adiciona N dias úteis a uma data base (pulando sábado e domingo)
export function addBusinessDays(baseDate: Date, businessDaysToAdd: number): Date {
  const result = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate())
  if (businessDaysToAdd <= 0) return result
  let added = 0
  while (added < businessDaysToAdd) {
    result.setDate(result.getDate() + 1)
    const dow = result.getDay() // 0 = Domingo, 6 = Sábado
    if (dow !== 0 && dow !== 6) {
      added++
    }
  }
  return result
}

const SHORT_MONTHS_BR = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
const SHORT_WEEKDAYS_BR = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB']

// Helper para obter o rótulo de data de calendário e faixa para os cards operacionais de Prazo
export function getFaixaCalendarDate(faixa: string, refDate: Date): { dateLabel: string, isCalendarDate: boolean } {
  if (faixa === 'Vencido') {
    return { dateLabel: 'Passado', isCalendarDate: false }
  }
  if (faixa === 'Bloqueado') {
    return { dateLabel: 'Expedição', isCalendarDate: false }
  }
  if (faixa === 'Erro') {
    return { dateLabel: 'Sáb / Dom', isCalendarDate: false }
  }
  if (faixa === 'D+') {
    const d8 = addBusinessDays(refDate, 8)
    const sem = SHORT_WEEKDAYS_BR[d8.getDay()]
    const dia = String(d8.getDate()).padStart(2, '0')
    const mes = SHORT_MONTHS_BR[d8.getMonth()]
    return { dateLabel: `≥ ${sem} ${dia}/${mes}`, isCalendarDate: false }
  }

  // Faixas D0 até D7
  const match = faixa.match(/^D(\d+)$/)
  if (match) {
    const dNum = parseInt(match[1], 10)
    const targetDate = addBusinessDays(refDate, dNum)
    const sem = SHORT_WEEKDAYS_BR[targetDate.getDay()]
    const dia = String(targetDate.getDate()).padStart(2, '0')
    const mes = SHORT_MONTHS_BR[targetDate.getMonth()]
    return { dateLabel: `${sem} ${dia}/${mes}`, isCalendarDate: true }
  }

  return { dateLabel: faixa, isCalendarDate: false }
}

// Helper para calcular a faixa de prazo (SLA) para Venda (PREVENTREGA) e Abastecimento (DTPEDIDO)
// Regra: Para Venda (e ABA Vendas: RET, LEN, RLE), Sábado e Domingo NÃO entram como dia útil; se o prazo cair no Sábado ou Domingo, é classificado como "Erro"
export function getPrazoFaixa(row: any, isAba: boolean, refDate: Date): string {
  const statusDesc = getStatusPedidoDesc(row?.status ?? row?.STATUS ?? row?.calc_status_pedido).toUpperCase()
  if (statusDesc === 'BLOQUEADO EXPEDICAO') {
    return 'Bloqueado'
  }
  const cod = String(row?.codmodal || row?.CODMODAL || row?.calc_codmodal || '').trim().toUpperCase()
  const isAbaVendas = cod === 'RET' || cod === 'LEN' || cod === 'RLE'
  const isAbaEffective = isAba && !isAbaVendas
  const msPerDay = 1000 * 60 * 60 * 24
  if (isAbaEffective) {
    // Para Abastecimento: usa DTPEDIDO (Aging do pedido)
    const dt = parseDateOnly(row.dtpedido || row.DTPEDIDO)
    if (!dt) return 'D+'
    const diffDays = Math.round((refDate.getTime() - dt.getTime()) / msPerDay)
    if (diffDays <= 0) return 'D0'
    if (diffDays === 1) return 'D1'
    if (diffDays === 2) return 'D2'
    if (diffDays === 3) return 'D3'
    if (diffDays === 4) return 'D4'
    if (diffDays === 5) return 'D5'
    if (diffDays === 6) return 'D6'
    if (diffDays === 7) return 'D7'
    return 'D+'
  } else {
    // Para Venda (e ABA Vendas: RET, LEN, RLE): usa PREVENTREGA considerando apenas DIAS ÚTEIS (sem Sábado e Domingo)
    const dt = parseDateOnly(row.preventrega || row.PREVENTREGA || row.data_entrega_prevista || row.DATA_ENTREGA_PREVISTA || row.prazo_entrega || row.PRAZO_ENTREGA)
    if (!dt) return 'D+'

    // Se o prazo cair no Sábado (6) ou Domingo (0), marca como "Erro"
    const dayOfWeek = dt.getDay()
    if (dayOfWeek === 0 || dayOfWeek === 6) {
      return 'Erro'
    }

    const diffBusinessDays = countBusinessDays(refDate, dt)
    if (diffBusinessDays < 0) return 'Vencido'
    if (diffBusinessDays === 0) return 'D0'
    if (diffBusinessDays === 1) return 'D1'
    if (diffBusinessDays === 2) return 'D2'
    if (diffBusinessDays === 3) return 'D3'
    if (diffBusinessDays === 4) return 'D4'
    if (diffBusinessDays === 5) return 'D5'
    if (diffBusinessDays === 6) return 'D6'
    if (diffBusinessDays === 7) return 'D7'
    return 'D+'
  }
}

// Formata data e hora para o padrão brasileiro (DD/MM/YYYY às HH:mm)
export const formatDateTimeBR = (val: any): string => {
  if (!val) return ''
  const str = String(val).trim()
  if (!str || str === '-' || str === 'null' || str === 'undefined') return ''

  // Prioriza extração direta de ano, mês, dia, hora e minuto para evitar distorção de fuso horário
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/)
  if (match) {
    const [, y, m, d, hh, mm] = match
    return `${d}/${m}/${y} às ${hh}:${mm}`
  }

  try {
    const d = new Date(str)
    if (!isNaN(d.getTime())) {
      const dia = String(d.getDate()).padStart(2, '0')
      const mes = String(d.getMonth() + 1).padStart(2, '0')
      const ano = d.getFullYear()
      const hora = String(d.getHours()).padStart(2, '0')
      const min = String(d.getMinutes()).padStart(2, '0')
      return `${dia}/${mes}/${ano} às ${hora}:${min}`
    }
  } catch { }

  return str
}

// Remove casas decimais espúrias de código de item (ex: 8131690.0 -> 8131690)
export const formatItemCode = (val: any): string => {
  if (!val && val !== 0) return '-'
  const str = String(val).trim()
  if (!str || str === 'null' || str === 'undefined' || str === '-') return '-'
  return str.replace(/\.0+$/, '')
}

// Converte data ou prazo em valor numérico para ordenação crescente (do menor para o maior vencimento)
export const parseDateOrPrazoToTimestamp = (val: any): number => {
  if (!val && val !== 0) return 9999999999999
  const str = String(val).trim()
  if (!str || str === 'null' || str === 'undefined' || str === '-') return 9999999999999

  // Se estiver no formato DD/MM/YYYY
  const brMatch = str.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  if (brMatch) {
    const [, d, m, y] = brMatch
    return new Date(Number(y), Number(m) - 1, Number(d)).getTime()
  }

  // Se estiver no formato YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (isoMatch) {
    const [, y, m, d] = isoMatch
    return new Date(Number(y), Number(m) - 1, Number(d)).getTime()
  }

  // Se for apenas número de dias (ex: "10" ou "10 dias")
  const daysMatch = str.match(/^(\d+)/)
  if (daysMatch) {
    return Number(daysMatch[1]) * 86400000
  }

  const d = new Date(str)
  if (!isNaN(d.getTime())) {
    return d.getTime()
  }

  return 9999999999999
}

// Micro-componente seguro para sincronizar a contagem de itens do planejamento para o menu superior
const PlanningCountSync: React.FC<{ count: number; onSync: (c: number) => void }> = ({ count, onSync }) => {
  useEffect(() => {
    onSync(count)
  }, [count, onSync])
  return null
}

// Componente moderno de Dropdown com Múltipla Seleção (Multi-Select) para filtros de planejamento
interface MultiSelectDropdownProps {
  label: string
  options: string[]
  selected: string[]
  onChange: (selected: string[]) => void
  placeholder?: string
  searchable?: boolean
  align?: 'left' | 'right'
  icon?: React.ReactNode
  compact?: boolean
}

const MultiSelectDropdown: React.FC<MultiSelectDropdownProps> = ({
  label,
  options,
  selected,
  onChange,
  placeholder = 'Todos',
  searchable = true,
  align = 'left',
  icon,
  compact = false
}) => {
  const [isOpen, setIsOpen] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const dropdownRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  const filteredOptions = useMemo(() => {
    if (!searchTerm.trim()) return options
    const term = searchTerm.toLowerCase()
    return options.filter(opt => opt.toLowerCase().includes(term))
  }, [options, searchTerm])

  const toggleOption = (opt: string) => {
    if (selected.includes(opt)) {
      onChange(selected.filter(s => s !== opt))
    } else {
      onChange([...selected, opt])
    }
  }

  const handleSelectAll = () => {
    onChange([...options])
  }

  const handleClear = () => {
    onChange([])
  }

  return (
    <div className={`relative ${compact ? 'space-y-0.5' : 'space-y-1'} ${isOpen ? 'z-50' : 'z-10'}`} ref={dropdownRef}>
      <div className="flex items-center justify-between">
        <label className={`${compact ? 'text-[9.5px]' : 'text-[10px]'} font-extrabold text-slate-500 uppercase tracking-wider flex items-center gap-1`}>
          {icon && <span className="text-blue-600">{icon}</span>}
          <span>{label}</span>
        </label>
        {selected.length > 0 && (
          <span className={`${compact ? 'text-[8.5px] px-1 py-0' : 'text-[9px] px-1.5 py-0.2'} font-black rounded bg-blue-100 text-blue-700`}>
            {selected.length}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className={`w-full ${compact ? 'px-2 py-1 text-[11.5px] rounded-lg' : 'px-2.5 py-1.5 text-xs rounded-xl'} border transition-all text-left flex items-center justify-between gap-1.5 cursor-pointer shadow-2xs ${isOpen
            ? 'ring-2 ring-blue-500 border-blue-500 bg-white'
            : selected.length > 0
              ? 'border-blue-400 bg-blue-50/50 text-blue-900 font-semibold'
              : 'border-slate-200 bg-slate-50/70 hover:bg-white text-slate-700 font-medium'
          }`}
      >
        <span className="truncate">
          {selected.length === 0
            ? placeholder
            : selected.length === 1
              ? selected[0]
              : `${selected.length} selecionados`}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {selected.length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                handleClear()
              }}
              title="Limpar seleção"
              className="text-slate-400 hover:text-rose-600 p-0.5 rounded transition-colors cursor-pointer"
            >
              <X size={11} />
            </button>
          )}
          <ChevronDown
            size={12}
            className={`text-slate-400 transition-transform duration-200 ${isOpen ? 'rotate-180 text-blue-600' : ''}`}
          />
        </div>
      </button>

      {isOpen && (
        <div className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} top-full mt-1.5 min-w-[240px] max-w-[340px] w-full bg-white rounded-xl shadow-2xl border border-slate-200 z-[9999] p-2 space-y-2 text-xs`}>
          {/* Ações Rápidas */}
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 text-[10.5px]">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                handleSelectAll()
              }}
              className="text-blue-600 hover:text-blue-800 font-bold cursor-pointer hover:underline px-1 py-0.5"
            >
              Marcar Todos ({options.length})
            </button>
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                e.stopPropagation()
              }}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                handleClear()
              }}
              className="text-rose-600 hover:text-rose-800 font-bold cursor-pointer hover:underline px-1 py-0.5"
            >
              Limpar
            </button>
          </div>

          {/* Campo de Busca Interna */}
          {searchable && options.length > 4 && (
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" size={11} />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Filtrar opções..."
                className="w-full pl-6 pr-2 py-1 text-[11px] rounded-md border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                autoFocus
              />
            </div>
          )}

          {/* Lista com Checkboxes */}
          <div className="max-h-56 overflow-y-auto space-y-0.5 pr-1 divide-y divide-slate-50">
            {filteredOptions.length === 0 ? (
              <div className="text-[10.5px] text-slate-400 text-center py-2">
                Nenhuma opção encontrada
              </div>
            ) : (
              filteredOptions.map(opt => {
                const isChecked = selected.includes(opt)
                return (
                  <label
                    key={opt}
                    className={`flex items-center gap-2 px-2 py-1 rounded cursor-pointer transition-colors text-[11px] select-none ${isChecked ? 'bg-blue-50/70 text-blue-900 font-semibold' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleOption(opt)}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-3.5 h-3.5 cursor-pointer"
                    />
                    <span className="truncate flex-1">{opt}</span>
                  </label>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export const PcpJsMartinsPage: React.FC = () => {
  const { hasPermission } = useAuth()
  const [activeTab, setActiveTab] = useState<'planejamento' | 'checkin_expedicao' | 'programacao' | 'controle' | 'cadastros' | 'api_pcp' | 'controle_carga' | 'mobile_entregas' | 'rpp' | 'san'>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_active_tab')
      if (saved && ['planejamento', 'checkin_expedicao', 'programacao', 'controle', 'cadastros', 'api_pcp', 'controle_carga', 'mobile_entregas', 'rpp', 'san'].includes(saved)) {
        return saved as any
      }
    } catch { }
    return 'planejamento'
  })

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_active_tab', activeTab)
    } catch { }
  }, [activeTab])

  // Estado para auto-ocultação do menu para ganhar espaço de tela
  const [isMenuAutoHide, setIsMenuAutoHide] = useState<boolean>(() => {
    try {
      return localStorage.getItem('magalog_pcp_menu_autohide') === 'true'
    } catch {
      return false
    }
  })
  const [isMenuHovered, setIsMenuHovered] = useState<boolean>(false)

  const toggleMenuAutoHide = () => {
    setIsMenuAutoHide(prev => {
      const next = !prev
      try {
        localStorage.setItem('magalog_pcp_menu_autohide', String(next))
      } catch { }
      return next
    })
  }

  const [activeSubParam, setActiveSubParam] = useState<'modal' | 'rotas' | 'ceps'>('rotas')

  // --------------------------------------------------------------------------
  // ESTADOS DA ABA CADASTROS AUXILIARES (DE-PARA DE MODAIS, ROTAS & CEPS)
  // --------------------------------------------------------------------------
  const [modalParams, setModalParams] = useState<ModalParamItem[]>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_modal_params')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Garante que RET, LEN e RLE permaneçam como ABA na nomenclatura e cadastros
          return parsed.map((p: ModalParamItem) => {
            const cod = String(p.codmodal || '').trim().toUpperCase()
            if (cod === 'RET' || cod === 'LEN' || cod === 'RLE') {
              return { ...p, modalidade: 'ABA' }
            }
            return p
          })
        }
      }
    } catch (e) {
      console.warn('Erro ao carregar parâmetros locais de modal:', e)
    }
    return INITIAL_MODAL_PARAMS
  })

  const [filialRotaParams, setFilialRotaParams] = useState<FilialRotaParamItem[]>(() => {
    const defaultRegionalByFilial = new Map(
      INITIAL_FILIAL_ROTA_PARAMS.map(x => [x.filialRota.trim().toUpperCase(), x.regional || ''])
    )
    try {
      const saved = localStorage.getItem('magalog_pcp_filial_rotas_params')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((p: any) => ({
            ...p,
            frequencia: Array.isArray(p.frequencia) && p.frequencia.length > 0 ? p.frequencia : extractFrequenciaFromDestino(p.destino),
            regional: p.regional !== undefined ? p.regional : (defaultRegionalByFilial.get(String(p.filialRota || '').trim().toUpperCase()) || '')
          }))
        }
      }
    } catch (e) {
      console.warn('Erro ao carregar parâmetros locais de rotas:', e)
    }
    return INITIAL_FILIAL_ROTA_PARAMS.map(p => ({
      ...p,
      frequencia: Array.isArray(p.frequencia) && p.frequencia.length > 0 ? p.frequencia : extractFrequenciaFromDestino(p.destino),
      regional: p.regional || ''
    }))
  })

  const [cepRotaParams, setCepRotaParams] = useState<CepRotaParamItem[]>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_cep_rotas_params')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          const existingCeps = new Set(parsed.map((p: any) => cleanCep(p.cep)))
          const missing = INITIAL_CEP_ROTA_PARAMS.filter(p => !existingCeps.has(cleanCep(p.cep)))
          return missing.length > 0 ? [...missing, ...parsed] : parsed
        }
      }
    } catch (e) {
      console.warn('Erro ao carregar parâmetros locais de CEPs:', e)
    }
    return INITIAL_CEP_ROTA_PARAMS
  })

  // Mapas rápidos de consulta
  const modalMap = useMemo(() => {
    const map: Record<string, string> = {}
    modalParams.forEach(p => {
      const k = (p.codmodal || '').trim().toUpperCase()
      if (k) map[k] = (p.modalidade || '').trim().toUpperCase()
    })
    return map
  }, [modalParams])

  // Função auxiliar para prioridade e ordenação dos modais: Rodoviário (1) -> Courrier (2) -> ABA Vendas (3) -> ABA (4) -> Outros (5)
  const getCodModalGroupPriority = (cod: string, modalidade?: string): number => {
    const c = (cod || '').trim().toUpperCase()
    const m = ((modalidade || modalMap[c]) || '').trim().toUpperCase()
    if (m.includes('RODO') || c === 'RD1' || c === 'PRO' || c === 'TRA' || c === 'ROM' || c === 'RBL' || c === 'RBK') return 1
    if (m.includes('COUR') || m.includes('SEDEX') || m.includes('RDP') || c === 'CD0' || c === 'COU' || c === 'COP' || c === 'CSE' || c === 'COG' || c === 'DEN' || c === 'ESE' || c === 'CBK' || c === 'DTZ') return 2
    if (c === 'RET' || c === 'LEN' || c === 'RLE') return 3
    if (m.includes('ABA') || c === 'PRF' || c === 'PRM' || c === 'SOA' || c === 'EAL' || c === 'SPO' || c === 'ABR' || c === 'INA' || c === 'POF' || c === 'ATV' || c === 'DIN' || c === 'DIP' || c === 'REG' || c === 'TEL') return 4
    return 5
  }

  const rotaMap = useMemo(() => {
    const map: Record<string, { destino: string; regiao: string; regional: string; frequencia: string[] }> = {}
    INITIAL_FILIAL_ROTA_PARAMS.forEach(p => {
      const k = (p.filialRota || '').trim().toUpperCase()
      if (k) map[k] = {
        destino: p.destino,
        regiao: p.regiao.trim().toUpperCase(),
        regional: (p.regional || '').trim(),
        frequencia: (p.frequencia && p.frequencia.length > 0) ? p.frequencia : extractFrequenciaFromDestino(p.destino)
      }
    })
    filialRotaParams.forEach(p => {
      const k = (p.filialRota || '').trim().toUpperCase()
      if (k) map[k] = {
        destino: p.destino,
        regiao: p.regiao.trim().toUpperCase(),
        regional: (p.regional !== undefined ? p.regional : (map[k]?.regional || '')).trim(),
        frequencia: (p.frequencia && p.frequencia.length > 0) ? p.frequencia : extractFrequenciaFromDestino(p.destino)
      }
    })
    return map
  }, [filialRotaParams])

  // Função inteligente para resolver Destino e Região de qualquer Rota ou Filial com suporte a variações de SAT e palavras-chave
  const findRotaInfo = useCallback((key: string | undefined | null): { destino: string; regiao: string; regional: string; frequencia: string[] } | null => {
    if (!key) return null
    const cleanKey = String(key).trim().toUpperCase()
    if (!cleanKey || cleanKey === '-') return null

    // 1. Match exato
    if (rotaMap[cleanKey]) return rotaMap[cleanKey]

    // 2. Se tiver variação de SAT com 2 dígitos (ex: SAT 11 -> SAT 1, SAT 21 -> SAT 2, SAT 31 -> SAT 3, SAT 41 -> SAT 4)
    const satSingleDigit = cleanKey.replace(/\bSAT\s+(\d)\d+\b/i, 'SAT $1')
    if (satSingleDigit !== cleanKey && rotaMap[satSingleDigit]) {
      return rotaMap[satSingleDigit]
    }

    // 3. Match pela rota base sem o sufixo SAT (ex: "994-EC1 CE MARACANAU SAT 21" -> "994-EC1 CE MARACANAU")
    const withoutSat = cleanKey.replace(/\s+SAT\s*\d*$/i, '').trim()
    if (withoutSat && withoutSat !== cleanKey && rotaMap[withoutSat]) {
      return rotaMap[withoutSat]
    }

    const mkCity = (dest: string, reg: string) => ({ destino: dest, regiao: reg, frequencia: extractFrequenciaFromDestino(dest) })

    // 4. Reconhecimento inteligente por cidades e rotas conhecidas (Agrupamento junto ao destino principal)
    if (cleanKey.includes('MARACANAU') || cleanKey.includes('MARACANAÚ')) {
      return mkCity('MARACANAU', 'METROPOLITANA')
    }
    if (cleanKey.includes('MARANGUAPE')) {
      return mkCity('MARANGUAPE', 'METROPOLITANA')
    }
    if (cleanKey.includes('CAUCAIA')) {
      return mkCity('ROTA CAUCAIA A', 'METROPOLITANA')
    }
    if (cleanKey.includes('EUSEBIO') || cleanKey.includes('EUSÉBIO')) {
      return mkCity('EUSEBIO', 'METROPOLITANA')
    }
    if (cleanKey.includes('CASCAVEL')) {
      return mkCity('CASCAVEL', 'METROPOLITANA')
    }
    if (cleanKey.includes('PACAJUS')) {
      return mkCity('PACAJUS', 'METROPOLITANA')
    }
    if (cleanKey.includes('AQUIRAZ')) {
      return mkCity('AQUIRAZ', 'METROPOLITANA')
    }
    if (cleanKey.includes('HORIZONTE')) {
      return mkCity('HORIZONTE', 'METROPOLITANA')
    }
    if (cleanKey.includes('ITAITINGA')) {
      return mkCity('ITAITINGA', 'METROPOLITANA')
    }
    if (cleanKey.includes('SOBRAL')) {
      return mkCity('SOBRAL', 'INTERIOR')
    }
    if (cleanKey.includes('JUAZ DO NORTE') || cleanKey.includes('JUAZEIRO')) {
      return mkCity('JUAZEIRO DO NORTE', 'INTERIOR')
    }
    if (cleanKey.includes('CRATO')) {
      return mkCity('CRATO', 'INTERIOR')
    }
    if (cleanKey.includes('BARBALHA')) {
      return mkCity('BARBALHA', 'INTERIOR')
    }
    if (cleanKey.includes('IGUATU')) {
      return mkCity('IGUATU', 'INTERIOR')
    }
    if (cleanKey.includes('QUIXADA') || cleanKey.includes('QUIXADÁ')) {
      return mkCity('QUIXADA', 'INTERIOR')
    }
    if (cleanKey.includes('QUIXERAMOBIM')) {
      return mkCity('QUIXERAMOBIM', 'INTERIOR')
    }
    if (cleanKey.includes('LIMOEIRO')) {
      return mkCity('LIMOEIRO DO NORTE', 'INTERIOR')
    }
    if (cleanKey.includes('ITAPIPOCA')) {
      return mkCity('ITAPIPOCA', 'INTERIOR')
    }
    if (cleanKey.includes('TIANGUA') || cleanKey.includes('TIANGUÁ')) {
      return mkCity('TIANGUA', 'INTERIOR')
    }
    if (cleanKey.includes('CAMOCIM')) {
      return mkCity('CAMOCIM', 'INTERIOR')
    }
    if (cleanKey.includes('CANINDE') || cleanKey.includes('CANINDÉ')) {
      return mkCity('CANINDE', 'INTERIOR')
    }
    if (cleanKey.includes('CRATEUS') || cleanKey.includes('CRATEÚS')) {
      return mkCity('CRATEUS', 'INTERIOR')
    }
    if (cleanKey.includes('ARACATI')) {
      return mkCity('ARACATI', 'INTERIOR')
    }
    if (cleanKey.includes('ACARAU') || cleanKey.includes('ACARAÚ')) {
      return mkCity('ACARAU', 'INTERIOR')
    }
    if (cleanKey.includes('BREJO SANTO')) {
      return mkCity('BREJO SANTO', 'INTERIOR')
    }
    if (cleanKey.includes('SANTA QUITERIA') || cleanKey.includes('SANTA QUITÉRIA')) {
      return mkCity('SANTA QUITERIA', 'INTERIOR')
    }

    return null
  }, [rotaMap])

  // Mapas de consulta de CEP (8 dígitos exatos e prefixos de 5 dígitos)
  const { cepRotaMap, prefix5RotaMap } = useMemo(() => {
    const exact: Record<string, string> = {}
    const p5: Record<string, string> = {}
    INITIAL_CEP_ROTA_PARAMS.forEach(p => {
      const c = cleanCep(p.cep)
      const r = (p.descricaorota || '').trim()
      if (!c || !r || isGenericRoute(r)) return
      if (c.length === 8) {
        exact[c] = r
      } else if (c.length === 5) {
        p5[c] = r
      }
    })
    cepRotaParams.forEach(p => {
      const c = cleanCep(p.cep)
      const r = (p.descricaorota || '').trim()
      if (!c || !r || isGenericRoute(r)) return
      if (c.length === 8) {
        exact[c] = r
      } else if (c.length === 5) {
        p5[c] = r
      }
    })
    return { cepRotaMap: exact, prefix5RotaMap: p5 }
  }, [cepRotaParams])

  // Helper para resolver rota oficial a partir do CEP para pedidos com rotas genéricas de trânsito/cross-docking ou modal SEDEX
  const resolveRouteByCep = useCallback((
    route: string | undefined | null,
    rawCep: any,
    codmodal?: string,
    descricaomodal?: string,
    numpedven?: string
  ): string => {
    const originalRoute = String(route || '').trim()
    const c = cleanCep(rawCep)
    const numCep = c ? Number(c) : 0
    const cod = String(codmodal || '').toUpperCase().trim()
    const descMod = String(descricaomodal || '').toUpperCase().trim()
    const ped = String(numpedven || '').trim()
    const p5 = c ? c.slice(0, 5) : ''

    // 0. Pedidos explicitamente direcionados para LOGPLACE
    const logplaceOrders = ['1197579516', '1197662609', '1197917226']
    if (ped && logplaceOrders.includes(ped)) {
      return 'LOGPLACE'
    }

    // 0.1 CEPs e prefixos explicitamente direcionados para LOGPLACE
    if (c === '63780000' || c === '63750000' || p5 === '63780' || p5 === '63750') {
      return 'LOGPLACE'
    }

    // 1. Modal SEDEX prioritário (ex: CSE - CORP ESPEC SEDEX ou descrição contendo SEDEX)
    if (cod === 'CSE' || descMod.includes('SEDEX')) {
      if (numCep) {
        const sedexRule = findCepInRange(numCep, CEP_RANGES_SEDEX)
        if (sedexRule) return sedexRule.rota
      }
      return 'SEDEX'
    }

    // 2. De-Para exato de CEP (8 dígitos) manual/base - TEM PRIORIDADE MÁXIMA PARA SOBRESCREVER ROTA
    if (c && cepRotaMap[c] && !isGenericRoute(cepRotaMap[c])) return cepRotaMap[c]

    // 2.1 Prefixo (5 dígitos) explicitamente marcado como LOGPLACE
    if (p5 && prefix5RotaMap[p5] && prefix5RotaMap[p5].toUpperCase() === 'LOGPLACE') return 'LOGPLACE'

    // 3. Se já é uma rota oficial conhecida e não genérica vinda do Oracle, mantém
    // (evita que prefixo genérico de 5 dígitos sobrescreva rotas oficiais, ex: 60115 -> FORTALEZA G sobrepondo FORTALEZA J)
    if (!isGenericRoute(originalRoute) && originalRoute !== '') {
      return originalRoute
    }

    if (!c || !numCep) return originalRoute

    // 4. Faixas da LOGPLACE (Conta frete 1)
    const logplaceRule = findCepInRange(numCep, CEP_RANGES_LOGPLACE)
    if (logplaceRule) {
      return 'LOGPLACE'
    }

    // 5. Faixas da Conta Frete Geral (Fortaleza Rotas A-N, Pacajus, Sobral, Limoeiro, etc.)
    const ctaRule = findCepInRange(numCep, CEP_RANGES_CONTA_FRETE)
    if (ctaRule && ctaRule.rota) {
      return ctaRule.rota
    }

    // 6. Faixas da Tabela Sedex (Conta frete 2)
    const sedexRule = findCepInRange(numCep, CEP_RANGES_SEDEX)
    if (sedexRule) {
      return sedexRule.rota
    }

    // 7. Fallback: De-Para por prefixo (5 dígitos) apenas quando a rota é genérica/vazia e não caiu em faixa oficial
    if (p5 && prefix5RotaMap[p5] && !isGenericRoute(prefix5RotaMap[p5])) return prefix5RotaMap[p5]

    return originalRoute
  }, [cepRotaMap, prefix5RotaMap])

  // Estados de formulário da aba Cadastros Auxiliares (Modal)
  const [newCodModal, setNewCodModal] = useState('')
  const [newModalidade, setNewModalidade] = useState('')
  const [searchParam, setSearchParam] = useState('')
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [editingModalidade, setEditingModalidade] = useState('')

  // Estados de formulário da aba Cadastros Auxiliares (Filiais/Rotas)
  const [newFilialRota, setNewFilialRota] = useState('')
  const [newDestino, setNewDestino] = useState('')
  const [newRegiao, setNewRegiao] = useState('INTERIOR')
  const [newRegional, setNewRegional] = useState('')
  const [newFrequencia, setNewFrequencia] = useState<string[]>([])
  const [searchRotaParam, setSearchRotaParam] = useState('')
  const [editingRotaIndex, setEditingRotaIndex] = useState<number | null>(null)
  const [editingRotaDestino, setEditingRotaDestino] = useState('')
  const [editingRotaRegiao, setEditingRotaRegiao] = useState('')
  const [editingRotaRegional, setEditingRotaRegional] = useState('')
  const [editingRotaFrequencia, setEditingRotaFrequencia] = useState<string[]>([])

  // Estados de formulário da aba Cadastros Auxiliares (CEPs & Rotas)
  const [newCep, setNewCep] = useState('')
  const [newCepRota, setNewCepRota] = useState('')
  const [newCepCidade, setNewCepCidade] = useState('')
  const [searchCepParam, setSearchCepParam] = useState('')
  const [editingCepKey, setEditingCepKey] = useState<string | null>(null)
  const [editingCepRota, setEditingCepRota] = useState('')
  const [editingCepCidade, setEditingCepCidade] = useState('')
  const [cepPage, setCepPage] = useState(1)
  const [cepPageSize] = useState(50)

  // Estados dos filtros da aba Planejamento (persistentes no navegador com suporte a multi-seleção)
  const [planFilterCanal, setPlanFilterCanal] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_canal')
      return s ? JSON.parse(s) : []
    } catch { return [] }
  })
  const [planFilterFrequencias, setPlanFilterFrequencias] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_frequencias')
      return s ? JSON.parse(s) : []
    } catch { return [] }
  })
  const [planFilterRegioes, setPlanFilterRegioes] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_regioes')
      if (s) return JSON.parse(s)
      const old = localStorage.getItem('magalog_pcp_plan_regiao')
      return (old && old !== 'TODOS') ? [old] : []
    } catch { return [] }
  })
  const [planFilterDestinos, setPlanFilterDestinos] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_destinos')
      return s ? JSON.parse(s) : []
    } catch { return [] }
  })
  const [planFilterModalidades, setPlanFilterModalidades] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_modalidades')
      if (s) return JSON.parse(s)
      const old = localStorage.getItem('magalog_pcp_plan_modalidade')
      return (old && old !== 'TODOS') ? [old] : []
    } catch { return [] }
  })
  const [planFilterTipoModal, setPlanFilterTipoModal] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_tipo_modal')
      return s ? JSON.parse(s) : []
    } catch { return [] }
  })
  const [planFilterFllibfat, setPlanFilterFllibfat] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_fllibfat')
      return s ? JSON.parse(s) : []
    } catch { return [] }
  })
  const [planFilterStatusOp, setPlanFilterStatusOp] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_status_op')
      return s ? JSON.parse(s) : []
    } catch { return [] }
  })
  const [planFilterLinhas, setPlanFilterLinhas] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_linhas')
      if (s) return JSON.parse(s)
      const old = localStorage.getItem('magalog_pcp_plan_linha')
      return (old && old !== 'TODOS') ? [old] : []
    } catch { return [] }
  })
  const [planFilterStatusPedido, setPlanFilterStatusPedido] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_status_pedido')
      return s ? JSON.parse(s) : []
    } catch { return [] }
  })
  const [planFilterRegionais, setPlanFilterRegionais] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_regionais')
      return s ? JSON.parse(s) : []
    } catch { return [] }
  })
  const [planFilterPrazos, setPlanFilterPrazos] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_prazos')
      return s ? JSON.parse(s) : []
    } catch { return [] }
  })
  const [planFilterCodModais, setPlanFilterCodModais] = useState<string[]>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_plan_codmodais')
      return s ? JSON.parse(s) : []
    } catch { return [] }
  })
  const [codModalPresets, setCodModalPresets] = useState<Array<{ id: string; name: string; codes: string[] }>>(() => {
    try {
      const s = localStorage.getItem('magalog_pcp_codmodal_presets_v1')
      const parsed = s ? JSON.parse(s) : []
      return Array.isArray(parsed) ? parsed : []
    } catch { return [] }
  })
  const [showNewPresetInput, setShowNewPresetInput] = useState(false)
  const [newPresetName, setNewPresetName] = useState('')
  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_codmodal_presets_v1', JSON.stringify(codModalPresets))
    } catch { }
  }, [codModalPresets])
  const [planSearchTerm, setPlanSearchTerm] = useState<string>(() => {
    try { return localStorage.getItem('magalog_pcp_plan_search') || '' } catch { return '' }
  })

  // Sincronizar filtros com localStorage
  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_plan_canal', JSON.stringify(planFilterCanal))
      localStorage.setItem('magalog_pcp_plan_frequencias', JSON.stringify(planFilterFrequencias))
      localStorage.setItem('magalog_pcp_plan_regioes', JSON.stringify(planFilterRegioes))
      localStorage.setItem('magalog_pcp_plan_destinos', JSON.stringify(planFilterDestinos))
      localStorage.setItem('magalog_pcp_plan_modalidades', JSON.stringify(planFilterModalidades))
      localStorage.setItem('magalog_pcp_plan_tipo_modal', JSON.stringify(planFilterTipoModal))
      localStorage.setItem('magalog_pcp_plan_fllibfat', JSON.stringify(planFilterFllibfat))
      localStorage.setItem('magalog_pcp_plan_status_op', JSON.stringify(planFilterStatusOp))
      localStorage.setItem('magalog_pcp_plan_linhas', JSON.stringify(planFilterLinhas))
      localStorage.setItem('magalog_pcp_plan_status_pedido', JSON.stringify(planFilterStatusPedido))
      localStorage.setItem('magalog_pcp_plan_regionais', JSON.stringify(planFilterRegionais))
      localStorage.setItem('magalog_pcp_plan_prazos', JSON.stringify(planFilterPrazos))
      localStorage.setItem('magalog_pcp_plan_codmodais', JSON.stringify(planFilterCodModais))
      localStorage.setItem('magalog_pcp_plan_search', planSearchTerm)
    } catch { }
  }, [planFilterCanal, planFilterFrequencias, planFilterRegioes, planFilterDestinos, planFilterModalidades, planFilterTipoModal, planFilterFllibfat, planFilterStatusOp, planFilterLinhas, planFilterStatusPedido, planFilterRegionais, planFilterPrazos, planFilterCodModais, planSearchTerm])

  // Limpeza automática de modais selecionados se o Tipo Modal ativo mudar e excluí-los
  useEffect(() => {
    if (planFilterTipoModal.length > 0 && planFilterCodModais.length > 0) {
      const validCodModais = planFilterCodModais.filter(cod => {
        const mod = modalMap[cod] || ''
        const tipo = getTipoModal(mod)
        return planFilterTipoModal.includes(tipo)
      })
      if (validCodModais.length !== planFilterCodModais.length) {
        setPlanFilterCodModais(validCodModais)
      }
    }
  }, [planFilterTipoModal, modalMap])

  // Alternância de visualização dos painéis: 'regiao' (Quadro por Região) | 'comparativo' (Visão Comparativa por Destino)
  const [planViewMode, setPlanViewMode] = useState<'regiao' | 'comparativo'>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_plan_view_mode')
      return saved === 'comparativo' ? 'comparativo' : 'regiao'
    } catch {
      return 'regiao'
    }
  })

  // Sincronizar modo de visualização com localStorage
  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_plan_view_mode', planViewMode)
    } catch { }
  }, [planViewMode])

  // Flag que identifica se o filtro ativo está exclusivamente em Abastecimento (excluindo ABA VENDAS)
  const isAbaFiltered = useMemo(() => {
    if (planFilterCodModais.length > 0 && planFilterCodModais.every(c => c === 'RET' || c === 'LEN' || c === 'RLE')) {
      return false
    }
    if (planFilterTipoModal.length > 0 && planFilterTipoModal.includes('Abastecimento') && !planFilterTipoModal.includes('Venda') && !planFilterTipoModal.includes('Tranfs')) {
      return true
    }
    if (planFilterModalidades.length > 0 && planFilterModalidades.every(m => m.toUpperCase().includes('ABA') || m.toUpperCase().includes('ABASTECIMENTO'))) {
      return true
    }
    return false
  }, [planFilterTipoModal, planFilterModalidades, planFilterCodModais])

  // Alternância de visualização do painel lateral direito: 'linha' | 'datas' | 'visao3' | 'agingModal' | 'cronograma'
  const [planRightTab, setPlanRightTab] = useState<'linha' | 'datas' | 'visao3' | 'agingModal' | 'cronograma'>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_plan_right_tab')
      return (saved === 'datas' || saved === 'visao3' || saved === 'agingModal' || saved === 'cronograma') ? saved : 'linha'
    } catch {
      return 'linha'
    }
  })

  // Sincronizar aba do painel lateral direito com localStorage
  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_plan_right_tab', planRightTab)
    } catch { }
  }, [planRightTab])

  // Métrica ativa para o painel de Aging x Modalidade: 'pedidos' (PED) | 'pecas' (PÇS) | 'cubagem' (CUB m³)
  const [agingMetric, setAgingMetric] = useState<'pedidos' | 'pecas' | 'cubagem'>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_aging_metric')
      return (saved === 'cubagem' || saved === 'pedidos') ? saved : 'pecas'
    } catch {
      return 'pecas'
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_aging_metric', agingMetric)
    } catch { }
  }, [agingMetric])

  // Agrupamento da Visão 4 (Aging): 'modalidade' | 'destino'
  const [agingGroupBy, setAgingGroupBy] = useState<'modalidade' | 'destino'>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_aging_group_by')
      return saved === 'destino' ? 'destino' : 'modalidade'
    } catch {
      return 'modalidade'
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_aging_group_by', agingGroupBy)
    } catch { }
  }, [agingGroupBy])

  const [agingSearch, setAgingSearch] = useState<string>('')
  const [agingOnlyAtraso, setAgingOnlyAtraso] = useState<boolean>(false)
  const [abaAtrasoConfig, setAbaAtrasoConfig] = useState<AbaAtrasoConfig>(DEFAULT_ABA_ATRASO_CONFIG)
  const [isAbaAtrasoModalOpen, setIsAbaAtrasoModalOpen] = useState<boolean>(false)
  const [abaAtrasoDetail, setAbaAtrasoDetail] = useState<AbaAtrasoDetailState | null>(null)

  useEffect(() => {
    getAbaAtrasoConfig().then(setAbaAtrasoConfig)
  }, [])

  // Estados de Recolher/Expandir da Visão 4 (Aging)
  const [collapsedAgingStatus, setCollapsedAgingStatus] = useState<Set<string>>(new Set())
  const toggleAgingStatus = (st: string) => {
    setCollapsedAgingStatus(prev => {
      const next = new Set(prev)
      if (next.has(st)) next.delete(st)
      else next.add(st)
      return next
    })
  }

  const [collapsedAgingRegioes, setCollapsedAgingRegioes] = useState<Set<string>>(new Set())
  const toggleAgingRegiao = (key: string) => {
    setCollapsedAgingRegioes(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  // Ordenação da Visão 4 (Aging)
  type AgingSortField = 'padrao' | 'status' | 'regiao' | 'destino' | 'total'
  const [agingSortField, setAgingSortField] = useState<AgingSortField>('padrao')
  const [agingSortAsc, setAgingSortAsc] = useState<boolean>(false)
  const [agingStatusOrder, setAgingStatusOrder] = useState<'carteira_first' | 'processo_first'>('carteira_first')

  // Modos de ordenação das regiões: 'padrao' | 'volume' | 'alfabetica' | 'custom'
  type AgingRegiaoSortMode = 'padrao' | 'volume' | 'alfabetica' | 'custom'
  const [agingRegiaoSortMode, setAgingRegiaoSortMode] = useState<AgingRegiaoSortMode>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_aging_regiao_sort_mode')
      return (saved as AgingRegiaoSortMode) || 'padrao'
    } catch {
      return 'padrao'
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_aging_regiao_sort_mode', agingRegiaoSortMode)
    } catch { }
  }, [agingRegiaoSortMode])

  // Ordem personalizada das regiões
  const defaultRegiaoPriority = ['CAPITAL', 'METROPOLITANA', 'INTERIOR', 'ABASTECIMENTO CDs', 'OUTROS']
  const [agingCustomRegiaoOrder, setAgingCustomRegiaoOrder] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_aging_custom_regiao_order')
      return saved ? JSON.parse(saved) : defaultRegiaoPriority
    } catch {
      return defaultRegiaoPriority
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_aging_custom_regiao_order', JSON.stringify(agingCustomRegiaoOrder))
    } catch { }
  }, [agingCustomRegiaoOrder])

  // Ordenação dos destinos dentro da região: 'volume' | 'alfabetica'
  const [agingDestinoSortMode, setAgingDestinoSortMode] = useState<'volume' | 'alfabetica'>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_aging_destino_sort_mode')
      return saved === 'alfabetica' ? 'alfabetica' : 'volume'
    } catch {
      return 'volume'
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_aging_destino_sort_mode', agingDestinoSortMode)
    } catch { }
  }, [agingDestinoSortMode])

  // Modal para definir ordem de classificação
  const [isAgingOrderModalOpen, setIsAgingOrderModalOpen] = useState<boolean>(false)

  const handleAgingSort = (field: AgingSortField) => {
    if (field === 'status') {
      setAgingStatusOrder(prev => prev === 'carteira_first' ? 'processo_first' : 'carteira_first')
      return
    }
    if (agingSortField === field) {
      setAgingSortAsc(prev => !prev)
    } else {
      setAgingSortField(field)
      setAgingSortAsc(field === 'regiao' || field === 'destino')
    }
  }

  // Estado para recolher/expandir o painel esquerdo (Quadro por Destino & Região)
  const [isLeftPanelCollapsed, setIsLeftPanelCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('magalog_pcp_left_panel_collapsed') === 'true'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_left_panel_collapsed', String(isLeftPanelCollapsed))
    } catch { }
  }, [isLeftPanelCollapsed])

  // Estado para recolher/expandir linhas na Visão 1 do painel lateral
  const [collapsedLinhas, setCollapsedLinhas] = useState<Set<string>>(new Set())
  const toggleCollapseLinha = (linha: string) => {
    setCollapsedLinhas(prev => {
      const next = new Set(prev)
      if (next.has(linha)) next.delete(linha)
      else next.add(linha)
      return next
    })
  }

  // Estado para expandir/recolher datas na Visão 2 do painel lateral (por padrão todas começam recolhidas)
  const [expandedDates, setExpandedDates] = useState<Set<string>>(new Set())
  const toggleCollapseDate = (dateKey: string) => {
    setExpandedDates(prev => {
      const next = new Set(prev)
      if (next.has(dateKey)) next.delete(dateKey)
      else next.add(dateKey)
      return next
    })
  }

  // Modo de agrupamento da Visão 2: 'dtPedido' (padrão) ou 'prevEntrega'
  type DateGroupMode = 'dtPedido' | 'prevEntrega'
  const [dateGroupMode, setDateGroupMode] = useState<DateGroupMode>('dtPedido')

  // Ordenação da Visão 2 (Cruzamento Dt. Pedido x Prev. Entrega)
  type DateSortKey = 'dtPedido' | 'prevEntrega' | 'carteiraPedidos' | 'carteiraQtd' | 'carteiraCub' | 'processoPedidos' | 'processoQtd' | 'processoCub' | 'totalPedidos' | 'totalQtd' | 'totalCub'
  const [dateSortKey, setDateSortKey] = useState<DateSortKey>('dtPedido')
  const [dateSortAsc, setDateSortAsc] = useState<boolean>(false)

  const handleDateSort = (key: DateSortKey) => {
    if (dateSortKey === key) {
      setDateSortAsc(prev => !prev)
    } else {
      setDateSortKey(key)
      // Prev. Entrega padrão asc (menor -> maior); Dt. Pedido e valores numéricos padrão desc (maior -> menor)
      setDateSortAsc(key === 'prevEntrega')
    }
  }

  // Ordenação da Visão 1 (Por Linha & Itens)
  type LinhaSortKey = 'linha' | 'ibm' | 'item' | 'totalQtd' | 'totalCub' | 'totalValor' | 'totalPeso'
  const [linhaSortKey, setLinhaSortKey] = useState<LinhaSortKey>('linha')
  const [linhaSortAsc, setLinhaSortAsc] = useState<boolean>(true)

  const handleLinhaSort = (key: LinhaSortKey) => {
    if (linhaSortKey === key) {
      setLinhaSortAsc(prev => !prev)
    } else {
      setLinhaSortKey(key)
      setLinhaSortAsc(key === 'linha' || key === 'ibm' || key === 'item')
    }
  }

  // Filtro de busca interna para o painel lateral
  const [planRightSearch, setPlanRightSearch] = useState<string>('')

  // Parâmetros da Visão 3 (Painel Operacional por Modalidade)
  const [metaFaturamento, setMetaFaturamento] = useState<number>(() => {
    const saved = localStorage.getItem('pcp_meta_faturamento')
    return saved ? Number(saved) : 1268000
  })
  const [capacidadeAbaM3, setCapacidadeAbaM3] = useState<number>(() => {
    const saved = localStorage.getItem('pcp_cap_aba_m3')
    return saved ? Number(saved) : 500
  })
  const [capacidadeVendaM3, setCapacidadeVendaM3] = useState<number>(() => {
    const saved = localStorage.getItem('pcp_cap_venda_m3')
    return saved ? Number(saved) : 555
  })
  const [capacidadeCourrierPed, setCapacidadeCourrierPed] = useState<number>(() => {
    const saved = localStorage.getItem('pcp_cap_courrier_ped')
    return saved ? Number(saved) : 1200
  })
  const [showConfigOperacional, setShowConfigOperacional] = useState<boolean>(false)
  const [isSavingConfigOp, setIsSavingConfigOp] = useState<boolean>(false)

  // Integração Google Chat (Envio Manual de Print + Agendamento de Horários)
  const painelOperacionalRef = useRef<HTMLDivElement>(null)
  interface GchatConfigState {
    webhookUrl: string
    enabled: boolean
    schedules: string[]
    days: string[]
    sendAfterSync: boolean
    title: string
  }
  interface GchatLastSendState {
    sent_at?: string
    sent_iso?: string
    origin?: string
    status?: string
    image_url?: string
    message?: string
    slot_key?: string
  }
  const [gchatConfig, setGchatConfig] = useState<GchatConfigState>({
    webhookUrl: '',
    enabled: true,
    schedules: ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00'],
    days: ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'],
    sendAfterSync: false,
    title: 'Painel Operacional por Modalidade - CD 994'
  })
  const [tempGchatConfig, setTempGchatConfig] = useState<GchatConfigState>(gchatConfig)
  const [gchatLastSend, setGchatLastSend] = useState<GchatLastSendState | null>(null)
  const [showGchatModal, setShowGchatModal] = useState<boolean>(false)
  const [isSendingGchat, setIsSendingGchat] = useState<boolean>(false)
  const [isSavingGchatConfig, setIsSavingGchatConfig] = useState<boolean>(false)
  const [gchatFeedback, setGchatFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null)
  const [newScheduleTime, setNewScheduleTime] = useState<string>('09:00')
  const gchatSentSlotsRef = useRef<Set<string>>(new Set())
  const gchatSummaryRef = useRef<string>('')
  const [opFullWidth, setOpFullWidth] = useState<boolean>(true)
  const [tempMetaFaturamento, setTempMetaFaturamento] = useState<number>(metaFaturamento)
  const [tempCapAba, setTempCapAba] = useState<number>(capacidadeAbaM3)
  const [tempCapVenda, setTempCapVenda] = useState<number>(capacidadeVendaM3)
  const [tempCapCourrier, setTempCapCourrier] = useState<number>(capacidadeCourrierPed)
  const [opFiltroValores, setOpFiltroValores] = useState<('VENDAS' | 'ABA')[]>(() => {
    try {
      const s = localStorage.getItem('pcp_op_filtro_valores')
      return s ? JSON.parse(s) : ['VENDAS', 'ABA']
    } catch {
      return ['VENDAS', 'ABA']
    }
  })

  // Carregar Metas & Capacidades compartilhadas do Supabase para todos os usuários/máquinas
  useEffect(() => {
    let isMounted = true
    const fetchSharedMetas = async () => {
      try {
        const { data, error } = await supabase
          .from('performance_metrics')
          .select('cell_key, value')
          .in('cell_key', [
            'pcp_op_meta_faturamento',
            'pcp_op_cap_aba_m3',
            'pcp_op_cap_venda_m3',
            'pcp_op_cap_courrier_ped',
            'pcp_gchat_config',
            'pcp_gchat_last_send'
          ])

        if (!error && data && data.length > 0 && isMounted) {
          data.forEach(item => {
            if (item.cell_key === 'pcp_gchat_config' && item.value) {
              try {
                const parsed = typeof item.value === 'string' ? JSON.parse(item.value) : item.value
                setGchatConfig(prev => ({ ...prev, ...parsed }))
              } catch { }
              return
            }
            if (item.cell_key === 'pcp_gchat_last_send' && item.value) {
              try {
                const parsed = typeof item.value === 'string' ? JSON.parse(item.value) : item.value
                setGchatLastSend(parsed)
              } catch { }
              return
            }
            const num = Number(item.value)
            if (!isNaN(num) && num > 0) {
              if (item.cell_key === 'pcp_op_meta_faturamento') {
                setMetaFaturamento(num)
                localStorage.setItem('pcp_meta_faturamento', String(num))
              } else if (item.cell_key === 'pcp_op_cap_aba_m3') {
                setCapacidadeAbaM3(num)
                localStorage.setItem('pcp_cap_aba_m3', String(num))
              } else if (item.cell_key === 'pcp_op_cap_venda_m3') {
                setCapacidadeVendaM3(num)
                localStorage.setItem('pcp_cap_venda_m3', String(num))
              } else if (item.cell_key === 'pcp_op_cap_courrier_ped') {
                setCapacidadeCourrierPed(num)
                localStorage.setItem('pcp_cap_courrier_ped', String(num))
              }
            }
          })
        }
      } catch (err) {
        console.warn('Erro ao carregar metas compartilhadas do Supabase:', err)
      }
    }

    fetchSharedMetas()
    return () => { isMounted = false }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem('pcp_op_filtro_valores', JSON.stringify(opFiltroValores))
    } catch { }
  }, [opFiltroValores])

  const handleOpenConfigOperacional = () => {
    setTempMetaFaturamento(metaFaturamento)
    setTempCapAba(capacidadeAbaM3)
    setTempCapVenda(capacidadeVendaM3)
    setTempCapCourrier(capacidadeCourrierPed)
    setShowConfigOperacional(true)
  }

  const handleOpenGchatModal = () => {
    setTempGchatConfig({
      ...gchatConfig,
      schedules: [...(gchatConfig.schedules || [])],
      days: [...(gchatConfig.days || [])]
    })
    setGchatFeedback(null)
    setShowGchatModal(true)
  }

  const handleSaveGchatConfig = async () => {
    setIsSavingGchatConfig(true)
    setGchatFeedback(null)
    const normalized: GchatConfigState = {
      ...tempGchatConfig,
      webhookUrl: (tempGchatConfig.webhookUrl || '').trim(),
      title: (tempGchatConfig.title || 'Painel Operacional por Modalidade - CD 994').trim(),
      schedules: Array.from(new Set((tempGchatConfig.schedules || []).map(s => s.trim()).filter(Boolean))).sort(),
      days: Array.from(new Set(tempGchatConfig.days || []))
    }
    try {
      const { error } = await supabase
        .from('performance_metrics')
        .upsert(
          { cell_key: 'pcp_gchat_config', value: JSON.stringify(normalized), updated_at: new Date().toISOString() },
          { onConflict: 'cell_key' }
        )
      if (error) throw error
      setGchatConfig(normalized)
      setGchatFeedback({ type: 'success', text: 'Configurações e horários salvos com sucesso!' })
      setCopyToast('Configurações de GChat e agendamentos salvas!')
      setTimeout(() => setCopyToast(null), 3000)
    } catch (err: any) {
      setGchatFeedback({ type: 'error', text: `Erro ao salvar: ${err?.message || 'falha no Supabase'}` })
    } finally {
      setIsSavingGchatConfig(false)
    }
  }

  const handleSendPainelToGchat = async (
    summaryText = '',
    customCfg?: GchatConfigState,
    originLabel = 'Manual',
    slotKey?: string
  ) => {
    const activeCfg = customCfg || gchatConfig
    if (!activeCfg.webhookUrl || !activeCfg.webhookUrl.startsWith('https://chat.googleapis.com/')) {
      setShowGchatModal(true)
      setGchatFeedback({ type: 'error', text: 'Configure uma URL de Webhook válida do Google Chat antes de enviar.' })
      return
    }
    if (!painelOperacionalRef.current) {
      setGchatFeedback({ type: 'error', text: 'Abra a aba "Painel Operacional" para capturar e enviar a imagem.' })
      return
    }

    setIsSendingGchat(true)
    setGchatFeedback({ type: 'info', text: 'Capturando imagem em Alta Definição (3x Retina)...' })

    try {
      const targetEl = painelOperacionalRef.current
      // Garante largura mínima panorâmica (1560px) durante a captura para nenhum número/R$ quebrar ou cortar
      const prevMinWidth = targetEl.style.minWidth
      const prevWidth = targetEl.style.width
      const needsTempWidth = targetEl.offsetWidth < 1520
      if (needsTempWidth) {
        targetEl.style.minWidth = '1560px'
        targetEl.style.width = '1560px'
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
      }

      let imageBase64 = ''
      try {
        imageBase64 = await toPng(targetEl, {
          backgroundColor: '#0a192f',
          pixelRatio: 2,
          skipFonts: true,
          cacheBust: false,
          filter: (node) => {
            if (node instanceof HTMLElement && node.dataset?.html2canvasIgnore === 'true') {
              return false
            }
            return true
          }
        })
      } finally {
        if (needsTempWidth) {
          targetEl.style.minWidth = prevMinWidth
          targetEl.style.width = prevWidth
        }
      }

      const nowBR = new Date().toLocaleString('pt-BR')
      const payload = {
        webhookUrl: activeCfg.webhookUrl,
        imageBase64,
        title: activeCfg.title || 'Painel Operacional por Modalidade - CD 994',
        subtitle: `Atualizado em ${nowBR} • Envio ${originLabel}`,
        summaryText: summaryText || gchatSummaryRef.current,
        origin: originLabel,
        slotKey: slotKey || ''
      }

      // 1. Tenta envio imediato via endpoint backend (/api/gchat/send - Vercel ou Node local)
      let sentViaApi = false
      try {
        setGchatFeedback({ type: 'info', text: 'Enviando imagem HD para o grupo no Google Chat...' })
        const res = await fetch('/api/gchat/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        })
        if (res.ok) {
          const data = await res.json()
          if (data?.success) {
            sentViaApi = true
            if (data.lastSend) setGchatLastSend(data.lastSend)
            setGchatFeedback({ type: 'success', text: `Painel enviado para o GChat com sucesso às ${nowBR}!` })
            setCopyToast(`Painel enviado para o GChat (${originLabel})!`)
            setTimeout(() => setCopyToast(null), 3500)
          }
        }
      } catch {
        // Fallback automático para Sentinela via Supabase
      }

      // 2. Fallback automático: dispara via canal Supabase para o Sentinela (sincronizador_servidor.py)
      if (!sentViaApi) {
        setGchatFeedback({ type: 'info', text: 'Acionando Sentinela do servidor para enviar ao GChat...' })
        const reqAt = new Date().toISOString()
        const { error: cmdErr } = await supabase
          .from('performance_metrics')
          .upsert(
            {
              cell_key: 'pcp_gchat_send_command',
              value: JSON.stringify({
                status: 'requested',
                requested_at: reqAt,
                ...payload
              }),
              updated_at: reqAt
            },
            { onConflict: 'cell_key' }
          )
        if (cmdErr) throw cmdErr

        // Aguarda confirmação do Sentinela por até 20s
        let confirmed = false
        for (let i = 0; i < 10; i++) {
          await new Promise(r => setTimeout(r, 2000))
          const { data: stRow } = await supabase
            .from('performance_metrics')
            .select('value')
            .eq('cell_key', 'pcp_gchat_send_command')
            .maybeSingle()
          if (stRow?.value) {
            try {
              const st = typeof stRow.value === 'string' ? JSON.parse(stRow.value) : stRow.value
              if (st.status === 'success') {
                confirmed = true
                setGchatLastSend({
                  sent_at: nowBR,
                  origin: originLabel,
                  status: 'success',
                  image_url: st.imageUrl || '',
                  slot_key: slotKey || '',
                  message: st.message || 'Painel enviado ao GChat!'
                })
                setGchatFeedback({ type: 'success', text: `Painel enviado para o GChat com sucesso!` })
                setCopyToast(`Painel enviado para o GChat (${originLabel})!`)
                setTimeout(() => setCopyToast(null), 3500)
                break
              } else if (st.status === 'error') {
                throw new Error(st.message || 'Falha no Sentinela ao enviar ao GChat.')
              }
            } catch (parseErr: any) {
              if (parseErr?.message && !parseErr.message.includes('JSON')) throw parseErr
            }
          }
        }
        if (!confirmed) {
          setGchatFeedback({
            type: 'info',
            text: 'Solicitação enviada para a fila do Sentinela! Verifique se o sincronizador_servidor.py está rodando.'
          })
          setCopyToast('Envio GChat enfileirado no Sentinela!')
          setTimeout(() => setCopyToast(null), 4000)
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Erro ao enviar painel para o GChat.'
      setGchatFeedback({ type: 'error', text: msg })
      setCopyToast(`Erro GChat: ${msg}`)
      setTimeout(() => setCopyToast(null), 5000)
    } finally {
      setIsSendingGchat(false)
    }
  }

  // Agendador automático embutido no navegador (janela de 5 min + trava anti-duplicidade via Supabase)
  useEffect(() => {
    if (!gchatConfig.enabled || !gchatConfig.webhookUrl || !gchatConfig.schedules?.length) return

    const checkSchedule = async () => {
      if (isSendingGchat || !painelOperacionalRef.current) return
      const now = new Date()
      const brDate = new Date(now.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }))
      const dayMap = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB']
      const todaySigla = dayMap[brDate.getDay()]
      const allowedDays = (gchatConfig.days || []).map(d => d.toUpperCase().replace('Á', 'A'))
      if (allowedDays.length > 0 && !allowedDays.includes(todaySigla)) return

      const nowMinutes = brDate.getHours() * 60 + brDate.getMinutes()
      const yyyy = brDate.getFullYear()
      const mo = String(brDate.getMonth() + 1).padStart(2, '0')
      const dd = String(brDate.getDate()).padStart(2, '0')

      // Procura horário agendado dentro da janela de 0 a 5 minutos (evita falhas se a aba ficar em 2º plano)
      const matchedTime = [...gchatConfig.schedules].sort().find(hhmm => {
        const parts = String(hhmm).trim().split(':')
        if (parts.length !== 2) return false
        const schedMin = Number(parts[0]) * 60 + Number(parts[1])
        if (isNaN(schedMin)) return false
        const diff = nowMinutes - schedMin
        return diff >= 0 && diff <= 5
      })

      if (!matchedTime) return

      const slotKey = `${yyyy}-${mo}-${dd}_${matchedTime}`
      if (gchatSentSlotsRef.current.has(slotKey)) return

      // Verifica trava anti-duplicidade no Supabase (evita envio duplo se nuvem/Windows/outra aba já enviou)
      try {
        const { data: lastRow } = await supabase
          .from('performance_metrics')
          .select('value')
          .eq('cell_key', 'pcp_gchat_last_send')
          .maybeSingle()
        if (lastRow?.value) {
          const parsed = typeof lastRow.value === 'string' ? JSON.parse(lastRow.value) : lastRow.value
          if (parsed?.slot_key === slotKey) {
            gchatSentSlotsRef.current.add(slotKey)
            setGchatLastSend(parsed)
            return
          }
        }
      } catch { }

      gchatSentSlotsRef.current.add(slotKey)
      await handleSendPainelToGchat(gchatSummaryRef.current, gchatConfig, `Agendado (${matchedTime})`, slotKey)
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkSchedule()
      }
    }

    const timer = setInterval(checkSchedule, 10000)
    document.addEventListener('visibilitychange', handleVisibility)
    checkSchedule()
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [gchatConfig, isSendingGchat])

  const handleSaveConfigOperacional = async () => {
    setIsSavingConfigOp(true)
    setMetaFaturamento(tempMetaFaturamento)
    setCapacidadeAbaM3(tempCapAba)
    setCapacidadeVendaM3(tempCapVenda)
    setCapacidadeCourrierPed(tempCapCourrier)

    // 1. Salvar no cache local para resposta imediata
    localStorage.setItem('pcp_meta_faturamento', String(tempMetaFaturamento))
    localStorage.setItem('pcp_cap_aba_m3', String(tempCapAba))
    localStorage.setItem('pcp_cap_venda_m3', String(tempCapVenda))
    localStorage.setItem('pcp_cap_courrier_ped', String(tempCapCourrier))

    // 2. Salvar na nuvem (Supabase) para refletir instantaneamente em todas as máquinas e usuários
    try {
      const now = new Date().toISOString()
      const payload = [
        { cell_key: 'pcp_op_meta_faturamento', value: String(tempMetaFaturamento), updated_at: now },
        { cell_key: 'pcp_op_cap_aba_m3', value: String(tempCapAba), updated_at: now },
        { cell_key: 'pcp_op_cap_venda_m3', value: String(tempCapVenda), updated_at: now },
        { cell_key: 'pcp_op_cap_courrier_ped', value: String(tempCapCourrier), updated_at: now }
      ]
      await supabase.from('performance_metrics').upsert(payload, { onConflict: 'cell_key' })
    } catch (err) {
      console.error('Erro ao sincronizar metas no Supabase:', err)
    } finally {
      setIsSavingConfigOp(false)
      setShowConfigOperacional(false)
    }
  }

  // Ordenação da Visão Comparativa (padrão: Cubagem da Carteira decrescente)
  const [compSortField, setCompSortField] = useState<'regiao' | 'destino' | 'carteiraPedidos' | 'carteiraQtd' | 'carteiraCub' | 'processoPedidos' | 'processoQtd' | 'processoCub' | 'totalPedidos' | 'totalQtd' | 'totalCub'>('carteiraCub')
  const [compSortAsc, setCompSortAsc] = useState<boolean>(false)

  const handleCompSort = (field: 'regiao' | 'destino' | 'carteiraPedidos' | 'carteiraQtd' | 'carteiraCub' | 'processoPedidos' | 'processoQtd' | 'processoCub' | 'totalPedidos' | 'totalQtd' | 'totalCub') => {
    if (compSortField === field) {
      setCompSortAsc(prev => !prev)
    } else {
      setCompSortField(field)
      setCompSortAsc(field === 'destino' || field === 'regiao' ? true : false)
    }
  }

  // Controle de destinos expandidos no Planejamento
  const [expandedDestinos, setExpandedDestinos] = useState<Record<string, boolean>>({})
  // Controle de regiões recolhidas no Planejamento
  const [collapsedRegioes, setCollapsedRegioes] = useState<Record<string, boolean>>({})
  // Controle de modalidades expandidas dentro de destinos
  const [expandedModalidades, setExpandedModalidades] = useState<Record<string, boolean>>({})
  // Controle de status de lote expandidos dentro de modalidades
  const [expandedStatusLotes, setExpandedStatusLotes] = useState<Record<string, boolean>>({})
  // Feedback visual ao copiar lista de pedidos separados por vírgula
  const [copiedPedidosKey, setCopiedPedidosKey] = useState<string | null>(null)
  const [copyToast, setCopyToast] = useState<string | null>(null)

  // Verificação de lotes Em Processo contra a Grade de Produção (Google Sheets)
  const [gradeLotesSet, setGradeLotesSet] = useState<Set<string>>(() => new Set())
  const [gradeCheckedAt, setGradeCheckedAt] = useState<string>('')
  const [gradeLoading, setGradeLoading] = useState<boolean>(false)
  const [planFilterForaGrade, setPlanFilterForaGrade] = useState<boolean>(false)
  const [planFilterAguardEstoque, setPlanFilterAguardEstoque] = useState<boolean>(false)

  // Promoção em tempo real: pedidos ainda "EM CARTEIRA" no MLPDW que já foram cortados na API PCP (status_id = 4 / em carga)
  // + identificação do plano SEDEX (ex.: 6921 - SEDEX) para agrupar corretamente no Destino "SEDEX" mesmo quando modal != CSE
  // + contagem de pedidos em "14 - Aguardando estoque" na API PCP
  const [apiCutOrdersMap, setApiCutOrdersMap] = useState<Map<string, { id_carga: string; lote: string; isSedex: boolean }>>(() => new Map())
  const [apiAguardEstoqueMetrics, setApiAguardEstoqueMetrics] = useState<{
    pedidos: number
    pecas: number
    cubagem: number
    pedsSet: Set<string>
  }>(() => ({ pedidos: 0, pecas: 0, cubagem: 0, pedsSet: new Set() }))
  const [apiLiveUpdatedAt, setApiLiveUpdatedAt] = useState<string>('')
  const [apiLiveLoading, setApiLiveLoading] = useState<boolean>(false)

  const loadApiCutOrders = useCallback(async (forceRefresh = false) => {
    setApiLiveLoading(true)
    try {
      const manifest = await fetchPcpApiManifest().catch(() => null)
      if (!manifest || !Array.isArray(manifest.chunks) || manifest.chunks.length === 0) return
      const sorted = [...manifest.chunks].sort((a, b) => b.month.localeCompare(a.month))
      const recent = sorted.slice(0, 2)
      const versionTag = forceRefresh ? `${manifest.updated_at}_f_${Date.now()}` : manifest.updated_at
      const parts = await Promise.all(
        recent.map(ch => fetchPcpApiChunk(ch.file, `${versionTag}_${ch.month}`).catch(() => []))
      )
      const nextMap = new Map<string, { id_carga: string; lote: string; isSedex: boolean }>()
      const aguardMap = new Map<string, { pecas: number; cubagem: number }>()
      for (const list of parts) {
        for (const o of list) {
          const stId = Number(o.status_id)
          const pedNorm = String(o.pedido || '').replace(/\D/g, '').replace(/^0+(?=\d)/, '')
          if (!pedNorm) continue
          if (stId === 14) {
            if (!aguardMap.has(pedNorm)) {
              aguardMap.set(pedNorm, {
                pecas: Number(o.pecas || 0) || 0,
                cubagem: Number(o.cubagem || 0) || 0,
              })
            }
            continue
          }
          if (stId !== 4) continue
          const idCarga = String(o.id_carga || '').trim()
          if (!idCarga) continue
          const isSedex =
            Array.isArray(o.planos) &&
            o.planos.some(p => String(p || '').toUpperCase().includes('SEDEX'))
          nextMap.set(pedNorm, { id_carga: idCarga, lote: String(o.lote || '').trim(), isSedex })
        }
      }
      let agPecas = 0
      let agCub = 0
      for (const v of aguardMap.values()) {
        agPecas += v.pecas
        agCub += v.cubagem
      }
      setApiAguardEstoqueMetrics({
        pedidos: aguardMap.size,
        pecas: agPecas,
        cubagem: agCub,
        pedsSet: new Set(aguardMap.keys()),
      })
      setApiCutOrdersMap(nextMap)
      if (manifest.updated_at) setApiLiveUpdatedAt(manifest.updated_at)
    } finally {
      setApiLiveLoading(false)
    }
  }, [])

  useEffect(() => {
    loadApiCutOrders(false)
    const timer = window.setInterval(() => loadApiCutOrders(false), 120000)
    return () => window.clearInterval(timer)
  }, [loadApiCutOrders])

  useEffect(() => {
    let active = true
    getGradeLotesCache().then(cache => {
      if (!active || !cache || !Array.isArray(cache.lotes)) return
      setGradeLotesSet(new Set(cache.lotes.map(l => String(l).trim())))
      if (cache.checked_at) setGradeCheckedAt(cache.checked_at)
    })
    return () => { active = false }
  }, [])

  const handleRefreshGradeLotes = useCallback(async (e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    if (gradeLoading) return
    setGradeLoading(true)
    try {
      const res = await fetchGradeLotes()
      if (res.success && Array.isArray(res.lotes)) {
        setGradeLotesSet(new Set(res.lotes.map(l => String(l).trim())))
        if (res.checked_at) setGradeCheckedAt(res.checked_at)
        setCopyToast(`Grade atualizada: ${res.lotes.length.toLocaleString('pt-BR')} lotes verificados`)
        setTimeout(() => setCopyToast(null), 2600)
      } else {
        setCopyToast(res.error || 'Não foi possível verificar a Grade agora.')
        setTimeout(() => setCopyToast(null), 3200)
      }
    } finally {
      setGradeLoading(false)
    }
  }, [gradeLoading])

  const handleCopyPedidosList = useCallback((pedidosRaw: string[], key: string, kind: 'pedido' | 'lote' = 'pedido') => {
    const unique = Array.from(
      new Set(
        pedidosRaw
          .map(p => String(p || '').trim().replace(/\.0+$/, ''))
          .filter(p => p && p !== '-' && p !== '0')
      )
    )
    if (unique.length === 0) return
    const text = unique.join(',')
    const onSuccess = () => {
      setCopiedPedidosKey(key)
      const label =
        kind === 'lote'
          ? (unique.length === 1 ? 'lote copiado' : 'lotes copiados')
          : (unique.length === 1 ? 'pedido copiado' : 'pedidos copiados')
      setCopyToast(`${unique.length} ${label} separados por vírgula`)
      setTimeout(() => {
        setCopiedPedidosKey(prev => (prev === key ? null : prev))
      }, 2200)
      setTimeout(() => {
        setCopyToast(null)
      }, 2800)
    }
    const fallbackCopy = () => {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      try { document.execCommand('copy') } catch { }
      document.body.removeChild(ta)
      onSuccess()
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(onSuccess).catch(fallbackCopy)
    } else {
      fallbackCopy()
    }
  }, [])

  const toggleDestino = (destino: string) => {
    setExpandedDestinos(prev => ({ ...prev, [destino]: !prev[destino] }))
  }

  const toggleRegiao = (regiao: string) => {
    setCollapsedRegioes(prev => ({ ...prev, [regiao]: !prev[regiao] }))
  }

  const toggleModalidade = (key: string) => {
    setExpandedModalidades(prev => ({ ...prev, [key]: !prev[key] }))
  }

  const toggleStatusLote = (key: string) => {
    setExpandedStatusLotes(prev => ({ ...prev, [key]: !prev[key] }))
  }

  // Carregar parâmetros centrais de Cadastros Auxiliares do Supabase na inicialização
  useEffect(() => {
    fetchPcpAuxParams().then(({ filialRotas, modais, cepRotas }) => {
      if (filialRotas && filialRotas.length > 0) {
        const defaultRegionalByFilial = new Map(
          INITIAL_FILIAL_ROTA_PARAMS.map(x => [x.filialRota.trim().toUpperCase(), x.regional || ''])
        )
        const hydrated = filialRotas.map((p: any) => ({
          ...p,
          frequencia: Array.isArray(p.frequencia) && p.frequencia.length > 0 ? p.frequencia : extractFrequenciaFromDestino(p.destino),
          regional: p.regional !== undefined ? p.regional : (defaultRegionalByFilial.get(String(p.filialRota || '').trim().toUpperCase()) || '')
        }))
        setFilialRotaParams(hydrated)
        try { localStorage.setItem('magalog_pcp_filial_rotas_params', JSON.stringify(hydrated)) } catch { }
      }
      if (modais && modais.length > 0) {
        setModalParams(modais)
        try { localStorage.setItem('magalog_pcp_modal_params', JSON.stringify(modais)) } catch { }
      }
      if (cepRotas && cepRotas.length > 0) {
        const existingCeps = new Set(cepRotas.map((p: any) => cleanCep(p.cep)))
        const missing = INITIAL_CEP_ROTA_PARAMS.filter(p => !existingCeps.has(cleanCep(p.cep)))
        const merged = missing.length > 0 ? [...missing, ...cepRotas] : cepRotas
        setCepRotaParams(merged)
        try { localStorage.setItem('magalog_pcp_cep_rotas_params', JSON.stringify(merged)) } catch { }
      }
    }).catch(() => { })
  }, [])

  // Sincronizar parâmetros (local + Supabase para todos os usuários)
  const saveModalParams = (list: ModalParamItem[]) => {
    setModalParams(list)
    try {
      localStorage.setItem('magalog_pcp_modal_params', JSON.stringify(list))
    } catch { }
    savePcpAuxParams('modais', list).catch(() => { })
  }

  const saveFilialRotaParams = (list: FilialRotaParamItem[]) => {
    setFilialRotaParams(list)
    try {
      localStorage.setItem('magalog_pcp_filial_rotas_params', JSON.stringify(list))
    } catch { }
    savePcpAuxParams('filial_rotas', list).catch(() => { })
  }

  const saveCepRotaParams = (list: CepRotaParamItem[]) => {
    setCepRotaParams(list)
    try {
      localStorage.setItem('magalog_pcp_cep_rotas_params', JSON.stringify(list))
    } catch { }
    savePcpAuxParams('cep_rotas', list).catch(() => { })
  }

  const handleAddParam = () => {
    const cod = newCodModal.trim().toUpperCase()
    const mod = newModalidade.trim().toUpperCase()
    if (!cod || !mod) return

    const existingIdx = modalParams.findIndex(p => p.codmodal.toUpperCase() === cod)
    let updated: ModalParamItem[]
    if (existingIdx >= 0) {
      updated = [...modalParams]
      updated[existingIdx] = { codmodal: cod, modalidade: mod }
    } else {
      updated = [{ codmodal: cod, modalidade: mod }, ...modalParams]
    }

    saveModalParams(updated)
    setNewCodModal('')
    setNewModalidade('')
  }

  const handleDeleteParam = (cod: string) => {
    const updated = modalParams.filter(p => p.codmodal.toUpperCase() !== cod.toUpperCase())
    saveModalParams(updated)
  }

  const handleSaveEdit = (idx: number) => {
    if (!editingModalidade.trim()) return
    const updated = [...modalParams]
    updated[idx] = { ...updated[idx], modalidade: editingModalidade.trim().toUpperCase() }
    saveModalParams(updated)
    setEditingIndex(null)
    setEditingModalidade('')
  }

  const handleAddRotaParam = () => {
    const rot = newFilialRota.trim()
    const des = newDestino.trim()
    const reg = newRegiao.trim().toUpperCase()
    const regional = newRegional.trim()
    if (!rot || !des) return

    const freq = newFrequencia.length > 0 ? newFrequencia : extractFrequenciaFromDestino(des)
    const existingIdx = filialRotaParams.findIndex(p => p.filialRota.toUpperCase() === rot.toUpperCase())
    let updated: FilialRotaParamItem[]
    if (existingIdx >= 0) {
      updated = [...filialRotaParams]
      updated[existingIdx] = { filialRota: rot, destino: des, regiao: reg, regional, frequencia: freq }
    } else {
      updated = [{ filialRota: rot, destino: des, regiao: reg, regional, frequencia: freq }, ...filialRotaParams]
    }

    saveFilialRotaParams(updated)
    setNewFilialRota('')
    setNewDestino('')
    setNewRegional('')
    setNewFrequencia([])
  }

  const handleDeleteRotaParam = (rot: string) => {
    const updated = filialRotaParams.filter(p => p.filialRota.toUpperCase() !== rot.toUpperCase())
    saveFilialRotaParams(updated)
  }

  const handleSaveRotaEdit = (idx: number) => {
    if (!editingRotaDestino.trim()) return
    const updated = [...filialRotaParams]
    updated[idx] = {
      ...updated[idx],
      destino: editingRotaDestino.trim(),
      regiao: editingRotaRegiao.trim().toUpperCase(),
      regional: editingRotaRegional.trim(),
      frequencia: editingRotaFrequencia
    }
    saveFilialRotaParams(updated)
    setEditingRotaIndex(null)
    setEditingRotaDestino('')
    setEditingRotaRegiao('')
    setEditingRotaRegional('')
    setEditingRotaFrequencia([])
  }

  // Handlers do De-Para de CEPs & Rotas
  const handleAddCepParam = () => {
    const c = cleanCep(newCep)
    const r = newCepRota.trim()
    if (!c || !r) {
      alert('Informe o CEP (8 dígitos ou 5 dígitos para prefixo) e a Rota Oficial correspondente.')
      return
    }
    const existingIdx = cepRotaParams.findIndex(p => cleanCep(p.cep) === c)
    let updated: CepRotaParamItem[]
    if (existingIdx >= 0) {
      updated = [...cepRotaParams]
      updated[existingIdx] = {
        ...updated[existingIdx],
        descricaorota: r,
        cidade: newCepCidade.trim() || updated[existingIdx].cidade
      }
    } else {
      updated = [
        { cep: c, descricaorota: r, cidade: newCepCidade.trim() || undefined },
        ...cepRotaParams
      ]
    }
    saveCepRotaParams(updated)
    setNewCep('')
    setNewCepRota('')
    setNewCepCidade('')
  }

  const handleDeleteCepParam = (cepToDelete: string) => {
    const target = cleanCep(cepToDelete)
    const updated = cepRotaParams.filter(p => cleanCep(p.cep) !== target)
    saveCepRotaParams(updated)
  }

  const handleSaveCepEdit = (targetCepClean: string) => {
    if (!editingCepRota.trim()) return
    const target = cleanCep(targetCepClean)
    const newRotaUpper = editingCepRota.trim().toUpperCase()
    const targetInfo = findRotaInfo(newRotaUpper)

    const updated = cepRotaParams.map(item => {
      if (cleanCep(item.cep) === target) {
        return {
          ...item,
          descricaorota: editingCepRota.trim(),
          cidade: editingCepCidade.trim() || item.cidade,
          destino: targetInfo?.destino || item.destino,
          regiao: targetInfo?.regiao || item.regiao
        }
      }
      return item
    })
    saveCepRotaParams(updated)
    setEditingCepKey(null)
    setEditingCepRota('')
    setEditingCepCidade('')
  }

  const handleAutoPopulateCepsFromBase = () => {
    const rows = (fullPlanningData && fullPlanningData.length > 0) ? fullPlanningData : (items && items.length > 0 ? items : initialPlanningSummary)
    const existingCeps = new Set(cepRotaParams.map(p => cleanCep(p.cep)))
    const newlyDiscovered = new Map<string, string>()

    for (const row of rows) {
      const rota = String(row.descricaorota || (row as any).DESCRICAOROTA || '').trim()
      if (rota && !isGenericRoute(rota)) {
        const c = cleanCep(row.cep_entrega || (row as any).CEP_ENTREGA)
        if (c && c.length === 8 && !existingCeps.has(c) && !newlyDiscovered.has(c)) {
          newlyDiscovered.set(c, rota)
        }
      }
    }

    if (newlyDiscovered.size === 0) {
      alert('Todos os CEPs com rotas oficiais não-genéricas da base atual já constam cadastrados no De-Para!')
      return
    }

    const newItems: CepRotaParamItem[] = []
    for (const [cep, descricaorota] of newlyDiscovered.entries()) {
      newItems.push({ cep, descricaorota })
    }

    const updated = [...newItems, ...cepRotaParams]
    saveCepRotaParams(updated)
    alert(`Sucesso! ${newItems.length} novos CEPs com rotas oficiais foram extraídos da base e adicionados ao De-Para!`)
  }

  const filteredCepParams = useMemo(() => {
    const term = searchCepParam.trim().toUpperCase()
    if (!term) return cepRotaParams
    return cepRotaParams.filter(p => {
      const c = cleanCep(p.cep)
      const r = (p.descricaorota || '').toUpperCase()
      const info = findRotaInfo(r)
      const d = (info?.destino || '').toUpperCase()
      const reg = (info?.regiao || '').toUpperCase()
      const cid = (p.cidade || '').toUpperCase()
      return c.includes(term) || r.includes(term) || d.includes(term) || reg.includes(term) || cid.includes(term)
    })
  }, [cepRotaParams, searchCepParam, findRotaInfo])

  const paginatedCepParams = useMemo(() => {
    const from = (cepPage - 1) * cepPageSize
    return filteredCepParams.slice(from, from + cepPageSize)
  }, [filteredCepParams, cepPage, cepPageSize])

  const totalCepPages = Math.ceil(filteredCepParams.length / cepPageSize) || 1

  // --------------------------------------------------------------------------
  // ESTADOS DA ABA CONTROLE & ACOMPANHAMENTO (TABELA BASE DO BANCO DE DADOS)
  // --------------------------------------------------------------------------
  const [items, setItems] = useState<PcpItem[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(false)
  const [page, setPage] = useState<number>(1)
  const [pageSize, setPageSize] = useState<number>(50)
  const [totalCount, setTotalCount] = useState<number>(0)

  // Filtros
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [selectedStatusOperacao, setSelectedStatusOperacao] = useState<string>('TODOS')
  const [selectedFilEntrega, setSelectedFilEntrega] = useState<string>('TODOS')

  // Upload e Sincronização
  const [isUploading, setIsUploading] = useState<boolean>(false)
  const [uploadProgress, setUploadProgress] = useState<string>('')
  const [uploadFeedback, setUploadFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  // Fallback Local Storage
  const getLocalData = (): PcpItem[] => {
    try {
      const local = localStorage.getItem('magalog_pcp_js_martins_data')
      if (local) {
        const parsed = JSON.parse(local)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
    } catch (e) {
      console.warn('Erro ao ler dados locais de PCP:', e)
    }
    return (initialSampleRows as any[]) || []
  }

  // Base completa de registros para o Planejamento (inicializa com dados estáveis)
  const [fullPlanningData, setFullPlanningData] = useState<PcpItem[]>(() => {
    return (initialPlanningSummary as any[]) || []
  })
  const [isLoadingPlanning, setIsLoadingPlanning] = useState<boolean>(true)
  const [isInitialPlanningLoaded, setIsInitialPlanningLoaded] = useState<boolean>(false)

  // Referência da versão de sincronização atualmente carregada em tela
  const lastLoadedSyncVersionRef = useRef<string | null>(null)
  const isFetchingPlanningRef = useRef<boolean>(false)

  // Carregar todos os dados completos para o planejamento (com cache inteligente e atualização em segundo plano)
  const loadPlanningData = useCallback(async (forceRefresh: boolean = false) => {
    if (isFetchingPlanningRef.current) return
    isFetchingPlanningRef.current = true
    setIsLoadingPlanning(true)
    try {
      // 1. Se não for forceRefresh, recupera dados do cache local IndexedDB imediatamente
      if (!forceRefresh) {
        const cached = await getPcpPlanningCache().catch(() => null)
        if (cached && cached.data && cached.data.length > 0) {
          setFullPlanningData(cached.data)
          if (cached.syncVersion) {
            setLastSyncDateStr(cached.syncVersion)
            lastLoadedSyncVersionRef.current = cached.syncVersion
          }
        }
      }

      // 2. Obter versão remota atual no Supabase (para validar se o cache local é válido)
      const syncStatus = await getOracleSyncStatus().catch(() => null)
      const remoteVersion = syncStatus?.updated_at || undefined
      if (remoteVersion) {
        setLastSyncDateStr(remoteVersion)
      }

      const dbRows = await getAllPcpSummaryItems(forceRefresh, undefined, remoteVersion)

      if (dbRows && dbRows.length > 0) {
        setFullPlanningData(dbRows)
        setIsInitialPlanningLoaded(true)
        if (remoteVersion) {
          lastLoadedSyncVersionRef.current = remoteVersion
        }
      }
    } catch (e) {
      console.warn('Erro ao carregar dados consolidados do planejamento:', e)
    } finally {
      setIsLoadingPlanning(false)
      setIsInitialPlanningLoaded(true)
      isFetchingPlanningRef.current = false
    }
  }, [])

  useEffect(() => {
    let isMounted = true
    // 1. Tenta recuperar do IndexedDB imediatamente (em ~10ms)
    getPcpPlanningCache().then(cached => {
      if (isMounted && cached && cached.data && cached.data.length > 0) {
        setFullPlanningData(cached.data)
        if (cached.syncVersion) {
          setLastSyncDateStr(cached.syncVersion)
          lastLoadedSyncVersionRef.current = cached.syncVersion
        }
      }
    }).catch(() => {})

    // 2. Dispara checagem e sincronização híbrida na nuvem
    loadPlanningData(false)

    return () => { isMounted = false }
  }, [loadPlanningData])

  // --------------------------------------------------------------------------
  // ESTADOS E CONTROLE DA SINCRONIZAÇÃO DIRETA COM ORACLE MLPDW
  // --------------------------------------------------------------------------
  const [isSyncModalOpen, setIsSyncModalOpen] = useState<boolean>(false)
  const [isSyncingOracle, setIsSyncingOracle] = useState<boolean>(false)
  const [syncStatus, setSyncStatus] = useState<OracleSyncStatus>({ status: 'idle' })

  // Timestamp oficial da última sincronização central da Carteira (Supabase / Nuvem)
  const [lastSyncDateStr, setLastSyncDateStr] = useState<string>('2026-11-20T12:22:19')
  const [realtimeToast, setRealtimeToast] = useState<string | null>(null)
  const isSyncingOracleRef = useRef<boolean>(false)
  isSyncingOracleRef.current = isSyncingOracle

  const refreshLastSyncTimestamp = useCallback(async () => {
    try {
      const status = await getOracleSyncStatus()
      if (status && status.updated_at) {
        setLastSyncDateStr(status.updated_at)

        // Se detectar que houve uma nova sincronização CONCLUÍDA com sucesso na nuvem diferente da versão carregada na tela,
        // atualiza os dados automaticamente para todos os usuários sem precisar de F5!
        if (status.status === 'success') {
          if (!lastLoadedSyncVersionRef.current) {
            lastLoadedSyncVersionRef.current = status.updated_at
          } else if (status.updated_at !== lastLoadedSyncVersionRef.current && !isSyncingOracleRef.current) {
            console.log('⚡ Detectada nova sincronização na nuvem por outro usuário/servidor. Atualizando tela automaticamente...', status.updated_at)
            lastLoadedSyncVersionRef.current = status.updated_at
            setRealtimeToast('A Carteira foi atualizada por outro usuário! Painel sincronizado.')
            await loadPlanningData(true)
            setTimeout(() => setRealtimeToast(null), 4000)
          }
        }
      }
    } catch { }
  }, [loadPlanningData])

  useEffect(() => {
    refreshLastSyncTimestamp()
    // Polling a cada 8 segundos para contingência rápida em redes corporativas com proxy
    const interval = window.setInterval(refreshLastSyncTimestamp, 8000)
    return () => window.clearInterval(interval)
  }, [refreshLastSyncTimestamp])

  // Ouvinte em tempo real via Supabase Realtime (WebSocket):
  // Quando qualquer usuário ou o servidor corporativo finalizar a sincronização (status === 'success'),
  // TODOS os navegadores abertos no Magalog recebem o evento e atualizam automaticamente na hora!
  useEffect(() => {
    const channel = supabase
      .channel('pcp_sync_realtime_broadcast')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'performance_metrics',
          filter: 'cell_key=eq.pcp_sync_command'
        },
        async (payload: any) => {
          try {
            const rawVal = payload.new?.value
            if (rawVal) {
              const parsed = typeof rawVal === 'string' ? JSON.parse(rawVal) : rawVal
              // Apenas quando o status for 'success' (sincronização 100% finalizada no banco)
              if (parsed && parsed.status === 'success') {
                const newVersion = parsed.updated_at || payload.new?.updated_at
                if (newVersion && newVersion !== lastLoadedSyncVersionRef.current && !isSyncingOracleRef.current) {
                  console.log('⚡ Evento Realtime recebido: Carteira atualizada com sucesso! Recarregando dados para todos...')
                  lastLoadedSyncVersionRef.current = newVersion
                  setLastSyncDateStr(newVersion)
                  setRealtimeToast('A Carteira foi atualizada por outro usuário! Painel sincronizado.')
                  await loadPlanningData(true)
                  setTimeout(() => setRealtimeToast(null), 4000)
                }
              }
            }
          } catch (e) {
            console.warn('[REALTIME] Erro no processamento do evento:', e)
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [loadPlanningData])

  // Contagem de itens ativos do planejamento visível no menu superior
  const [activePlanningCount, setActivePlanningCount] = useState<number>(0)

  // Função central para redefinir todas as segmentações do planejamento
  const handleClearAllPlanningFilters = useCallback(() => {
    setPlanFilterCanal([])
    setPlanFilterFrequencias([])
    setPlanFilterRegioes([])
    setPlanFilterDestinos([])
    setPlanFilterModalidades([])
    setPlanFilterCodModais([])
    setPlanFilterLinhas([])
    setPlanFilterStatusPedido([])
    setPlanFilterRegionais([])
    setPlanFilterTipoModal([])
    setPlanFilterFllibfat([])
    setPlanFilterStatusOp([])
    setPlanFilterPrazos([])
    setPlanSearchTerm('')
    try {
      localStorage.removeItem('magalog_pcp_plan_canal')
      localStorage.removeItem('magalog_pcp_plan_frequencias')
      localStorage.removeItem('magalog_pcp_plan_regioes')
      localStorage.removeItem('magalog_pcp_plan_destinos')
      localStorage.removeItem('magalog_pcp_plan_modalidades')
      localStorage.removeItem('magalog_pcp_plan_codmodais')
      localStorage.removeItem('magalog_pcp_plan_linhas')
      localStorage.removeItem('magalog_pcp_plan_status_pedido')
      localStorage.removeItem('magalog_pcp_plan_tipo_modal')
      localStorage.removeItem('magalog_pcp_plan_fllibfat')
      localStorage.removeItem('magalog_pcp_plan_status_op')
      localStorage.removeItem('magalog_pcp_plan_prazos')
      localStorage.removeItem('magalog_pcp_plan_search')
    } catch { }
  }, [])

  const handleSyncOracleCarteira = async () => {
    setIsSyncModalOpen(true)
    setIsSyncingOracle(true)
    setSyncStatus({
      status: 'running',
      step: 'starting',
      progress: 10,
      message: '🔌 Conectando ao banco de dados Oracle MLPDW (verificando VPN)...'
    })

    const res = await triggerOracleSync()
    if (!res.success) {
      setIsSyncingOracle(false)
      setSyncStatus({
        status: 'error',
        step: 'failed',
        progress: 0,
        message: res.message || 'Falha ao iniciar sincronização.'
      })
      return
    }

    let ticks = 0
    const pollInterval = window.setInterval(async () => {
      ticks++
      try {
        const current = await getOracleSyncStatus()

        // Se estiver como requested há mais de 8 segundos, orienta o usuário
        if (current.status === 'requested' && ticks >= 5) {
          setSyncStatus({
            ...current,
            message: 'Aguardando o sincronizador no computador. Dê 2 cliques em "iniciar_sincronizador.bat" na pasta do projeto.'
          })
        } else {
          setSyncStatus(current)
        }

        if (current.status === 'success') {
          window.clearInterval(pollInterval)
          setIsSyncingOracle(false)
          await loadPlanningData(true)
          await refreshLastSyncTimestamp()
          // Concluir e fechar automaticamente após a sincronização finalizar com sucesso
          setTimeout(() => {
            setIsSyncModalOpen(false)
          }, 1200)
        } else if (current.status === 'error' || current.status === 'warning') {
          window.clearInterval(pollInterval)
          setIsSyncingOracle(false)
        }
      } catch {
        // Polling contínuo
      }
    }, 1500)
  }

  // Buscar dados com aplicação da coluna auxiliar Modalidade
  const loadData = useCallback(async (p: number = page, search: string = searchTerm) => {
    setIsLoading(true)
    try {
      const res = await getPcpItemsReport({
        page: p,
        pageSize,
        statusOperacao: selectedStatusOperacao,
        filentrega: selectedFilEntrega,
        search
      })

      if (res.count > 0) {
        // Vincula dinamicamente a modalidade, destino e região calculadas
        const enriched = res.data.map(item => {
          const cod = (item.codmodal || '').trim().toUpperCase()
          const modalidadeCalc = modalMap[cod] || item.descricaomodal || '-'
          const isAba = modalidadeCalc.trim().toUpperCase() === 'ABA'

          // Resolve rota oficial pelo CEP caso a rota cadastrada seja genérica (Candeias, 1SX 2SX, etc.) ou modal SEDEX
          const resolvedRota = resolveRouteByCep(item.descricaorota, item.cep_entrega, item.codmodal, item.descricaomodal, item.numpedven)

          let rotaInfo = { destino: '-', regiao: '-' }
          const filEntregaKey = String(item.filentrega || '').trim().toUpperCase()
          const rotaKey = resolvedRota.trim().toUpperCase()

          if (rotaKey === 'LOGPLACE') {
            rotaInfo = { destino: 'LOGPLACE', regiao: 'INTERIOR' }
          } else if (isAba) {
            // Se for ABA (Abastecimento), prioridade máxima para a FILENTREGA da loja/filial (ex: 1349 -> 1349-Limoeiro QUI)
            rotaInfo = findRotaInfo(filEntregaKey) || findRotaInfo(rotaKey) || { destino: '-', regiao: '-' }
          } else {
            // Se for VENDA (PRO, Rodoviário, Courier) ou outros, prioridade máxima para a ROTA cadastrada (ex: 994-EC1 CE LIMOEIRO DO NORTE -> LIMOEIRO DO NORTE)
            rotaInfo = findRotaInfo(rotaKey) || { destino: '-', regiao: '-' }
          }

          const tipoModalCalc = getTipoModal(modalidadeCalc)

          return {
            ...item,
            descricaorota: resolvedRota,
            modalidade_calc: modalidadeCalc,
            tipo_modal_calc: tipoModalCalc,
            destino_calc: rotaInfo.destino !== '-' ? rotaInfo.destino : (resolvedRota || (item.filentrega ? `Filial ${item.filentrega}` : '-')),
            regiao_calc: rotaInfo.regiao !== '-' ? rotaInfo.regiao : 'INTERIOR'
          }
        })
        setItems(enriched)
        setTotalCount(res.count)
      } else {
        // Fallback para cache local / amostra
        const local = getLocalData()
        let filtered = local

        if (selectedStatusOperacao !== 'TODOS') {
          filtered = filtered.filter(item => (item.status_operacao || (item as any).STATUS_OPERACAO) === selectedStatusOperacao)
        }

        if (selectedFilEntrega !== 'TODOS') {
          filtered = filtered.filter(item => String(item.filentrega || (item as any).FILENTREGA) === selectedFilEntrega)
        }

        if (search && search.trim()) {
          const terms = search.split(/[,;\n]+/).map(t => t.trim().toLowerCase()).filter(Boolean)
          filtered = filtered.filter(item => {
            const cod = String(item.item || (item as any).ITEM || '').toLowerCase()
            const desc = String(item.descricao || (item as any).DESCRICAO || '').toLowerCase()
            const ibm = String(item.ibm || (item as any).IBM || '').toLowerCase()
            const ped = String(item.numpedven || (item as any).NUMPEDVEN || '').toLowerCase()
            return terms.some(t => cod.includes(t) || desc.includes(t) || ibm.includes(t) || ped.includes(t))
          })
        }

        setTotalCount(filtered.length)
        const from = (p - 1) * pageSize
        const slice = filtered.slice(from, from + pageSize).map((r: any, idx) => {
          const cod = String(r.codmodal || r.CODMODAL || '').trim().toUpperCase()
          const modalidadeCalc = modalMap[cod] || String(r.descricaomodal || r.DESCRICAOMODAL || '-')
          const isAba = modalidadeCalc.trim().toUpperCase() === 'ABA'

          const rawRota = String(r.descricaorota || r.DESCRICAOROTA || '').trim()
          const rawCep = r.cep_entrega || r.CEP_ENTREGA
          const numPed = String(r.numpedven || r.NUMPEDVEN || '').trim()
          const numPedNorm = numPed.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
          const apiOrderInfo = numPedNorm ? apiCutOrdersMap.get(numPedNorm) : undefined
          const resolvedRota = apiOrderInfo?.isSedex
            ? 'SEDEX'
            : resolveRouteByCep(rawRota, rawCep, r.codmodal || r.CODMODAL, r.descricaomodal || r.DESCRICAOMODAL, numPed)

          let rotaInfo = { destino: '-', regiao: '-' }
          const filEntregaKey = String(r.filentrega || r.FILENTREGA || '').trim().toUpperCase()
          const rotaKey = resolvedRota.trim().toUpperCase()

          if (rotaKey === 'LOGPLACE') {
            rotaInfo = { destino: 'LOGPLACE', regiao: 'INTERIOR' }
          } else if (isAba) {
            rotaInfo = findRotaInfo(filEntregaKey) || findRotaInfo(rotaKey) || { destino: '-', regiao: '-' }
          } else {
            rotaInfo = findRotaInfo(rotaKey) || { destino: '-', regiao: '-' }
          }

          return {
            id: idx + from + 1,
            filorig: Number(r.filorig || r.FILORIG) || 994,
            codfil: Number(r.codfil || r.CODFIL) || 994,
            filentrega: Number(r.filentrega || r.FILENTREGA) || 0,
            descricaorota: resolvedRota,
            destino_calc: rotaInfo.destino !== '-' ? rotaInfo.destino : (resolvedRota || (r.filentrega || r.FILENTREGA ? `Filial ${r.filentrega || r.FILENTREGA}` : '-')),
            regiao_calc: rotaInfo.regiao !== '-' ? rotaInfo.regiao : 'INTERIOR',
            numlote: String(r.numlote || r.NUMLOTE || ''),
            fllibfat: String(r.fllibfat || r.FLLIBFAT || ''),
            tpnota: Number(r.tpnota || r.TPNOTA) || 0,
            numpedven: String(r.numpedven || r.NUMPEDVEN || ''),
            numpedcomp: String(r.numpedcomp || r.NUMPEDCOMP || ''),
            dtpedido: String(r.dtpedido || r.DTPEDIDO || ''),
            dtentrega: String(r.dtentrega || r.DTENTREGA || ''),
            dtlibfat: String(r.dtlibfat || r.DTLIBFAT || ''),
            preventrega: String(r.preventrega || r.PREVENTREGA || r.data_entrega_prevista || r.DATA_ENTREGA_PREVISTA || r.prazo_entrega || r.PRAZO_ENTREGA || ''),
            item: formatItemCode(r.item || r.ITEM || ''),
            ibm: String(r.ibm || r.IBM || ''),
            descricao: String(r.descricao || r.DESCRICAO || ''),
            ref: String(r.ref || r.REF || ''),
            fantasia: String(r.fantasia || r.FANTASIA || ''),
            qtcomp: Number(r.qtcomp || r.QTCOMP) || 0,
            fisico: Number(r.fisico || r.FISICO) || 0,
            resfis: Number(r.resfis || r.RESFIS) || 0,
            logico: Number(r.logico || r.LOGICO) || 0,
            reslog: Number(r.reslog || r.RESLOG) || 0,
            tecnico: Number(r.tecnico || r.TECNICO) || 0,
            futuro: Number(r.futuro || r.FUTURO) || 0,
            transito: Number(r.transito || r.TRANSITO) || 0,
            status: getStatusPedidoDesc(r.status || r.STATUS),
            situacao: String(r.situacao || r.SITUACAO || ''),
            linha: String(r.linha || r.LINHA || ''),
            linha_ajustada: String(r.linha_ajustada || r.LINHA_AJUSTADA || ''),
            nucleo: String(r.nucleo || r.NUCLEO || ''),
            familia: String(r.familia || r.FAMILIA || ''),
            codrota: String(r.codrota || r.CODROTA || ''),
            descricaorota: String(r.descricaorota || r.DESCRICAOROTA || ''),
            codmodal: cod,
            modalidade_calc: modalMap[cod] || String(r.descricaomodal || r.DESCRICAOMODAL || '-'),
            descricaomodal: String(r.descricaomodal || r.DESCRICAOMODAL || ''),
            status_operacao: String(r.status_operacao || r.STATUS_OPERACAO || 'EM PROCESSO'),
            operacao: String(r.operacao || r.OPERACAO || ''),
            dtalter: String(r.dtalter || r.DTALTER || ''),
            cub_tot: Number(r.cub_tot || r.CUB_TOT) || 0,
            pesoliq: Number(r.pesoliq || r.PESOLIQ) || 0,
            precounit: Number(r.precounit || r.PRECOUNIT) || 0,
            vltotal: Number(r.vltotal || r.VLTOTAL) || 0,
            qtped: Number(r.qtped || r.QTPED) || 0,
            flag_estorno_caixa: String(r.flag_estorno_caixa || r.FLAG_ESTORNO_CAIXA || ''),
            n: String(r.n || r.N || ''),
            turnoagendado: String(r.turnoagendado || r.TURNOAGENDADO || ''),
            dtentregaagendada: String(r.dtentregaagendada || r.DTENTREGAAGENDADA || ''),
            cod_vendedor: String(r.cod_vendedor || r.COD_VENDEDOR || ''),
            prazo_entrega: String(r.prazo_entrega || r.PRAZO_ENTREGA || ''),
            data_entrega_prevista: String(r.data_entrega_prevista || r.DATA_ENTREGA_PREVISTA || ''),
            cep_entrega: String(r.cep_entrega || r.CEP_ENTREGA || ''),
            dt_hr_libfat: String(r.dt_hr_libfat || r.DT_HR_LIBFAT || ''),
            faixa_dias_reduzida: String(r.faixa_dias_reduzida || r.FAIXA_DIAS_REDUZIDA || '')
          }
        })
        setItems(slice)
      }
    } catch (err) {
      console.error('Erro ao carregar dados de PCP:', err)
    } finally {
      setIsLoading(false)
    }
  }, [page, pageSize, selectedStatusOperacao, selectedFilEntrega, searchTerm, modalMap, rotaMap, resolveRouteByCep, findRotaInfo])

  useEffect(() => {
    if (activeTab === 'controle') {
      loadData(page, searchTerm)
    }
  }, [loadData, page, activeTab, searchTerm])

  // Métricas rápidas dos dados carregados
  const stats = useMemo(() => {
    const local = getLocalData()
    const totalVolume = local.reduce((acc, r: any) => acc + (Number(r.fisico || r.FISICO) || 0), 0)
    const totalCubagem = local.reduce((acc, r: any) => acc + (Number(r.cub_tot || r.CUB_TOT) || 0), 0)
    const totalValor = local.reduce((acc, r: any) => {
      const qt = Number(r.qtcomp || r.QTCOMP || 0)
      const pr = Number(r.precounit || r.PRECOUNIT || 0)
      const vl = (pr > 0 && qt > 0) ? (pr * qt) : (Number(r.vltotal || r.VLTOTAL) || 0)
      return acc + vl
    }, 0)
    const emProcesso = local.filter((r: any) => (r.status_operacao || r.STATUS_OPERACAO) === 'EM PROCESSO').length
    const emCarteira = local.filter((r: any) => (r.status_operacao || r.STATUS_OPERACAO) === 'EM CARTEIRA').length

    return {
      totalItens: local.length,
      totalVolume,
      totalCubagem,
      totalValor,
      emProcesso,
      emCarteira
    }
  }, [totalCount])

  // Upload manual da planilha
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setIsUploading(true)
    setUploadProgress('Lendo arquivo Excel...')
    setUploadFeedback(null)

    try {
      const buffer = await file.arrayBuffer()
      const wb = XLSX.read(buffer, { type: 'array' })
      const ws = wb.Sheets['Plan1'] || wb.Sheets[wb.SheetNames[0]]
      const rawRows = XLSX.utils.sheet_to_json<any>(ws)

      if (rawRows.length === 0) {
        throw new Error('A planilha selecionada está vazia.')
      }

      setUploadProgress(`Preparando ${rawRows.length.toLocaleString('pt-BR')} registros...`)

      // Tenta salvar no localStorage de forma segura com fallback (evita erro de cota de 5MB do navegador)
      try {
        localStorage.setItem('magalog_pcp_js_martins_data', JSON.stringify(rawRows))
      } catch (storageErr) {
        console.warn('A base completa ultrapassa o limite do localStorage do navegador (5MB). Os dados serão enviados diretamente ao banco de dados Supabase.', storageErr)
        // Salva apenas uma amostra segura no localStorage caso o navegador tenha cota estrita
        try {
          localStorage.setItem('magalog_pcp_js_martins_data', JSON.stringify(rawRows.slice(0, 500)))
        } catch { }
      }

      // Envio em lotes para o Supabase (se a tabela existir)
      const mappedRows = rawRows.map(r => ({
        filorig: Number(r.FILORIG) || 994,
        codfil: Number(r.CODFIL) || 994,
        filentrega: Number(r.FILENTREGA) || null,
        numlote: r.NUMLOTE !== undefined ? String(r.NUMLOTE) : null,
        fllibfat: r.FLLIBFAT !== undefined ? String(r.FLLIBFAT) : null,
        tpnota: Number(r.TPNOTA) || null,
        numpedven: r.NUMPEDVEN !== undefined ? String(r.NUMPEDVEN) : null,
        numpedcomp: r.NUMPEDCOMP !== undefined ? String(r.NUMPEDCOMP) : null,
        dtpedido: r.DTPEDIDO !== undefined ? String(r.DTPEDIDO) : null,
        dtentrega: r.DTENTREGA !== undefined ? String(r.DTENTREGA) : null,
        dtlibfat: r.DTLIBFAT !== undefined ? String(r.DTLIBFAT) : null,
        preventrega: r.PREVENTREGA !== undefined ? String(r.PREVENTREGA) : null,
        item: String(r.ITEM || ''),
        ibm: r.IBM !== undefined ? String(r.IBM) : null,
        descricao: String(r.DESCRICAO || ''),
        ref: r.REF !== undefined ? String(r.REF) : null,
        fantasia: r.FANTASIA !== undefined ? String(r.FANTASIA) : null,
        qtcomp: Number(r.QTCOMP) || 0,
        fisico: Number(r.FISICO) || 0,
        resfis: Number(r.RESFIS) || 0,
        logico: Number(r.LOGICO) || 0,
        reslog: Number(r.RESLOG) || 0,
        tecnico: Number(r.TECNICO) || 0,
        futuro: Number(r.FUTURO) || 0,
        transito: Number(r.TRANSITO) || 0,
        status: r.STATUS !== undefined ? getStatusPedidoDesc(r.STATUS) : (r.status !== undefined ? getStatusPedidoDesc(r.status) : null),
        situacao: r.SITUACAO !== undefined ? String(r.SITUACAO) : null,
        linha: r.LINHA !== undefined ? String(r.LINHA) : null,
        linha_ajustada: r.LINHA_AJUSTADA !== undefined ? String(r.LINHA_AJUSTADA) : null,
        nucleo: r.NUCLEO !== undefined ? String(r.NUCLEO) : null,
        familia: r.FAMILIA !== undefined ? String(r.FAMILIA) : null,
        codrota: r.CODROTA !== undefined ? String(r.CODROTA) : null,
        descricaorota: r.DESCRICAOROTA !== undefined ? String(r.DESCRICAOROTA) : null,
        codmodal: r.CODMODAL !== undefined ? String(r.CODMODAL) : null,
        descricaomodal: r.DESCRICAOMODAL !== undefined ? String(r.DESCRICAOMODAL) : null,
        status_operacao: r.STATUS_OPERACAO ? String(r.STATUS_OPERACAO) : 'EM PROCESSO',
        operacao: r.OPERACAO !== undefined ? String(r.OPERACAO) : null,
        dtalter: r.DTALTER !== undefined ? String(r.DTALTER) : null,
        cub_tot: Number(r.CUB_TOT) || 0,
        pesoliq: Number(r.PESOLIQ) || 0,
        precounit: Number(r.PRECOUNIT) || 0,
        vltotal: Number(r.VLTOTAL) || 0,
        qtped: Number(r.QTPED) || 0,
        flag_estorno_caixa: r.FLAG_ESTORNO_CAIXA !== undefined ? String(r.FLAG_ESTORNO_CAIXA) : null,
        n: r.N !== undefined ? String(r.N) : null,
        turnoagendado: r.TURNOAGENDADO !== undefined ? String(r.TURNOAGENDADO) : null,
        dtentregaagendada: r.DTENTREGAAGENDADA !== undefined ? String(r.DTENTREGAAGENDADA) : null,
        cod_vendedor: r.COD_VENDEDOR !== undefined ? String(r.COD_VENDEDOR) : null,
        prazo_entrega: r.PRAZO_ENTREGA !== undefined ? String(r.PRAZO_ENTREGA) : null,
        data_entrega_prevista: r.DATA_ENTREGA_PREVISTA !== undefined ? String(r.DATA_ENTREGA_PREVISTA) : null,
        cep_entrega: r.CEP_ENTREGA !== undefined ? String(r.CEP_ENTREGA) : null,
        dt_hr_libfat: r.DT_HR_LIBFAT !== undefined ? String(r.DT_HR_LIBFAT) : null,
        faixa_dias_reduzida: r.FAIXA_DIAS_REDUZIDA !== undefined ? String(r.FAIXA_DIAS_REDUZIDA) : null
      }))

      try {
        setUploadProgress('Sincronizando com o banco de dados Supabase...')
        await supabase.from('pcp_js_martins').delete().neq('id', 0)

        const batchSize = 1000
        for (let i = 0; i < mappedRows.length; i += batchSize) {
          const batch = mappedRows.slice(i, i + batchSize)
          const { error: insErr } = await supabase.from('pcp_js_martins').insert(batch)
          if (insErr) {
            console.warn('Erro ao inserir lote no Supabase:', insErr.message)
            break
          }
          setUploadProgress(`Enviado ${Math.min(i + batchSize, mappedRows.length)} de ${mappedRows.length}...`)
        }
      } catch (errDb) {
        console.warn('Banco Supabase em fallback local:', errDb)
      }

      // Atualiza instantaneamente a visualização e o cache persistente (IndexedDB)
      const summaryForPlanning: PcpItem[] = mappedRows.map(r => ({
        filentrega: r.filentrega,
        fllibfat: r.fllibfat || 'S',
        codmodal: r.codmodal || '',
        descricaomodal: r.descricaomodal || '',
        descricaorota: r.descricaorota || '',
        status_operacao: r.status_operacao || 'EM PROCESSO',
        status: r.status || '',
        linha: r.linha || '',
        numpedven: r.numpedven || '',
        numlote: r.numlote,
        item: r.item,
        descricao: r.descricao,
        qtcomp: r.qtcomp,
        fisico: r.fisico,
        qtped: r.qtped,
        cub_tot: r.cub_tot,
        precounit: r.precounit,
        vltotal: r.vltotal,
        pesoliq: r.pesoliq
      }))
      await setPcpPlanningCache(summaryForPlanning)
      setFullPlanningData(summaryForPlanning)

      setUploadFeedback({
        type: 'success',
        message: `${rawRows.length.toLocaleString('pt-BR')} registros importados com sucesso para o banco de dados!`
      })
      loadData(1, searchTerm)
      loadPlanningData(true)
    } catch (err: any) {
      setUploadFeedback({
        type: 'error',
        message: `Falha na importação: ${err.message || 'Erro desconhecido'}`
      })
    } finally {
      setIsUploading(false)
      setUploadProgress('')
      if (e.target) e.target.value = ''
    }
  }

  // ABAS DA PÁGINA PCP MASTER
  const tabs = [
    {
      id: 'planejamento',
      label: 'Planejamento',
      shortLabel: 'Planejamento',
      isApi: false,
      subtitle: 'Previsão de Demanda, Capacidade e S&OP (Consumo da Base)',
      icon: <Layers size={14} />
    },
    {
      id: 'checkin_expedicao',
      label: 'Check in Expedição',
      shortLabel: 'Check in Expedição',
      isApi: false,
      subtitle: 'Check in Expedição — Subpáginas 1 a 4',
      icon: <ClipboardCheck size={14} />
    },
    {
      id: 'programacao',
      label: 'Programação',
      shortLabel: 'Programação',
      isApi: false,
      subtitle: 'Agendamentos Diários, Linhas e Sequenciamento',
      icon: <CalendarDays size={14} />
    },
    {
      id: 'controle',
      label: 'Controle & Acompanhamento',
      shortLabel: 'Controle',
      isApi: false,
      subtitle: 'Banco de Dados Operacional (53 Colunas + Coluna Auxiliar)',
      icon: <Database size={14} />
    },
    {
      id: 'cadastros',
      label: 'Cadastros Auxiliares',
      shortLabel: 'Cadastros',
      isApi: false,
      subtitle: 'Parâmetros de De-Para (Modalidade, Linhas e Regras de Negócio)',
      icon: <Settings2 size={14} />
    },
    {
      id: 'api_pcp',
      label: 'API PCP',
      shortLabel: 'API PCP',
      isApi: true,
      subtitle: 'Revisão de Pedidos (18 Colunas · Últimos 90 dias + Consulta ao Vivo)',
      icon: <Zap size={14} />
    },
    {
      id: 'controle_carga',
      label: 'Controle de Carga',
      shortLabel: 'Cargas',
      isApi: true,
      subtitle: 'Planos de Cargas e Lotes (15 Colunas · Últimos 90 dias + Consulta ao Vivo)',
      icon: <Truck size={14} />
    },
    {
      id: 'mobile_entregas',
      label: 'Mobile Entregas',
      shortLabel: 'Entregas',
      isApi: true,
      subtitle: 'Lista de Pedidos & Rastreamento (10 Colunas + Consulta ao Vivo + Detalhes)',
      icon: <MapPin size={14} />
    },
    {
      id: 'rpp',
      label: 'R.P.P',
      shortLabel: 'R.P.P',
      isApi: true,
      subtitle: 'Picking Preventivo, Picking Reverso e Estoque',
      icon: <Boxes size={14} />
    },
    {
      id: 'san',
      label: 'SAN',
      shortLabel: 'SAN',
      isApi: true,
      subtitle: 'Consulta de Pedidos San Diego (Linha do Tempo, Transportadora, Prazo e CDs)',
      icon: <Search size={14} />
    }
  ] as const

  const visibleTabs = tabs.filter(t => {
    if (t.id === 'planejamento') return hasPermission('pcp-js-martins', 'sub-pcp-planejamento')
    if (t.id === 'checkin_expedicao') return hasPermission('pcp-js-martins', 'sub-pcp-checkin-expedicao')
    if (t.id === 'programacao') return hasPermission('pcp-js-martins', 'sub-pcp-programacao')
    if (t.id === 'controle') return hasPermission('pcp-js-martins', 'sub-pcp-controle')
    if (t.id === 'cadastros') return hasPermission('pcp-js-martins', 'sub-pcp-cadastros')
    if (t.id === 'api_pcp') return hasPermission('pcp-js-martins', 'sub-pcp-api-pcp')
    if (t.id === 'controle_carga') return hasPermission('pcp-js-martins', 'sub-pcp-controle-carga')
    if (t.id === 'mobile_entregas') return hasPermission('pcp-js-martins', 'sub-pcp-entregas-tracking')
    if (t.id === 'rpp') return hasPermission('pcp-js-martins', 'sub-pcp-rpp')
    if (t.id === 'san') return hasPermission('pcp-js-martins', 'sub-pcp-san')
    return false
  })

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id)
    }
  }, [visibleTabs, activeTab])

  const currentTabInfo = visibleTabs.find(t => t.id === activeTab) || visibleTabs[0] || tabs[0]
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))

  // Renderizador formatado de célula
  const renderCell = (row: PcpItem, col: typeof PCP_COLUMNS[number]) => {
    const val = (row as any)[col.key]
    if (val === null || val === undefined || val === '') return '-'

    if (col.key === 'item' || col.key === 'ibm' || col.key === 'codrota') {
      return formatItemCode(val)
    }

    if (col.key === 'preventrega' || col.key === 'dtpedido' || col.key === 'dtentrega' || col.key === 'dtlibfat' || col.key === 'dtalter') {
      return formatDateBR(val)
    }

    if (col.type === 'num') {
      const num = Number(val)
      return isNaN(num) ? String(val) : num.toLocaleString('pt-BR')
    }

    if (col.type === 'cur') {
      const num = Number(val)
      return isNaN(num) ? String(val) : `R$ ${num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    }

    if (col.key === 'modalidade_calc') {
      const mod = String(val).toUpperCase()
      let color = 'bg-slate-100 text-slate-700 border-slate-200'
      if (mod === 'RODOVIARIO') color = 'bg-blue-100 text-blue-800 border-blue-200'
      if (mod === 'ABA') color = 'bg-emerald-100 text-emerald-800 border-emerald-200'
      if (mod === 'COURRIER') color = 'bg-amber-100 text-amber-800 border-amber-200'
      if (mod === 'TRANSFERENCIA') color = 'bg-purple-100 text-purple-800 border-purple-200'

      return (
        <span className={`px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase whitespace-nowrap border ${color}`}>
          {mod}
        </span>
      )
    }

    if (col.key === 'tipo_modal_calc') {
      const tipo = String(val)
      let color = 'bg-slate-100 text-slate-700 border-slate-200'
      if (tipo === 'Venda') color = 'bg-blue-100 text-blue-800 border-blue-200'
      if (tipo === 'Abastecimento') color = 'bg-emerald-100 text-emerald-800 border-emerald-200'
      if (tipo === 'Tranfs') color = 'bg-purple-100 text-purple-800 border-purple-200'

      return (
        <span className={`px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase whitespace-nowrap border ${color}`}>
          {tipo}
        </span>
      )
    }

    if (col.key === 'regiao_calc') {
      const reg = String(val).toUpperCase()
      let color = 'bg-slate-100 text-slate-700 border-slate-200'
      if (reg === 'CAPITAL') color = 'bg-cyan-100 text-cyan-800 border-cyan-200'
      if (reg === 'METROPOLITANA') color = 'bg-indigo-100 text-indigo-800 border-indigo-200'
      if (reg === 'INTERIOR') color = 'bg-emerald-100 text-emerald-800 border-emerald-200'
      if (reg.includes('ABASTECIMENTO')) color = 'bg-amber-100 text-amber-800 border-amber-200'

      return (
        <span className={`px-2 py-0.5 rounded-md text-[9.5px] font-black uppercase whitespace-nowrap border ${color}`}>
          {reg}
        </span>
      )
    }

    if (col.key === 'destino_calc') {
      return (
        <span className="font-semibold text-slate-800">
          {String(val)}
        </span>
      )
    }

    if (col.key === 'status_operacao') {
      return (
        <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase whitespace-nowrap ${val === 'EM PROCESSO'
          ? 'bg-amber-100 text-amber-800 border border-amber-200'
          : 'bg-indigo-100 text-indigo-800 border border-indigo-200'
          }`}>
          {val}
        </span>
      )
    }

    if (col.key === 'status') {
      const desc = getStatusPedidoDesc(val)
      return (
        <span className="font-semibold text-slate-800" title={val ? `Código / Valor: ${val}` : undefined}>
          {desc}
        </span>
      )
    }

    return String(val)
  }

  // Filtragem dos parâmetros da tabela de De-Para (Modal)
  const filteredParams = useMemo(() => {
    if (!searchParam.trim()) return modalParams
    const q = searchParam.trim().toLowerCase()
    return modalParams.filter(p =>
      p.codmodal.toLowerCase().includes(q) ||
      p.modalidade.toLowerCase().includes(q)
    )
  }, [modalParams, searchParam])

  // Filtragem dos parâmetros da tabela de De-Para (Filiais/Rotas)
  const filteredRotaParams = useMemo(() => {
    if (!searchRotaParam.trim()) return filialRotaParams
    const q = searchRotaParam.trim().toLowerCase()
    return filialRotaParams.filter(p =>
      p.filialRota.toLowerCase().includes(q) ||
      p.destino.toLowerCase().includes(q) ||
      p.regiao.toLowerCase().includes(q) ||
      (p.regional || '').toLowerCase().includes(q)
    )
  }, [filialRotaParams, searchRotaParam])

  return (
    <div className="w-full space-y-4 animate-in fade-in duration-300">
      {/* ------------------------------------------------------------------ */}
      {/* BARRA SUPERIOR DE NAVEGAÇÃO FUTURISTA - MAGALOG (COM ABAS & IA)    */}
      {/* ------------------------------------------------------------------ */}
      {!isMenuAutoHide ? (
        <div className="bg-gradient-to-r from-[#061226] via-[#0a1c3a] to-[#07142b] border border-sky-400/20 rounded-2xl px-3.5 py-2 shadow-[0_8px_28px_-8px_rgba(2,10,28,0.65)] flex items-center justify-between gap-2.5 text-white backdrop-blur-md">
          {/* Logo e Marca Magalog */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-full bg-sky-500/15 border border-sky-400/45 shadow-[0_0_12px_rgba(56,189,248,0.35)] flex items-center justify-center">
              <svg viewBox="0 0 24 24" fill="none" className="w-4 h-4 text-sky-300 drop-shadow-[0_0_6px_rgba(56,189,248,0.8)]" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 19V5l9 8 9-8v14" />
              </svg>
            </div>
            <div className="hidden xl:flex flex-col leading-none">
              <span className="text-sm font-black tracking-tight text-white">Magalog</span>
              <span className="text-[9px] font-bold text-sky-300/80 tracking-widest uppercase mt-0.5">PCP Master</span>
            </div>
          </div>

          {/* Menus / Abas Principais — Barra Única Compacta (Glass Pills sem quebra de linha) */}
          <div className="flex items-center gap-1 p-1 bg-white/5 rounded-xl border border-white/10 overflow-x-auto min-w-0">
            {visibleTabs.map(tab => {
              const isActive = activeTab === tab.id
              return (
                <React.Fragment key={tab.id}>
                  {tab.id === 'api_pcp' && (
                    <div className="h-4 w-px bg-white/15 mx-0.5 shrink-0" />
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    title={`${tab.label} — ${tab.subtitle}`}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                      isActive
                        ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white font-bold shadow-[0_4px_14px_rgba(14,165,233,0.45)] border border-sky-300/35'
                        : tab.isApi
                        ? 'text-sky-200/90 hover:text-white hover:bg-white/10 font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-white/10 font-semibold'
                    }`}
                  >
                    {tab.id === 'planejamento' ? (
                      <BarChart3 size={14} className={isActive ? 'text-white' : 'text-slate-400'} />
                    ) : tab.id === 'controle' ? (
                      <CheckCircle2 size={14} className={isActive ? 'text-white' : 'text-slate-400'} />
                    ) : tab.id === 'cadastros' ? (
                      <Sliders size={14} className={isActive ? 'text-white' : 'text-slate-400'} />
                    ) : (
                      <span className={isActive ? 'text-white' : tab.isApi ? 'text-sky-300' : 'text-slate-400'}>
                        {tab.icon}
                      </span>
                    )}
                    <span>{tab.shortLabel}</span>
                  </button>
                </React.Fragment>
              )
            })}
          </div>

          {/* Ações Rápidas Compactas à Direita (sempre em 1 única linha) */}
          <div className="flex items-center gap-1.5 shrink-0">
            {activeTab === 'planejamento' && (
              <>
                {/* Pílula unificada: Hora da atualização + Itens ativos + Recarregar */}
                <div
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border whitespace-nowrap transition-all ${
                    isSyncingOracle
                      ? 'bg-blue-900/60 text-sky-200 border-sky-400/50 animate-pulse'
                      : 'bg-white/5 text-slate-300 border-white/10'
                  }`}
                  title={lastSyncDateStr ? `Sincronizado no Supabase: ${lastSyncDateStr}` : 'Sincronização da Carteira'}
                >
                  <Clock size={12} className={isSyncingOracle ? 'animate-spin text-sky-400' : 'text-sky-400'} />
                  <strong className="font-mono font-bold text-slate-100">
                    {isSyncingOracle
                      ? 'Sync...'
                      : (lastSyncDateStr ? formatDateTimeBR(lastSyncDateStr).replace(/^\d{2}\/\d{2}\/\d{4}\s+às\s+/i, '') : '08:02')}
                  </strong>
                  {activePlanningCount > 0 && (
                    <>
                      <span className="text-white/25">•</span>
                      <span className="font-bold text-sky-300" title={`${activePlanningCount.toLocaleString('pt-BR')} itens ativos`}>
                        {activePlanningCount.toLocaleString('pt-BR')}
                      </span>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await forceClearAllPcpCaches()
                      await loadPlanningData(true)
                      await refreshLastSyncTimestamp()
                    }}
                    disabled={isLoadingPlanning}
                    title="Limpar cache local e recarregar da nuvem"
                    className="ml-0.5 p-0.5 rounded text-slate-400 hover:text-sky-300 hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <RefreshCw size={11} className={isLoadingPlanning ? 'animate-spin text-sky-400' : ''} />
                  </button>
                </div>

                {/* Botão Limpar Segmentações */}
                <button
                  type="button"
                  onClick={handleClearAllPlanningFilters}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:text-white bg-white/8 hover:bg-white/15 border border-white/12 rounded-lg transition-all cursor-pointer whitespace-nowrap"
                  title="Redefinir todas as segmentações"
                >
                  <RefreshCw size={11} className="text-slate-300" />
                  <span className="hidden lg:inline">Limpar</span>
                </button>

                {/* Botão Atualizar Carteira */}
                <button
                  type="button"
                  onClick={handleSyncOracleCarteira}
                  disabled={isSyncingOracle}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 rounded-lg shadow-[0_4px_14px_rgba(14,165,233,0.4)] border border-sky-300/35 transition-all cursor-pointer disabled:opacity-60 active:scale-95 whitespace-nowrap"
                  title="Consultar Carteira diretamente do Oracle MLPDW e sincronizar com Supabase"
                >
                  <Database size={12} className={isSyncingOracle ? 'animate-spin' : ''} />
                  <span>{isSyncingOracle ? 'Atualizando...' : 'Atualizar'}</span>
                </button>
              </>
            )}

            {/* Botão Auto-ocultar menus */}
            <button
              type="button"
              onClick={toggleMenuAutoHide}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white bg-white/5 hover:bg-white/12 border border-white/10 transition-all cursor-pointer shrink-0 whitespace-nowrap"
              title="Auto-ocultar menus para ganhar espaço de tela"
            >
              <Settings2 size={13} className="text-sky-400" />
              <span className="hidden 2xl:inline">Auto-ocultar</span>
              <ChevronDown size={12} className="text-slate-400" />
            </button>
          </div>
        </div>
      ) : (
        <div
          onMouseEnter={() => setIsMenuHovered(true)}
          onMouseLeave={() => setIsMenuHovered(false)}
          className="relative z-40 -mb-2"
        >
          {/* Faixa / Gatilho fino de ativação no canto esquerdo */}
          <div className="flex items-center justify-between py-0.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-[#07173b]/90 hover:bg-[#0c2356] border border-blue-500/30 text-[11px] font-bold text-slate-200 hover:text-white cursor-pointer shadow-2xs transition-all">
              <Menu size={12} className="text-cyan-400" />
              <span>Menu: <strong className="text-cyan-300 capitalize">{currentTabInfo.label}</strong></span>
              <span className="text-[9.5px] text-slate-400 font-normal ml-1">(passe o mouse aqui para navegar)</span>
            </div>

            <button
              type="button"
              onClick={toggleMenuAutoHide}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium text-slate-400 hover:text-slate-200 hover:bg-white/10 border border-transparent hover:border-slate-700 transition-all cursor-pointer"
              title="Fixar menus permanentemente visíveis na tela"
            >
              <PinOff size={11} className="text-amber-400" />
              <span className="hidden sm:inline">Fixar menu</span>
            </button>
          </div>

          {/* Menu Flutuante que surge sobreposto ao passar o mouse */}
          {isMenuHovered && (
            <div className="absolute top-0 left-0 z-50 bg-[#07173b]/95 backdrop-blur-md rounded-2xl border border-blue-500/40 shadow-2xl p-2 flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-1 duration-150 min-w-[520px] text-white">
              <div className="flex items-center p-0.5 bg-[#020716]/60 rounded-xl border border-blue-500/20 shadow-inner gap-0.5 flex-wrap sm:flex-nowrap">
                {visibleTabs.map(tab => {
                  const isActive = activeTab === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(tab.id)
                        setIsMenuHovered(false)
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${isActive
                        ? 'bg-gradient-to-r from-blue-600 to-sky-500 text-white shadow-2xs'
                        : 'text-slate-300 hover:text-white hover:bg-white/10'
                        }`}
                    >
                      {tab.id === 'planejamento' ? (
                        <BarChart3 size={14} className={isActive ? 'text-cyan-200' : 'text-slate-400'} />
                      ) : (
                        tab.icon
                      )}
                      <span>{tab.label}</span>
                    </button>
                  )
                })}
              </div>

              <button
                type="button"
                onClick={toggleMenuAutoHide}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 transition-all cursor-pointer"
                title="Fixar menus permanentemente visíveis na tela"
              >
                <Pin size={12} className="text-blue-600" />
                <span className="hidden sm:inline">Fixar menu</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* FEEDBACK DE UPLOAD */}
      {uploadFeedback && (
        <div className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 animate-in fade-in ${uploadFeedback.type === 'success'
          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
          : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}>
          <div className="flex items-center gap-2">
            {uploadFeedback.type === 'success' ? <CheckCircle2 size={16} className="text-emerald-600 shrink-0" /> : <AlertCircle size={16} className="text-rose-600 shrink-0" />}
            <span>{uploadFeedback.message}</span>
          </div>
          <button type="button" onClick={() => setUploadFeedback(null)} className="text-slate-400 hover:text-slate-700 font-bold px-1.5">✕</button>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* ABA 4: CADASTROS AUXILIARES (DE-PARA DE PARÂMETROS E REGRAS)       */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === 'cadastros' && hasPermission('pcp-js-martins', 'sub-pcp-cadastros') && (
        <div className="space-y-5 animate-in fade-in duration-300">
          <div className="bg-linear-to-r from-blue-50 to-indigo-50/50 p-4 rounded-2xl border border-blue-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Settings2 size={18} className="text-blue-600" /> Parâmetros de Colunas Auxiliares
              </h2>
              <p className="text-xs text-slate-500">
                Cadastre e edite as regras de De-Para. Os parâmetros alimentam automaticamente as colunas auxiliares calculadas (<strong>MODALIDADE</strong>, <strong>DESTINO</strong> e <strong>REGIÃO</strong>) em todo o sistema.
              </p>
            </div>
            {/* SUB-ABAS DE CADASTRO */}
            <div className="flex items-center p-1 bg-white rounded-xl border border-blue-200 shadow-2xs gap-1">
              <button
                type="button"
                onClick={() => setActiveSubParam('rotas')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeSubParam === 'rotas'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
              >
                <Truck size={13} />
                <span>Filiais / Rotas & Regiões ({filialRotaParams.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubParam('modal')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeSubParam === 'modal'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
              >
                <Layers size={13} />
                <span>Modalidade ({modalParams.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubParam('ceps')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeSubParam === 'ceps'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
              >
                <MapPin size={13} />
                <span>De-Para CEPs & Rotas ({cepRotaParams.length})</span>
              </button>
            </div>
          </div>

          {/* SUBPÁGINA 1: FILIAIS / ROTAS & REGIÕES */}
          {activeSubParam === 'rotas' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* FORMULÁRIO DE CADASTRO RÁPIDO ROTAS */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-4 h-fit">
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2 pb-2 border-b border-slate-100">
                  <Plus size={16} className="text-emerald-600" /> Nova Regra (Filial/Rota $\rightarrow$ Região)
                </h3>

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Filial / Rota
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: 710, 994-EC1 CE SOBRAL..."
                      value={newFilialRota}
                      onChange={(e) => setNewFilialRota(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Destino / Descrição
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: 710-Fortaleza QUA - SAB, SOBRAL..."
                      value={newDestino}
                      onChange={(e) => setNewDestino(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-medium"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Frequência (Dias da Semana)
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {DIAS_SEMANA_SIGLAS.map(dia => {
                        const isSel = newFrequencia.includes(dia)
                        return (
                          <button
                            key={dia}
                            type="button"
                            onClick={() => {
                              setNewFrequencia(prev =>
                                prev.includes(dia) ? prev.filter(d => d !== dia) : [...prev, dia]
                              )
                            }}
                            className={`px-2 py-1 text-[10px] font-extrabold rounded-lg border transition-all cursor-pointer ${
                              isSel ? 'bg-blue-600 border-blue-600 text-white shadow-2xs' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {dia}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Região
                    </label>
                    <select
                      value={newRegiao}
                      onChange={(e) => setNewRegiao(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-bold bg-white cursor-pointer uppercase"
                    >
                      <option value="INTERIOR">INTERIOR</option>
                      <option value="CAPITAL">CAPITAL</option>
                      <option value="METROPOLITANA">METROPOLITANA</option>
                      <option value="ABASTECIMENTO CDs">ABASTECIMENTO CDs</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Regional da Loja
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: Thiago..."
                      value={newRegional}
                      onChange={(e) => setNewRegional(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-medium"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleAddRotaParam}
                    disabled={!newFilialRota.trim() || !newDestino.trim()}
                    className="w-full py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-bold text-xs rounded-xl transition-all shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Save size={14} />
                    <span>Salvar Parâmetro de Rota</span>
                  </button>
                </div>
              </div>

              {/* TABELA DE GERENCIAMENTO DE FILIAIS/ROTAS */}
              <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
                <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
                  <div>
                    <h3 className="text-sm font-black text-slate-900">Mapeamento (Filial/Rotas $\rightarrow$ Destino & Região)</h3>
                    <p className="text-xs text-slate-500">Total de {filialRotaParams.length} regras cadastradas.</p>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Filtrar filial, destino, região ou regional..."
                      value={searchRotaParam}
                      onChange={(e) => setSearchRotaParam(e.target.value)}
                      className="w-full pl-8 pr-3 py-1 text-xs rounded-lg border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto max-h-[520px]">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 text-[10.5px] font-bold uppercase">
                      <tr>
                        <th className="py-2.5 px-4 w-12 text-center">#</th>
                        <th className="py-2.5 px-4">Filial / Rota</th>
                        <th className="py-2.5 px-4">Destino</th>
                        <th className="py-2.5 px-4 text-center">Frequência</th>
                        <th className="py-2.5 px-4 text-center">Região</th>
                        <th className="py-2.5 px-4 text-center">Regional</th>
                        <th className="py-2.5 px-4 text-center w-24">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRotaParams.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-400">
                            Nenhum parâmetro de rota encontrado.
                          </td>
                        </tr>
                      ) : (
                        filteredRotaParams.map((param, idx) => {
                          const isEditing = editingRotaIndex === idx
                          const paramFreq = (param.frequencia && param.frequencia.length > 0)
                            ? param.frequencia
                            : extractFrequenciaFromDestino(param.destino)

                          return (
                            <tr key={`${param.filialRota}-${idx}`} className="hover:bg-slate-50/60 transition-colors">
                              <td className="py-2.5 px-4 text-center text-slate-400 font-mono text-[10px]">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-4 font-mono font-bold text-slate-900 truncate max-w-[200px]" title={param.filialRota}>
                                {param.filialRota}
                              </td>
                              <td className="py-2.5 px-4 font-medium text-slate-800">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editingRotaDestino}
                                    onChange={(e) => setEditingRotaDestino(e.target.value)}
                                    className="px-2 py-0.5 text-xs border border-blue-400 rounded focus:outline-hidden font-medium w-full"
                                    autoFocus
                                  />
                                ) : (
                                  param.destino
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-center">
                                {isEditing ? (
                                  <div className="flex flex-wrap items-center justify-center gap-1 max-w-[190px] mx-auto">
                                    {DIAS_SEMANA_SIGLAS.map(dia => {
                                      const isSel = editingRotaFrequencia.includes(dia)
                                      return (
                                        <button
                                          key={dia}
                                          type="button"
                                          onClick={() => {
                                            setEditingRotaFrequencia(prev =>
                                              prev.includes(dia) ? prev.filter(d => d !== dia) : [...prev, dia]
                                            )
                                          }}
                                          className={`px-1.5 py-0.5 text-[9px] font-extrabold rounded border cursor-pointer ${
                                            isSel ? 'bg-blue-600 border-blue-600 text-white shadow-2xs' : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                                          }`}
                                        >
                                          {dia}
                                        </button>
                                      )
                                    })}
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap items-center justify-center gap-1">
                                    {paramFreq.length === 0 ? (
                                      <span className="text-slate-300 text-[10px] font-mono">-</span>
                                    ) : (
                                      paramFreq.map(dia => (
                                        <span
                                          key={dia}
                                          className="px-1.5 py-0.5 rounded text-[9.5px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200/60 font-mono shadow-2xs"
                                        >
                                          {dia}
                                        </span>
                                      ))
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-center">
                                {isEditing ? (
                                  <select
                                    value={editingRotaRegiao}
                                    onChange={(e) => setEditingRotaRegiao(e.target.value)}
                                    className="px-2 py-0.5 text-xs border border-blue-400 rounded focus:outline-hidden font-bold"
                                  >
                                    <option value="INTERIOR">INTERIOR</option>
                                    <option value="CAPITAL">CAPITAL</option>
                                    <option value="METROPOLITANA">METROPOLITANA</option>
                                    <option value="ABASTECIMENTO CDs">ABASTECIMENTO CDs</option>
                                  </select>
                                ) : (
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${param.regiao === 'CAPITAL' ? 'bg-cyan-100 text-cyan-800' :
                                    param.regiao === 'METROPOLITANA' ? 'bg-indigo-100 text-indigo-800' :
                                      param.regiao === 'INTERIOR' ? 'bg-emerald-100 text-emerald-800' :
                                        'bg-amber-100 text-amber-800'
                                    }`}>
                                    {param.regiao}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-center">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editingRotaRegional}
                                    onChange={(e) => setEditingRotaRegional(e.target.value)}
                                    placeholder="Ex: Thiago"
                                    className="px-2 py-0.5 text-xs border border-blue-400 rounded focus:outline-hidden font-medium w-28 text-center"
                                  />
                                ) : param.regional ? (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-violet-100 text-violet-800">
                                    {param.regional}
                                  </span>
                                ) : (
                                  <span className="text-slate-300 text-[10px]">-</span>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-center">
                                {isEditing ? (
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleSaveRotaEdit(idx)}
                                      className="p-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                      title="Salvar alteração"
                                    >
                                      <Save size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingRotaIndex(null)}
                                      className="p-1 rounded bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                                      title="Cancelar"
                                    >
                                      <X size={13} />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingRotaIndex(idx)
                                        setEditingRotaDestino(param.destino)
                                        setEditingRotaRegiao(param.regiao)
                                        setEditingRotaRegional(param.regional || '')
                                        setEditingRotaFrequencia(paramFreq)
                                      }}
                                      className="p-1 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                                      title="Editar parâmetro"
                                    >
                                      <Edit2 size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteRotaParam(param.filialRota)}
                                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      title="Excluir regra"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SUBPÁGINA 2: MODALIDADES */}
          {activeSubParam === 'modal' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* CARD 1: FORMULÁRIO DE CADASTRO RÁPIDO */}
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-4 h-fit">
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2 pb-2 border-b border-slate-100">
                  <Plus size={16} className="text-emerald-600" /> Novo Parâmetro (Modalidade)
                </h3>

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Código do Modal (CODMODAL)
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: RD1, EAL, CD0..."
                      value={newCodModal}
                      onChange={(e) => setNewCodModal(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-mono uppercase"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Modalidade Atribuída
                    </label>
                    <input
                      type="text"
                      placeholder="Ex: RODOVIARIO, ABA, COURRIER..."
                      value={newModalidade}
                      onChange={(e) => setNewModalidade(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-bold uppercase"
                    />
                    <div className="flex gap-1.5 mt-2 flex-wrap">
                      {['RODOVIARIO', 'ABA', 'COURRIER', 'TRANSFERENCIA'].map(sug => (
                        <button
                          key={sug}
                          type="button"
                          onClick={() => setNewModalidade(sug)}
                          className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600 hover:bg-blue-50 hover:text-blue-700 cursor-pointer"
                        >
                          + {sug}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddParam}
                    disabled={!newCodModal.trim() || !newModalidade.trim()}
                    className="w-full py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-bold text-xs rounded-xl transition-all shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Save size={14} />
                    <span>Salvar Regra de Modalidade</span>
                  </button>
                </div>
              </div>

              {/* CARD 2 E 3: TABELA DE GERENCIAMENTO E EDIÇÃO DOS PARÂMETROS */}
              <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
                <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
                  <div>
                    <h3 className="text-sm font-black text-slate-900">Tabela de Mapeamento (CODMODAL $\rightarrow$ MODALIDADE)</h3>
                    <p className="text-xs text-slate-500">Edite os valores em linha ou adicione novos códigos.</p>
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Filtrar código ou modalidade..."
                      value={searchParam}
                      onChange={(e) => setSearchParam(e.target.value)}
                      className="w-full pl-8 pr-3 py-1 text-xs rounded-lg border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto max-h-[500px]">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 text-[10.5px] font-bold uppercase">
                      <tr>
                        <th className="py-2.5 px-4 w-12 text-center">#</th>
                        <th className="py-2.5 px-4">CODMODAL</th>
                        <th className="py-2.5 px-4">MODALIDADE</th>
                        <th className="py-2.5 px-4 text-center">TIPO MODAL</th>
                        <th className="py-2.5 px-4 text-center w-28">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredParams.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-400">
                            Nenhum parâmetro encontrado.
                          </td>
                        </tr>
                      ) : (
                        filteredParams.map((param, idx) => {
                          const isEditing = editingIndex === idx
                          const tipoModal = getTipoModal(param.modalidade)
                          return (
                            <tr key={param.codmodal} className="hover:bg-slate-50/60 transition-colors">
                              <td className="py-2.5 px-4 text-center text-slate-400 font-mono text-[10px]">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-4 font-mono font-bold text-blue-700">
                                {param.codmodal}
                              </td>
                              <td className="py-2.5 px-4 font-semibold text-slate-800">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editingModalidade}
                                    onChange={(e) => setEditingModalidade(e.target.value.toUpperCase())}
                                    className="px-2 py-0.5 text-xs border border-blue-400 rounded focus:outline-hidden font-bold"
                                    autoFocus
                                  />
                                ) : (
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${param.modalidade === 'RODOVIARIO' ? 'bg-blue-100 text-blue-800' :
                                    param.modalidade === 'ABA' ? 'bg-emerald-100 text-emerald-800' :
                                      param.modalidade === 'COURRIER' ? 'bg-amber-100 text-amber-800' :
                                        'bg-purple-100 text-purple-800'
                                    }`}>
                                    {param.modalidade}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-center">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${tipoModal === 'Venda' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                                  tipoModal === 'Abastecimento' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
                                    'bg-purple-50 text-purple-700 border border-purple-200'
                                  }`}>
                                  {tipoModal}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-center">
                                {isEditing ? (
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleSaveEdit(idx)}
                                      className="p-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                      title="Salvar alteração"
                                    >
                                      <Save size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingIndex(null)}
                                      className="p-1 rounded bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                                      title="Cancelar"
                                    >
                                      <X size={13} />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingIndex(idx)
                                        setEditingModalidade(param.modalidade)
                                      }}
                                      className="p-1 rounded text-slate-500 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                                      title="Editar modalidade"
                                    >
                                      <Edit2 size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteParam(param.codmodal)}
                                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      title="Excluir regra"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SUBPÁGINA 3: DE-PARA DE CEPS & ROTAS */}
          {activeSubParam === 'ceps' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* CARD 1: FORMULÁRIO DE CADASTRO E AUTO-POPULAÇÃO */}
              <div className="space-y-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs space-y-4">
                  <h3 className="text-sm font-black text-slate-900 flex items-center gap-2 pb-2 border-b border-slate-100">
                    <Plus size={16} className="text-emerald-600" /> Novo De-Para (CEP &rarr; Rota Oficial)
                  </h3>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        CEP de Entrega
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: 62870000 ou 62870"
                        value={newCep}
                        onChange={(e) => setNewCep(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-mono font-bold"
                      />
                      <span className="text-[10px] text-slate-400 mt-0.5 block">
                        Informe 8 dígitos (exato) ou 5 dígitos (prefixo regional).
                      </span>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        Rota Oficial Correspondente
                      </label>
                      <input
                        type="text"
                        list="available-official-rotas"
                        placeholder="Ex: 994-EC1 CE PACAJUS ou 994-EC2 CE FORTALEZA A..."
                        value={newCepRota}
                        onChange={(e) => setNewCepRota(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500 font-medium"
                      />
                      <datalist id="available-official-rotas">
                        {Array.from(new Set(filialRotaParams.map(p => p.filialRota))).sort().map(r => (
                          <option key={r} value={r} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        Cidade / Bairro / Obs (Opcional)
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Pacajus, Fortaleza Aldeota..."
                        value={newCepCidade}
                        onChange={(e) => setNewCepCidade(e.target.value)}
                        className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleAddCepParam}
                      className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer flex items-center justify-center gap-2 mt-2"
                    >
                      <Save size={14} />
                      <span>Salvar Parâmetro de CEP</span>
                    </button>
                  </div>
                </div>

                {/* CARD 2: AUTO-ALIMENTAÇÃO PELA BASE & ESTATÍSTICAS */}
                <div className="bg-linear-to-br from-indigo-50/70 to-blue-50/50 p-4 rounded-2xl border border-indigo-100 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                      <Sparkles size={14} className="text-amber-500" /> Alimentação Inteligente
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                      {cepRotaParams.length.toLocaleString('pt-BR')} regras ativas
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Extraia automaticamente do banco de dados todos os CEPs que já possuem rotas oficiais não-genéricas cadastradas para alimentar esta lista.
                  </p>

                  <button
                    type="button"
                    onClick={handleAutoPopulateCepsFromBase}
                    className="w-full py-2 px-3 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold rounded-xl transition-all shadow-2xs cursor-pointer flex items-center justify-center gap-2"
                  >
                    <Sparkles size={13} className="text-indigo-600" />
                    <span>Auto-Alimentar pela Base</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-indigo-100/80 text-[10.5px]">
                    <div className="bg-white/80 p-2 rounded-lg border border-indigo-100">
                      <span className="text-slate-400 block text-[9px] uppercase font-bold">Fortaleza (Rotas A-N)</span>
                      <strong className="text-indigo-950 font-mono text-xs">
                        {cepRotaParams.filter(p => (p.descricaorota || '').toUpperCase().includes('FORTALEZA')).length} CEPs
                      </strong>
                    </div>
                    <div className="bg-white/80 p-2 rounded-lg border border-indigo-100">
                      <span className="text-slate-400 block text-[9px] uppercase font-bold">Interior / Reg. Metro</span>
                      <strong className="text-indigo-950 font-mono text-xs">
                        {cepRotaParams.filter(p => !(p.descricaorota || '').toUpperCase().includes('FORTALEZA')).length} CEPs
                      </strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* CARD 3: TABELA DE REGRAS DE CEP CADASTRADAS */}
              <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col">
                <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-50/50">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <MapPin size={16} className="text-blue-600" /> De-Para de CEPs e Rotas
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                      {filteredCepParams.length.toLocaleString('pt-BR')} registros
                    </span>
                  </div>

                  {/* Campo de Busca Rápida */}
                  <div className="relative w-full sm:w-64">
                    <Search size={13} className="absolute left-2.5 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Buscar CEP, rota, destino..."
                      value={searchCepParam}
                      onChange={(e) => {
                        setSearchCepParam(e.target.value)
                        setCepPage(1)
                      }}
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500 bg-white"
                    />
                    {searchCepParam && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchCepParam('')
                          setCepPage(1)
                        }}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Tabela Responsiva */}
                <div className="overflow-x-auto flex-1 min-h-[400px] max-h-[560px] scrollbar-thin">
                  <table className="w-full text-xs text-left border-collapse whitespace-nowrap">
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold tracking-wider z-10 shadow-2xs">
                      <tr>
                        <th className="py-2.5 px-3 text-center w-12 text-slate-400 font-mono text-[9px]">#</th>
                        <th className="py-2.5 px-3">CEP / Prefixo</th>
                        <th className="py-2.5 px-3">Rota Oficial</th>
                        <th className="py-2.5 px-3 text-center">Destino</th>
                        <th className="py-2.5 px-3 text-center">Região</th>
                        <th className="py-2.5 px-3">Cidade / Obs</th>
                        <th className="py-2.5 px-3 text-center w-20">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paginatedCepParams.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-12 text-center text-slate-400">
                            Nenhuma regra de CEP encontrada com o filtro informado.
                          </td>
                        </tr>
                      ) : (
                        paginatedCepParams.map((param, idx) => {
                          const globalIdx = (cepPage - 1) * cepPageSize + idx
                          const cleanC = cleanCep(param.cep)
                          const isEditing = editingCepKey === cleanC
                          const formattedCep = cleanC.length === 8 ? `${cleanC.slice(0, 5)}-${cleanC.slice(5)}` : `${cleanC} (prefixo)`
                          const rotaUpper = (param.descricaorota || '').toUpperCase()
                          const targetInfo = findRotaInfo(rotaUpper) || { destino: '-', regiao: '-' }

                          return (
                            <tr key={`${param.cep}-${idx}`} className="hover:bg-slate-50/60 transition-colors">
                              <td className="py-2 px-3 text-center text-slate-400 font-mono text-[10px]">
                                {globalIdx + 1}
                              </td>

                              <td className="py-2 px-3 font-mono font-bold text-slate-800">
                                <span className={`px-1.5 py-0.5 rounded text-[10.5px] ${cleanC.length === 5 ? 'bg-amber-50 text-amber-800 border border-amber-200 font-semibold' : 'bg-slate-100 text-slate-800'}`}>
                                  {formattedCep}
                                </span>
                              </td>

                              <td className="py-2 px-3 font-semibold text-blue-700">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    list="available-official-rotas"
                                    value={editingCepRota}
                                    onChange={(e) => setEditingCepRota(e.target.value)}
                                    className="px-2 py-0.5 text-xs border border-blue-400 rounded focus:outline-hidden font-bold w-full"
                                    autoFocus
                                  />
                                ) : (
                                  param.descricaorota
                                )}
                              </td>

                              <td className="py-2 px-3 text-center">
                                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800">
                                  {targetInfo.destino !== '-' ? targetInfo.destino : (param.destino || '-')}
                                </span>
                              </td>

                              <td className="py-2 px-3 text-center">
                                <span className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase ${targetInfo.regiao === 'CAPITAL' ? 'bg-blue-100 text-blue-800' :
                                  targetInfo.regiao === 'METROPOLITANA' ? 'bg-indigo-100 text-indigo-800' :
                                    targetInfo.regiao === 'INTERIOR' ? 'bg-emerald-100 text-emerald-800' :
                                      'bg-slate-100 text-slate-700'
                                  }`}>
                                  {targetInfo.regiao !== '-' ? targetInfo.regiao : (param.regiao || 'INTERIOR')}
                                </span>
                              </td>

                              <td className="py-2 px-3 text-slate-500 text-[11px]">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editingCepCidade}
                                    onChange={(e) => setEditingCepCidade(e.target.value)}
                                    placeholder="Cidade / Obs"
                                    className="px-2 py-0.5 text-xs border border-blue-400 rounded focus:outline-hidden w-full"
                                  />
                                ) : (
                                  param.cidade || '-'
                                )}
                              </td>

                              <td className="py-2 px-3 text-center">
                                {isEditing ? (
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleSaveCepEdit(cleanC)}
                                      className="p-1 rounded text-emerald-600 hover:bg-emerald-50 cursor-pointer"
                                      title="Salvar alterações"
                                    >
                                      <Save size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingCepKey(null)
                                        setEditingCepRota('')
                                        setEditingCepCidade('')
                                      }}
                                      className="p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                                      title="Cancelar edição"
                                    >
                                      <X size={13} />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingCepKey(cleanC)
                                        setEditingCepRota(param.descricaorota)
                                        setEditingCepCidade(param.cidade || '')
                                      }}
                                      className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 cursor-pointer"
                                      title="Editar regra"
                                    >
                                      <Edit2 size={13} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteCepParam(param.cep)}
                                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      title="Excluir regra"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Paginação */}
                {totalCepPages > 1 && (
                  <div className="p-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs">
                    <span className="text-slate-500 text-[11px]">
                      Mostrando {Math.min((cepPage - 1) * cepPageSize + 1, filteredCepParams.length)} - {Math.min(cepPage * cepPageSize, filteredCepParams.length)} de {filteredCepParams.length} regras
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setCepPage(p => Math.max(1, p - 1))}
                        disabled={cepPage === 1}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1 font-bold text-[11px]"
                      >
                        <ChevronLeft size={13} /> Anterior
                      </button>

                      <span className="px-2 font-mono font-bold text-slate-700 text-xs">
                        {cepPage} / {totalCepPages}
                      </span>

                      <button
                        type="button"
                        onClick={() => setCepPage(p => Math.min(totalCepPages, p + 1))}
                        disabled={cepPage >= totalCepPages}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1 font-bold text-[11px]"
                      >
                        Próxima <ChevronRight size={13} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* ABA 3: CONTROLE & ACOMPANHAMENTO (BASE DE DADOS COM 53 COLS + AUX) */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === 'controle' && (
        <div className="space-y-4">
          {/* CARDS DE RESUMO DA BASE */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                <Database size={13} className="text-blue-500" /> Total Registros
              </span>
              <p className="text-xl font-black text-slate-900 mt-1">
                {(totalCount || stats.totalItens).toLocaleString('pt-BR')}
              </p>
              <span className="text-[10px] text-slate-400">Linhas na base</span>
            </div>

            <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                <Boxes size={13} className="text-amber-500" /> Em Processo
              </span>
              <p className="text-xl font-black text-amber-600 mt-1">
                {stats.emProcesso.toLocaleString('pt-BR')}
              </p>
              <span className="text-[10px] text-slate-400">Separação / Docas</span>
            </div>

            <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                <Package size={13} className="text-indigo-500" /> Em Carteira
              </span>
              <p className="text-xl font-black text-indigo-600 mt-1">
                {stats.emCarteira.toLocaleString('pt-BR')}
              </p>
              <span className="text-[10px] text-slate-400">Backlog de Pedidos</span>
            </div>

            <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                <Truck size={13} className="text-emerald-500" /> Volume Peças
              </span>
              <p className="text-xl font-black text-emerald-700 mt-1">
                {stats.totalVolume.toLocaleString('pt-BR')}
              </p>
              <span className="text-[10px] text-slate-400">Estoque Físico CD</span>
            </div>

            <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                <Layers size={13} className="text-purple-500" /> Cubagem Total
              </span>
              <p className="text-xl font-black text-purple-700 mt-1">
                {stats.totalCubagem.toFixed(1)} <span className="text-xs font-normal">m³</span>
              </p>
              <span className="text-[10px] text-slate-400">Metragem Cúbica</span>
            </div>

            <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                <BarChart3 size={13} className="text-slate-500" /> Valor Total
              </span>
              <p className="text-lg font-black text-slate-800 mt-1">
                R$ {(stats.totalValor / 1_000_000).toFixed(1)}M
              </p>
              <span className="text-[10px] text-slate-400">Faturamento Previsto</span>
            </div>
          </div>

          {/* BARRA DE CONTROLE, FILTROS E UPLOAD */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
            {/* Campo de Busca Rápida com Separador de Vírgula */}
            <div className="relative flex-1 max-w-md">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Buscar Item, Pedido, Descrição (separados por vírgula)..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value)
                  setPage(1)
                }}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-hidden focus:ring-1 focus:ring-blue-500 placeholder:text-slate-400"
              />
            </div>

            {/* Filtros Dropdown e Botões de Ação */}
            <div className="flex flex-wrap items-center gap-2">
              {/* Filtro Status Operação */}
              <div className="flex items-center gap-1 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200 text-xs">
                <Filter size={12} className="text-slate-400" />
                <span className="text-[10.5px] font-bold text-slate-500 uppercase">Status:</span>
                <select
                  value={selectedStatusOperacao}
                  onChange={(e) => {
                    setSelectedStatusOperacao(e.target.value)
                    setPage(1)
                  }}
                  className="bg-transparent text-xs font-semibold text-slate-700 outline-hidden cursor-pointer"
                >
                  <option value="TODOS">Todos os Status</option>
                  <option value="EM PROCESSO">EM PROCESSO</option>
                  <option value="EM CARTEIRA">EM CARTEIRA</option>
                </select>
              </div>

              {/* Indicador de 53 colunas + Auxiliar */}
              <div className="hidden sm:flex items-center px-2 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold">
                53 Colunas + Coluna Auxiliar Ativa
              </div>

              {/* Botão Recarregar */}
              <button
                type="button"
                onClick={() => loadData(page, searchTerm)}
                disabled={isLoading}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                title="Recarregar dados"
              >
                <RefreshCw size={14} className={isLoading ? 'animate-spin text-blue-600' : ''} />
              </button>

              {/* Botão Atualizar Carteira Direto no Oracle */}
              <button
                type="button"
                onClick={handleSyncOracleCarteira}
                disabled={isSyncingOracle}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 transition-all cursor-pointer shadow-2xs disabled:opacity-60 active:scale-95"
                title="Consultar Carteira diretamente do Oracle MLPDW e sincronizar com Supabase"
              >
                <Database size={14} className={isSyncingOracle ? 'animate-spin' : ''} />
                <span>{isSyncingOracle ? 'Atualizando...' : 'Atualizar Carteira (Oracle)'}</span>
              </button>

              {/* Botão de Upload / Importar PCP J'S MARTINS.xlsx */}
              <label
                htmlFor="pcp-file-upload"
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white transition-all cursor-pointer shadow-2xs ${isUploading
                  ? 'bg-blue-400 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                title="Atualizar base a partir de PCP J'S MARTINS.xlsx"
              >
                <UploadCloud size={14} />
                <span>{isUploading ? uploadProgress || 'Importando...' : "Importar PCP J'S MARTINS.xlsx"}</span>
              </label>
              <input
                id="pcp-file-upload"
                type="file"
                accept=".xlsx, .xls"
                disabled={isUploading}
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>
          </div>

          {/* TABELA DE DADOS DA BASE COM AS 53 COLUNAS + COLUNA AUXILIAR */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto max-h-[620px] scrollbar-thin">
              <table className="w-full text-[11px] text-left border-collapse whitespace-nowrap">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold tracking-wider z-10 shadow-2xs">
                  <tr>
                    <th className="py-2.5 px-3 bg-slate-100 text-slate-700 text-center w-12 sticky left-0 z-20 border-r border-slate-200">
                      #
                    </th>
                    {PCP_COLUMNS.map((col, cIdx) => (
                      <th
                        key={col.key}
                        className={`py-2.5 px-3 ${col.width || ''} ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                          } border-r border-slate-200/60 hover:bg-slate-100 transition-colors ${col.key === 'modalidade_calc' ? 'bg-amber-50/70 text-amber-900 border-amber-200' : ''
                          }`}
                        title={`Coluna ${cIdx + 1}: ${col.label}`}
                      >
                        <span className="text-slate-400 font-normal mr-1 text-[9px]">#{cIdx + 1}</span>
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {isLoading ? (
                    <tr>
                      <td colSpan={PCP_COLUMNS.length + 1} className="py-14 text-center text-slate-400">
                        <RefreshCw size={26} className="animate-spin mx-auto mb-2 text-blue-600" />
                        Carregando registros da base PCP...
                      </td>
                    </tr>
                  ) : items.length === 0 ? (
                    <tr>
                      <td colSpan={PCP_COLUMNS.length + 1} className="py-14 text-center text-slate-400">
                        Nenhum registro encontrado para os filtros selecionados.
                      </td>
                    </tr>
                  ) : (
                    items.map((row, idx) => (
                      <tr key={row.id || idx} className="hover:bg-blue-50/40 transition-colors">
                        <td className="py-2 px-2.5 text-center font-mono text-[10px] text-slate-400 bg-slate-50/80 sticky left-0 z-10 border-r border-slate-200">
                          {(page - 1) * pageSize + idx + 1}
                        </td>
                        {PCP_COLUMNS.map(col => (
                          <td
                            key={col.key}
                            className={`py-2 px-3 border-r border-slate-100 ${col.align === 'right'
                              ? 'text-right font-mono'
                              : col.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                              } ${col.key === 'item' || col.key === 'numpedven' ? 'font-mono font-bold text-slate-900' : ''
                              } ${col.key === 'descricao' ? 'font-medium text-slate-800' : 'text-slate-600'
                              } ${col.key === 'vltotal' ? 'font-bold text-emerald-700' : ''
                              } ${col.key === 'cub_tot' ? 'font-semibold text-purple-700' : ''
                              } ${col.key === 'modalidade_calc' ? 'bg-amber-50/30' : ''
                              }`}
                          >
                            {renderCell(row, col)}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Paginação */}
            <div className="flex flex-col sm:flex-row items-center justify-between p-3 border-t border-slate-200 text-xs text-slate-500 gap-3">
              <div>
                Exibindo <span className="font-bold text-slate-800">{items.length}</span> de{' '}
                <span className="font-bold text-slate-800">{totalCount.toLocaleString('pt-BR')}</span> registros (com coluna auxiliar ativa)
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="p-1 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronLeft size={16} />
                </button>
                <span>
                  Página <strong className="text-slate-800">{page}</strong> de <strong className="text-slate-800">{totalPages}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="p-1 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* ABA 1: PLANEJAMENTO (VISÃO RESUMO DESTINOS & REGIÕES COM FILTROS)   */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === 'planejamento' && (() => {
        // Obter toda a base consolidada de registros (do Supabase ou cache local)
        const allRows = fullPlanningData.length > 0 ? fullPlanningData : getLocalData()

        // Data de referência operacional para cálculo de prazos/SLA
        const opRefDate = getOperationalReferenceDate(allRows)

        // Enriquecer e filtrar a base conforme filtros da aba Planejamento
        const enrichedBase = allRows.map((r: any) => {
          const cod = String(r.codmodal || r.CODMODAL || '').trim().toUpperCase()
          const modalidade = modalMap[cod] || String(r.descricaomodal || r.DESCRICAOMODAL || '-')
          const isAbaVendas = cod === 'RET' || cod === 'LEN' || cod === 'RLE'
          const isAba = modalidade.trim().toUpperCase() === 'ABA' && !isAbaVendas

          const rawRota = String(r.descricaorota || r.DESCRICAOROTA || '').trim()
          const rawCep = r.cep_entrega || r.CEP_ENTREGA
          const numPed = String(r.numpedven || r.NUMPEDVEN || '').trim()
          const numPedNorm = numPed.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
          const apiOrderInfo = numPedNorm ? apiCutOrdersMap.get(numPedNorm) : undefined
          const resolvedRota = apiOrderInfo?.isSedex
            ? 'SEDEX'
            : resolveRouteByCep(rawRota, rawCep, r.codmodal || r.CODMODAL, r.descricaomodal || r.DESCRICAOMODAL, numPed)

          let rotaInfo = { destino: '-', regiao: '-' }
          const filEntregaKey = String(r.filentrega || r.FILENTREGA || '').trim().toUpperCase()
          const rotaKey = resolvedRota.trim().toUpperCase()

          if (rotaKey === 'LOGPLACE') {
            rotaInfo = { destino: 'LOGPLACE', regiao: 'INTERIOR' }
          } else if (isAba || isAbaVendas) {
            // Se modalidade for ABA (Abastecimento) ou ABA Vendas (RET, LEN, RLE), prioridade máxima para FILENTREGA no cadastro (ex: 1349 -> 1349-Limoeiro QUI)
            rotaInfo = findRotaInfo(filEntregaKey) || findRotaInfo(rotaKey) || { destino: '-', regiao: '-' }
          } else {
            // Se for VENDA (PRO, Rodoviário, Courier) ou outras, prioridade para a ROTA cadastrada (ex: 994-EC1 CE LIMOEIRO DO NORTE -> LIMOEIRO DO NORTE)
            // Pedidos de venda ao cliente NUNCA devem herdar rota de ABA de loja física através de filentrega.
            rotaInfo = findRotaInfo(rotaKey) || { destino: '-', regiao: '-' }
          }

          const regiao = rotaInfo.regiao !== '-' ? rotaInfo.regiao : 'INTERIOR'
          const destino = rotaInfo.destino !== '-' ? rotaInfo.destino : (resolvedRota || (r.filentrega || r.FILENTREGA ? `Filial ${r.filentrega || r.FILENTREGA}` : 'OUTROS'))
          const frequencia = (rotaInfo as any).frequencia && (rotaInfo as any).frequencia.length > 0
            ? (rotaInfo as any).frequencia
            : extractFrequenciaFromDestino(destino)
          const rawStatusOperacao = String(r.status_operacao || r.STATUS_OPERACAO || '')
          const apiCut = rawStatusOperacao.toUpperCase().includes('CARTEIRA') ? apiOrderInfo : undefined
          const statusOperacao = apiCut ? 'EM PROCESSO' : rawStatusOperacao
          const statusPedido = getStatusPedidoDesc(r.status !== undefined ? r.status : (r.STATUS !== undefined ? r.STATUS : ''))
          const linha = String(r.linha || r.LINHA || '')
          const fllibfat = String(r.fllibfat || r.FLLIBFAT || 'S').trim().toUpperCase()
          const tipoModal = getTipoModal(modalidade)
          const prazoFaixa = getPrazoFaixa(r, isAba, opRefDate)

          return {
            ...r,
            status_operacao: statusOperacao,
            STATUS_OPERACAO: statusOperacao,
            lote: r.lote || r.LOTE || apiCut?.lote || '',
            LOTE: r.LOTE || r.lote || apiCut?.lote || '',
            calc_promoted_by_api: Boolean(apiCut),
            calc_id_carga_api: apiCut?.id_carga || '',
            calc_codmodal: cod,
            descricaorota: resolvedRota,
            calc_regiao: regiao,
            calc_regional: ((rotaInfo as any).regional || '').trim() || '(Sem Regional)',
            calc_destino: destino,
            calc_frequencia: frequencia,
            calc_canal: Number(r.codfil ?? r.CODFIL) === 200 ? 'SITE' : 'LOJA',
            calc_modalidade: modalidade,
            calc_tipo_modal: tipoModal,
            calc_fllibfat: fllibfat,
            calc_status_op: statusOperacao,
            calc_status_pedido: statusPedido,
            calc_linha: linha,
            calc_prazo: prazoFaixa,
            calc_ped: String(r.numpedven || r.NUMPEDVEN || ''),
            calc_qtd: (() => {
              const q = Number(r.qtcomp !== undefined ? r.qtcomp : (r.QTCOMP !== undefined ? r.QTCOMP : 0))
              return q || Number(r.fisico || r.FISICO || r.qtped || r.QTPED) || 1
            })(),
            calc_cub: Number(r.cub_tot || r.CUB_TOT) || 0,
            calc_vltotal: (() => {
              const qt = Number(r.qtcomp !== undefined ? r.qtcomp : (r.QTCOMP !== undefined ? r.QTCOMP : 0))
              const pr = Number(r.precounit !== undefined ? r.precounit : (r.PRECOUNIT !== undefined ? r.PRECOUNIT : 0))
              return (pr > 0 && qt > 0) ? (pr * qt) : (Number(r.vltotal || r.VLTOTAL) || 0)
            })(),
            calc_peso: (() => {
              const qt = Number(r.qtcomp !== undefined ? r.qtcomp : (r.QTCOMP !== undefined ? r.QTCOMP : 0))
              const ps = Number(r.pesoliq !== undefined ? r.pesoliq : (r.PESOLIQ !== undefined ? r.PESOLIQ : 0))
              return (ps > 0 && qt > 0) ? (ps * qt) : (Number(r.pesoliq || r.PESOLIQ) || 0)
            })()
          }
        })

        // Listas únicas de opções contextuais (cascading) para os filtros de multi-seleção
        const canonicalRegioes = ['CAPITAL', 'METROPOLITANA', 'INTERIOR', 'ABASTECIMENTO CDs']

        // 1. Modalidades disponíveis (filtradas dinamicamente por Tipo Modal e Canal quando ativos)
        const baseForModalidades = enrichedBase.filter(r => {
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return false
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return false
          return true
        })
        const availableModalidades = Array.from(new Set(baseForModalidades.map(r => r.calc_modalidade))).filter(Boolean)
        const uniqueModalidadesList = Array.from(new Set([...availableModalidades, ...planFilterModalidades])).sort()

        // 2. Destinos disponíveis (filtrados por Tipo Modal, Modalidades, Regiões, Canal, Status Pedido e Frequência ativos)
        const baseForDestinos = enrichedBase.filter(r => {
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return false
          if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return false
          if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return false
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return false
          if (planFilterStatusPedido.length > 0 && !planFilterStatusPedido.includes(r.calc_status_pedido)) return false
          if (planFilterRegionais.length > 0 && !planFilterRegionais.includes(r.calc_regional)) return false
          if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return false
          return true
        })
        const availableDestinos = Array.from(new Set(baseForDestinos.map(r => r.calc_destino))).filter(Boolean)
        const uniqueDestinosList = Array.from(new Set([...availableDestinos, ...planFilterDestinos])).sort()

        // 3. Regiões disponíveis (filtradas por Tipo Modal, Modalidades, Canal e Frequência ativas)
        const baseForRegioes = enrichedBase.filter(r => {
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return false
          if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return false
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return false
          if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return false
          return true
        })
        const availableRegioes = Array.from(new Set(baseForRegioes.map(r => r.calc_regiao))).filter(Boolean)
        const allActiveRegioes = Array.from(new Set([...availableRegioes, ...planFilterRegioes]))
        const presentCanonical = canonicalRegioes.filter(cr => allActiveRegioes.includes(cr))
        const extraRegioes = allActiveRegioes.filter(r => !canonicalRegioes.includes(r)).sort()
        const uniqueRegioesList = presentCanonical.length > 0 ? [...presentCanonical, ...extraRegioes] : [...canonicalRegioes, ...extraRegioes]

        // 4. Linhas disponíveis (filtradas por Tipo Modal, Modalidades, Regiões, Canal, Destinos, Status Pedido e Frequência ativos)
        const baseForLinhas = enrichedBase.filter(r => {
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return false
          if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return false
          if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return false
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return false
          if (planFilterDestinos.length > 0 && !planFilterDestinos.includes(r.calc_destino)) return false
          if (planFilterStatusPedido.length > 0 && !planFilterStatusPedido.includes(r.calc_status_pedido)) return false
          if (planFilterRegionais.length > 0 && !planFilterRegionais.includes(r.calc_regional)) return false
          if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return false
          return true
        })
        const availableLinhas = Array.from(new Set(baseForLinhas.map(r => r.calc_linha))).filter(Boolean)
        const uniqueLinhasList = Array.from(new Set([...availableLinhas, ...planFilterLinhas])).sort()

        const promotedByApiSet = new Set<string>()
        for (const r of enrichedBase) {
          if (r.calc_promoted_by_api && r.calc_ped) {
            const pNorm = String(r.calc_ped).replace(/\D/g, '').replace(/^0+(?=\d)/, '')
            if (pNorm) promotedByApiSet.add(pNorm)
          }
        }

        // 4.1 Status Pedido disponíveis (filtrados por Tipo Modal, Modalidades, Regiões, Canal, Destinos, Linhas e Frequência ativos)
        const baseForStatusPedido = enrichedBase.filter(r => {
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return false
          if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return false
          if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return false
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return false
          if (planFilterDestinos.length > 0 && !planFilterDestinos.includes(r.calc_destino)) return false
          if (planFilterLinhas.length > 0 && !planFilterLinhas.includes(r.calc_linha)) return false
          if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return false
          return true
        })
        const availableStatusPedido = Array.from(new Set(baseForStatusPedido.map(r => r.calc_status_pedido))).filter(Boolean)
        const uniqueStatusPedidoList = Array.from(new Set([...availableStatusPedido, ...planFilterStatusPedido])).sort()

        // 4.2 Regionais disponíveis
        const baseForRegionais = enrichedBase.filter(r => {
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return false
          if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return false
          if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return false
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return false
          if (planFilterDestinos.length > 0 && !planFilterDestinos.includes(r.calc_destino)) return false
          if (planFilterLinhas.length > 0 && !planFilterLinhas.includes(r.calc_linha)) return false
          if (planFilterStatusPedido.length > 0 && !planFilterStatusPedido.includes(r.calc_status_pedido)) return false
          if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return false
          return true
        })
        const availableRegionais = Array.from(new Set(baseForRegionais.map(r => r.calc_regional))).filter(Boolean)
        const uniqueRegionaisList = Array.from(new Set([...availableRegionais, ...planFilterRegionais])).sort((a, b) => {
          if (a === '(Sem Regional)') return 1
          if (b === '(Sem Regional)') return -1
          return a.localeCompare(b, 'pt-BR')
        })

        // 5. CodModais disponíveis para a segmentação (filtrados dinamicamente pelos filtros superiores ativos: Tipo Modal, Status Op, Lib Fat, Regiões, Canal, Destinos, Prazos & SLA)
        const baseForCodModais = enrichedBase.filter(r => {
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return false
          if (planFilterStatusOp.length > 0) {
            const raw = String(r.calc_status_op || '').toUpperCase()
            const matchStatus = planFilterStatusOp.some(st => {
              if (st === 'EM CARTEIRA') return raw.includes('CARTEIRA')
              if (st === 'EM PROCESSO') return raw.includes('PROCESSO')
              return raw === st
            })
            if (!matchStatus) return false
          }
          if (planFilterFllibfat.length > 0 && !planFilterFllibfat.includes(r.calc_fllibfat)) return false
          if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return false
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return false
          if (planFilterDestinos.length > 0 && !planFilterDestinos.includes(r.calc_destino)) return false
          if (planFilterLinhas.length > 0 && !planFilterLinhas.includes(r.calc_linha)) return false
          if (planFilterStatusPedido.length > 0 && !planFilterStatusPedido.includes(r.calc_status_pedido)) return false
          if (planFilterRegionais.length > 0 && !planFilterRegionais.includes(r.calc_regional)) return false
          if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return false
          if (planFilterPrazos.length > 0 && !planFilterPrazos.includes(r.calc_prazo)) return false
          if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return false
          return true
        })

        const codModalMap = new Map<string, { cod: string; modalidade: string; count: number }>()
        baseForCodModais.forEach(r => {
          const cod = r.calc_codmodal
          if (!cod) return
          if (!codModalMap.has(cod)) {
            codModalMap.set(cod, {
              cod,
              modalidade: r.calc_modalidade || modalMap[cod] || '',
              count: 0
            })
          }
          codModalMap.get(cod)!.count++
        })
        planFilterCodModais.forEach(cod => {
          if (!codModalMap.has(cod)) {
            if (planFilterPrazos.length > 0) return
            const mod = modalMap[cod] || ''
            const tipo = getTipoModal(mod)
            if (planFilterTipoModal.length === 0 || planFilterTipoModal.includes(tipo)) {
              codModalMap.set(cod, {
                cod,
                modalidade: mod,
                count: 0
              })
            }
          }
        })
        const availableCodModais = Array.from(codModalMap.values())
        availableCodModais.sort((a, b) => {
          const pA = getCodModalGroupPriority(a.cod, a.modalidade)
          const pB = getCodModalGroupPriority(b.cod, b.modalidade)
          if (pA !== pB) return pA - pB
          return a.cod.localeCompare(b.cod)
        })

        // Agrupamento dos modais para a barra de segmentação: Rodoviário, Courrier, ABA Vendas, ABA e Outros
        const groupedCodModais: { name: string; key: 'rodo' | 'courrier' | 'aba_vendas' | 'aba' | 'outros'; items: typeof availableCodModais }[] = [
          { name: 'Rodoviário', key: 'rodo', items: [] },
          { name: 'Courrier', key: 'courrier', items: [] },
          { name: 'ABA Vendas', key: 'aba_vendas', items: [] },
          { name: 'ABA', key: 'aba', items: [] },
          { name: 'Outros', key: 'outros', items: [] },
        ]
        availableCodModais.forEach(item => {
          const p = getCodModalGroupPriority(item.cod, item.modalidade)
          if (p === 1) groupedCodModais[0].items.push(item)
          else if (p === 2) groupedCodModais[1].items.push(item)
          else if (p === 3) groupedCodModais[2].items.push(item)
          else if (p === 4) groupedCodModais[3].items.push(item)
          else groupedCodModais[4].items.push(item)
        })
        const activeCodModalGroups = groupedCodModais.filter(g => g.items.length > 0)

        // Suporte a múltiplos termos / itens na Busca Rápida (separados por vírgula, ponto e vírgula, tab, quebra de linha ou espaço numérico)
        const rawSearch = planSearchTerm.trim()
        let searchTokens: string[] = []
        if (rawSearch) {
          if (/[,;\t\n\r]/.test(rawSearch)) {
            searchTokens = rawSearch.split(/[,;\t\n\r]+/).map(t => t.trim().toLowerCase()).filter(Boolean)
          } else if (/^\d+(\s+\d+)+$/.test(rawSearch)) {
            searchTokens = rawSearch.split(/\s+/).map(t => t.trim().toLowerCase()).filter(Boolean)
          } else {
            searchTokens = [rawSearch.toLowerCase()]
          }
        }

        const matchSearch = (r: any) => {
          if (searchTokens.length === 0) return true
          return searchTokens.some(term => {
            const matchDest = r.calc_destino && r.calc_destino.toLowerCase().includes(term)
            const matchReg = r.calc_regiao && r.calc_regiao.toLowerCase().includes(term)
            const matchPed = r.calc_ped && r.calc_ped.toLowerCase().includes(term)
            const matchLote = String(r.numlote || r.NUMLOTE || '').replace(/\.0+$/, '').toLowerCase().includes(term)
            const matchRota = String(r.descricaorota || r.DESCRICAOROTA || '').toLowerCase().includes(term)
            const matchFil = String(r.filentrega || r.FILENTREGA || '').toLowerCase().includes(term)
            const matchItem = String(r.item || r.ITEM || '').toLowerCase().includes(term)
            const matchDesc = String(r.descricao || r.DESCRICAO || '').toLowerCase().includes(term)
            const matchCep = String(r.cep_entrega || r.CEP_ENTREGA || '').replace(/\.0+$/, '').includes(term)
            const matchStatusPed = r.calc_status_pedido && r.calc_status_pedido.toLowerCase().includes(term)
            return matchDest || matchReg || matchPed || matchLote || matchRota || matchFil || matchItem || matchDesc || matchCep || matchStatusPed
          })
        }

        // ------------------------------------------------------------
        // Métricas e contagens para os cards de Faixa de Prazo (SLA)
        // Considerando os filtros ativos (exceto o próprio filtro de prazo)
        // ------------------------------------------------------------
        interface PrazoFaixaMetrics {
          pedidos: number
          pecas: number
          cubagem: number
        }

        const prazoMetrics: Record<string, PrazoFaixaMetrics> = {}
        const totalPrazosPedsSet = new Set<string>()
        let totalPrazosPecas = 0
        let totalPrazosCub = 0
        let totalPrazosItems = 0

        PRAZO_FAIXAS.forEach(f => {
          prazoMetrics[f] = { pedidos: 0, pecas: 0, cubagem: 0 }
        })

        PRAZO_FAIXAS.forEach(f => {
          const pedsSet = new Set<string>()
          let pecas = 0
          let cubagem = 0
          let countItems = 0
          enrichedBase.forEach(r => {
            if (r.calc_prazo !== f) return
            if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return
            if (planFilterDestinos.length > 0 && !planFilterDestinos.includes(r.calc_destino)) return
            if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return
            if (planFilterCodModais.length > 0 && !planFilterCodModais.includes(r.calc_codmodal)) return
            if (planFilterLinhas.length > 0 && !planFilterLinhas.includes(r.calc_linha)) return
            if (planFilterStatusPedido.length > 0 && !planFilterStatusPedido.includes(r.calc_status_pedido)) return
            if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return
            if (planFilterFllibfat.length > 0 && !planFilterFllibfat.includes(r.calc_fllibfat)) return
            if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return
            if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return
            if (planFilterStatusOp.length > 0) {
              const raw = String(r.calc_status_op || '').toUpperCase()
              const matchStatus = planFilterStatusOp.some(st => {
                if (st === 'EM CARTEIRA') return raw.includes('CARTEIRA')
                if (st === 'EM PROCESSO') return raw.includes('PROCESSO')
                return raw === st
              })
              if (!matchStatus) return
            }
            if (!matchSearch(r)) return
            if (r.calc_ped) pedsSet.add(r.calc_ped)
            pecas += Number(r.calc_qtd) || 0
            cubagem += Number(r.calc_cub) || 0
            countItems++
          })
          prazoMetrics[f] = {
            pedidos: pedsSet.size || countItems,
            pecas,
            cubagem
          }
        })

        // Métricas consolidadas para o card "Todos"
        enrichedBase.forEach(r => {
          if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return
          if (planFilterDestinos.length > 0 && !planFilterDestinos.includes(r.calc_destino)) return
          if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return
          if (planFilterCodModais.length > 0 && !planFilterCodModais.includes(r.calc_codmodal)) return
          if (planFilterLinhas.length > 0 && !planFilterLinhas.includes(r.calc_linha)) return
          if (planFilterStatusPedido.length > 0 && !planFilterStatusPedido.includes(r.calc_status_pedido)) return
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return
          if (planFilterFllibfat.length > 0 && !planFilterFllibfat.includes(r.calc_fllibfat)) return
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return
          if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return
          if (planFilterStatusOp.length > 0) {
            const raw = String(r.calc_status_op || '').toUpperCase()
            const matchStatus = planFilterStatusOp.some(st => {
              if (st === 'EM CARTEIRA') return raw.includes('CARTEIRA')
              if (st === 'EM PROCESSO') return raw.includes('PROCESSO')
              return raw === st
            })
            if (!matchStatus) return
          }
          if (!matchSearch(r)) return
          if (r.calc_ped) totalPrazosPedsSet.add(r.calc_ped)
          totalPrazosPecas += Number(r.calc_qtd) || 0
          totalPrazosCub += Number(r.calc_cub) || 0
          totalPrazosItems++
        })
        const totalPrazosMetrics: PrazoFaixaMetrics = {
          pedidos: totalPrazosPedsSet.size || totalPrazosItems,
          pecas: totalPrazosPecas,
          cubagem: totalPrazosCub
        }

        // Métricas filtradas para o card "Ag. Estoque" (identificação via API PCP status_id = 14,
        // mas contagem de PED / PÇS / M³ calculada sobre a base filtrada do Planejamento)
        const agEstPedsSet = new Set<string>()
        let agEstPecas = 0
        let agEstCub = 0
        let agEstItems = 0
        if (apiAguardEstoqueMetrics.pedsSet.size > 0) {
          enrichedBase.forEach(r => {
            const pNorm = String(r.calc_ped || '').replace(/\D/g, '').replace(/^0+(?=\d)/, '')
            if (!pNorm || !apiAguardEstoqueMetrics.pedsSet.has(pNorm)) return
            if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return
            if (planFilterDestinos.length > 0 && !planFilterDestinos.includes(r.calc_destino)) return
            if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return
            if (planFilterCodModais.length > 0 && !planFilterCodModais.includes(r.calc_codmodal)) return
            if (planFilterLinhas.length > 0 && !planFilterLinhas.includes(r.calc_linha)) return
            if (planFilterStatusPedido.length > 0 && !planFilterStatusPedido.includes(r.calc_status_pedido)) return
            if (planFilterRegionais.length > 0 && !planFilterRegionais.includes(r.calc_regional)) return
            if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return
            if (planFilterFllibfat.length > 0 && !planFilterFllibfat.includes(r.calc_fllibfat)) return
            if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return
            if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return
            if (planFilterStatusOp.length > 0) {
              const raw = String(r.calc_status_op || '').toUpperCase()
              const matchStatus = planFilterStatusOp.some(st => {
                if (st === 'EM CARTEIRA') return raw.includes('CARTEIRA')
                if (st === 'EM PROCESSO') return raw.includes('PROCESSO')
                return raw === st
              })
              if (!matchStatus) return
            }
            if (!matchSearch(r)) return
            if (r.calc_ped) agEstPedsSet.add(r.calc_ped)
            agEstPecas += Number(r.calc_qtd) || 0
            agEstCub += Number(r.calc_cub) || 0
            agEstItems++
          })
        }
        const aguardEstoqueCardMetrics: PrazoFaixaMetrics = {
          pedidos: agEstPedsSet.size || agEstItems,
          pecas: agEstPecas,
          cubagem: agEstCub,
        }

        const prazoCounts: Record<string, number> = {}
        PRAZO_FAIXAS.forEach(f => {
          prazoCounts[f] = prazoMetrics[f].pedidos
        })

        // Monitoramento permanente de lotes EM PROCESSO fora da Grade de Produção
        // (sempre avalia EM PROCESSO mesmo quando "Em Carteira" estiver marcado no topo)
        const normalizeLoteNum = (r: any) =>
          String(r.numlote || r.NUMLOTE || '')
            .replace(/\.0+$/, '')
            .trim()
        const isRowEmProcessoForaGrade = (r: any) => {
          const rawOp = String(r.calc_status_op || '').toUpperCase()
          if (!rawOp.includes('PROCESSO')) return false
          const lote = normalizeLoteNum(r)
          if (!lote || lote === '0' || lote === '-') return false
          return gradeLotesSet.size > 0 && !gradeLotesSet.has(lote)
        }

        const semGradeLotesForaSet = new Set<string>()
        const semGradeTotalLotesSet = new Set<string>()
        const semGradePedsSet = new Set<string>()
        let semGradePecas = 0
        let semGradeCub = 0
        let semGradeItems = 0

        enrichedBase.forEach(r => {
          const rawOp = String(r.calc_status_op || '').toUpperCase()
          if (!rawOp.includes('PROCESSO')) return
          if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return
          if (planFilterDestinos.length > 0 && !planFilterDestinos.includes(r.calc_destino)) return
          if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return
          if (planFilterCodModais.length > 0 && !planFilterCodModais.includes(r.calc_codmodal)) return
          if (planFilterLinhas.length > 0 && !planFilterLinhas.includes(r.calc_linha)) return
          if (planFilterStatusPedido.length > 0 && !planFilterStatusPedido.includes(r.calc_status_pedido)) return
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return
          if (planFilterFllibfat.length > 0 && !planFilterFllibfat.includes(r.calc_fllibfat)) return
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return
          if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return
          if (!matchSearch(r)) return

          const lote = normalizeLoteNum(r)
          if (!lote || lote === '0' || lote === '-') return
          semGradeTotalLotesSet.add(lote)
          if (gradeLotesSet.size > 0 && !gradeLotesSet.has(lote)) {
            semGradeLotesForaSet.add(lote)
            if (r.calc_ped) semGradePedsSet.add(r.calc_ped)
            semGradePecas += Number(r.calc_qtd) || 0
            semGradeCub += Number(r.calc_cub) || 0
            semGradeItems++
          }
        })

        const semGradeMetrics = {
          lotesFora: semGradeLotesForaSet.size,
          lotesForaList: Array.from(semGradeLotesForaSet),
          totalLotesProcesso: semGradeTotalLotesSet.size,
          pedidos: semGradePedsSet.size || semGradeItems,
          pecas: semGradePecas,
          cubagem: semGradeCub,
        }

        const enrichedFiltered = enrichedBase.filter(r => {
          if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return false
          if (planFilterDestinos.length > 0 && !planFilterDestinos.includes(r.calc_destino)) return false
          if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return false
          if (planFilterCodModais.length > 0 && !planFilterCodModais.includes(r.calc_codmodal)) return false
          if (planFilterLinhas.length > 0 && !planFilterLinhas.includes(r.calc_linha)) return false
          if (planFilterStatusPedido.length > 0 && !planFilterStatusPedido.includes(r.calc_status_pedido)) return false
          if (planFilterRegionais.length > 0 && !planFilterRegionais.includes(r.calc_regional)) return false
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return false
          if (planFilterFllibfat.length > 0 && !planFilterFllibfat.includes(r.calc_fllibfat)) return false
          if (planFilterPrazos.length > 0 && !planFilterPrazos.includes(r.calc_prazo)) return false
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return false
          if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return false
          if (planFilterAguardEstoque) {
            const pNorm = String(r.calc_ped || '').replace(/\D/g, '').replace(/^0+(?=\d)/, '')
            if (!pNorm || !apiAguardEstoqueMetrics.pedsSet.has(pNorm)) return false
          }
          if (planFilterForaGrade) {
            if (!isRowEmProcessoForaGrade(r)) return false
          } else if (planFilterStatusOp.length > 0) {
            const raw = String(r.calc_status_op || '').toUpperCase()
            const matchStatus = planFilterStatusOp.some(st => {
              if (st === 'EM CARTEIRA') return raw.includes('CARTEIRA')
              if (st === 'EM PROCESSO') return raw.includes('PROCESSO')
              return raw === st
            })
            if (!matchStatus) return false
          }
          if (!matchSearch(r)) return false
          return true
        })

        // Controle de visibilidade dinâmica das colunas conforme o filtro STATUS OPERAÇÃO
        const showCarteira = !planFilterForaGrade && (planFilterStatusOp.length === 0 || planFilterStatusOp.includes('EM CARTEIRA'))
        const showProcesso = planFilterForaGrade || planFilterStatusOp.length === 0 || planFilterStatusOp.includes('EM PROCESSO')

        // Base para a Visão Comparativa (aplica filtros ativos incluindo Status Operação quando filtrado)
        const enrichedForComparative = enrichedBase.filter(r => {
          if (planFilterRegioes.length > 0 && !planFilterRegioes.includes(r.calc_regiao)) return false
          if (planFilterDestinos.length > 0 && !planFilterDestinos.includes(r.calc_destino)) return false
          if (planFilterModalidades.length > 0 && !planFilterModalidades.includes(r.calc_modalidade)) return false
          if (planFilterCodModais.length > 0 && !planFilterCodModais.includes(r.calc_codmodal)) return false
          if (planFilterLinhas.length > 0 && !planFilterLinhas.includes(r.calc_linha)) return false
          if (planFilterStatusPedido.length > 0 && !planFilterStatusPedido.includes(r.calc_status_pedido)) return false
          if (planFilterRegionais.length > 0 && !planFilterRegionais.includes(r.calc_regional)) return false
          if (planFilterTipoModal.length > 0 && !planFilterTipoModal.includes(r.calc_tipo_modal)) return false
          if (planFilterFllibfat.length > 0 && !planFilterFllibfat.includes(r.calc_fllibfat)) return false
          if (planFilterPrazos.length > 0 && !planFilterPrazos.includes(r.calc_prazo)) return false
          if (planFilterCanal.length > 0 && !planFilterCanal.includes(r.calc_canal)) return false
          if (planFilterFrequencias.length > 0 && !(r.calc_frequencia || []).some((f: string) => planFilterFrequencias.includes(f))) return false
          if (planFilterAguardEstoque) {
            const pNorm = String(r.calc_ped || '').replace(/\D/g, '').replace(/^0+(?=\d)/, '')
            if (!pNorm || !apiAguardEstoqueMetrics.pedsSet.has(pNorm)) return false
          }
          if (planFilterForaGrade) {
            if (!isRowEmProcessoForaGrade(r)) return false
          } else if (planFilterStatusOp.length > 0) {
            const raw = String(r.calc_status_op || '').toUpperCase()
            const matchStatus = planFilterStatusOp.some(st => {
              if (st === 'EM CARTEIRA') return raw.includes('CARTEIRA')
              if (st === 'EM PROCESSO') return raw.includes('PROCESSO')
              return raw === st
            })
            if (!matchStatus) return false
          }
          if (!matchSearch(r)) return false
          return true
        })

        // Estrutura Hierárquica do Planejamento: Região -> Destino -> Status do Lote -> Modalidade -> Itens
        interface DestinoItemDetail {
          modalidade: string
          linha: string
          codmodal: string
          preventrega: string
          prazo?: string
          statusOperacao: string
          numlote: string
          numpedven: string
          item: string
          descricao: string
          quantidade: number
          cubagem: number
          valorTotal: number
          peso: number
        }

        interface ModalidadeGroup {
          modalidade: string // 'RODOVIARIO' | 'COURRIER' | 'ABA' | 'TRANSFERENCIA'
          pedidosSet: Set<string>
          pedidosCount: number
          quantidade: number
          cubagem: number
          valorTotal: number
          pesoTotal: number
          itens: DestinoItemDetail[]
        }

        interface StatusLoteGroup {
          status: string // 'EM CARTEIRA' | 'EM PROCESSO'
          pedidosSet: Set<string>
          pedidosCount: number
          quantidade: number
          cubagem: number
          valorTotal: number
          pesoTotal: number
          itens: DestinoItemDetail[]
          modalidades: ModalidadeGroup[]
        }

        interface DestinoSummary {
          destino: string
          pedidosSet: Set<string>
          pedidosCount: number
          quantidade: number
          cubagem: number
          valorTotal: number
          pesoTotal: number
          statusGroups: StatusLoteGroup[]
        }

        interface RegiaoGroup {
          regiao: string
          destinos: DestinoSummary[]
          totalPedidosSet: Set<string>
          totalPedidos: number
          totalQtd: number
          totalCub: number
          totalValor: number
          totalPeso: number
        }

        // Mapa de agrupamento: Regiao -> Destino -> Status -> Modalidade
        const groupsMap = new Map<string, Map<string, Map<string, Map<string, {
          pedidosSet: Set<string>
          quantidade: number
          cubagem: number
          valorTotal: number
          pesoTotal: number
          itens: DestinoItemDetail[]
        }>>>>()

        enrichedFiltered.forEach(row => {
          const reg = row.calc_regiao || 'INTERIOR'
          const dest = row.calc_destino || 'OUTROS'
          const mod = row.calc_modalidade || '-'
          // Normaliza status: 'EM CARTEIRA' ou 'EM PROCESSO'
          const rawSt = String(row.calc_status_op || row.status_operacao || row.STATUS_OPERACAO || '').toUpperCase().trim()
          const st = rawSt.includes('CARTEIRA') ? 'EM CARTEIRA' : (rawSt.includes('PROCESSO') ? 'EM PROCESSO' : (rawSt || 'EM CARTEIRA'))

          if (!groupsMap.has(reg)) groupsMap.set(reg, new Map())
          const regMap = groupsMap.get(reg)!

          if (!regMap.has(dest)) regMap.set(dest, new Map())
          const destMap = regMap.get(dest)!

          if (!destMap.has(st)) destMap.set(st, new Map())
          const stMap = destMap.get(st)!

          if (!stMap.has(mod)) {
            stMap.set(mod, {
              pedidosSet: new Set<string>(),
              quantidade: 0,
              cubagem: 0,
              valorTotal: 0,
              pesoTotal: 0,
              itens: []
            })
          }

          const modData = stMap.get(mod)!
          if (row.calc_ped) modData.pedidosSet.add(row.calc_ped)
          modData.quantidade += row.calc_qtd
          modData.cubagem += row.calc_cub
          modData.valorTotal += row.calc_vltotal
          modData.pesoTotal += row.calc_peso

          const itemCodUpper = String(row.calc_codmodal || row.codmodal || row.CODMODAL || '').trim().toUpperCase()
          const isAbaVendasItem = itemCodUpper === 'RET' || itemCodUpper === 'LEN' || itemCodUpper === 'RLE'

          modData.itens.push({
            modalidade: mod,
            linha: String(row.calc_linha || row.linha || row.LINHA || '-'),
            codmodal: formatItemCode(row.codmodal || row.CODMODAL || '-'),
            preventrega: String(row.preventrega || row.PREVENTREGA || ((row.calc_tipo_modal === 'Abastecimento' && !isAbaVendasItem) ? (row.dtpedido || row.DTPEDIDO) : '') || ''),
            prazo: row.calc_prazo,
            numlote: formatItemCode(row.numlote || row.NUMLOTE || '-'),
            statusOperacao: st,
            numpedven: String(row.numpedven || row.NUMPEDVEN || ''),
            item: formatItemCode(row.item || row.ITEM || ''),
            descricao: String(row.descricao || row.DESCRICAO || ''),
            quantidade: row.calc_qtd,
            cubagem: row.calc_cub,
            valorTotal: row.calc_vltotal,
            peso: row.calc_peso
          })
        })

        // Ordem preferencial das modalidades
        const modalPriority = ['RODOVIARIO', 'COURRIER', 'ABA', 'TRANSFERENCIA']
        const sortModalidades = (a: string, b: string) => {
          const idxA = modalPriority.indexOf(a)
          const idxB = modalPriority.indexOf(b)
          if (idxA !== -1 && idxB !== -1) return idxA - idxB
          if (idxA !== -1) return -1
          if (idxB !== -1) return 1
          return a.localeCompare(b)
        }

        // Ordem de status: EM CARTEIRA primeiro, depois EM PROCESSO
        const sortStatus = (a: string, b: string) => {
          if (a === 'EM CARTEIRA') return -1
          if (b === 'EM CARTEIRA') return 1
          return a.localeCompare(b)
        }

        // Ordem preferencial das regiões como no relatório do usuário
        const regiaoPriority = ['CAPITAL', 'METROPOLITANA', 'INTERIOR', 'ABASTECIMENTO CDs', '#N/D']
        const allPresentRegioes = Array.from(groupsMap.keys()).sort((a, b) => {
          const idxA = regiaoPriority.indexOf(a)
          const idxB = regiaoPriority.indexOf(b)
          if (idxA !== -1 && idxB !== -1) return idxA - idxB
          if (idxA !== -1) return -1
          if (idxB !== -1) return 1
          return a.localeCompare(b)
        })

        const regiaoGroups: RegiaoGroup[] = allPresentRegioes.map(reg => {
          const destMap = groupsMap.get(reg)!
          const destinos: DestinoSummary[] = Array.from(destMap.entries()).map(([destName, stMap]) => {
            const destPedidosSet = new Set<string>()
            let destQtd = 0
            let destCub = 0
            let destValor = 0
            let destPeso = 0

            const statusGroups: StatusLoteGroup[] = Array.from(stMap.entries())
              .sort(([a], [b]) => sortStatus(a, b))
              .map(([stName, modMap]) => {
                const stPedidosSet = new Set<string>()
                let stQtd = 0
                let stCub = 0
                let stValor = 0
                let stPeso = 0
                const stItens: DestinoItemDetail[] = []

                const modalidades: ModalidadeGroup[] = Array.from(modMap.entries())
                  .sort(([a], [b]) => sortModalidades(a, b))
                  .map(([modName, modData]) => {
                    modData.pedidosSet.forEach(p => {
                      stPedidosSet.add(p)
                      destPedidosSet.add(p)
                    })
                    stQtd += modData.quantidade
                    stCub += modData.cubagem
                    stValor += modData.valorTotal
                    stPeso += modData.pesoTotal

                    // Ordena os itens do menor vencimento para o maior dentro de cada modalidade
                    const sortedItens = [...modData.itens].sort((a, b) => {
                      const tA = parseDateOrPrazoToTimestamp(a.preventrega)
                      const tB = parseDateOrPrazoToTimestamp(b.preventrega)
                      if (tA !== tB) return tA - tB
                      return (a.numpedven || '').localeCompare(b.numpedven || '')
                    })

                    stItens.push(...sortedItens)

                    return {
                      modalidade: modName,
                      pedidosSet: modData.pedidosSet,
                      pedidosCount: modData.pedidosSet.size || 1,
                      quantidade: modData.quantidade,
                      cubagem: modData.cubagem,
                      valorTotal: modData.valorTotal,
                      pesoTotal: modData.pesoTotal,
                      itens: sortedItens
                    }
                  })

                destQtd += stQtd
                destCub += stCub
                destValor += stValor
                destPeso += stPeso

                return {
                  status: stName,
                  pedidosSet: stPedidosSet,
                  pedidosCount: stPedidosSet.size || 1,
                  quantidade: stQtd,
                  cubagem: stCub,
                  valorTotal: stValor,
                  pesoTotal: stPeso,
                  modalidades,
                  itens: stItens
                }
              })

            return {
              destino: destName,
              pedidosSet: destPedidosSet,
              pedidosCount: destPedidosSet.size || 1,
              quantidade: destQtd,
              cubagem: destCub,
              valorTotal: destValor,
              pesoTotal: destPeso,
              statusGroups
            }
          }).sort((a, b) => a.destino.localeCompare(b.destino))

          const totalPedidosSet = new Set<string>()
          let totalQtd = 0
          let totalCub = 0
          let totalValor = 0
          let totalPeso = 0

          destinos.forEach(d => {
            d.pedidosSet.forEach(p => totalPedidosSet.add(p))
            totalQtd += d.quantidade
            totalCub += d.cubagem
            totalValor += d.valorTotal
            totalPeso += d.pesoTotal
          })

          return {
            regiao: reg,
            destinos,
            totalPedidosSet,
            totalPedidos: totalPedidosSet.size || destinos.reduce((acc, d) => acc + d.pedidosCount, 0),
            totalQtd,
            totalCub,
            totalValor,
            totalPeso
          }
        })

        // Totais Gerais
        const geralPedidosSet = new Set<string>()
        let geralQtd = 0
        let geralCub = 0
        let geralValor = 0
        let geralPeso = 0

        regiaoGroups.forEach(g => {
          g.totalPedidosSet.forEach(p => geralPedidosSet.add(p))
          geralQtd += g.totalQtd
          geralCub += g.totalCub
          geralValor += g.totalValor
          geralPeso += g.totalPeso
        })
        const geralPedidos = geralPedidosSet.size || regiaoGroups.reduce((acc, g) => acc + g.totalPedidos, 0)

        // Helper para semáforo de cubagem conforme regra condicional:
        // 0 a 9: Vermelho | 10 a 16: Laranja | 17 a 1000+: Verde
        const renderCubSemaforo = (cub: number) => {
          let dotBg = '#22c55e' // verde (17 a 1000)
          if (cub < 10) {
            dotBg = '#ef4444' // vermelho (0 a 9)
          } else if (cub < 17) {
            dotBg = '#f59e0b' // laranja (10 a 16)
          } else {
            dotBg = '#22c55e' // verde (17 a 1000)
          }

          return (
            <span
              className="inline-block w-3.5 h-3.5 rounded-full shrink-0 shadow-inner"
              style={{
                backgroundColor: dotBg,
                border: '1px solid rgba(0,0,0,0.4)',
                boxShadow: 'inset 0 1px 2px rgba(255,255,255,0.6), 0 1px 2px rgba(0,0,0,0.4)'
              }}
            />
          )
        }

        // ------------------------------------------------------------
        // Cálculo da Visão Comparativa por Destino (Carteira vs Processo)
        // ------------------------------------------------------------
        interface ComparativeDestinoItem {
          destino: string
          regiao: string
          pedidosSet: Set<string>
          carteiraPedidosSet: Set<string>
          processoPedidosSet: Set<string>
          carteiraQtd: number
          carteiraCub: number
          processoQtd: number
          processoCub: number
          totalQtd: number
          totalCub: number
          totalValor: number
          totalPeso: number
        }

        const compDestMap = new Map<string, ComparativeDestinoItem>()
        const compGeralPedidosSet = new Set<string>()
        const compGeralCarteiraPedidosSet = new Set<string>()
        const compGeralProcessoPedidosSet = new Set<string>()

        enrichedForComparative.forEach(row => {
          const dest = row.calc_destino || 'OUTROS'
          const reg = row.calc_regiao || 'INTERIOR'
          const rawSt = String(row.calc_status_op || row.status_operacao || row.STATUS_OPERACAO || '').toUpperCase().trim()
          const isProcesso = rawSt.includes('PROCESSO')

          if (!compDestMap.has(dest)) {
            compDestMap.set(dest, {
              destino: dest,
              regiao: reg,
              pedidosSet: new Set<string>(),
              carteiraPedidosSet: new Set<string>(),
              processoPedidosSet: new Set<string>(),
              carteiraQtd: 0,
              carteiraCub: 0,
              processoQtd: 0,
              processoCub: 0,
              totalQtd: 0,
              totalCub: 0,
              totalValor: 0,
              totalPeso: 0
            })
          }

          const item = compDestMap.get(dest)!
          const qtd = row.calc_qtd || 0
          const cub = row.calc_cub || 0
          const vltotal = row.calc_vltotal || 0
          const peso = row.calc_peso || 0

          if (row.calc_ped) {
            item.pedidosSet.add(row.calc_ped)
            compGeralPedidosSet.add(row.calc_ped)
          }

          if (isProcesso) {
            item.processoQtd += qtd
            item.processoCub += cub
            if (row.calc_ped) {
              item.processoPedidosSet.add(row.calc_ped)
              compGeralProcessoPedidosSet.add(row.calc_ped)
            }
          } else {
            item.carteiraQtd += qtd
            item.carteiraCub += cub
            if (row.calc_ped) {
              item.carteiraPedidosSet.add(row.calc_ped)
              compGeralCarteiraPedidosSet.add(row.calc_ped)
            }
          }
          item.totalQtd += qtd
          item.totalCub += cub
          item.totalValor += vltotal
          item.totalPeso += peso
        })

        const effectiveCompSortField = (!showCarteira && (compSortField === 'carteiraPedidos' || compSortField === 'carteiraQtd' || compSortField === 'carteiraCub'))
          ? 'totalCub'
          : (!showProcesso && (compSortField === 'processoPedidos' || compSortField === 'processoQtd' || compSortField === 'processoCub'))
            ? 'totalCub'
            : compSortField

        const comparativeDestinos = Array.from(compDestMap.values()).sort((a, b) => {
          let diff = 0
          if (effectiveCompSortField === 'regiao') {
            diff = a.regiao.localeCompare(b.regiao)
          } else if (effectiveCompSortField === 'destino') {
            diff = a.destino.localeCompare(b.destino)
          } else if (effectiveCompSortField === 'carteiraPedidos') {
            diff = a.carteiraPedidosSet.size - b.carteiraPedidosSet.size
          } else if (effectiveCompSortField === 'processoPedidos') {
            diff = a.processoPedidosSet.size - b.processoPedidosSet.size
          } else if (effectiveCompSortField === 'totalPedidos') {
            diff = a.pedidosSet.size - b.pedidosSet.size
          } else {
            diff = (a[effectiveCompSortField] as number) - (b[effectiveCompSortField] as number)
          }
          return compSortAsc ? diff : -diff
        })

        const compTotals = {
          carteiraPedidos: compGeralCarteiraPedidosSet.size,
          carteiraQtd: comparativeDestinos.reduce((acc, d) => acc + d.carteiraQtd, 0),
          carteiraCub: comparativeDestinos.reduce((acc, d) => acc + d.carteiraCub, 0),
          processoPedidos: compGeralProcessoPedidosSet.size,
          processoQtd: comparativeDestinos.reduce((acc, d) => acc + d.processoQtd, 0),
          processoCub: comparativeDestinos.reduce((acc, d) => acc + d.processoCub, 0),
          totalQtd: comparativeDestinos.reduce((acc, d) => acc + d.totalQtd, 0),
          totalCub: comparativeDestinos.reduce((acc, d) => acc + d.totalCub, 0),
          totalValor: comparativeDestinos.reduce((acc, d) => acc + d.totalValor, 0),
          totalPeso: comparativeDestinos.reduce((acc, d) => acc + d.totalPeso, 0),
          totalPedidos: compGeralPedidosSet.size || comparativeDestinos.reduce((acc, d) => acc + d.pedidosSet.size, 0),
          carteiraPedidosList: Array.from(compGeralCarteiraPedidosSet)
        }

        // Agrupamento por Região para a Visão Comparativa
        const compRegiaoMap = new Map<string, typeof comparativeDestinos>()
        comparativeDestinos.forEach(d => {
          const reg = d.regiao || 'INTERIOR'
          if (!compRegiaoMap.has(reg)) {
            compRegiaoMap.set(reg, [])
          }
          compRegiaoMap.get(reg)!.push(d)
        })

        const compRegiaoGroups = Array.from(compRegiaoMap.entries())
          .sort(([regA], [regB]) => {
            if (effectiveCompSortField === 'regiao') {
              const diff = regA.localeCompare(regB)
              return compSortAsc ? diff : -diff
            }
            const idxA = regiaoPriority.indexOf(regA)
            const idxB = regiaoPriority.indexOf(regB)
            if (idxA !== -1 && idxB !== -1) return idxA - idxB
            if (idxA !== -1) return -1
            if (idxB !== -1) return 1
            return regA.localeCompare(regB)
          })
          .map(([regiao, destinos]) => {
            const regCarteiraPeds = new Set<string>()
            const regProcessoPeds = new Set<string>()
            const regAllPeds = new Set<string>()
            destinos.forEach(d => {
              d.carteiraPedidosSet.forEach(p => regCarteiraPeds.add(p))
              d.processoPedidosSet.forEach(p => regProcessoPeds.add(p))
              d.pedidosSet.forEach(p => regAllPeds.add(p))
            })
            return {
              regiao,
              destinos,
              carteiraPedidosList: Array.from(regCarteiraPeds),
              carteiraPedidos: regCarteiraPeds.size,
              processoPedidos: regProcessoPeds.size,
              totalPedidos: regAllPeds.size,
              carteiraQtd: destinos.reduce((acc, d) => acc + d.carteiraQtd, 0),
              carteiraCub: destinos.reduce((acc, d) => acc + d.carteiraCub, 0),
              processoQtd: destinos.reduce((acc, d) => acc + d.processoQtd, 0),
              processoCub: destinos.reduce((acc, d) => acc + d.processoCub, 0),
              totalQtd: destinos.reduce((acc, d) => acc + d.totalQtd, 0),
              totalCub: destinos.reduce((acc, d) => acc + d.totalCub, 0)
            }
          })

        // --------------------------------------------------------------------------
        // VISÃO 1 (PAINEL LATERAL): AGRUPAMENTO POR LINHA & PRODUTOS
        // (LINHA, IBM, ITEM, DESCRIÇÃO, QTD, CUBAGEM, VALOR$, PESO)
        // --------------------------------------------------------------------------
        interface LinhaItemSummary {
          ibm: string
          item: string
          descricao: string
          quantidade: number
          cubagem: number
          valorTotal: number
          peso: number
          pedidosSet: Set<string>
        }

        interface LinhaSummary {
          linha: string
          totalQtd: number
          totalCub: number
          totalValor: number
          totalPeso: number
          totalItens: number
          pedidosSet: Set<string>
          itens: LinhaItemSummary[]
        }

        const linhaMap = new Map<string, {
          totalQtd: number
          totalCub: number
          totalValor: number
          totalPeso: number
          pedidosSet: Set<string>
          itemsMap: Map<string, LinhaItemSummary>
        }>()

        enrichedFiltered.forEach(r => {
          const linha = String(r.calc_linha || r.linha || r.LINHA || 'OUTROS').trim() || 'OUTROS'
          if (!linhaMap.has(linha)) {
            linhaMap.set(linha, {
              totalQtd: 0,
              totalCub: 0,
              totalValor: 0,
              totalPeso: 0,
              pedidosSet: new Set<string>(),
              itemsMap: new Map<string, LinhaItemSummary>()
            })
          }

          const lData = linhaMap.get(linha)!
          lData.totalQtd += r.calc_qtd
          lData.totalCub += r.calc_cub
          lData.totalValor += r.calc_vltotal
          lData.totalPeso += r.calc_peso
          if (r.calc_ped) lData.pedidosSet.add(r.calc_ped)

          const itemCode = formatItemCode(r.item || r.ITEM || '-')
          const ibmCode = formatItemCode(r.ibm || r.IBM || '-')
          const itemDesc = String(r.descricao || r.DESCRICAO || '-')

          if (!lData.itemsMap.has(itemCode)) {
            lData.itemsMap.set(itemCode, {
              ibm: ibmCode,
              item: itemCode,
              descricao: itemDesc,
              quantidade: 0,
              cubagem: 0,
              valorTotal: 0,
              peso: 0,
              pedidosSet: new Set<string>()
            })
          }

          const itData = lData.itemsMap.get(itemCode)!
          if (itData.ibm === '-' && ibmCode !== '-') itData.ibm = ibmCode
          itData.quantidade += r.calc_qtd
          itData.cubagem += r.calc_cub
          itData.valorTotal += r.calc_vltotal
          itData.peso += r.calc_peso
          if (r.calc_ped) itData.pedidosSet.add(r.calc_ped)
        })

        const linhaSummaries: LinhaSummary[] = Array.from(linhaMap.entries()).map(([linha, data]) => {
          const itens = Array.from(data.itemsMap.values())
          itens.sort((a, b) => {
            let diff = 0
            switch (linhaSortKey) {
              case 'ibm':
                diff = a.ibm.localeCompare(b.ibm)
                break
              case 'item':
                diff = a.item.localeCompare(b.item)
                break
              case 'linha':
                diff = a.descricao.localeCompare(b.descricao)
                break
              case 'totalQtd':
                diff = a.quantidade - b.quantidade
                break
              case 'totalCub':
                diff = a.cubagem - b.cubagem
                break
              case 'totalValor':
                diff = a.valorTotal - b.valorTotal
                break
              case 'totalPeso':
                diff = a.peso - b.peso
                break
              default:
                diff = a.descricao.localeCompare(b.descricao)
                break
            }
            return linhaSortAsc ? diff : -diff
          })
          return {
            linha,
            totalQtd: data.totalQtd,
            totalCub: data.totalCub,
            totalValor: data.totalValor,
            totalPeso: data.totalPeso,
            totalItens: itens.length,
            pedidosSet: data.pedidosSet,
            itens
          }
        })

        linhaSummaries.sort((a, b) => {
          let diff = 0
          switch (linhaSortKey) {
            case 'linha':
              diff = a.linha.localeCompare(b.linha)
              break
            case 'ibm':
              const ibmA = a.itens.length > 0 ? a.itens[0].ibm : ''
              const ibmB = b.itens.length > 0 ? b.itens[0].ibm : ''
              diff = ibmA.localeCompare(ibmB)
              break
            case 'item':
              const itmA = a.itens.length > 0 ? a.itens[0].item : ''
              const itmB = b.itens.length > 0 ? b.itens[0].item : ''
              diff = itmA.localeCompare(itmB)
              break
            case 'totalQtd':
              diff = a.totalQtd - b.totalQtd
              break
            case 'totalCub':
              diff = a.totalCub - b.totalCub
              break
            case 'totalValor':
              diff = a.totalValor - b.totalValor
              break
            case 'totalPeso':
              diff = a.totalPeso - b.totalPeso
              break
          }
          return linhaSortAsc ? diff : -diff
        })

        const linhaTotals = {
          totalLinhas: linhaSummaries.length,
          totalItens: linhaSummaries.reduce((acc, l) => acc + l.totalItens, 0),
          totalQtd: linhaSummaries.reduce((acc, l) => acc + l.totalQtd, 0),
          totalCub: linhaSummaries.reduce((acc, l) => acc + l.totalCub, 0),
          totalValor: linhaSummaries.reduce((acc, l) => acc + l.totalValor, 0),
          totalPeso: linhaSummaries.reduce((acc, l) => acc + l.totalPeso, 0)
        }

        // Filtro de busca interna para Linhas/Produtos
        const prSearch = planRightSearch.toLowerCase().trim()
        const filteredLinhaSummaries = prSearch
          ? linhaSummaries
            .map(group => {
              const matchLinha = group.linha.toLowerCase().includes(prSearch)
              const matchingItens = group.itens.filter(
                it => it.item.toLowerCase().includes(prSearch) ||
                  it.ibm.toLowerCase().includes(prSearch) ||
                  it.descricao.toLowerCase().includes(prSearch)
              )
              if (matchLinha) return group
              if (matchingItens.length > 0) {
                return {
                  ...group,
                  itens: matchingItens,
                  totalItens: matchingItens.length
                }
              }
              return null
            })
            .filter(Boolean) as LinhaSummary[]
          : linhaSummaries

        // --------------------------------------------------------------------------
        // VISÃO 2 (PAINEL LATERAL): AGRUPAMENTO POR DATA DO PEDIDO OU PREV. ENTREGA
        // --------------------------------------------------------------------------
        const isGroupByPrev = dateGroupMode === 'prevEntrega'

        interface DateItemDetail {
          dateStr: string
          dateRaw: any
          dateTimestamp: number
          prazo: string
          carteiraPedidosSet: Set<string>
          carteiraQtd: number
          carteiraCub: number
          processoPedidosSet: Set<string>
          processoQtd: number
          processoCub: number
          totalPedidosSet: Set<string>
          totalQtd: number
          totalCub: number
        }

        interface DateGroupData {
          dateStr: string
          dateRaw: any
          dateTimestamp: number
          prazo: string
          itensMap: Map<string, DateItemDetail>
          carteiraPedidosSet: Set<string>
          carteiraQtd: number
          carteiraCub: number
          processoPedidosSet: Set<string>
          processoQtd: number
          processoCub: number
          totalPedidosSet: Set<string>
          totalQtd: number
          totalCub: number
        }

        const datePedidoGroupsMap = new Map<string, DateGroupData>()

        enrichedForComparative.forEach(r => {
          // Regra: Na visão Cruzamento Dt. Pedido x Previsão Entrega, não incluir os modais RET, LEN e RLE
          const codModal = String(r.codmodal || r.CODMODAL || '').trim().toUpperCase()
          const descModal = String(r.descricaomodal || r.DESCRICAOMODAL || '').trim().toUpperCase()
          if (
            codModal === 'RET' || codModal === 'LEN' || codModal === 'RLE' ||
            descModal === 'RET' || descModal === 'LEN' || descModal === 'RLE' ||
            descModal.startsWith('RET ') || descModal.startsWith('LEN ') || descModal.startsWith('RLE ')
          ) {
            return
          }

          const rawDtPed = r.dtpedido || r.DTPEDIDO
          const rawPrevEnt = r.preventrega || r.PREVENTREGA || (r.calc_tipo_modal === 'Abastecimento' ? (r.dtpedido || r.DTPEDIDO) : '')

          const dtPedStr = rawDtPed ? formatDateBR(rawDtPed) : '-'
          const prevEntStr = rawPrevEnt ? formatDateBR(rawPrevEnt) : '-'

          const primaryStr = isGroupByPrev ? prevEntStr : dtPedStr
          const primaryRaw = isGroupByPrev ? rawPrevEnt : rawDtPed
          const secondaryStr = isGroupByPrev ? dtPedStr : prevEntStr
          const secondaryRaw = isGroupByPrev ? rawDtPed : rawPrevEnt

          if (!datePedidoGroupsMap.has(primaryStr)) {
            datePedidoGroupsMap.set(primaryStr, {
              dateStr: primaryStr,
              dateRaw: primaryRaw,
              dateTimestamp: parseDateOrPrazoToTimestamp(primaryRaw),
              prazo: isGroupByPrev ? String(r.calc_prazo || '') : '',
              itensMap: new Map(),
              carteiraPedidosSet: new Set(),
              carteiraQtd: 0,
              carteiraCub: 0,
              processoPedidosSet: new Set(),
              processoQtd: 0,
              processoCub: 0,
              totalPedidosSet: new Set(),
              totalQtd: 0,
              totalCub: 0
            })
          }

          const grp = datePedidoGroupsMap.get(primaryStr)!
          if (isGroupByPrev && !grp.prazo && r.calc_prazo) {
            grp.prazo = String(r.calc_prazo)
          }

          if (!grp.itensMap.has(secondaryStr)) {
            grp.itensMap.set(secondaryStr, {
              dateStr: secondaryStr,
              dateRaw: secondaryRaw,
              dateTimestamp: parseDateOrPrazoToTimestamp(secondaryRaw),
              prazo: !isGroupByPrev ? String(r.calc_prazo || '') : '',
              carteiraPedidosSet: new Set(),
              carteiraQtd: 0,
              carteiraCub: 0,
              processoPedidosSet: new Set(),
              processoQtd: 0,
              processoCub: 0,
              totalPedidosSet: new Set(),
              totalQtd: 0,
              totalCub: 0
            })
          }

          const itm = grp.itensMap.get(secondaryStr)!
          if (!isGroupByPrev && !itm.prazo && r.calc_prazo) {
            itm.prazo = String(r.calc_prazo)
          }
          const rawSt = String(r.calc_status_op || '').toUpperCase()
          const isProcesso = rawSt.includes('PROCESSO')

          if (isProcesso) {
            if (r.calc_ped) {
              grp.processoPedidosSet.add(r.calc_ped)
              itm.processoPedidosSet.add(r.calc_ped)
            }
            grp.processoQtd += r.calc_qtd
            grp.processoCub += r.calc_cub
            itm.processoQtd += r.calc_qtd
            itm.processoCub += r.calc_cub
          } else {
            if (r.calc_ped) {
              grp.carteiraPedidosSet.add(r.calc_ped)
              itm.carteiraPedidosSet.add(r.calc_ped)
            }
            grp.carteiraQtd += r.calc_qtd
            grp.carteiraCub += r.calc_cub
            itm.carteiraQtd += r.calc_qtd
            itm.carteiraCub += r.calc_cub
          }

          if (r.calc_ped) {
            grp.totalPedidosSet.add(r.calc_ped)
            itm.totalPedidosSet.add(r.calc_ped)
          }
          grp.totalQtd += r.calc_qtd
          grp.totalCub += r.calc_cub
          itm.totalQtd += r.calc_qtd
          itm.totalCub += r.calc_cub
        })

        interface FormattedDateDetail {
          dateStr: string
          dateRaw: any
          dateTimestamp: number
          prazo: string
          carteiraPedidosCount: number
          carteiraQtd: number
          carteiraCub: number
          processoPedidosCount: number
          processoQtd: number
          processoCub: number
          totalPedidosCount: number
          totalQtd: number
          totalCub: number
        }

        interface FormattedDateGroup {
          dateStr: string
          dateRaw: any
          dateTimestamp: number
          prazo: string
          carteiraPedidosCount: number
          carteiraQtd: number
          carteiraCub: number
          processoPedidosCount: number
          processoQtd: number
          processoCub: number
          totalPedidosCount: number
          totalQtd: number
          totalCub: number
          itens: FormattedDateDetail[]
        }

        const dateTotals = {
          carteiraPedidosSet: new Set<string>(),
          carteiraQtd: 0,
          carteiraCub: 0,
          processoPedidosSet: new Set<string>(),
          processoQtd: 0,
          processoCub: 0,
          totalPedidosSet: new Set<string>(),
          totalQtd: 0,
          totalCub: 0,
          totalPrevisoes: 0
        }

        datePedidoGroupsMap.forEach(grp => {
          grp.carteiraPedidosSet.forEach(p => dateTotals.carteiraPedidosSet.add(p))
          dateTotals.carteiraQtd += grp.carteiraQtd
          dateTotals.carteiraCub += grp.carteiraCub

          grp.processoPedidosSet.forEach(p => dateTotals.processoPedidosSet.add(p))
          dateTotals.processoQtd += grp.processoQtd
          dateTotals.processoCub += grp.processoCub

          grp.totalPedidosSet.forEach(p => dateTotals.totalPedidosSet.add(p))
          dateTotals.totalQtd += grp.totalQtd
          dateTotals.totalCub += grp.totalCub
          dateTotals.totalPrevisoes += grp.itensMap.size
        })

        const effectiveDateSortKey = (!showCarteira && (dateSortKey === 'carteiraPedidos' || dateSortKey === 'carteiraQtd' || dateSortKey === 'carteiraCub'))
          ? 'totalQtd'
          : (!showProcesso && (dateSortKey === 'processoPedidos' || dateSortKey === 'processoQtd' || dateSortKey === 'processoCub'))
            ? 'totalQtd'
            : dateSortKey

        const sortedDateGroups: FormattedDateGroup[] = Array.from(datePedidoGroupsMap.values()).map(grp => {
          const itens: FormattedDateDetail[] = Array.from(grp.itensMap.values()).map(it => ({
            dateStr: it.dateStr,
            dateRaw: it.dateRaw,
            dateTimestamp: it.dateTimestamp,
            prazo: it.prazo,
            carteiraPedidosCount: it.carteiraPedidosSet.size,
            carteiraQtd: it.carteiraQtd,
            carteiraCub: it.carteiraCub,
            processoPedidosCount: it.processoPedidosSet.size,
            processoQtd: it.processoQtd,
            processoCub: it.processoCub,
            totalPedidosCount: it.totalPedidosSet.size,
            totalQtd: it.totalQtd,
            totalCub: it.totalCub
          }))

          itens.sort((a, b) => {
            // Quando ordenando pela coluna principal do agrupamento, mantém os filhos em ordem natural:
            // - Modo Dt. Pedido -> filhos (Prev. Entrega) sempre da menor data para a maior
            // - Modo Prev. Entrega -> filhos (Dt. Pedido) da maior data para a menor
            if (effectiveDateSortKey === 'dtPedido' && !isGroupByPrev) {
              return a.dateTimestamp - b.dateTimestamp
            }
            if (effectiveDateSortKey === 'prevEntrega' && isGroupByPrev) {
              return b.dateTimestamp - a.dateTimestamp
            }
            let diff = 0
            switch (effectiveDateSortKey) {
              case 'dtPedido':
              case 'prevEntrega':
                diff = a.dateTimestamp - b.dateTimestamp
                break
              case 'carteiraPedidos':
                diff = a.carteiraPedidosCount - b.carteiraPedidosCount
                break
              case 'carteiraQtd':
                diff = a.carteiraQtd - b.carteiraQtd
                break
              case 'carteiraCub':
                diff = a.carteiraCub - b.carteiraCub
                break
              case 'processoPedidos':
                diff = a.processoPedidosCount - b.processoPedidosCount
                break
              case 'processoQtd':
                diff = a.processoQtd - b.processoQtd
                break
              case 'processoCub':
                diff = a.processoCub - b.processoCub
                break
              case 'totalPedidos':
                diff = a.totalPedidosCount - b.totalPedidosCount
                break
              case 'totalQtd':
                diff = a.totalQtd - b.totalQtd
                break
              case 'totalCub':
                diff = a.totalCub - b.totalCub
                break
              default:
                diff = a.dateTimestamp - b.dateTimestamp
                break
            }
            return dateSortAsc ? diff : -diff
          })

          return {
            dateStr: grp.dateStr,
            dateRaw: grp.dateRaw,
            dateTimestamp: grp.dateTimestamp,
            prazo: grp.prazo,
            carteiraPedidosCount: grp.carteiraPedidosSet.size,
            carteiraQtd: grp.carteiraQtd,
            carteiraCub: grp.carteiraCub,
            processoPedidosCount: grp.processoPedidosSet.size,
            processoQtd: grp.processoQtd,
            processoCub: grp.processoCub,
            totalPedidosCount: grp.totalPedidosSet.size,
            totalQtd: grp.totalQtd,
            totalCub: grp.totalCub,
            itens
          }
        })

        sortedDateGroups.sort((a, b) => {
          let diff = 0
          switch (effectiveDateSortKey) {
            case 'dtPedido':
              if (!isGroupByPrev) {
                diff = a.dateTimestamp - b.dateTimestamp
              } else {
                const minA = a.itens.length > 0 ? a.itens[0].dateTimestamp : 0
                const minB = b.itens.length > 0 ? b.itens[0].dateTimestamp : 0
                diff = minA - minB
              }
              break
            case 'prevEntrega':
              if (isGroupByPrev) {
                diff = a.dateTimestamp - b.dateTimestamp
              } else {
                const minA = a.itens.length > 0 ? a.itens[0].dateTimestamp : 0
                const minB = b.itens.length > 0 ? b.itens[0].dateTimestamp : 0
                diff = minA - minB
              }
              break
            case 'carteiraPedidos':
              diff = a.carteiraPedidosCount - b.carteiraPedidosCount
              break
            case 'carteiraQtd':
              diff = a.carteiraQtd - b.carteiraQtd
              break
            case 'carteiraCub':
              diff = a.carteiraCub - b.carteiraCub
              break
            case 'processoPedidos':
              diff = a.processoPedidosCount - b.processoPedidosCount
              break
            case 'processoQtd':
              diff = a.processoQtd - b.processoQtd
              break
            case 'processoCub':
              diff = a.processoCub - b.processoCub
              break
            case 'totalPedidos':
              diff = a.totalPedidosCount - b.totalPedidosCount
              break
            case 'totalQtd':
              diff = a.totalQtd - b.totalQtd
              break
            case 'totalCub':
              diff = a.totalCub - b.totalCub
              break
          }
          return dateSortAsc ? diff : -diff
        })

        // Filtro de busca interna para Datas
        const filteredDateGroups = prSearch
          ? sortedDateGroups
              .map(group => {
                const matchPrimary = group.dateStr.toLowerCase().includes(prSearch)
                const matchingItens = group.itens.filter(it => it.dateStr.toLowerCase().includes(prSearch))
                if (matchPrimary) return group
                if (matchingItens.length > 0) {
                  return {
                    ...group,
                    itens: matchingItens
                  }
                }
                return null
              })
              .filter((g): g is FormattedDateGroup => g !== null)
          : sortedDateGroups

        // ------------------------------------------------------------
        // CÁLCULOS DA VISÃO 4: AGING X MODALIDADE / DESTINO (CARTEIRA X PROCESSO)
        // ------------------------------------------------------------
        // CÁLCULOS DA VISÃO 2: AGING X MODALIDADE / AGING POR DESTINO
        // Matriz Completa de Aging: Cruzamento de Prazos x Categorias
        // Alternância Dinâmica entre Pedidos (PED), Peças (PÇS) e Cubagem (m³)
        // Alternância Dinâmica entre Modalidade e Destino
        // Colunas no formato operacional oficial: Vencido, Erro, D0, D1, D2, D3, D4, D5, D6, D7, D+
        // Regra de Prazo:
        // - Vendas: Prazo Cliente (PREVENTREGA) -> Vencido, Erro, D0..D7, D+
        // - Abastecimento: Aging do Pedido (DTPEDIDO) -> D0..D7, D+
        // ------------------------------------------------------------
        const agingCols = ['Vencido', 'Bloqueado', 'Erro', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D+']

        interface AgingItemAccumulator {
          chavePrincipal: string
          chaveSecundaria: string
          values: Map<string, number>
          total: number
          pedsSets: Map<string, Set<string>>
          totalPeds: Set<string>
          atrasoVal: number
          atrasoPeds: Set<string>
          atrasoByCol: Map<string, number>
          atrasoPedsByCol: Map<string, Set<string>>
          atrasoReasons: Map<string, number>
          atrasoRows: AbaAtrasoDetailRow[]
        }

        const agingCarteiraMap = new Map<string, AgingItemAccumulator>()
        const agingProcessoMap = new Map<string, AgingItemAccumulator>()
        const agingCarteiraDestinoMap = new Map<string, Map<string, { values: Map<string, number>, total: number, pedsSets: Map<string, Set<string>>, totalPeds: Set<string>, atrasoVal: number, atrasoPeds: Set<string>, atrasoByCol: Map<string, number>, atrasoPedsByCol: Map<string, Set<string>>, atrasoReasons: Map<string, number>, atrasoRows: AbaAtrasoDetailRow[] }>>()
        const agingProcessoDestinoMap = new Map<string, Map<string, { values: Map<string, number>, total: number, pedsSets: Map<string, Set<string>>, totalPeds: Set<string>, atrasoVal: number, atrasoPeds: Set<string>, atrasoByCol: Map<string, number>, atrasoPedsByCol: Map<string, Set<string>>, atrasoReasons: Map<string, number>, atrasoRows: AbaAtrasoDetailRow[] }>>()

        enrichedForComparative.forEach(r => {
          const codModal = String(r.codmodal || r.CODMODAL || '-').trim()
          const descModal = String(r.descricaomodal || r.DESCRICAOMODAL || r.calc_modalidade || r.modalidade || 'OUTROS').trim()
          const codModalUpper = codModal.toUpperCase()
          const descModalUpper = descModal.toUpperCase()

          // Se o usuário não filtrou modalidade explicitamente, ignorar RET, LEN e RLE para alinhamento com a matriz
          if (
            planFilterModalidades.length === 0 && (
              codModalUpper === 'RET' || codModalUpper === 'LEN' || codModalUpper === 'RLE' ||
              descModalUpper === 'RET' || descModalUpper === 'LEN' || descModalUpper === 'RLE' ||
              descModalUpper.startsWith('RET ') || descModalUpper.startsWith('LEN ') || descModalUpper.startsWith('RLE ')
            )
          ) {
            return
          }

          // Prazo oficial calculado pelo helper getPrazoFaixa (Vendas = Prazo Cliente PREVENTREGA, ABA = Aging DTPEDIDO)
          const colKey = (r.calc_prazo && agingCols.includes(r.calc_prazo)) ? r.calc_prazo : 'D+'
          const rawSt = String(r.calc_status_op || r.status_operacao || r.STATUS_OPERACAO || '').toUpperCase().trim()
          const isProcesso = rawSt.includes('PROCESSO')
          const metricVal = agingMetric === 'cubagem' ? (Number(r.calc_cub) || 0) : (Number(r.calc_qtd) || 0)
          const pedId = String(r.calc_ped || r.numpedven || r.NUMPEDVEN || r.pedido || r.PEDIDO || '').trim()

          const atrasoEval = evaluateAbaAtraso({
            dtPedido: r.dtpedido || r.DTPEDIDO,
            codmodal: codModal,
            descricaomodal: descModal,
            modalidade: String(r.calc_modalidade || r.modalidade || ''),
            isAbaFlag: r.calc_tipo_modal === 'Abastecimento' || String(r.calc_modalidade || '').toUpperCase() === 'ABA',
            frequencia: Array.isArray(r.calc_frequencia) ? r.calc_frequencia : [],
            refDate: opRefDate,
            config: abaAtrasoConfig,
          })

          const buildDetailRow = (): AbaAtrasoDetailRow => {
            const dtRaw = String(r.dtpedido || r.DTPEDIDO || '').trim()
            const dtMatch = dtRaw.match(/^(\d{4})-(\d{2})-(\d{2})/)
            const dtFmt = dtMatch ? `${dtMatch[3]}/${dtMatch[2]}/${dtMatch[1]}` : dtRaw
            return {
              pedido: pedId,
              colKey,
              dtPedido: dtFmt,
              codmodal: codModal,
              descModal,
              destino: String(r.calc_destino || 'OUTROS').trim() || 'OUTROS',
              regiao: (String(r.calc_regiao || '').trim().toUpperCase()) || 'OUTROS',
              regra: atrasoEval.ruleLabel || 'ABA',
              motivo: atrasoEval.reason || atrasoEval.ruleLabel || 'Atraso',
              qtd: Number(r.calc_qtd) || 0,
              cub: Number(r.calc_cub) || 0,
              frequencia: Array.isArray(r.calc_frequencia) ? r.calc_frequencia : [],
              statusOp: isProcesso ? 'EM PROCESSO' : 'EM CARTEIRA',
            }
          }

          if (agingGroupBy === 'modalidade') {
            const chavePrincipal = descModal || 'OUTROS'
            const chaveSecundaria = codModal || '-'
            const targetMap = isProcesso ? agingProcessoMap : agingCarteiraMap
            const itemKey = `${chavePrincipal}__${chaveSecundaria}`

            if (!targetMap.has(itemKey)) {
              targetMap.set(itemKey, {
                chavePrincipal,
                chaveSecundaria,
                values: new Map<string, number>(),
                total: 0,
                pedsSets: new Map<string, Set<string>>(),
                totalPeds: new Set<string>(),
                atrasoVal: 0,
                atrasoPeds: new Set<string>(),
                atrasoByCol: new Map<string, number>(),
                atrasoPedsByCol: new Map<string, Set<string>>(),
                atrasoReasons: new Map<string, number>(),
                atrasoRows: [],
              })
            }

            const acc = targetMap.get(itemKey)!
            acc.values.set(colKey, (acc.values.get(colKey) || 0) + metricVal)
            acc.total += metricVal
            if (pedId) {
              if (!acc.pedsSets.has(colKey)) acc.pedsSets.set(colKey, new Set())
              acc.pedsSets.get(colKey)!.add(pedId)
              acc.totalPeds.add(pedId)
            }
            if (atrasoEval.isAtraso) {
              acc.atrasoVal += metricVal
              acc.atrasoByCol.set(colKey, (acc.atrasoByCol.get(colKey) || 0) + metricVal)
              if (pedId) {
                acc.atrasoPeds.add(pedId)
                if (!acc.atrasoPedsByCol.has(colKey)) acc.atrasoPedsByCol.set(colKey, new Set())
                acc.atrasoPedsByCol.get(colKey)!.add(pedId)
              }
              const rKey = atrasoEval.reason || atrasoEval.ruleLabel || 'Atraso'
              acc.atrasoReasons.set(rKey, (acc.atrasoReasons.get(rKey) || 0) + 1)
              acc.atrasoRows.push(buildDetailRow())
            }
          } else {
            // Modo Destino: agrupamento hierárquico Região -> Destinos
            const rawReg = String(r.calc_regiao || '').trim().toUpperCase()
            const regiao = (rawReg && rawReg !== '-') ? rawReg : 'OUTROS'
            const destino = String(r.calc_destino || 'OUTROS').trim() || 'OUTROS'
            const targetDestMap = isProcesso ? agingProcessoDestinoMap : agingCarteiraDestinoMap

            if (!targetDestMap.has(regiao)) {
              targetDestMap.set(regiao, new Map())
            }
            const regMap = targetDestMap.get(regiao)!
            if (!regMap.has(destino)) {
              regMap.set(destino, {
                values: new Map<string, number>(),
                total: 0,
                pedsSets: new Map<string, Set<string>>(),
                totalPeds: new Set<string>(),
                atrasoVal: 0,
                atrasoPeds: new Set<string>(),
                atrasoByCol: new Map<string, number>(),
                atrasoPedsByCol: new Map<string, Set<string>>(),
                atrasoReasons: new Map<string, number>(),
                atrasoRows: [],
              })
            }
            const destAcc = regMap.get(destino)!
            destAcc.values.set(colKey, (destAcc.values.get(colKey) || 0) + metricVal)
            destAcc.total += metricVal
            if (pedId) {
              if (!destAcc.pedsSets.has(colKey)) destAcc.pedsSets.set(colKey, new Set())
              destAcc.pedsSets.get(colKey)!.add(pedId)
              destAcc.totalPeds.add(pedId)
            }
            if (atrasoEval.isAtraso) {
              destAcc.atrasoVal += metricVal
              destAcc.atrasoByCol.set(colKey, (destAcc.atrasoByCol.get(colKey) || 0) + metricVal)
              if (pedId) {
                destAcc.atrasoPeds.add(pedId)
                if (!destAcc.atrasoPedsByCol.has(colKey)) destAcc.atrasoPedsByCol.set(colKey, new Set())
                destAcc.atrasoPedsByCol.get(colKey)!.add(pedId)
              }
              const rKey = atrasoEval.reason || atrasoEval.ruleLabel || 'Atraso'
              destAcc.atrasoReasons.set(rKey, (destAcc.atrasoReasons.get(rKey) || 0) + 1)
              destAcc.atrasoRows.push(buildDetailRow())
            }
          }
        })

        // Se a métrica selecionada for PEDIDOS, substitui os valores pelo tamanho dos conjuntos de pedidos únicos
        if (agingMetric === 'pedidos') {
          agingCarteiraMap.forEach(acc => {
            acc.total = acc.totalPeds.size
            acc.atrasoVal = acc.atrasoPeds.size
            agingCols.forEach(col => {
              acc.values.set(col, acc.pedsSets.get(col)?.size || 0)
              acc.atrasoByCol.set(col, acc.atrasoPedsByCol.get(col)?.size || 0)
            })
          })
          agingProcessoMap.forEach(acc => {
            acc.total = acc.totalPeds.size
            acc.atrasoVal = acc.atrasoPeds.size
            agingCols.forEach(col => {
              acc.values.set(col, acc.pedsSets.get(col)?.size || 0)
              acc.atrasoByCol.set(col, acc.atrasoPedsByCol.get(col)?.size || 0)
            })
          })
          agingCarteiraDestinoMap.forEach(destMap => {
            destMap.forEach(destAcc => {
              destAcc.total = destAcc.totalPeds.size
              destAcc.atrasoVal = destAcc.atrasoPeds.size
              agingCols.forEach(col => {
                destAcc.values.set(col, destAcc.pedsSets.get(col)?.size || 0)
                destAcc.atrasoByCol.set(col, destAcc.atrasoPedsByCol.get(col)?.size || 0)
              })
            })
          })
          agingProcessoDestinoMap.forEach(destMap => {
            destMap.forEach(destAcc => {
              destAcc.total = destAcc.totalPeds.size
              destAcc.atrasoVal = destAcc.atrasoPeds.size
              agingCols.forEach(col => {
                destAcc.values.set(col, destAcc.pedsSets.get(col)?.size || 0)
                destAcc.atrasoByCol.set(col, destAcc.atrasoPedsByCol.get(col)?.size || 0)
              })
            })
          })
        }

        // Filtro de busca interna + filtro opcional "Só Atraso"
        const termAging = agingSearch.trim().toLowerCase()
        const filterAgingRow = (item: AgingItemAccumulator) => {
          if (agingOnlyAtraso && item.atrasoVal <= 0) return false
          if (!termAging) return true
          return item.chavePrincipal.toLowerCase().includes(termAging) || item.chaveSecundaria.toLowerCase().includes(termAging)
        }

        // Listas ordenadas para modo Modalidade com suporte a classificação
        const sortModalList = (list: AgingItemAccumulator[]) => {
          return list.sort((a, b) => {
            if (agingSortField === 'regiao') {
              return agingSortAsc ? a.chavePrincipal.localeCompare(b.chavePrincipal) : b.chavePrincipal.localeCompare(a.chavePrincipal)
            }
            if (agingSortField === 'destino') {
              return agingSortAsc ? a.chaveSecundaria.localeCompare(b.chaveSecundaria) : b.chaveSecundaria.localeCompare(a.chaveSecundaria)
            }
            if (agingSortField === 'total') {
              return agingSortAsc ? a.total - b.total : b.total - a.total
            }
            return b.total - a.total
          })
        }

        const agingCarteiraList = sortModalList(Array.from(agingCarteiraMap.values()).filter(filterAgingRow))
        const agingProcessoList = sortModalList(Array.from(agingProcessoMap.values()).filter(filterAgingRow))

        // Agrupamentos hierárquicos para modo Destino (Região -> Destinos)
        interface AgingDestinoItem {
          destino: string
          regiao: string
          values: Map<string, number>
          total: number
          pedsSets?: Map<string, Set<string>>
          totalPeds?: Set<string>
          atrasoVal: number
          atrasoPeds?: Set<string>
          atrasoByCol?: Map<string, number>
          atrasoPedsByCol?: Map<string, Set<string>>
          atrasoReasons?: Map<string, number>
          atrasoRows?: AbaAtrasoDetailRow[]
        }

        interface AgingRegiaoGroup {
          regiao: string
          destinos: AgingDestinoItem[]
          subtotals: Map<string, number>
          total: number
          atrasoTotal: number
        }

        const buildDestinoGroups = (sourceMap: Map<string, Map<string, { values: Map<string, number>, total: number, pedsSets: Map<string, Set<string>>, totalPeds: Set<string>, atrasoVal: number, atrasoPeds: Set<string>, atrasoByCol: Map<string, number>, atrasoPedsByCol: Map<string, Set<string>>, atrasoReasons: Map<string, number>, atrasoRows: AbaAtrasoDetailRow[] }>>): AgingRegiaoGroup[] => {
          const groups: AgingRegiaoGroup[] = []
          sourceMap.forEach((destMap, regiao) => {
            const destinos: AgingDestinoItem[] = []
            destMap.forEach((data, destino) => {
              if (agingOnlyAtraso && data.atrasoVal <= 0) return
              if (
                !termAging ||
                destino.toLowerCase().includes(termAging) ||
                regiao.toLowerCase().includes(termAging)
              ) {
                destinos.push({
                  destino,
                  regiao,
                  values: data.values,
                  total: data.total,
                  pedsSets: data.pedsSets,
                  totalPeds: data.totalPeds,
                  atrasoVal: data.atrasoVal,
                  atrasoPeds: data.atrasoPeds,
                  atrasoByCol: data.atrasoByCol,
                  atrasoPedsByCol: data.atrasoPedsByCol,
                  atrasoReasons: data.atrasoReasons,
                  atrasoRows: data.atrasoRows,
                })
              }
            })

            if (destinos.length > 0) {
              // Ordenação dos destinos dentro da região
              destinos.sort((a, b) => {
                if (agingSortField === 'destino') {
                  return agingSortAsc ? a.destino.localeCompare(b.destino) : b.destino.localeCompare(a.destino)
                }
                if (agingSortField === 'total') {
                  return agingSortAsc ? a.total - b.total : b.total - a.total
                }
                if (agingDestinoSortMode === 'alfabetica') {
                  return a.destino.localeCompare(b.destino)
                }
                return b.total - a.total
              })

              const subtotals = new Map<string, number>()
              let groupTotal = 0
              let groupAtrasoTotal = 0
              if (agingMetric === 'pedidos') {
                const regColPeds = new Map<string, Set<string>>()
                const regAllPeds = new Set<string>()
                const regAtrasoPeds = new Set<string>()
                destinos.forEach(d => {
                  if (d.totalPeds) d.totalPeds.forEach(p => regAllPeds.add(p))
                  if (d.atrasoPeds) d.atrasoPeds.forEach(p => regAtrasoPeds.add(p))
                  if (d.pedsSets) {
                    d.pedsSets.forEach((set, col) => {
                      if (!regColPeds.has(col)) regColPeds.set(col, new Set())
                      set.forEach(p => regColPeds.get(col)!.add(p))
                    })
                  }
                })
                agingCols.forEach(col => {
                  subtotals.set(col, regColPeds.get(col)?.size || 0)
                })
                groupTotal = regAllPeds.size
                groupAtrasoTotal = regAtrasoPeds.size
              } else {
                destinos.forEach(d => {
                  agingCols.forEach(col => {
                    const v = d.values.get(col) || 0
                    subtotals.set(col, (subtotals.get(col) || 0) + v)
                  })
                  groupTotal += d.total
                  groupAtrasoTotal += d.atrasoVal
                })
              }
              groups.push({
                regiao,
                destinos,
                subtotals,
                total: groupTotal,
                atrasoTotal: groupAtrasoTotal,
              })
            }
          })

          // Ordenação dos grupos de Região
          groups.sort((a, b) => {
            if (agingSortField === 'regiao') {
              return agingSortAsc ? a.regiao.localeCompare(b.regiao) : b.regiao.localeCompare(a.regiao)
            }
            if (agingSortField === 'total') {
              return agingSortAsc ? a.total - b.total : b.total - a.total
            }

            if (agingRegiaoSortMode === 'volume') {
              return b.total - a.total
            }
            if (agingRegiaoSortMode === 'alfabetica') {
              return a.regiao.localeCompare(b.regiao)
            }
            if (agingRegiaoSortMode === 'custom') {
              const idxA = agingCustomRegiaoOrder.indexOf(a.regiao)
              const idxB = agingCustomRegiaoOrder.indexOf(b.regiao)
              if (idxA !== -1 && idxB !== -1) return idxA - idxB
              if (idxA !== -1) return -1
              if (idxB !== -1) return 1
              return a.regiao.localeCompare(b.regiao)
            }

            // Modo 'padrao': CAPITAL -> METROPOLITANA -> INTERIOR -> ABASTECIMENTO CDs -> OUTROS
            const priority = ['CAPITAL', 'METROPOLITANA', 'INTERIOR', 'ABASTECIMENTO CDs', 'OUTROS']
            const idxA = priority.indexOf(a.regiao)
            const idxB = priority.indexOf(b.regiao)
            if (idxA !== -1 && idxB !== -1) return idxA - idxB
            if (idxA !== -1) return -1
            if (idxB !== -1) return 1
            return a.regiao.localeCompare(b.regiao)
          })
          return groups
        }

        const agingCarteiraRegiaoGroups = buildDestinoGroups(agingCarteiraDestinoMap)
        const agingProcessoRegiaoGroups = buildDestinoGroups(agingProcessoDestinoMap)

        const agingCarteiraDestinosCount = agingCarteiraRegiaoGroups.reduce((acc, g) => acc + g.destinos.length, 0)
        const agingProcessoDestinosCount = agingProcessoRegiaoGroups.reduce((acc, g) => acc + g.destinos.length, 0)

        // Subtotais por aging
        const agingCarteiraSubtotals = new Map<string, number>()
        let agingCarteiraGrandTotal = 0
        let agingCarteiraAtrasoTotal = 0
        if (agingMetric === 'pedidos') {
          const cartColPeds = new Map<string, Set<string>>()
          const cartAllPeds = new Set<string>()
          const cartAtrasoPeds = new Set<string>()
          if (agingGroupBy === 'modalidade') {
            agingCarteiraList.forEach(item => {
              item.totalPeds?.forEach(p => cartAllPeds.add(p))
              item.atrasoPeds?.forEach(p => cartAtrasoPeds.add(p))
              item.pedsSets?.forEach((set, col) => {
                if (!cartColPeds.has(col)) cartColPeds.set(col, new Set())
                set.forEach(p => cartColPeds.get(col)!.add(p))
              })
            })
          } else {
            agingCarteiraRegiaoGroups.forEach(g => {
              g.destinos.forEach(d => {
                d.totalPeds?.forEach(p => cartAllPeds.add(p))
                d.atrasoPeds?.forEach(p => cartAtrasoPeds.add(p))
                d.pedsSets?.forEach((set, col) => {
                  if (!cartColPeds.has(col)) cartColPeds.set(col, new Set())
                  set.forEach(p => cartColPeds.get(col)!.add(p))
                })
              })
            })
          }
          agingCols.forEach(col => {
            agingCarteiraSubtotals.set(col, cartColPeds.get(col)?.size || 0)
          })
          agingCarteiraGrandTotal = cartAllPeds.size
          agingCarteiraAtrasoTotal = cartAtrasoPeds.size
        } else {
          if (agingGroupBy === 'modalidade') {
            agingCarteiraList.forEach(item => {
              agingCols.forEach(col => {
                const v = item.values.get(col) || 0
                agingCarteiraSubtotals.set(col, (agingCarteiraSubtotals.get(col) || 0) + v)
              })
              agingCarteiraGrandTotal += item.total
              agingCarteiraAtrasoTotal += item.atrasoVal
            })
          } else {
            agingCarteiraRegiaoGroups.forEach(g => {
              agingCols.forEach(col => {
                const v = g.subtotals.get(col) || 0
                agingCarteiraSubtotals.set(col, (agingCarteiraSubtotals.get(col) || 0) + v)
              })
              agingCarteiraGrandTotal += g.total
              agingCarteiraAtrasoTotal += g.atrasoTotal
            })
          }
        }

        const agingProcessoSubtotals = new Map<string, number>()
        let agingProcessoGrandTotal = 0
        let agingProcessoAtrasoTotal = 0
        if (agingMetric === 'pedidos') {
          const procColPeds = new Map<string, Set<string>>()
          const procAllPeds = new Set<string>()
          const procAtrasoPeds = new Set<string>()
          if (agingGroupBy === 'modalidade') {
            agingProcessoList.forEach(item => {
              item.totalPeds?.forEach(p => procAllPeds.add(p))
              item.atrasoPeds?.forEach(p => procAtrasoPeds.add(p))
              item.pedsSets?.forEach((set, col) => {
                if (!procColPeds.has(col)) procColPeds.set(col, new Set())
                set.forEach(p => procColPeds.get(col)!.add(p))
              })
            })
          } else {
            agingProcessoRegiaoGroups.forEach(g => {
              g.destinos.forEach(d => {
                d.totalPeds?.forEach(p => procAllPeds.add(p))
                d.atrasoPeds?.forEach(p => procAtrasoPeds.add(p))
                d.pedsSets?.forEach((set, col) => {
                  if (!procColPeds.has(col)) procColPeds.set(col, new Set())
                  set.forEach(p => procColPeds.get(col)!.add(p))
                })
              })
            })
          }
          agingCols.forEach(col => {
            agingProcessoSubtotals.set(col, procColPeds.get(col)?.size || 0)
          })
          agingProcessoGrandTotal = procAllPeds.size
          agingProcessoAtrasoTotal = procAtrasoPeds.size
        } else {
          if (agingGroupBy === 'modalidade') {
            agingProcessoList.forEach(item => {
              agingCols.forEach(col => {
                const v = item.values.get(col) || 0
                agingProcessoSubtotals.set(col, (agingProcessoSubtotals.get(col) || 0) + v)
              })
              agingProcessoGrandTotal += item.total
              agingProcessoAtrasoTotal += item.atrasoVal
            })
          } else {
            agingProcessoRegiaoGroups.forEach(g => {
              agingCols.forEach(col => {
                const v = g.subtotals.get(col) || 0
                agingProcessoSubtotals.set(col, (agingProcessoSubtotals.get(col) || 0) + v)
              })
              agingProcessoGrandTotal += g.total
              agingProcessoAtrasoTotal += g.atrasoTotal
            })
          }
        }

        const agingTotalGeralPorCol = new Map<string, number>()
        let agingTotalConsolidadoGeral = 0
        let agingTotalConsolidadoAtraso = 0
        if (agingMetric === 'pedidos') {
          const allColPeds = new Map<string, Set<string>>()
          const allPeds = new Set<string>()
          const allAtrasoPeds = new Set<string>()
          const allItems = agingGroupBy === 'modalidade'
            ? [...agingCarteiraList, ...agingProcessoList]
            : [...agingCarteiraRegiaoGroups.flatMap(g => g.destinos), ...agingProcessoRegiaoGroups.flatMap(g => g.destinos)]
          allItems.forEach(item => {
            item.totalPeds?.forEach(p => allPeds.add(p))
            item.atrasoPeds?.forEach(p => allAtrasoPeds.add(p))
            item.pedsSets?.forEach((set, col) => {
              if (!allColPeds.has(col)) allColPeds.set(col, new Set())
              set.forEach(p => allColPeds.get(col)!.add(p))
            })
          })
          agingCols.forEach(col => {
            agingTotalGeralPorCol.set(col, allColPeds.get(col)?.size || 0)
          })
          agingTotalConsolidadoGeral = allPeds.size
          agingTotalConsolidadoAtraso = allAtrasoPeds.size
        } else {
          agingCols.forEach(col => {
            const cVal = agingCarteiraSubtotals.get(col) || 0
            const pVal = agingProcessoSubtotals.get(col) || 0
            agingTotalGeralPorCol.set(col, cVal + pVal)
          })
          agingTotalConsolidadoGeral = agingCarteiraGrandTotal + agingProcessoGrandTotal
          agingTotalConsolidadoAtraso = agingCarteiraAtrasoTotal + agingProcessoAtrasoTotal
        }

        const formatAgingVal = (v: number | undefined | null) => {
          if (!v || v <= 0) return ''
          return agingMetric !== 'cubagem'
            ? Math.round(v).toLocaleString('pt-BR')
            : v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
        }

        const openAtrasoDetailFor = (
          title: string,
          subtitle: string,
          valuesMap: Map<string, number>,
          atrasoByColMap: Map<string, number> | undefined,
          rows: AbaAtrasoDetailRow[] | undefined,
          initialCol: string | null = null
        ) => {
          if (!rows || rows.length === 0) return
          const totalsByCol: Record<string, number> = {}
          const atrasoByCol: Record<string, number> = {}
          agingCols.forEach(c => {
            totalsByCol[c] = valuesMap.get(c) || 0
            atrasoByCol[c] = atrasoByColMap?.get(c) || 0
          })
          setAbaAtrasoDetail({
            title,
            subtitle,
            initialCol,
            agingCols,
            totalsByCol,
            atrasoByCol,
            metric: agingMetric,
            rows,
          })
        }

        const buildAtrasoTooltip = (reasons?: Map<string, number>) => {
          if (!reasons || reasons.size === 0) return 'Sem atraso pela regra ABA/Transf'
          return Array.from(reasons.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([label, cnt]) => `${label} (${cnt}x)`)
            .join('\n')
        }

        // ------------------------------------------------------------
        // CÁLCULOS DA VISÃO 3: PAINEL OPERACIONAL POR MODALIDADE
        // ------------------------------------------------------------
        type OpModalKey = 'ABA' | 'VENDAS' | 'COURRIER' | 'TRANSFERENCIA'
        const opModalOrder: OpModalKey[] = ['ABA', 'VENDAS', 'COURRIER', 'TRANSFERENCIA']

        interface OpModalAccumulator {
          pedidosSet: Set<string>
          pecas: number
          vol: number
          valor: number
        }

        const opModalDataMap: Record<OpModalKey, { carteira: OpModalAccumulator; processo: OpModalAccumulator }> = {
          ABA: {
            carteira: { pedidosSet: new Set(), pecas: 0, vol: 0, valor: 0 },
            processo: { pedidosSet: new Set(), pecas: 0, vol: 0, valor: 0 }
          },
          VENDAS: {
            carteira: { pedidosSet: new Set(), pecas: 0, vol: 0, valor: 0 },
            processo: { pedidosSet: new Set(), pecas: 0, vol: 0, valor: 0 }
          },
          COURRIER: {
            carteira: { pedidosSet: new Set(), pecas: 0, vol: 0, valor: 0 },
            processo: { pedidosSet: new Set(), pecas: 0, vol: 0, valor: 0 }
          },
          TRANSFERENCIA: {
            carteira: { pedidosSet: new Set(), pecas: 0, vol: 0, valor: 0 },
            processo: { pedidosSet: new Set(), pecas: 0, vol: 0, valor: 0 }
          }
        }

        const opAtrasoVendaPedidosSet = new Set<string>()
        let opAtrasoAbaPecas = 0

        // Coleta de pedidos vencidos de Venda (Opção 1: engloba VENDAS + COURRIER, respeitando filtro de faturamento se ativo)
        enrichedBase.forEach(r => {
          const mod = String(r.calc_modalidade || r.modalidade || '').toUpperCase()
          const cod = String(r.codmodal || r.CODMODAL || '').toUpperCase()
          const desc = String(r.descricaomodal || r.DESCRICAOMODAL || '').toUpperCase()
          const raw = `${mod} ${desc} ${cod}`
          const isAba = raw.includes('ABA')
          const isTransf = raw.includes('TRANSF') || raw.includes('DIF') || raw.includes('MUL') || raw.includes('RTY') || raw.includes('RYR') || raw.includes('BAL')
          const isVenda = (!isAba && !isTransf) || r.calc_tipo_modal === 'Venda'

          const fllibfatVal = String(r.calc_fllibfat || r.fllibfat || '').trim().toUpperCase()
          const matchesFllibfat = planFilterFllibfat.length === 0 || planFilterFllibfat.includes(fllibfatVal)

          const ped = String(r.calc_ped || r.numpedven || r.NUMPEDVEN || '').trim()
          if (isVenda && r.calc_prazo === 'Vencido' && ped && matchesFllibfat) {
            opAtrasoVendaPedidosSet.add(ped)
          }
        })

        enrichedBase
          .filter(r => String(r.calc_fllibfat || r.fllibfat || '').trim().toUpperCase() === 'S')
          .forEach(r => {
            const mod = String(r.calc_modalidade || r.modalidade || '').toUpperCase()
            const cod = String(r.codmodal || r.CODMODAL || '').toUpperCase()
            const desc = String(r.descricaomodal || r.DESCRICAOMODAL || '').toUpperCase()
            const raw = `${mod} ${desc} ${cod}`

            const isRetLenRle =
              cod === 'RET' || cod === 'LEN' || cod === 'RLE' ||
              desc.includes('RET') || desc.includes('LEN') || desc.includes('RLE') ||
              mod.includes('RET') || mod.includes('LEN') || mod.includes('RLE')

            let cat: OpModalKey = 'VENDAS'
            if (isRetLenRle || raw.includes('ABA')) {
              cat = 'ABA'
            } else if (raw.includes('COUR') || raw.includes('SEDEX') || raw.includes('RDP') || raw.includes('ESE') || raw.includes('CD0') || raw.includes('CBK')) {
              cat = 'COURRIER'
            } else if (raw.includes('TRANSF') || raw.includes('DIF') || raw.includes('MUL') || raw.includes('RTY') || raw.includes('RYR') || raw.includes('BAL')) {
              cat = 'TRANSFERENCIA'
            } else {
              cat = 'VENDAS'
            }

          const statusOp = String(r.calc_status_op || '').toUpperCase()
          const isProc = statusOp.includes('PROCESSO')
          const isCart = statusOp.includes('CARTEIRA') || (!isProc)

          const ped = String(r.calc_ped || r.numpedven || r.NUMPEDVEN || '').trim()
          const qtd = Number(r.calc_qtd) || 0
          const vol = Number(r.calc_cub) || 0
          const vlr = Number(r.calc_vltotal) || 0

          if (isProc) {
            if (ped) opModalDataMap[cat].processo.pedidosSet.add(ped)
            opModalDataMap[cat].processo.pecas += qtd
            opModalDataMap[cat].processo.vol += vol
            opModalDataMap[cat].processo.valor += vlr
          } else if (isCart) {
            if (ped) opModalDataMap[cat].carteira.pedidosSet.add(ped)
            opModalDataMap[cat].carteira.pecas += qtd
            opModalDataMap[cat].carteira.vol += vol
            opModalDataMap[cat].carteira.valor += vlr
          }

          // Atraso Fat ABA: Peças com pedidos de Abastecimento acima de 7 dias (calc_prazo === 'D+'), sem contar RET, LEN e RLE
          if (cat === 'ABA' && !isRetLenRle && (r.calc_prazo === 'D+' || r.faixa_dias_reduzida === 'D+')) {
            opAtrasoAbaPecas += qtd
          }
        })

        const opCapacidadeSoma = (capacidadeAbaM3 || 440) + (capacidadeVendaM3 || 400)
        const capGeral = opCapacidadeSoma > 0 ? opCapacidadeSoma : 1055

        const opRows = opModalOrder.map(cat => {
          const cart = opModalDataMap[cat].carteira
          const proc = opModalDataMap[cat].processo
          const allPeds = new Set([...cart.pedidosSet, ...proc.pedidosSet])
          const totalPecas = cart.pecas + proc.pecas
          const totalVol = cart.vol + proc.vol
          const totalValor = cart.valor + proc.valor

          // Cálculo dos Dias com base na Capacidade Geral (opCapacidadeSoma):
          // Cart = Vol em carteira / Cap Geral | Proc = Vol em processo / Cap Geral | Geral = Cart + Proc
          const diasCarteira = capGeral > 0 ? (cart.vol / capGeral) : 0
          const diasProcesso = capGeral > 0 ? (proc.vol / capGeral) : 0
          const diasGeral = diasCarteira + diasProcesso

          return {
            categoria: cat,
            carteira: {
              pedidos: cart.pedidosSet.size,
              pecas: cart.pecas,
              vol: cart.vol,
              valor: cart.valor
            },
            processo: {
              pedidos: proc.pedidosSet.size,
              pecas: proc.pecas,
              vol: proc.vol,
              valor: proc.valor
            },
            consolidado: {
              pedidos: allPeds.size,
              pecas: totalPecas,
              vol: totalVol,
              valor: totalValor
            },
            dias: {
              carteira: diasCarteira,
              processo: diasProcesso,
              geral: diasGeral
            }
          }
        })

        const opCartPedsTotal = new Set<string>()
        const opProcPedsTotal = new Set<string>()
        const opConsPedsTotal = new Set<string>()
        let opTotalCartPecas = 0, opTotalCartVol = 0, opTotalCartValor = 0
        let opTotalProcPecas = 0, opTotalProcVol = 0, opTotalProcValor = 0
        let opTotalConsPecas = 0, opTotalConsVol = 0, opTotalConsValor = 0

        opRows.forEach(row => {
          const rawCart = opModalDataMap[row.categoria].carteira
          const rawProc = opModalDataMap[row.categoria].processo
          rawCart.pedidosSet.forEach(p => { opCartPedsTotal.add(p); opConsPedsTotal.add(p); })
          rawProc.pedidosSet.forEach(p => { opProcPedsTotal.add(p); opConsPedsTotal.add(p); })

          opTotalCartPecas += row.carteira.pecas
          opTotalCartVol += row.carteira.vol
          opTotalCartValor += row.carteira.valor

          opTotalProcPecas += row.processo.pecas
          opTotalProcVol += row.processo.vol
          opTotalProcValor += row.processo.valor

          opTotalConsPecas += row.consolidado.pecas
          opTotalConsVol += row.consolidado.vol
          opTotalConsValor += row.consolidado.valor
        })

        const opPctCarteira = opTotalConsValor > 0 ? (opTotalCartValor / opTotalConsValor) * 100 : 0
        const opPctProcesso = opTotalConsValor > 0 ? (opTotalProcValor / opTotalConsValor) * 100 : 0
        const opPctMeta = metaFaturamento > 0 ? (opTotalConsValor / metaFaturamento) * 100 : 0
        const opSaldoMeta = opTotalConsValor - metaFaturamento

        // Valores filtrados pela segmentação dos botões no cabeçalho (Vendas / ABA)
        let opValoresCart = 0
        let opValoresProc = 0
        if (opFiltroValores.includes('VENDAS')) {
          opValoresCart += opModalDataMap['VENDAS'].carteira.valor
          opValoresProc += opModalDataMap['VENDAS'].processo.valor
        }
        if (opFiltroValores.includes('ABA')) {
          opValoresCart += opModalDataMap['ABA'].carteira.valor
          opValoresProc += opModalDataMap['ABA'].processo.valor
        }
        if (!opFiltroValores.includes('VENDAS') && !opFiltroValores.includes('ABA')) {
          opValoresCart = opTotalCartValor
          opValoresProc = opTotalProcValor
        }

        const opValoresCons = opValoresCart + opValoresProc
        const opValoresPctCarteira = opValoresCons > 0 ? (opValoresCart / opValoresCons) * 100 : 0
        const opValoresPctProcesso = opValoresCons > 0 ? (opValoresProc / opValoresCons) * 100 : 0
        const opValoresPctMeta = metaFaturamento > 0 ? (opValoresCons / metaFaturamento) * 100 : 0
        const opValoresSaldoMeta = opValoresCons - metaFaturamento

        const opTotalDiasCarteira = opRows.reduce((acc, r) => acc + r.dias.carteira, 0)
        const opTotalDiasProcesso = opRows.reduce((acc, r) => acc + r.dias.processo, 0)
        const opTotalDiasGeral = opTotalDiasCarteira + opTotalDiasProcesso

        const opVolumeExtra = Math.max(0, opTotalConsVol - opCapacidadeSoma)

        return (
          <div className="space-y-4">
            {/* ------------------------------------------------------------ */}
            {/* FAIXA HORIZONTAL DEDICADA ÀS SEGMENTAÇÕES DE DADOS (CARD)    */}
            {/* ------------------------------------------------------------ */}
            <div className="bg-white rounded-3xl border border-blue-100/90 p-4 sm:p-5 shadow-[0_10px_35px_rgba(0,50,150,0.06)] space-y-3.5 relative overflow-visible z-30">
              {/* Marca d'Água / Fundo Futurista: Mapa de Rotas Conectadas & Slogan */}
              <div className="absolute top-0 right-0 bottom-0 w-[420px] pointer-events-none select-none overflow-hidden rounded-r-3xl hidden xl:flex flex-col justify-between items-end p-5 pr-6 z-0">
                <svg viewBox="0 0 400 150" className="w-full h-auto opacity-20">
                  <g fill="#0284c7">
                    <circle cx="80" cy="50" r="14" opacity="0.3" />
                    <circle cx="110" cy="75" r="18" opacity="0.4" />
                    <circle cx="160" cy="45" r="12" opacity="0.3" />
                    <circle cx="210" cy="65" r="22" opacity="0.35" />
                    <circle cx="270" cy="45" r="26" opacity="0.4" />
                    <circle cx="340" cy="80" r="12" opacity="0.3" />
                  </g>
                  <path d="M 80 50 Q 150 10 210 65" fill="none" stroke="#0066ff" strokeWidth="1.8" strokeDasharray="4 2" />
                  <path d="M 110 75 Q 190 20 270 45" fill="none" stroke="#06b6d4" strokeWidth="2" />
                  <path d="M 210 65 Q 280 25 340 80" fill="none" stroke="#0066ff" strokeWidth="1.5" strokeDasharray="3 3" />
                  <circle cx="80" cy="50" r="3" fill="#0066ff" />
                  <circle cx="110" cy="75" r="4" fill="#06b6d4" />
                  <circle cx="210" cy="65" r="4.5" fill="#0066ff" />
                  <circle cx="270" cy="45" r="4" fill="#06b6d4" />
                  <circle cx="340" cy="80" r="3" fill="#0066ff" />
                </svg>

                <div className="text-right z-10 -mt-2">
                  <p className="text-[12px] font-black text-slate-800 leading-tight">
                    Planejamento inteligente.
                  </p>
                  <p className="text-[12px] font-black text-slate-800 leading-tight">
                    Uma logística conectada com o futuro.
                  </p>
                  <div className="w-48 h-1 ml-auto mt-1 rounded-full bg-gradient-to-r from-cyan-400 via-blue-500 to-amber-400 shadow-xs" />
                </div>
              </div>

              {/* Sincronizador de itens filtrados para o menu superior */}
              <PlanningCountSync count={enrichedFiltered.length} onSync={setActivePlanningCount} />

              {/* Seção Superior: Cards Executivos de Slicers + Filtros de Busca + KPIs de Resumo */}
              <div className="flex flex-col gap-3 pt-1 pb-1 relative z-20 w-full">
                {/* 1. Slicers Rápidos em Cards Executivos (Status da Venda, Categoria, Segmentação) */}
                <div className="flex flex-wrap items-stretch gap-3 w-fit max-w-full">
                  {/* CARD 1: STATUS DA VENDA */}
                  <div className="w-full sm:w-auto flex-initial bg-white rounded-2xl border border-slate-200/90 shadow-md overflow-hidden flex flex-col justify-between">
                      {/* Header */}
                      <div className="bg-gradient-to-r from-[#081e4b] via-[#0d2763] to-[#143775] px-3.5 py-2 flex items-center justify-between text-white border-b border-blue-900/40">
                        <div className="flex items-center gap-2">
                          <Filter size={14} className="text-cyan-400" />
                          <span className="text-xs font-black tracking-wide text-white">Status da Venda</span>
                        </div>
                        <span className="text-[10px] font-medium text-slate-200/90 bg-white/10 px-2 py-0.5 rounded-full border border-white/15 flex items-center gap-1 shadow-2xs">
                          <span>Selecione os status desejados</span>
                          <Info size={10} className="text-slate-300" />
                        </span>
                      </div>

                      {/* Body */}
                      <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-around">
                        {/* 1ª Linha: Liberação de Faturamento (FLLIBFAT) */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setPlanFilterFllibfat([])}
                            className={`flex items-center gap-1 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${planFilterFllibfat.length === 0
                              ? 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 border-transparent ring-2 ring-blue-300'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                          >
                            <Check size={12} className={planFilterFllibfat.length === 0 ? 'text-white' : 'hidden'} />
                            <span>Todos</span>
                          </button>

                          {[
                            { id: 'S', label: 'Liberado', icon: Zap, activeColor: 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 ring-2 ring-blue-300' },
                            { id: 'N', label: 'Bloqueado', icon: Ban, activeColor: 'bg-slate-800 text-white shadow-md shadow-slate-900/30 ring-2 ring-slate-400' }
                          ].map(item => {
                            const isSelected = planFilterFllibfat.includes(item.id)
                            const IconComponent = item.icon
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setPlanFilterFllibfat(prev =>
                                    prev.includes(item.id)
                                      ? prev.filter(t => t !== item.id)
                                      : [...prev, item.id]
                                  )
                                }}
                                className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${isSelected
                                  ? `${item.activeColor} border-transparent`
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                              >
                                <IconComponent size={12} className={isSelected ? 'text-white' : 'text-slate-600'} />
                                <span>{item.label}</span>
                              </button>
                            )
                          })}

                          {planFilterFllibfat.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPlanFilterFllibfat([])}
                              className="inline-flex items-center gap-1 text-[10.5px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer ml-1 select-none"
                            >
                              <Trash2 size={11} />
                              <span>Limpar</span>
                            </button>
                          )}
                        </div>

                        {/* 2ª Linha: Status Operação */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setPlanFilterStatusOp([])}
                            className={`flex items-center gap-1 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${planFilterStatusOp.length === 0
                              ? 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 border-transparent ring-2 ring-blue-300'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                          >
                            <ClipboardList size={12} className={planFilterStatusOp.length === 0 ? 'text-white' : 'text-slate-500'} />
                            <span>Todos</span>
                          </button>

                          {[
                            { id: 'EM CARTEIRA', label: 'Em Carteira', icon: Briefcase, activeColor: 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 ring-2 ring-blue-300' },
                            { id: 'EM PROCESSO', label: 'Em Processo', icon: Settings, activeColor: 'bg-amber-600 text-white shadow-md shadow-amber-500/30 ring-2 ring-amber-300' }
                          ].map(item => {
                            const isSelected = planFilterStatusOp.includes(item.id)
                            const IconComponent = item.icon
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setPlanFilterStatusOp(prev =>
                                    prev.includes(item.id)
                                      ? prev.filter(t => t !== item.id)
                                      : [...prev, item.id]
                                  )
                                }}
                                className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${isSelected
                                  ? `${item.activeColor} border-transparent`
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                              >
                                <IconComponent size={12} className={isSelected ? 'text-white' : 'text-slate-600'} />
                                <span>{item.label}</span>
                              </button>
                            )
                          })}

                          {planFilterStatusOp.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPlanFilterStatusOp([])}
                              className="inline-flex items-center gap-1 text-[10.5px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer ml-1 select-none"
                            >
                              <Trash2 size={11} />
                              <span>Limpar</span>
                            </button>
                          )}
                        </div>

                        {/* 3ª Linha: Tipo Pedido */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setPlanFilterTipoModal([])}
                            className={`px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${planFilterTipoModal.length === 0
                              ? 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 border-transparent ring-2 ring-blue-300'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                          >
                            Todos
                          </button>

                          {[
                            { id: 'Venda', label: 'Venda', badge: 'RO/COU', icon: ShoppingCart, activeColor: 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 ring-2 ring-blue-300' },
                            { id: 'Abastecimento', label: 'Aba', badge: 'ABA', icon: Fuel, activeColor: 'bg-emerald-600 text-white shadow-md shadow-emerald-500/30 ring-2 ring-emerald-300' },
                            { id: 'Tranfs', label: 'Tranfs', badge: 'TRF', icon: Truck, activeColor: 'bg-purple-600 text-white shadow-md shadow-purple-500/30 ring-2 ring-purple-300' }
                          ].map(item => {
                            const isSelected = planFilterTipoModal.includes(item.id)
                            const IconComponent = item.icon
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setPlanFilterTipoModal(prev =>
                                    prev.includes(item.id)
                                      ? prev.filter(t => t !== item.id)
                                      : [...prev, item.id]
                                  )
                                }}
                                className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${isSelected
                                  ? `${item.activeColor} border-transparent`
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                              >
                                <IconComponent size={12} className={isSelected ? 'text-white' : 'text-slate-600'} />
                                <span>{item.label}</span>
                                <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-mono ${isSelected ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-500'
                                  }`}>
                                  {item.badge}
                                </span>
                              </button>
                            )
                          })}

                          {planFilterTipoModal.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPlanFilterTipoModal([])}
                              className="inline-flex items-center gap-1 text-[10.5px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer ml-1 select-none"
                            >
                              <Trash2 size={11} />
                              <span>Limpar</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* CARD 2: CATEGORIA */}
                    <div className="w-full sm:w-auto flex-initial bg-white rounded-2xl border border-slate-200/90 shadow-md overflow-hidden flex flex-col justify-between">
                      {/* Header */}
                      <div className="bg-gradient-to-r from-[#081e4b] via-[#0d2763] to-[#143775] px-3.5 py-2 flex items-center justify-between text-white border-b border-blue-900/40">
                        <div className="flex items-center gap-2">
                          <Box size={14} className="text-cyan-400" />
                          <span className="text-xs font-black tracking-wide text-white">Categoria</span>
                        </div>
                        <span className="text-[10px] font-medium text-slate-200/90 bg-white/10 px-2 py-0.5 rounded-full border border-white/15 flex items-center gap-1 shadow-2xs">
                          <span>Filtre por categoria</span>
                          <Info size={10} className="text-slate-300" />
                        </span>
                      </div>

                      {/* Body */}
                      <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-around">
                        {/* Linha 1: Região */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setPlanFilterRegioes([])}
                            className={`px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${planFilterRegioes.length === 0
                              ? 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 border-transparent ring-2 ring-blue-300'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                          >
                            Todos
                          </button>

                          {uniqueRegioesList.map(regiao => {
                            const isSelected = planFilterRegioes.includes(regiao)
                            const regUpper = regiao.toUpperCase()
                            const activeColor =
                              regUpper === 'CAPITAL'
                                ? 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 ring-2 ring-blue-300'
                                : regUpper === 'METROPOLITANA'
                                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/30 ring-2 ring-indigo-300'
                                : regUpper === 'INTERIOR'
                                ? 'bg-teal-600 text-white shadow-md shadow-teal-500/30 ring-2 ring-teal-300'
                                : 'bg-blue-600 text-white shadow-md ring-2 ring-blue-300'

                            const RegIcon =
                              regUpper === 'CAPITAL' ? Landmark :
                              regUpper === 'METROPOLITANA' ? Building :
                              MapPin

                            return (
                              <button
                                key={regiao}
                                type="button"
                                onClick={() => {
                                  setPlanFilterRegioes(prev =>
                                    prev.includes(regiao)
                                      ? prev.filter(r => r !== regiao)
                                      : [...prev, regiao]
                                  )
                                }}
                                className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${isSelected
                                  ? `${activeColor} border-transparent`
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                              >
                                <RegIcon size={12} className={isSelected ? 'text-white' : 'text-slate-600'} />
                                <span>{regUpper === 'METROPOLITANA' ? 'RMF' : regiao}</span>
                              </button>
                            )
                          })}

                          {planFilterRegioes.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPlanFilterRegioes([])}
                              className="inline-flex items-center gap-1 text-[10.5px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer ml-1 select-none"
                            >
                              <Trash2 size={11} />
                              <span>Limpar</span>
                            </button>
                          )}
                        </div>

                        {/* Linha 2: Modalidade (Aux) */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setPlanFilterModalidades([])}
                            className={`px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${planFilterModalidades.length === 0
                              ? 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 border-transparent ring-2 ring-blue-300'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                          >
                            Todos
                          </button>

                          {uniqueModalidadesList.map(modalidade => {
                            const isSelected = planFilterModalidades.includes(modalidade)
                            const modUpper = modalidade.toUpperCase()
                            const activeColor =
                              modUpper.includes('ROD')
                                ? 'bg-violet-600 text-white shadow-md ring-2 ring-violet-300'
                                : modUpper.includes('COUR')
                                ? 'bg-purple-600 text-white shadow-md ring-2 ring-purple-300'
                                : modUpper.includes('ABA')
                                ? 'bg-emerald-600 text-white shadow-md ring-2 ring-emerald-300'
                                : 'bg-indigo-600 text-white shadow-md ring-2 ring-indigo-300'

                            const ModIcon = modUpper.includes('ABA') ? Store :
                              modUpper.includes('ROD') ? Truck :
                              Layers

                            return (
                              <button
                                key={modalidade}
                                type="button"
                                onClick={() => {
                                  setPlanFilterModalidades(prev =>
                                    prev.includes(modalidade)
                                      ? prev.filter(m => m !== modalidade)
                                      : [...prev, modalidade]
                                  )
                                }}
                                className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${isSelected
                                  ? `${activeColor} border-transparent`
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                              >
                                <ModIcon size={12} className={isSelected ? 'text-white' : 'text-slate-600'} />
                                <span>{modalidade}</span>
                              </button>
                            )
                          })}

                          {planFilterModalidades.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPlanFilterModalidades([])}
                              className="inline-flex items-center gap-1 text-[10.5px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer ml-1 select-none"
                            >
                              <Trash2 size={11} />
                              <span>Limpar</span>
                            </button>
                          )}
                        </div>

                        {/* Linha 3: Canal (CODFIL === 200 ? SITE : LOJA) */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setPlanFilterCanal([])}
                            className={`px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${planFilterCanal.length === 0
                              ? 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 border-transparent ring-2 ring-blue-300'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                          >
                            Todos
                          </button>

                          {[
                            { id: 'SITE', label: 'SITE', icon: Globe, activeColor: 'bg-cyan-600 text-white shadow-md shadow-cyan-500/30 ring-2 ring-cyan-300' },
                            { id: 'LOJA', label: 'LOJA', icon: Store, activeColor: 'bg-blue-600 text-white shadow-md shadow-blue-500/30 ring-2 ring-blue-300' }
                          ].map(item => {
                            const isSelected = planFilterCanal.includes(item.id)
                            const IconComponent = item.icon
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setPlanFilterCanal(prev =>
                                    prev.includes(item.id)
                                      ? prev.filter(c => c !== item.id)
                                      : [...prev, item.id]
                                  )
                                }}
                                className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${isSelected
                                  ? `${item.activeColor} border-transparent`
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                              >
                                <IconComponent size={12} className={isSelected ? 'text-white' : 'text-slate-600'} />
                                <span>{item.label}</span>
                              </button>
                            )
                          })}

                          {planFilterCanal.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPlanFilterCanal([])}
                              className="inline-flex items-center gap-1 text-[10.5px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer ml-1 select-none"
                            >
                              <Trash2 size={11} />
                              <span>Limpar</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* CARD 3: SEGMENTAÇÃO (FREQUÊNCIA) */}
                    <div className="w-full sm:w-auto flex-initial bg-white rounded-2xl border border-slate-200/90 shadow-md overflow-hidden flex flex-col justify-between">
                      {/* Header */}
                      <div className="bg-gradient-to-r from-[#081e4b] via-[#0d2763] to-[#143775] px-3.5 py-2 flex items-center justify-between text-white border-b border-blue-900/40">
                        <div className="flex items-center gap-2">
                          <Users size={14} className="text-cyan-400" />
                          <span className="text-xs font-black tracking-wide text-white">Segmentação</span>
                        </div>
                        <span className="text-[10px] font-medium text-slate-200/90 bg-white/10 px-2 py-0.5 rounded-full border border-white/15 flex items-center gap-1 shadow-2xs">
                          <span>Selecione o segmento</span>
                          <Info size={10} className="text-slate-300" />
                        </span>
                      </div>

                      {/* Body */}
                      <div className="p-3 flex-1 flex items-center">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setPlanFilterFrequencias([])}
                            className={`px-3 py-1.5 text-xs font-bold rounded-full border transition-all cursor-pointer select-none ${planFilterFrequencias.length === 0
                              ? 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 border-transparent ring-2 ring-blue-300'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                          >
                            Todos
                          </button>

                          {DIAS_SEMANA_SIGLAS.map(dia => {
                            const isSelected = planFilterFrequencias.includes(dia)
                            const diaLabel = dia === 'SAB' ? 'SÁB' : dia
                            return (
                              <button
                                key={dia}
                                type="button"
                                onClick={() => {
                                  setPlanFilterFrequencias(prev =>
                                    prev.includes(dia)
                                      ? prev.filter(d => d !== dia)
                                      : [...prev, dia]
                                  )
                                }}
                                className={`flex items-center justify-center min-w-[34px] px-2.5 py-1.5 text-xs font-black rounded-full border transition-all cursor-pointer select-none font-mono ${isSelected
                                  ? 'bg-[#0066ff] text-white shadow-md shadow-blue-500/30 border-transparent ring-2 ring-blue-300 scale-105'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                              >
                                <span>{diaLabel}</span>
                              </button>
                            )
                          })}

                          {planFilterFrequencias.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setPlanFilterFrequencias([])}
                              className="inline-flex items-center gap-1 text-[10.5px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer ml-1 select-none"
                            >
                              <Trash2 size={11} />
                              <span>Limpar</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Filtros em Linha (Horizontal) e Cards Rápidos de Visão Geral (KPIs) */}
                <div className="flex flex-wrap items-center justify-between gap-3.5 pt-2 border-t border-slate-100/90 relative z-30 w-full">
                  {/* Filtros em Linha */}
                  <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
                    {/* 1. Busca Destino / Rota / Pedido */}
                    <div className="w-[190px] sm:w-[220px] space-y-0.5">
                      <div className="flex items-center justify-between">
                        <label className="text-[9.5px] font-extrabold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                          <Search size={10} className="text-blue-600" />
                          <span>Busca Rápida</span>
                        </label>
                        {planSearchTerm.trim() && (
                          <span className="text-[8.5px] font-black px-1.5 py-0.2 rounded bg-blue-100 text-blue-700">
                            {searchTokens.length > 1 ? `${searchTokens.length} itens` : 'ativo'}
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" size={12} />
                        <input
                          type="text"
                          value={planSearchTerm}
                          onChange={e => setPlanSearchTerm(e.target.value)}
                          placeholder="Destino, pedidos, lote..."
                          className="w-full pl-7 pr-6 py-1 text-[11.5px] rounded-lg border border-slate-200 focus:outline-none focus:ring-1.5 focus:ring-blue-500 bg-white hover:bg-slate-50/50 transition-colors shadow-2xs placeholder:text-slate-400"
                        />
                        {planSearchTerm && (
                          <button
                            type="button"
                            onClick={() => setPlanSearchTerm('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            title="Limpar busca"
                          >
                            <X size={11} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* 2. Filtro de Destino */}
                    <div className="w-[200px] sm:w-[230px]">
                      <MultiSelectDropdown
                        label="Destino"
                        options={uniqueDestinosList}
                        selected={planFilterDestinos}
                        onChange={setPlanFilterDestinos}
                        placeholder="Todos os Destinos"
                        searchable={true}
                        compact={true}
                        icon={<MapPin size={11} />}
                      />
                    </div>

                    {/* 3. Filtro de Linha */}
                    <div className="w-[180px] sm:w-[210px]">
                      <MultiSelectDropdown
                        label="Linha"
                        options={uniqueLinhasList}
                        selected={planFilterLinhas}
                        onChange={setPlanFilterLinhas}
                        placeholder="Todas as Linhas"
                        searchable={true}
                        compact={true}
                        icon={<Link size={11} />}
                        align="left"
                      />
                    </div>

                    {/* 4. Filtro de Status Pedido */}
                    <div className="w-[190px] sm:w-[220px]">
                      <MultiSelectDropdown
                        label="Status Pedido"
                        options={uniqueStatusPedidoList}
                        selected={planFilterStatusPedido}
                        onChange={setPlanFilterStatusPedido}
                        placeholder="Todos os Status"
                        searchable={true}
                        compact={true}
                        icon={<Activity size={11} />}
                        align="left"
                      />
                    </div>

                    {/* 5. Filtro de Regional */}
                    <div className="w-[180px] sm:w-[205px]">
                      <MultiSelectDropdown
                        label="Regional"
                        options={uniqueRegionaisList}
                        selected={planFilterRegionais}
                        onChange={setPlanFilterRegionais}
                        placeholder="Todos os Regionais"
                        searchable={true}
                        compact={true}
                        icon={<Users size={11} />}
                        align="left"
                      />
                    </div>
                  </div>

                  {/* Lado Direito: Cards Rápidos de Visão Geral (4 Colunas elegantes alinhadas à direita) */}
                  <div className="w-full sm:w-auto shrink-0 max-w-full">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 w-full">
                  {/* Card 1: Total Pedidos */}
                  <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl bg-gradient-to-b from-white to-slate-50/90 border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-blue-200 transition-all flex flex-col justify-center">
                    <span className="text-[10.5px] sm:text-[11px] font-extrabold text-slate-500 uppercase tracking-wider block">Total Pedidos</span>
                    <span className="text-xl sm:text-2xl font-black text-slate-900 leading-tight block mt-0.5">
                      {(planViewMode === 'comparativo' ? compTotals.totalPedidos : geralPedidos).toLocaleString('pt-BR')}
                    </span>
                  </div>

                  {/* Card 2: Volume Peças */}
                  <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl bg-gradient-to-b from-white to-slate-50/90 border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-blue-300 transition-all flex flex-col justify-center">
                    <span className="text-[10.5px] sm:text-[11px] font-extrabold text-slate-500 uppercase tracking-wider block">Volume Peças</span>
                    <span className="text-xl sm:text-2xl font-black text-blue-600 leading-tight block mt-0.5">
                      {Math.round(planViewMode === 'comparativo' ? compTotals.totalQtd : geralQtd).toLocaleString('pt-BR')}
                    </span>
                  </div>

                  {/* Card 3: Cubagem (m³) */}
                  <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl bg-gradient-to-b from-white to-slate-50/90 border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-purple-300 transition-all flex flex-col justify-center">
                    <span className="text-[10.5px] sm:text-[11px] font-extrabold text-slate-500 uppercase tracking-wider block">Cubagem (m³)</span>
                    <span className="text-xl sm:text-2xl font-black text-purple-600 leading-tight block mt-0.5">
                      {(planViewMode === 'comparativo' ? compTotals.totalCub : geralCub).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                    </span>
                  </div>

                  {/* Card 4: Faturamento */}
                  <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl bg-gradient-to-b from-white to-slate-50/90 border border-slate-200/90 shadow-2xs hover:shadow-md hover:border-emerald-300 transition-all flex flex-col justify-center">
                    <span className="text-[10.5px] sm:text-[11px] font-extrabold text-slate-500 uppercase tracking-wider block">Faturamento</span>
                    <span className="text-xl sm:text-2xl font-black text-emerald-600 leading-tight block mt-0.5">
                      {(planViewMode === 'comparativo' ? compTotals.totalValor : geralValor).toLocaleString('pt-BR', { notation: 'compact', style: 'currency', currency: 'BRL' })}
                    </span>
                  </div>
                </div>
              </div>
            </div>

              {/* Linha 2: Segmentação por Prazos / SLA em formato de Cards Operacionais Ampliados e Destacados */}
              <div className="pt-3 border-t border-slate-100/90 flex items-end gap-2 overflow-x-auto pb-1.5 select-none scrollbar-thin w-fit max-w-full relative z-0">
                {/* Card "Todos" */}
                <div className="flex flex-col items-center gap-1 shrink-0">
                  <span className="text-[11px] font-black text-slate-600 tracking-tight whitespace-nowrap leading-none">
                    Geral
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPlanFilterPrazos([])
                      setPlanFilterForaGrade(false)
                      setPlanFilterAguardEstoque(false)
                    }}
                    title="Exibir todos os prazos"
                    className={`flex flex-col rounded-xl border transition-all cursor-pointer text-left overflow-hidden w-[104px] sm:w-[112px] shrink-0 shadow-2xs hover:shadow-xs ${
                      planFilterPrazos.length === 0 && !planFilterForaGrade && !planFilterAguardEstoque
                        ? 'ring-2 ring-slate-800 border-slate-800 shadow-sm'
                        : 'border-slate-200/90 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div
                      className={`px-2 py-1.5 text-center flex items-center justify-center leading-tight ${
                        planFilterPrazos.length === 0 && !planFilterForaGrade && !planFilterAguardEstoque
                          ? 'bg-[#071739] text-white border-b border-[#071739]'
                          : 'bg-slate-100 text-slate-700 border-b border-slate-200'
                      }`}
                    >
                      <span className="text-[13px] font-black uppercase tracking-wider">Todos</span>
                    </div>
                    <div className="px-2.5 py-2 flex flex-col gap-1.5 bg-white leading-none">
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-slate-500 font-extrabold text-[10px] uppercase tracking-wide">Ped</span>
                        <span className={`font-sans tabular-nums text-[14px] ${totalPrazosMetrics.pedidos > 0 ? 'font-black text-slate-900' : 'font-bold text-slate-300'}`}>
                          {totalPrazosMetrics.pedidos > 0 ? totalPrazosMetrics.pedidos.toLocaleString('pt-BR') : '-'}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-slate-500 font-extrabold text-[10px] uppercase tracking-wide">Pçs</span>
                        <span className={`font-sans tabular-nums text-[12.5px] ${totalPrazosMetrics.pecas > 0 ? 'font-extrabold text-slate-800' : 'font-bold text-slate-300'}`}>
                          {totalPrazosMetrics.pecas > 0 ? Math.round(totalPrazosMetrics.pecas).toLocaleString('pt-BR') : '-'}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="text-slate-500 font-extrabold text-[10px] uppercase tracking-wide">m³</span>
                        <span className={`font-sans tabular-nums text-[12.5px] ${Number(totalPrazosMetrics.cubagem.toFixed(1)) > 0 ? 'font-extrabold text-slate-800' : 'font-bold text-slate-300'}`}>
                          {Number(totalPrazosMetrics.cubagem.toFixed(1)) > 0
                            ? totalPrazosMetrics.cubagem.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                            : '-'}
                        </span>
                      </div>
                    </div>
                  </button>
                </div>

                {/* Card: Aguardando Estoque (API PCP — status_id 14, respeitando todos os filtros ativos) */}
                {(() => {
                  const hasPed = aguardEstoqueCardMetrics.pedidos > 0
                  const hasPcs = aguardEstoqueCardMetrics.pecas > 0
                  const hasCub = Number((aguardEstoqueCardMetrics.cubagem || 0).toFixed(1)) > 0
                  const headerStyle = planFilterAguardEstoque
                    ? 'bg-amber-600 text-white border-b border-amber-700'
                    : hasPed
                    ? 'bg-amber-100 text-amber-900 border-b border-amber-200'
                    : 'bg-slate-100 text-slate-600 border-b border-slate-200'
                  const ringStyle = 'ring-2 ring-amber-600 border-amber-600'

                  return (
                    <div className="flex flex-col items-center gap-1 shrink-0">
                      <div className="flex items-center gap-1 leading-none">
                        <span className={`text-[11px] font-black tracking-tight whitespace-nowrap ${hasPed ? 'text-amber-700' : 'text-slate-400'}`}>
                          API PCP
                        </span>
                        <button
                          type="button"
                          onClick={() => loadApiCutOrders(true)}
                          disabled={apiLiveLoading}
                          title={
                            apiLiveUpdatedAt
                              ? `Atualizar API PCP (última: ${apiLiveUpdatedAt})`
                              : 'Atualizar dados da API PCP'
                          }
                          className="p-0.5 rounded hover:bg-slate-200/80 text-slate-500 hover:text-amber-700 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw size={10} className={apiLiveLoading ? 'animate-spin text-amber-600' : ''} />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPlanFilterForaGrade(false)
                          setPlanFilterAguardEstoque(v => !v)
                        }}
                        title={`${aguardEstoqueCardMetrics.pedidos.toLocaleString('pt-BR')} pedido(s) com status "14 - Aguardando estoque" na API PCP dentro dos filtros atuais. Clique para filtrar.`}
                        className={`flex flex-col rounded-xl border transition-all cursor-pointer text-left overflow-hidden w-[108px] sm:w-[116px] shrink-0 shadow-2xs hover:shadow-xs ${
                          planFilterAguardEstoque
                            ? `${ringStyle} shadow-sm`
                            : 'border-slate-200/90 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className={`px-2 py-1.5 text-center flex items-center justify-center leading-tight ${headerStyle}`}>
                          <span className="text-[12px] font-black italic tracking-wide whitespace-nowrap">
                            Ag. Estoque
                          </span>
                        </div>
                        <div className="px-2.5 py-2 flex flex-col gap-1.5 bg-white leading-none">
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="text-slate-500 font-extrabold text-[10px] uppercase tracking-wide">Ped</span>
                            <span className={`font-sans tabular-nums text-[14px] ${!hasPed ? 'font-bold text-slate-300' : 'font-black text-amber-700'}`}>
                              {hasPed ? aguardEstoqueCardMetrics.pedidos.toLocaleString('pt-BR') : '-'}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="text-slate-500 font-extrabold text-[10px] uppercase tracking-wide">Pçs</span>
                            <span className={`font-sans tabular-nums text-[12.5px] ${hasPcs ? 'font-extrabold text-slate-800' : 'font-bold text-slate-300'}`}>
                              {hasPcs ? Math.round(aguardEstoqueCardMetrics.pecas).toLocaleString('pt-BR') : '-'}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="text-slate-500 font-extrabold text-[10px] uppercase tracking-wide">m³</span>
                            <span className={`font-sans tabular-nums text-[12.5px] ${hasCub ? 'font-extrabold text-slate-800' : 'font-bold text-slate-300'}`}>
                              {hasCub
                                ? aguardEstoqueCardMetrics.cubagem.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                : '-'}
                            </span>
                          </div>
                        </div>
                      </button>
                    </div>
                  )
                })()}

                {/* Cards de cada Faixa de Prazo */}
                {PRAZO_FAIXAS.map(faixa => {
                  const isSelected = planFilterPrazos.includes(faixa)
                  const metrics = prazoMetrics[faixa] || { pedidos: 0, pecas: 0, cubagem: 0 }
                  const isVencido = faixa === 'Vencido'
                  const isBloqueado = faixa === 'Bloqueado'
                  const isErro = faixa === 'Erro'
                  const isDPlus = faixa === 'D+'
                  const dateInfo = getFaixaCalendarDate(faixa, opRefDate)
                  const hasPed = metrics.pedidos > 0
                  const hasPcs = metrics.pecas > 0
                  const hasCub = Number((metrics.cubagem || 0).toFixed(1)) > 0

                  // Cores temáticas para o cabeçalho e rótulo superior de data
                  let headerStyle = 'bg-[#dbeafe] text-[#0369a1] border-b border-sky-200'
                  let ringStyle = 'ring-2 ring-sky-600 border-sky-600'
                  let topLabelStyle = isSelected ? 'text-sky-700' : 'text-slate-700'
                  if (isSelected) {
                    headerStyle = 'bg-[#0284c7] text-white border-b border-[#0369a1]'
                  }

                  if (isVencido) {
                    headerStyle = isSelected
                      ? 'bg-rose-600 text-white border-b border-rose-700'
                      : 'bg-rose-100 text-rose-800 border-b border-rose-200'
                    ringStyle = 'ring-2 ring-rose-600 border-rose-600'
                    topLabelStyle = 'text-rose-700'
                  } else if (isBloqueado) {
                    headerStyle = isSelected
                      ? 'bg-purple-700 text-white border-b border-purple-800'
                      : 'bg-purple-100 text-purple-900 border-b border-purple-200'
                    ringStyle = 'ring-2 ring-purple-700 border-purple-700'
                    topLabelStyle = 'text-purple-700'
                  } else if (isErro) {
                    headerStyle = isSelected
                      ? 'bg-amber-500 text-slate-950 border-b border-amber-600'
                      : 'bg-amber-100 text-amber-900 border-b border-amber-200'
                    ringStyle = 'ring-2 ring-amber-500 border-amber-500'
                    topLabelStyle = 'text-amber-700'
                  } else if (isDPlus) {
                    headerStyle = isSelected
                      ? 'bg-indigo-600 text-white border-b border-indigo-700'
                      : 'bg-indigo-100 text-indigo-900 border-b border-indigo-200'
                    ringStyle = 'ring-2 ring-indigo-600 border-indigo-600'
                    topLabelStyle = 'text-indigo-700'
                  }

                  return (
                    <div key={faixa} className="flex flex-col items-center gap-1 shrink-0">
                      <span className={`text-[11px] font-black tracking-tight whitespace-nowrap leading-none ${topLabelStyle}`}>
                        {dateInfo.dateLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPlanFilterPrazos(prev =>
                            prev.includes(faixa)
                              ? prev.filter(p => p !== faixa)
                              : [...prev, faixa]
                          )
                        }}
                        title={`Filtrar por prazo ${faixa} (${dateInfo.dateLabel})`}
                        className={`flex flex-col rounded-xl border transition-all cursor-pointer text-left overflow-hidden w-[104px] sm:w-[112px] shrink-0 shadow-2xs hover:shadow-xs ${
                          isSelected
                            ? `${ringStyle} shadow-sm`
                            : 'border-slate-200/90 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className={`px-2 py-1.5 text-center flex items-center justify-center leading-tight ${headerStyle}`}>
                          <span className="text-[13px] font-black italic tracking-wide">{faixa}</span>
                        </div>
                        <div className="px-2.5 py-2 flex flex-col gap-1.5 bg-white leading-none">
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="text-slate-500 font-extrabold text-[10px] uppercase tracking-wide">Ped</span>
                            <span className={`font-sans tabular-nums text-[14px] ${
                              !hasPed
                                ? 'font-bold text-slate-300'
                                : isVencido
                                  ? 'font-black text-rose-700'
                                  : isBloqueado
                                    ? 'font-black text-purple-800'
                                    : isErro
                                      ? 'font-black text-amber-800'
                                      : 'font-black text-slate-900'
                            }`}>
                              {hasPed ? metrics.pedidos.toLocaleString('pt-BR') : '-'}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="text-slate-500 font-extrabold text-[10px] uppercase tracking-wide">Pçs</span>
                            <span className={`font-sans tabular-nums text-[12.5px] ${hasPcs ? 'font-extrabold text-slate-800' : 'font-bold text-slate-300'}`}>
                              {hasPcs ? Math.round(metrics.pecas).toLocaleString('pt-BR') : '-'}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="text-slate-500 font-extrabold text-[10px] uppercase tracking-wide">m³</span>
                            <span className={`font-sans tabular-nums text-[12.5px] ${hasCub ? 'font-extrabold text-slate-800' : 'font-bold text-slate-300'}`}>
                              {hasCub
                                ? metrics.cubagem.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                : '-'}
                            </span>
                          </div>
                        </div>
                      </button>
                    </div>
                  )
                })}

                {planFilterPrazos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPlanFilterPrazos([])}
                    title="Limpar seleção de prazos"
                    className="self-center mt-4 px-2 py-1 text-[10px] text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg border border-rose-200 font-extrabold cursor-pointer shrink-0 transition-colors whitespace-nowrap shadow-2xs"
                  >
                    Limpar prazos ({planFilterPrazos.length})
                  </button>
                )}
              </div>

              {/* Linha 3: Segmentação por CodModal agrupada por Rodoviário -> Courrier -> ABA */}
              {!isInitialPlanningLoaded ? (
                <div className="pt-2 border-t border-slate-100/90 flex flex-wrap items-center gap-1.5 select-none animate-pulse">
                  <div className="h-6 w-12 rounded bg-slate-200/90" />
                  <div className="h-6 w-20 rounded bg-slate-200/60" />
                  <div className="h-6 w-11 rounded bg-purple-200/70" />
                  <div className="h-6 w-11 rounded bg-purple-200/70" />
                  <div className="h-6 w-20 rounded bg-slate-200/60" />
                  <div className="h-6 w-11 rounded bg-purple-200/70" />
                  <div className="h-6 w-11 rounded bg-purple-200/70" />
                </div>
              ) : availableCodModais.length > 0 ? (
                <div className="pt-2 border-t border-slate-100/90 flex flex-wrap items-center gap-2 select-none">
                  {/* Botão Todos os Modais */}
                  <button
                    type="button"
                    onClick={() => setPlanFilterCodModais([])}
                    title="Exibir todos os modais (sem filtro)"
                    className={`px-2.5 py-1 text-[10.5px] font-black uppercase rounded transition-all cursor-pointer shadow-2xs shrink-0 ${
                      planFilterCodModais.length === 0
                        ? 'bg-[#071739] text-white ring-2 ring-slate-800 shadow-sm'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
                    }`}
                  >
                    Todos
                  </button>

                  {/* Grupos de Modais (Rodoviário, Courrier, ABA) */}
                  {(() => {
                    const allVisibleCodModais = activeCodModalGroups.flatMap(g => g.items.map(it => it.cod))
                    return (
                      <>
                        {activeCodModalGroups.map(group => {
                          const groupCodes = group.items.map(it => it.cod)
                          const hasFilter = planFilterCodModais.length > 0
                          const activeCount = hasFilter
                            ? groupCodes.filter(c => planFilterCodModais.includes(c)).length
                            : groupCodes.length
                          const allGroupActive = activeCount === groupCodes.length
                          return (
                            <div
                              key={group.key}
                              className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/90 px-2 py-0.5 rounded-lg shrink-0 shadow-3xs"
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  // Alt+clique seleciona apenas este grupo
                                  if (e.altKey) {
                                    setPlanFilterCodModais(groupCodes)
                                    return
                                  }
                                  setPlanFilterCodModais(prev => {
                                    if (prev.length === 0) {
                                      // Todos ativos -> desmarca apenas este grupo
                                      return allVisibleCodModais.filter(c => !groupCodes.includes(c))
                                    }
                                    const allInPrev = groupCodes.every(c => prev.includes(c))
                                    if (allInPrev) {
                                      return prev.filter(c => !groupCodes.includes(c))
                                    }
                                    const next = Array.from(new Set([...prev, ...groupCodes]))
                                    if (allVisibleCodModais.length > 0 && allVisibleCodModais.every(c => next.includes(c))) {
                                      return []
                                    }
                                    return next
                                  })
                                }}
                                title={`Clique para ${allGroupActive ? 'desmarcar' : 'selecionar'} todo o grupo ${group.name} (Alt+Clique = apenas ${group.name})`}
                                className={`text-[10px] font-black uppercase tracking-wider px-1 py-0.5 rounded transition-colors cursor-pointer select-none ${
                                  hasFilter && activeCount > 0
                                    ? 'text-purple-800 bg-purple-100/80 hover:bg-purple-200/80'
                                    : 'text-slate-600 hover:text-purple-700 hover:bg-purple-50'
                                }`}
                              >
                                {group.name}
                                {hasFilter && (
                                  <span className="ml-1 font-mono text-[9px] opacity-80">
                                    ({activeCount}/{groupCodes.length})
                                  </span>
                                )}
                                :
                              </button>
                              <div className="flex items-center gap-1">
                                {group.items.map(item => {
                                  const isActive = !hasFilter || planFilterCodModais.includes(item.cod)
                                  return (
                                    <button
                                      key={item.cod}
                                      type="button"
                                      onClick={() => {
                                        setPlanFilterCodModais(prev => {
                                          // Se TODOS estiver ativo (prev vazio), clicar em um modal DESMARCA apenas ele e mantém os demais ativos
                                          if (prev.length === 0) {
                                            const remaining = allVisibleCodModais.filter(c => c !== item.cod)
                                            return remaining.length > 0 ? remaining : []
                                          }
                                          // Se já estiver ativo, desmarca apenas ele
                                          if (prev.includes(item.cod)) {
                                            return prev.filter(c => c !== item.cod)
                                          }
                                          // Se estiver desmarcado, reativa; se todos ficarem ativos novamente, volta para TODOS ([])
                                          const next = [...prev, item.cod]
                                          if (allVisibleCodModais.length > 0 && allVisibleCodModais.every(c => next.includes(c))) {
                                            return []
                                          }
                                          return next
                                        })
                                      }}
                                      title={`${item.cod} (${item.modalidade || group.name}) - ${item.count} itens · ${isActive ? 'Clique para desmarcar' : 'Clique para ativar'}`}
                                      className={`px-2.5 py-0.5 text-[11px] font-black italic tracking-wider uppercase rounded transition-all cursor-pointer shrink-0 shadow-2xs ${
                                        isActive
                                          ? hasFilter
                                            ? 'bg-[#7e22ce] text-white ring-1 ring-purple-400 border border-purple-300 shadow-sm'
                                            : 'bg-[#581c87] hover:bg-[#6b21a8] text-white border border-purple-900/40 hover:shadow-xs'
                                          : 'bg-[#581c87]/35 hover:bg-[#581c87]/80 text-purple-200 opacity-35 hover:opacity-90 border border-purple-900/30'
                                      }`}
                                    >
                                      {item.cod}
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          )
                        })}

                        {/* Presets salvos de 1 clique */}
                        {codModalPresets.length > 0 && (
                          <div className="flex items-center gap-1 flex-wrap ml-1">
                            {codModalPresets.map(preset => {
                              const sortedCur = [...planFilterCodModais].sort().join(',')
                              const sortedPre = [...preset.codes].sort().join(',')
                              const isPresetActive = planFilterCodModais.length > 0 && sortedCur === sortedPre
                              return (
                                <div
                                  key={preset.id}
                                  className={`inline-flex items-center rounded-md border text-[10px] font-bold transition-all ${
                                    isPresetActive
                                      ? 'bg-indigo-600 text-white border-indigo-700 shadow-sm'
                                      : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isPresetActive) {
                                        setPlanFilterCodModais([])
                                      } else {
                                        const valid = preset.codes.filter(c => allVisibleCodModais.includes(c))
                                        setPlanFilterCodModais(valid.length > 0 ? valid : preset.codes)
                                      }
                                    }}
                                    title={`Aplicar preset: ${preset.codes.join(', ')}`}
                                    className="px-2 py-0.5 cursor-pointer flex items-center gap-1"
                                  >
                                    <span>{preset.name}</span>
                                    <span className="font-mono text-[9px] opacity-80">({preset.codes.length})</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setCodModalPresets(prev => prev.filter(p => p.id !== preset.id))}
                                    title={`Excluir preset "${preset.name}"`}
                                    className={`pr-1.5 pl-0.5 py-0.5 cursor-pointer opacity-70 hover:opacity-100 ${
                                      isPresetActive ? 'text-white' : 'text-indigo-500 hover:text-rose-600'
                                    }`}
                                  >
                                    ×
                                  </button>
                                </div>
                              )
                            })}
                          </div>
                        )}

                        {planFilterCodModais.length > 0 && (
                          <div className="flex items-center gap-1.5 ml-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const inverted = allVisibleCodModais.filter(c => !planFilterCodModais.includes(c))
                                setPlanFilterCodModais(inverted.length > 0 ? inverted : [])
                              }}
                              title="Inverter seleção atual de modais"
                              className="px-2 py-0.5 text-[10px] font-bold rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer transition-colors"
                            >
                              Inverter
                            </button>

                            {showNewPresetInput ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault()
                                  const clean = newPresetName.trim()
                                  if (!clean) return
                                  setCodModalPresets(prev => [
                                    ...prev,
                                    { id: `preset_${Date.now()}`, name: clean, codes: [...planFilterCodModais] },
                                  ])
                                  setNewPresetName('')
                                  setShowNewPresetInput(false)
                                }}
                                className="inline-flex items-center gap-1"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={newPresetName}
                                  onChange={e => setNewPresetName(e.target.value)}
                                  placeholder="Nome do preset..."
                                  className="px-2 py-0.5 text-[10px] rounded border border-indigo-300 bg-white text-slate-900 outline-none w-28"
                                />
                                <button
                                  type="submit"
                                  className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                                >
                                  OK
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setShowNewPresetInput(false)
                                    setNewPresetName('')
                                  }}
                                  className="px-1 py-0.5 text-[10px] text-slate-500 hover:text-slate-700 cursor-pointer"
                                >
                                  ×
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setShowNewPresetInput(true)}
                                title="Salvar esta seleção como preset de 1 clique"
                                className="px-2 py-0.5 text-[10px] font-bold rounded border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer transition-colors"
                              >
                                + Salvar preset
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setPlanFilterCodModais([])}
                              className="text-[10px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer underline whitespace-nowrap ml-0.5 shrink-0"
                            >
                              Resetar modais ({planFilterCodModais.length}/{allVisibleCodModais.length})
                            </button>
                          </div>
                        )}
                      </>
                    )
                  })()}
                </div>
              ) : null}
            </div>

            {/* ------------------------------------------------------------ */}
            {/* CORPO: CANTO ESQUERDO (TABELA FORMATO OFICIAL) + LADO DIREITO */}
            {/* ------------------------------------------------------------ */}
            <div className="flex flex-col xl:flex-row gap-5 items-start w-full relative z-0">
              {/* CANTO ESQUERDO RECOLHIDO: BARRA RETRÁTIL DISCRETA */}
              {isLeftPanelCollapsed ? (
                <div className="hidden xl:flex flex-col items-center bg-[#0e3b66] text-white rounded-2xl border border-slate-200/90 shadow-2xs py-4 px-2.5 shrink-0 transition-all select-none">
                  <button
                    type="button"
                    onClick={() => setIsLeftPanelCollapsed(false)}
                    title="Expandir Quadro de Destinos & Regiões"
                    className="p-2 rounded-xl bg-sky-500/20 hover:bg-sky-400 text-sky-200 hover:text-white transition-all cursor-pointer flex flex-col items-center gap-1.5 shadow-xs group"
                  >
                    <PanelLeftOpen size={18} className="transition-transform group-hover:scale-110" />
                    <span className="text-[10px] font-black uppercase tracking-wider text-sky-100 [writing-mode:vertical-rl] rotate-180 py-2">
                      Expandir Destinos
                    </span>
                  </button>
                  <div className="mt-3 text-[9px] font-mono text-sky-300/80 [writing-mode:vertical-rl] rotate-180 font-bold tracking-widest">
                    {planViewMode === 'regiao'
                      ? `${regiaoGroups.reduce((acc, g) => acc + g.destinos.length, 0)} DESTINOS`
                      : `${comparativeDestinos.length} DESTINOS`}
                  </div>
                </div>
              ) : (
                /* CANTO ESQUERDO ABERTO (TABELA COM O TEMA MODERNO BLUE/SLATE CLEAN - ESPAÇO AMPLIADO) */
                <div className="w-full xl:w-auto xl:min-w-[860px] xl:max-w-[1120px] 2xl:min-w-[940px] 2xl:max-w-[1260px] bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col shrink-0">
                  <div className="px-3.5 py-2.5 bg-[#0e3b66] text-white flex items-center justify-between border-b border-[#0a2c4d] gap-2 flex-wrap sm:flex-nowrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <FileSpreadsheet size={15} className="text-sky-300 shrink-0" />
                      <span className="text-[11px] font-black tracking-wide uppercase">
                        {planViewMode === 'regiao' ? 'Quadro Consolidado por Destino & Região' : 'Visão Comparativa por Destino'}
                      </span>
                      {(promotedByApiSet.size > 0 || apiLiveLoading) && (
                        <button
                          type="button"
                          onClick={() => loadApiCutOrders(true)}
                          title={
                            apiLiveUpdatedAt
                              ? `Pedidos cortados na API PCP (status Em carga) promovidos automaticamente de Carteira → Processo antes do MLPDW atualizar.\nÚltima leitura API: ${new Date(apiLiveUpdatedAt).toLocaleString('pt-BR')}\nClique para atualizar agora.`
                              : 'Clique para atualizar o cruzamento em tempo real com a API PCP.'
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-extrabold bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/40 cursor-pointer transition-all"
                        >
                          <Zap size={10} className={apiLiveLoading ? 'animate-pulse text-amber-300' : 'text-emerald-300'} />
                          <span>
                            {apiLiveLoading && promotedByApiSet.size === 0
                              ? 'API ao vivo...'
                              : `API ao vivo: ${promotedByApiSet.size.toLocaleString('pt-BR')} ped. → Processo`}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {/* Botão de Alternância de Visão */}
                      <div className="flex items-center bg-[#072440] p-0.5 rounded-lg border border-sky-400/25 shadow-xs">
                        <button
                          type="button"
                          onClick={() => setPlanViewMode('regiao')}
                          title="Visualização Consolidada por Região (Hierárquica)"
                          className={`px-2.5 py-1 text-[10px] font-bold rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${planViewMode === 'regiao'
                            ? 'bg-blue-600 text-white shadow-xs font-black'
                            : 'text-sky-200/80 hover:text-white hover:bg-white/10'
                            }`}
                        >
                          <Layers size={12} />
                          <span>Por Região</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPlanViewMode('comparativo')}
                          title="Visualização Comparativa por Destino (Carteira vs Processo)"
                          className={`px-2.5 py-1 text-[10px] font-bold rounded-md transition-all flex items-center gap-1.5 cursor-pointer ${planViewMode === 'comparativo'
                            ? 'bg-blue-600 text-white shadow-xs font-black'
                            : 'text-sky-200/80 hover:text-white hover:bg-white/10'
                            }`}
                        >
                          <BarChart3 size={12} />
                          <span>Comparativo</span>
                        </button>
                      </div>

                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-[#164e85] text-sky-100 border border-sky-500/30 font-bold whitespace-nowrap">
                        {planViewMode === 'regiao'
                          ? `${regiaoGroups.reduce((acc, g) => acc + g.destinos.length, 0)} destinos`
                          : `${comparativeDestinos.length} destinos`}
                      </span>

                      {/* Botão Recolher Painel Esquerdo */}
                      <button
                        type="button"
                        onClick={() => setIsLeftPanelCollapsed(true)}
                        title="Recolher painel esquerdo para expandir o painel direito"
                        className="flex items-center gap-1 px-2.5 py-1 text-[10.5px] font-bold text-sky-100 bg-[#072440] hover:bg-sky-600 hover:text-white border border-sky-400/30 rounded-lg transition-all cursor-pointer shadow-xs"
                      >
                        <PanelLeftClose size={13} className="text-sky-300" />
                        <span>Recolher</span>
                      </button>
                    </div>
                  </div>

                {/* Alternância entre as visualizações dos painéis */}
                {planViewMode === 'regiao' ? (
                  /* Tabela estilizada com tema clean (linhas brancas com hover suave e bordas sutis) */
                  <div className="w-full">
                    <table className="w-full border-collapse font-sans text-slate-800 text-[10.5px] table-auto select-text">
                      <thead className="sticky top-0 z-20 bg-[#0e3b66] text-white uppercase text-[9.5px] font-black tracking-wider border-b border-slate-200">
                        <tr className="divide-x divide-white/10">
                          <th className="py-2 px-2.5 text-left font-bold w-24">
                            <div className="flex items-center justify-between gap-1">
                              <span>REGIÃO</span>
                              <span className="text-[8px] opacity-70">▾</span>
                            </div>
                          </th>
                          <th className="py-2 px-2.5 text-left font-bold min-w-[260px]">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span>DESTINO</span>
                                <div className="inline-flex items-center gap-1 normal-case tracking-normal">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextDestinos: Record<string, boolean> = {}
                                      const nextStatusLotes: Record<string, boolean> = {}
                                      regiaoGroups.forEach(g => {
                                        g.destinos.forEach(d => {
                                          nextDestinos[d.destino] = true
                                          d.statusGroups.forEach(st => {
                                            nextStatusLotes[`${d.destino}__${st.status}`] = true
                                          })
                                        })
                                      })
                                      setCollapsedRegioes({})
                                      setExpandedDestinos(nextDestinos)
                                      setExpandedStatusLotes(nextStatusLotes)
                                    }}
                                    title="Expandir todas as regiões, destinos e itens"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-300/30 text-[9.5px] font-bold text-sky-100 hover:text-white transition-all cursor-pointer whitespace-nowrap select-none"
                                  >
                                    <span className="font-mono font-black text-[10px] leading-none">+</span>
                                    <span>Expandir tudo</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setExpandedDestinos({})
                                      setExpandedStatusLotes({})
                                    }}
                                    title="Recolher todos os destinos e itens"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 border border-white/20 text-[9.5px] font-bold text-slate-200 hover:text-white transition-all cursor-pointer whitespace-nowrap select-none"
                                  >
                                    <span className="font-mono font-black text-[10px] leading-none">−</span>
                                    <span>Recolher tudo</span>
                                  </button>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleCopyPedidosList(
                                      enrichedFiltered.map((r: any) => String(r.numlote || r.NUMLOTE || '')),
                                      'ALL_LOTES_REGIAO',
                                      'lote'
                                    )
                                  }}
                                  title="Copiar todos os lotes únicos filtrados separados por vírgula"
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-bold transition-all cursor-pointer whitespace-nowrap select-none ${
                                    copiedPedidosKey === 'ALL_LOTES_REGIAO'
                                      ? 'bg-emerald-500 border-emerald-400 text-white'
                                      : 'bg-white/15 hover:bg-sky-400/40 border-sky-300/30 text-sky-100 hover:text-white'
                                  }`}
                                >
                                  {copiedPedidosKey === 'ALL_LOTES_REGIAO' ? <Check size={9} /> : <Copy size={9} />}
                                  <span>Lotes</span>
                                </button>
                                <span className="text-[8px] opacity-70">▾</span>
                              </div>
                            </div>
                          </th>
                          <th className="py-2 px-2 text-center font-bold w-14">
                            <div className="flex items-center justify-center gap-1">
                              <span>PEDIDO</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleCopyPedidosList(
                                    enrichedFiltered.map((r: any) => String(r.calc_ped || r.numpedven || '')),
                                    'ALL_REGIAO'
                                  )
                                }}
                                title="Copiar todos os pedidos filtrados separados por vírgula"
                                className={`inline-flex items-center justify-center p-0.5 rounded transition-all cursor-pointer ${
                                  copiedPedidosKey === 'ALL_REGIAO'
                                    ? 'bg-emerald-500 text-white'
                                    : 'bg-white/15 hover:bg-sky-400/40 text-sky-200 hover:text-white'
                                }`}
                              >
                                {copiedPedidosKey === 'ALL_REGIAO' ? <Check size={10} /> : <Copy size={10} />}
                              </button>
                            </div>
                          </th>
                          <th className="py-2 px-2 text-center font-bold w-[80px] min-w-[80px] max-w-[80px]">
                            <span>QUANTIDADE</span>
                          </th>
                          <th className="py-2 px-2 text-center font-bold w-[90px] min-w-[90px] max-w-[90px]">
                            <span>CUBAGEM</span>
                          </th>
                          <th className="py-2 px-2 text-center font-bold w-[110px] min-w-[110px] max-w-[110px]">
                            <div className="flex items-center justify-center gap-0.5">
                              <span>VALOR$</span>
                              <span className="text-[8px] opacity-70">▾</span>
                            </div>
                          </th>
                          <th className="py-2 px-2 text-center font-bold w-[65px] min-w-[65px] max-w-[65px]">
                            <span>PESO</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-sans">
                        {regiaoGroups.map((group) => {
                          const isRegiaoCollapsed = !!collapsedRegioes[group.regiao]
                          return (
                            <React.Fragment key={group.regiao}>
                              {/* Cabeçalho de Grupo da Região:
                                - Se RECOLHIDA: fica em UMA ÚNICA LINHA já com os totais de Pedidos, Quantidade, Cubagem, Valor$ e Peso.
                                - Se EXPANDIDA: vira uma barra de cabeçalho simples [-] REGIAO, os destinos vêm abaixo e o subtotal vem no rodapé.
                            */}
                              {isRegiaoCollapsed ? (
                                <tr className="bg-slate-100/95 hover:bg-slate-200/80 transition-colors text-slate-900 font-extrabold border-y border-slate-200 divide-x divide-slate-200">
                                  <td colSpan={2} className="py-1 px-2.5 uppercase tracking-wide text-[11px] whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => toggleRegiao(group.regiao)}
                                      className="flex items-center gap-1.5 text-left text-slate-900 hover:text-blue-700 transition-colors cursor-pointer w-full select-none"
                                    >
                                      <span className="inline-flex items-center justify-center w-3.5 h-3.5 text-[10px] border rounded-xs leading-none mr-1 font-mono font-black shadow-2xs bg-blue-600 border-blue-600 text-white">
                                        +
                                      </span>
                                      <span className="text-slate-900 font-black">{group.regiao}</span>
                                      <span className="text-[10px] text-slate-500 font-normal lowercase ml-1">
                                        ({group.destinos.length} destinos - clique para expandir)
                                      </span>
                                    </button>
                                  </td>
                                  <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 whitespace-nowrap font-mono">
                                    {group.totalPedidos.toLocaleString('pt-BR')}
                                  </td>
                                  <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 whitespace-nowrap font-mono w-[80px] min-w-[80px] max-w-[80px]">
                                    {Math.round(group.totalQtd).toLocaleString('pt-BR')}
                                  </td>
                                  <td className="py-1 px-2 text-center text-[10.5px] whitespace-nowrap font-black font-mono w-[90px] min-w-[90px] max-w-[90px]">
                                    <div className="grid grid-cols-[18px_1fr] items-center gap-1 w-[72px] mx-auto">
                                      <div className="flex justify-center items-center">
                                        {renderCubSemaforo(group.totalCub)}
                                      </div>
                                      <span className="text-right text-slate-900 font-black">
                                        {group.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-1 px-2 text-center text-[10.5px] whitespace-nowrap font-black font-mono w-[110px] min-w-[110px] max-w-[110px]">
                                    <div className="inline-flex items-center justify-center gap-1 w-full text-slate-900">
                                      <span className="text-slate-500 font-normal text-[9.5px]">R$</span>
                                      <span className="text-slate-900">
                                        {group.totalValor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 whitespace-nowrap font-mono w-[65px] min-w-[65px] max-w-[65px]">
                                    {Math.round(group.totalPeso).toLocaleString('pt-BR')}
                                  </td>
                                </tr>
                              ) : (
                                <tr className="bg-slate-100/90 hover:bg-slate-200/70 transition-colors text-slate-900 font-extrabold border-y border-slate-200">
                                  <td colSpan={7} className="py-1 px-2.5 uppercase tracking-wide text-[11px]">
                                    <button
                                      type="button"
                                      onClick={() => toggleRegiao(group.regiao)}
                                      className="flex items-center gap-1.5 text-left text-slate-900 hover:text-blue-700 transition-colors cursor-pointer w-full select-none"
                                    >
                                      <span className="inline-flex items-center justify-center w-3.5 h-3.5 text-[10px] border rounded-xs leading-none mr-1 font-mono font-black shadow-2xs border-slate-400/80 bg-white text-slate-700">
                                        -
                                      </span>
                                      <span className="text-slate-900 font-black">{group.regiao}</span>
                                      <span className="text-[10px] text-slate-500 font-normal lowercase ml-1">
                                        ({group.destinos.length} destinos)
                                      </span>
                                    </button>
                                  </td>
                                </tr>
                              )}

                              {/* Linhas de Destino com suporte a expansão detalhada (visíveis se a região não estiver recolhida) */}
                              {!isRegiaoCollapsed && group.destinos.map((dest, idx) => {
                                const isExpanded = !!expandedDestinos[dest.destino]
                                return (
                                  <React.Fragment key={dest.destino}>
                                    <tr
                                      className={`transition-colors divide-x divide-slate-100 hover:bg-sky-50/50 ${isExpanded ? 'bg-blue-50/70' : idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'
                                        }`}
                                      style={isExpanded ? { borderTop: '2px solid #0e3b66', borderLeft: '2px solid #0e3b66', borderRight: '2px solid #0e3b66' } : undefined}
                                    >
                                      <td className="py-1 px-2.5 text-slate-600 text-[10.5px] font-bold whitespace-nowrap">
                                        {idx === 0 ? group.regiao : ''}
                                      </td>
                                      <td className="py-1 px-2.5 font-bold text-slate-800 text-[11px] whitespace-nowrap">
                                        <button
                                          type="button"
                                          onClick={() => toggleDestino(dest.destino)}
                                          className="flex items-center gap-1.5 text-left text-slate-900 hover:text-blue-600 transition-colors cursor-pointer"
                                        >
                                          <span className={`inline-flex items-center justify-center w-3 h-3 text-[9px] border rounded-xs leading-none shrink-0 font-mono font-bold select-none ${isExpanded ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-slate-100 text-slate-600'
                                            }`}>
                                            {isExpanded ? '-' : '+'}
                                          </span>
                                          <span className={isExpanded ? 'text-blue-700 font-extrabold select-text' : 'select-text'}>{dest.destino}</span>
                                        </button>
                                      </td>
                                      <td className="py-1 px-2 text-center font-bold text-slate-700 text-[11px] whitespace-nowrap font-mono">
                                        {dest.pedidosCount.toLocaleString('pt-BR')}
                                      </td>
                                      <td className="py-1 px-2 text-center font-bold text-slate-700 text-[11px] whitespace-nowrap font-mono w-[80px] min-w-[80px] max-w-[80px]">
                                        {Math.round(dest.quantidade).toLocaleString('pt-BR')}
                                      </td>
                                      <td className="py-1 px-2 text-center text-[11px] whitespace-nowrap font-mono w-[90px] min-w-[90px] max-w-[90px]">
                                        <div className="grid grid-cols-[18px_1fr] items-center gap-1 w-[72px] mx-auto">
                                          <div className="flex justify-center items-center">
                                            {renderCubSemaforo(dest.cubagem)}
                                          </div>
                                          <span className="text-right font-bold text-slate-800">
                                            {dest.cubagem.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                          </span>
                                        </div>
                                      </td>
                                      <td className="py-1 px-2 text-center text-[11px] whitespace-nowrap font-mono w-[110px] min-w-[110px] max-w-[110px]">
                                        <div className="inline-flex items-center justify-center gap-1 w-full font-bold text-slate-800">
                                          <span className="text-slate-400 font-normal text-[9.5px]">R$</span>
                                          <span>{dest.valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                        </div>
                                      </td>
                                      <td className="py-1 px-2 text-center text-[11px] text-slate-700 font-bold whitespace-nowrap font-mono w-[65px] min-w-[65px] max-w-[65px]">
                                        {Math.round(dest.pesoTotal).toLocaleString('pt-BR')}
                                      </td>
                                    </tr>

                                    {/* DETALHAMENTO EXPANDIDO (Hierarquia: Status do Lote -> Itens Diretos com Colunas Perfeitamente Alinhadas) */}
                                    {isExpanded && (
                                      <tr>
                                        <td colSpan={7} className="p-0 bg-slate-50/40">
                                          <div className="w-full border-b-2 border-x-2 border-[#0e3b66] divide-y divide-slate-200">
                                            {dest.statusGroups.map((stGroup) => {
                                              const stKey = `${dest.destino}__${stGroup.status}`
                                              const isStExpanded = !!expandedStatusLotes[stKey]

                                              return (
                                                <div key={stKey} className="w-full bg-white overflow-hidden">
                                                  {/* Cabeçalho do Status do Lote (Alinhado exatamente com o cabeçalho pai) */}
                                                  <div
                                                    onClick={() => toggleStatusLote(stKey)}
                                                    className={`transition-colors cursor-pointer flex items-center justify-between border-b border-slate-200 ${stGroup.status === 'EM CARTEIRA'
                                                      ? 'bg-blue-50/90 hover:bg-blue-100/90 text-blue-950'
                                                      : 'bg-amber-50/90 hover:bg-amber-100/90 text-amber-950'
                                                      }`}
                                                  >
                                                    <div className="flex items-center gap-2 pl-4 sm:pl-6 py-2 flex-1 min-w-0">
                                                      <span className={`inline-flex items-center justify-center w-3.5 h-3.5 text-[10px] border rounded-xs leading-none font-mono font-black shrink-0 ${isStExpanded
                                                        ? (stGroup.status === 'EM CARTEIRA' ? 'bg-blue-600 border-blue-600 text-white' : 'bg-amber-600 border-amber-600 text-white')
                                                        : 'border-slate-400 bg-white text-slate-700'
                                                        }`}>
                                                        {isStExpanded ? '-' : '+'}
                                                      </span>
                                                      <span className="text-[11px] font-black uppercase tracking-wide truncate">
                                                        Status: {stGroup.status}
                                                      </span>
                                                      <span className="text-[10px] text-slate-500 font-medium shrink-0">
                                                        ({stGroup.itens.length} {stGroup.itens.length === 1 ? 'item' : 'itens'})
                                                      </span>
                                                      <span className="text-slate-300 font-normal mx-1 hidden sm:inline">|</span>
                                                      <span className="text-[10px] font-mono text-slate-600 shrink-0 hidden sm:inline">
                                                        Ped: <strong className="text-slate-900">{stGroup.pedidosCount.toLocaleString('pt-BR')}</strong>
                                                      </span>
                                                    </div>

                                                    {/* Métricas do Status travadas com a mesma largura das colunas superiores */}
                                                    <div className="flex items-center divide-x divide-slate-200/80 shrink-0 text-[10px] font-mono font-bold text-slate-800">
                                                      <div className="w-[80px] min-w-[80px] max-w-[80px] py-1.5 px-2 text-center whitespace-nowrap">
                                                        {Math.round(stGroup.quantidade).toLocaleString('pt-BR')}
                                                      </div>
                                                      <div className="w-[90px] min-w-[90px] max-w-[90px] py-1.5 px-2 text-center whitespace-nowrap">
                                                        <div className="grid grid-cols-[18px_1fr] items-center gap-1 w-[72px] mx-auto">
                                                          <div className="flex justify-center items-center">
                                                            {renderCubSemaforo(stGroup.cubagem)}
                                                          </div>
                                                          <span className="text-right font-bold text-slate-800">
                                                            {stGroup.cubagem.toFixed(2)}
                                                          </span>
                                                        </div>
                                                      </div>
                                                      <div className="w-[110px] min-w-[110px] max-w-[110px] py-1.5 px-2 text-center whitespace-nowrap">
                                                        <span className="text-slate-400 font-normal text-[8.5px] mr-0.5">R$</span>
                                                        <span>{stGroup.valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                      </div>
                                                      <div className="w-[65px] min-w-[65px] max-w-[65px] py-1.5 px-2 text-center whitespace-nowrap">
                                                        {Math.round(stGroup.pesoTotal).toLocaleString('pt-BR')}
                                                      </div>
                                                    </div>
                                                  </div>

                                                  {/* Tabela Direta dos Itens (Alinhada perfeitamente coluna por coluna) */}
                                                  {isStExpanded && (
                                                    <div className="w-full select-text border-t border-slate-200">
                                                      <table className="w-full text-[9px] border-collapse bg-white select-text table-fixed">
                                                        <thead className="sticky top-0 z-10">
                                                          <tr className="bg-[#0e3b66] text-white font-bold text-[8.5px] uppercase tracking-wider divide-x divide-white/10">
                                                            <th className="py-1.5 px-1 text-center w-[84px] min-w-[84px] whitespace-nowrap">STATUS</th>
                                                            <th className="py-1.5 px-1 text-center w-[78px] min-w-[78px]">MODAL</th>
                                                            <th className="py-1.5 px-1 text-center w-[150px] min-w-[150px]">LINHA</th>
                                                            <th className="py-1.5 px-1 text-center w-[44px] min-w-[44px]">COD</th>
                                                            <th className="py-1.5 px-1.5 text-center w-[110px] min-w-[110px]">{isAbaFiltered ? 'DTPedido' : 'PREV. ENT.'}</th>
                                                            <th className="py-1.5 px-1 text-center w-[64px] min-w-[64px]">
                                                              <div className="inline-flex items-center justify-center gap-1">
                                                                <span>LOTE</span>
                                                                {stGroup.itens.some(det => {
                                                                  const v = String(det.numlote || '').trim().replace(/\.0+$/, '')
                                                                  return v && v !== '-' && v !== '0'
                                                                }) && (
                                                                  <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                      e.stopPropagation()
                                                                      handleCopyPedidosList(stGroup.itens.map(det => det.numlote), `${stKey}::lote`, 'lote')
                                                                    }}
                                                                    title="Copiar lotes únicos separados por vírgula"
                                                                    className={`inline-flex items-center justify-center p-0.5 rounded transition-all cursor-pointer ${
                                                                      copiedPedidosKey === `${stKey}::lote`
                                                                        ? 'bg-emerald-500 text-white'
                                                                        : 'bg-white/15 hover:bg-sky-400/40 text-sky-200 hover:text-white'
                                                                    }`}
                                                                  >
                                                                    {copiedPedidosKey === `${stKey}::lote` ? <Check size={9} /> : <Copy size={9} />}
                                                                  </button>
                                                                )}
                                                              </div>
                                                            </th>
                                                            <th className="py-1.5 px-1 text-center w-[76px] min-w-[76px]">
                                                              <div className="inline-flex items-center justify-center gap-1">
                                                                <span>PEDIDO</span>
                                                                <button
                                                                  type="button"
                                                                  onClick={(e) => {
                                                                    e.stopPropagation()
                                                                    handleCopyPedidosList(stGroup.itens.map(det => det.numpedven), stKey)
                                                                  }}
                                                                  title={`Copiar ${stGroup.pedidosCount} pedido(s) separados por vírgula`}
                                                                  className={`inline-flex items-center justify-center p-0.5 rounded transition-all cursor-pointer ${
                                                                    copiedPedidosKey === stKey
                                                                      ? 'bg-emerald-500 text-white'
                                                                      : 'bg-white/15 hover:bg-sky-400/40 text-sky-200 hover:text-white'
                                                                  }`}
                                                                >
                                                                  {copiedPedidosKey === stKey ? <Check size={9} /> : <Copy size={9} />}
                                                                </button>
                                                              </div>
                                                            </th>
                                                            <th className="py-1.5 px-1 text-center w-[48px] min-w-[48px]">ITEM</th>
                                                            <th className="py-1.5 px-2 text-left min-w-[120px]">DESCRIÇÃO</th>
                                                            <th className="py-1.5 px-1 text-center w-[80px] min-w-[80px] max-w-[80px]">QTD</th>
                                                            <th className="py-1.5 px-1 text-center w-[90px] min-w-[90px] max-w-[90px]">CUB</th>
                                                            <th className="py-1.5 px-1 text-center w-[110px] min-w-[110px] max-w-[110px]">VALOR$</th>
                                                            <th className="py-1.5 px-1 text-center w-[65px] min-w-[65px] max-w-[65px]">PESO</th>
                                                          </tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-slate-100 font-sans">
                                                          {stGroup.itens.map((det, dIdx) => (
                                                            <tr key={`${det.item}-${det.numpedven}-${dIdx}`} className="hover:bg-blue-50/40 transition-colors divide-x divide-slate-100">
                                                              <td className="py-1 px-1 text-center whitespace-nowrap w-[84px] min-w-[84px]">
                                                                <span className={`inline-block px-1.5 py-0.5 rounded text-[8px] font-bold whitespace-nowrap leading-none ${det.statusOperacao === 'EM PROCESSO' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'
                                                                  }`}>
                                                                  {det.statusOperacao}
                                                                </span>
                                                              </td>
                                                              <td className="py-1 px-1 text-center font-bold text-slate-700 w-[78px] min-w-[78px]">
                                                                <span className="inline-block px-1.5 py-0.5 bg-slate-100 text-slate-800 border border-slate-200 rounded text-[8px] whitespace-nowrap">
                                                                  {det.modalidade}
                                                                </span>
                                                              </td>
                                                              <td className="py-1 px-1.5 text-center text-slate-700 font-medium truncate w-[150px] min-w-[150px] max-w-[150px]" title={det.linha}>
                                                                {det.linha || '-'}
                                                              </td>
                                                              <td className="py-1 px-1 text-center font-mono font-bold text-slate-800 w-[44px] min-w-[44px]">
                                                                {det.codmodal || '-'}
                                                              </td>
                                                              <td className="py-1 px-1.5 text-center font-mono font-medium text-slate-700 whitespace-nowrap w-[110px] min-w-[110px]">
                                                                <div className="flex items-center justify-center gap-1.5">
                                                                  <span>{formatDateBR(det.preventrega)}</span>
                                                                  {det.prazo && (
                                                                    <span className={`text-[8px] font-extrabold px-1 py-0.5 rounded ${det.prazo === 'Vencido'
                                                                      ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                                                      : det.prazo === 'Bloqueado'
                                                                        ? 'bg-purple-100 text-purple-900 border border-purple-300 font-black'
                                                                        : det.prazo === 'Erro'
                                                                          ? 'bg-amber-100 text-amber-900 border border-amber-300 font-black'
                                                                          : det.prazo === 'D0'
                                                                            ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                                                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                                                                      }`}>
                                                                      {det.prazo}
                                                                    </span>
                                                                  )}
                                                                </div>
                                                              </td>
                                                              <td className="py-1 px-0.5 text-center font-mono font-bold text-slate-800 w-[46px] min-w-[46px]">
                                                                {det.numlote && det.numlote !== '-' ? det.numlote : '-'}
                                                              </td>
                                                              <td className="py-1 px-1 text-center font-mono font-bold text-slate-800 w-[76px] min-w-[76px]">
                                                                {det.numpedven || '-'}
                                                              </td>
                                                              <td className="py-1 px-1 text-center font-mono font-bold text-blue-700 w-[48px] min-w-[48px]">
                                                                {formatItemCode(det.item)}
                                                              </td>
                                                              <td className="py-1 px-2 text-slate-800 truncate" title={det.descricao}>
                                                                {det.descricao || '-'}
                                                              </td>
                                                              <td className="py-1 px-1 text-center font-mono font-bold text-slate-800 w-[80px] min-w-[80px] max-w-[80px] text-[10.5px]">
                                                                {det.quantidade}
                                                              </td>
                                                              <td className="py-1 px-1 text-center font-mono w-[90px] min-w-[90px] max-w-[90px] text-[10.5px]">
                                                                <div className="grid grid-cols-[18px_1fr] items-center gap-1 w-[72px] mx-auto text-[10px]">
                                                                  <div className="flex justify-center items-center">
                                                                    {renderCubSemaforo(det.cubagem)}
                                                                  </div>
                                                                  <span className="text-right font-bold text-slate-800">{det.cubagem.toFixed(2)}</span>
                                                                </div>
                                                              </td>
                                                              <td className="py-1 px-1 text-center font-mono font-bold text-slate-800 w-[110px] min-w-[110px] max-w-[110px] whitespace-nowrap text-[10px]">
                                                                <span className="text-slate-400 font-normal text-[8.5px] mr-0.5">R$</span>
                                                                <span>{det.valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                              </td>
                                                              <td className="py-1 px-1 text-center font-mono font-medium text-slate-700 w-[65px] min-w-[65px] max-w-[65px] text-[10.5px]">
                                                                {Math.round(det.peso)}
                                                              </td>
                                                            </tr>
                                                          ))}
                                                        </tbody>
                                                      </table>
                                                    </div>
                                                  )}
                                                </div>
                                              )
                                            })}
                                          </div>
                                        </td>
                                      </tr>
                                    )}
                                  </React.Fragment>
                                )
                              })}

                              {/* Subtotal da Região (Ex: CAPITAL TOTAL) - SÓ EXIBE SE A REGIÃO ESTIVER EXPANDIDA */}
                              {!isRegiaoCollapsed && (
                                <tr className="bg-slate-100/90 text-slate-900 font-black border-y border-slate-200 divide-x divide-slate-200">
                                  <td colSpan={2} className="py-1 px-2.5 tracking-wide uppercase text-[10.5px] font-black whitespace-nowrap text-slate-900">
                                    {group.regiao} TOTAL
                                  </td>
                                  <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 whitespace-nowrap font-mono">
                                    {group.totalPedidos.toLocaleString('pt-BR')}
                                  </td>
                                  <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 whitespace-nowrap font-mono w-[80px] min-w-[80px] max-w-[80px]">
                                    {Math.round(group.totalQtd).toLocaleString('pt-BR')}
                                  </td>
                                  <td className="py-1 px-2 text-center text-[10.5px] whitespace-nowrap font-black font-mono w-[90px] min-w-[90px] max-w-[90px]">
                                    <div className="grid grid-cols-[18px_1fr] items-center gap-1 w-[72px] mx-auto">
                                      <div className="flex justify-center items-center">
                                        {renderCubSemaforo(group.totalCub)}
                                      </div>
                                      <span className="text-right text-slate-900 font-black">
                                        {group.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-1 px-2 text-center text-[10.5px] whitespace-nowrap font-black font-mono w-[110px] min-w-[110px] max-w-[110px]">
                                    <div className="inline-flex items-center justify-center gap-1 w-full text-slate-900">
                                      <span className="text-slate-500 font-normal text-[9.5px]">R$</span>
                                      <span className="text-slate-900">
                                        {group.totalValor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 whitespace-nowrap font-mono w-[65px] min-w-[65px] max-w-[65px]">
                                    {Math.round(group.totalPeso).toLocaleString('pt-BR')}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          )
                        })}

                        {/* Total Geral Consolidado */}
                        <tr className="bg-slate-200/90 text-slate-950 font-black text-[11px] border-t-2 border-slate-300 divide-x divide-slate-300">
                          <td colSpan={2} className="py-1.5 px-2.5 uppercase tracking-wider whitespace-nowrap font-black">
                            Total Geral
                          </td>
                          <td className="py-1.5 px-2 text-center text-slate-950 whitespace-nowrap font-mono font-black">
                            {geralPedidos.toLocaleString('pt-BR')}
                          </td>
                          <td className="py-1.5 px-2 text-center text-slate-950 whitespace-nowrap font-mono font-black w-[80px] min-w-[80px] max-w-[80px]">
                            {Math.round(geralQtd).toLocaleString('pt-BR')}
                          </td>
                          <td className="py-1.5 px-2 text-center whitespace-nowrap font-mono font-black w-[90px] min-w-[90px] max-w-[90px]">
                            <div className="grid grid-cols-[18px_1fr] items-center gap-1 w-[72px] mx-auto">
                              <div className="flex justify-center items-center">
                                {renderCubSemaforo(geralCub)}
                              </div>
                              <span className="text-right text-slate-950 font-black">
                                {geralCub.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                          </td>
                          <td className="py-1.5 px-2 text-center whitespace-nowrap font-mono font-black w-[110px] min-w-[110px] max-w-[110px]">
                            <div className="inline-flex items-center justify-center gap-1 w-full">
                              <span className="text-slate-500 font-normal text-[9.5px]">R$</span>
                              <span>{geralValor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                            </div>
                          </td>
                          <td className="py-1.5 px-2 text-center text-slate-950 whitespace-nowrap font-mono font-black w-[65px] min-w-[65px] max-w-[65px]">
                            {Math.round(geralPeso).toLocaleString('pt-BR')}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ) : (
                  /* TABELA COMPARATIVA POR DESTINO (CARTEIRA X PROCESSO) */
                  <div className="w-full overflow-x-auto select-text">
                    <table className="w-full border-collapse font-sans text-slate-800 text-[10.5px] table-auto select-text">
                      <thead className="sticky top-0 z-20 bg-[#0e3b66] text-white uppercase text-[9.5px] font-black tracking-wider border-b border-[#0a2c4d]">
                        {/* Linha 1 de Cabeçalho: Super-headers */}
                        <tr className="divide-x divide-white/10 text-center">
                          <th
                            rowSpan={2}
                            onClick={() => handleCompSort('regiao')}
                            className="py-2 px-2.5 text-left font-extrabold cursor-pointer hover:bg-white/10 transition-colors select-none w-24 min-w-[90px]"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span>REGIÃO</span>
                              <span className="text-[9px] opacity-80">
                                {compSortField === 'regiao' ? (compSortAsc ? '▲' : '▼') : '▾'}
                              </span>
                            </div>
                          </th>

                          <th
                            rowSpan={2}
                            onClick={() => handleCompSort('destino')}
                            className="py-2.5 px-3 text-left font-extrabold cursor-pointer hover:bg-white/10 transition-colors select-none min-w-[170px]"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span>DESTINO</span>
                              <span className="text-[9px] opacity-80">
                                {compSortField === 'destino' ? (compSortAsc ? '▲' : '▼') : '▾'}
                              </span>
                            </div>
                          </th>

                          {/* Bloco EM CARTEIRA */}
                          {showCarteira && (
                            <th
                              colSpan={3}
                              className="py-1.5 px-2 bg-[#123e6b] text-sky-200 border-b border-white/10 font-black tracking-widest text-[10px]"
                            >
                              <div className="flex items-center justify-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-sky-400"></span>
                                <span>EM CARTEIRA</span>
                              </div>
                            </th>
                          )}

                          {/* Bloco EM PROCESSO */}
                          {showProcesso && (
                            <th
                              colSpan={3}
                              className="py-1.5 px-2 bg-[#184880] text-blue-100 border-b border-white/10 font-black tracking-widest text-[10px]"
                            >
                              <div className="flex items-center justify-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-300"></span>
                                <span>EM PROCESSO</span>
                              </div>
                            </th>
                          )}

                          {/* TOTAL PED */}
                          <th
                            rowSpan={2}
                            onClick={() => handleCompSort('totalPedidos')}
                            className="py-2 px-2 text-center font-extrabold cursor-pointer hover:bg-white/10 transition-colors select-none w-[70px] min-w-[66px] bg-[#0a2c4d]"
                          >
                            <div className="flex items-center justify-center gap-0.5">
                              <span>Total Ped</span>
                              <span className="text-[8px] opacity-70">
                                {compSortField === 'totalPedidos' ? (compSortAsc ? '▲' : '▼') : ''}
                              </span>
                            </div>
                          </th>

                          {/* TOTAL PÇS */}
                          <th
                            rowSpan={2}
                            onClick={() => handleCompSort('totalQtd')}
                            className="py-2 px-2 text-center font-extrabold cursor-pointer hover:bg-white/10 transition-colors select-none w-[80px] min-w-[80px] bg-[#0a2c4d]"
                          >
                            <div className="flex items-center justify-center gap-0.5">
                              <span>Total PÇS</span>
                              <span className="text-[8px] opacity-70">
                                {compSortField === 'totalQtd' ? (compSortAsc ? '▲' : '▼') : ''}
                              </span>
                            </div>
                          </th>

                          {/* TOTAL CUB */}
                          <th
                            rowSpan={2}
                            onClick={() => handleCompSort('totalCub')}
                            className="py-2 px-2 text-center font-extrabold cursor-pointer hover:bg-white/10 transition-colors select-none w-[75px] min-w-[75px] bg-[#0a2c4d]"
                          >
                            <div className="flex items-center justify-center gap-0.5">
                              <span>Total Cub</span>
                              <span className="text-[8px] opacity-70">
                                {compSortField === 'totalCub' ? (compSortAsc ? '▲' : '▼') : ''}
                              </span>
                            </div>
                          </th>
                        </tr>

                        {/* Linha 2 de Cabeçalho: Subcolunas */}
                        <tr className="divide-x divide-white/10 text-center text-[9px]">
                          {/* Subcolunas Carteira */}
                          {showCarteira && (
                            <>
                              <th
                                onClick={() => handleCompSort('carteiraPedidos')}
                                className="py-1.5 px-2 font-bold cursor-pointer hover:bg-white/10 transition-colors select-none w-[66px] min-w-[62px] bg-[#123e6b] text-sky-100"
                              >
                                <div className="flex items-center justify-center gap-0.5">
                                  <span>PEDIDO</span>
                                  <span className="text-[7.5px] opacity-70">
                                    {compSortField === 'carteiraPedidos' ? (compSortAsc ? '▲' : '▼') : ''}
                                  </span>
                                </div>
                              </th>
                              <th
                                onClick={() => handleCompSort('carteiraQtd')}
                                className="py-1.5 px-2 font-bold cursor-pointer hover:bg-white/10 transition-colors select-none w-[85px] min-w-[85px] bg-[#123e6b] text-sky-100"
                              >
                                <div className="flex items-center justify-center gap-0.5">
                                  <span>QUANTIDADE</span>
                                  <span className="text-[7.5px] opacity-70">
                                    {compSortField === 'carteiraQtd' ? (compSortAsc ? '▲' : '▼') : ''}
                                  </span>
                                </div>
                              </th>
                              <th
                                onClick={() => handleCompSort('carteiraCub')}
                                className="py-1.5 px-2 font-bold cursor-pointer hover:bg-white/10 transition-colors select-none w-[82px] min-w-[82px] bg-[#123e6b] text-sky-100"
                              >
                                <div className="flex items-center justify-center gap-0.5">
                                  <span>CUBAGEM</span>
                                  <span className="text-[7.5px] opacity-70">
                                    {compSortField === 'carteiraCub' ? (compSortAsc ? '▲' : '▼') : ''}
                                  </span>
                                </div>
                              </th>
                            </>
                          )}

                          {/* Subcolunas Processo */}
                          {showProcesso && (
                            <>
                              <th
                                onClick={() => handleCompSort('processoPedidos')}
                                className="py-1.5 px-2 font-bold cursor-pointer hover:bg-white/10 transition-colors select-none w-[66px] min-w-[62px] bg-[#184880] text-blue-100"
                              >
                                <div className="flex items-center justify-center gap-0.5">
                                  <span>PEDIDO</span>
                                  <span className="text-[7.5px] opacity-70">
                                    {compSortField === 'processoPedidos' ? (compSortAsc ? '▲' : '▼') : ''}
                                  </span>
                                </div>
                              </th>
                              <th
                                onClick={() => handleCompSort('processoQtd')}
                                className="py-1.5 px-2 font-bold cursor-pointer hover:bg-white/10 transition-colors select-none w-[85px] min-w-[85px] bg-[#184880] text-blue-100"
                              >
                                <div className="flex items-center justify-center gap-0.5">
                                  <span>QUANTIDADE</span>
                                  <span className="text-[7.5px] opacity-70">
                                    {compSortField === 'processoQtd' ? (compSortAsc ? '▲' : '▼') : ''}
                                  </span>
                                </div>
                              </th>
                              <th
                                onClick={() => handleCompSort('processoCub')}
                                className="py-1.5 px-2 font-bold cursor-pointer hover:bg-white/10 transition-colors select-none w-[75px] min-w-[75px] bg-[#184880] text-blue-100"
                              >
                                <div className="flex items-center justify-center gap-0.5">
                                  <span>CUBAGEM</span>
                                  <span className="text-[7.5px] opacity-70">
                                    {compSortField === 'processoCub' ? (compSortAsc ? '▲' : '▼') : ''}
                                  </span>
                                </div>
                              </th>
                            </>
                          )}
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-slate-100 font-sans">
                        {compRegiaoGroups.length === 0 ? (
                          <tr>
                            <td colSpan={2 + (showCarteira ? 3 : 0) + (showProcesso ? 3 : 0) + 3} className="py-12 text-center text-slate-400 italic">
                              Nenhum destino encontrado com os filtros selecionados.
                            </td>
                          </tr>
                        ) : (
                          compRegiaoGroups.map((group) => {
                            const isRegiaoCollapsed = !!collapsedRegioes[group.regiao]
                            return (
                              <React.Fragment key={group.regiao}>
                                {/* Cabeçalho do Grupo da Região:
                                    - Se RECOLHIDA: exibe subtotais em uma única linha
                                    - Se EXPANDIDA: exibe barra de título e depois os destinos
                                */}
                                {isRegiaoCollapsed ? (
                                  <tr className="bg-slate-100/95 hover:bg-slate-200/80 transition-colors text-slate-900 font-extrabold border-y border-slate-200 divide-x divide-slate-200">
                                    <td colSpan={2} className="py-1 px-2.5 uppercase tracking-wide text-[11px] whitespace-nowrap">
                                      <button
                                        type="button"
                                        onClick={() => toggleRegiao(group.regiao)}
                                        className="flex items-center gap-1.5 text-left text-slate-900 hover:text-blue-700 transition-colors cursor-pointer w-full select-none"
                                      >
                                        <span className="inline-flex items-center justify-center w-3.5 h-3.5 text-[10px] border rounded-xs leading-none mr-1 font-mono font-black shadow-2xs bg-blue-600 border-blue-600 text-white">
                                          +
                                        </span>
                                        <span className="text-slate-900 font-black">{group.regiao}</span>
                                        <span className="text-[10px] text-slate-500 font-normal lowercase ml-1">
                                          ({group.destinos.length} destinos - clique para expandir)
                                        </span>
                                      </button>
                                    </td>
                                    {showCarteira && (
                                      <>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-800 whitespace-nowrap font-mono">
                                          {group.carteiraPedidos > 0 ? group.carteiraPedidos.toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-800 whitespace-nowrap font-mono">
                                          {group.carteiraQtd > 0 ? (
                                            <div className="inline-flex items-center justify-center gap-1">
                                              <span>{Math.round(group.carteiraQtd).toLocaleString('pt-BR')}</span>
                                              {group.carteiraPedidosList.length > 0 && (
                                                <button
                                                  type="button"
                                                  onClick={e => {
                                                    e.stopPropagation()
                                                    handleCopyPedidosList(
                                                      group.carteiraPedidosList,
                                                      `comp-carteira-reg-${group.regiao}`,
                                                      'pedido'
                                                    )
                                                  }}
                                                  title={`Copiar ${group.carteiraPedidosList.length} pedido(s) em carteira de ${group.regiao}`}
                                                  className={`p-0.5 rounded transition-all cursor-pointer ${
                                                    copiedPedidosKey === `comp-carteira-reg-${group.regiao}`
                                                      ? 'text-emerald-600 opacity-100'
                                                      : 'text-slate-500 hover:text-blue-700 hover:bg-blue-100 opacity-80 hover:opacity-100'
                                                  }`}
                                                >
                                                  {copiedPedidosKey === `comp-carteira-reg-${group.regiao}` ? (
                                                    <Check size={11} />
                                                  ) : (
                                                    <Copy size={11} />
                                                  )}
                                                </button>
                                              )}
                                            </div>
                                          ) : '-'}
                                        </td>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 whitespace-nowrap font-mono">
                                          {group.carteiraCub > 0 ? (
                                            <div className="grid grid-cols-[16px_1fr] items-center gap-1 w-[68px] mx-auto">
                                              <div className="flex justify-center items-center">
                                                {renderCubSemaforo(group.carteiraCub)}
                                              </div>
                                              <span className="text-right font-black text-slate-900">
                                                {group.carteiraCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                              </span>
                                            </div>
                                          ) : '-'}
                                        </td>
                                      </>
                                    )}
                                    {showProcesso && (
                                      <>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-blue-700 bg-blue-50/30 whitespace-nowrap font-mono">
                                          {group.processoPedidos > 0 ? group.processoPedidos.toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-blue-700 bg-blue-50/30 whitespace-nowrap font-mono">
                                          {group.processoQtd > 0 ? Math.round(group.processoQtd).toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-blue-900 bg-blue-50/30 whitespace-nowrap font-mono">
                                          {group.processoCub > 0 ? group.processoCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                        </td>
                                      </>
                                    )}
                                    <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 bg-slate-100/40 whitespace-nowrap font-mono">
                                      {group.totalPedidos > 0 ? group.totalPedidos.toLocaleString('pt-BR') : '-'}
                                    </td>
                                    <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 bg-slate-100/40 whitespace-nowrap font-mono">
                                      {group.totalQtd > 0 ? Math.round(group.totalQtd).toLocaleString('pt-BR') : '-'}
                                    </td>
                                    <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-950 bg-slate-100/40 whitespace-nowrap font-mono">
                                      {group.totalCub > 0 ? group.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                    </td>
                                  </tr>
                                ) : (
                                  <tr className="bg-slate-100/90 hover:bg-slate-200/70 transition-colors text-slate-900 font-extrabold border-y border-slate-200">
                                    <td colSpan={2 + (showCarteira ? 3 : 0) + (showProcesso ? 3 : 0) + 3} className="py-1 px-2.5 uppercase tracking-wide text-[11px]">
                                      <button
                                        type="button"
                                        onClick={() => toggleRegiao(group.regiao)}
                                        className="flex items-center gap-1.5 text-left text-slate-900 hover:text-blue-700 transition-colors cursor-pointer w-full select-none"
                                      >
                                        <span className="inline-flex items-center justify-center w-3.5 h-3.5 text-[10px] border rounded-xs leading-none mr-1 font-mono font-black shadow-2xs border-slate-400/80 bg-white text-slate-700">
                                          -
                                        </span>
                                        <span className="text-slate-900 font-black">{group.regiao}</span>
                                        <span className="text-[10px] text-slate-500 font-normal lowercase ml-1">
                                          ({group.destinos.length} destinos)
                                        </span>
                                      </button>
                                    </td>
                                  </tr>
                                )}

                                {/* Linhas de Destino da Região */}
                                {!isRegiaoCollapsed && group.destinos.map((row, idx) => (
                                  <tr
                                    key={row.destino}
                                    className={`divide-x divide-slate-100 transition-colors hover:bg-blue-50/50 ${
                                      idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'
                                    }`}
                                  >
                                    {/* REGIÃO */}
                                    <td className="py-1 px-2.5 text-slate-600 text-[10.5px] font-bold whitespace-nowrap">
                                      {idx === 0 ? group.regiao : ''}
                                    </td>

                                    {/* DESTINO */}
                                    <td className="py-1.5 px-3 font-semibold text-slate-800 whitespace-nowrap text-left">
                                      {row.destino}
                                    </td>

                                    {/* EM CARTEIRA */}
                                    {showCarteira && (
                                      <>
                                        <td className="py-1.5 px-2 text-center text-slate-700 font-mono font-semibold whitespace-nowrap">
                                          {row.carteiraPedidosSet.size > 0 ? row.carteiraPedidosSet.size.toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1.5 px-2 text-center text-slate-700 font-mono font-medium whitespace-nowrap">
                                          {row.carteiraQtd > 0 ? (
                                            <div className="inline-flex items-center justify-center gap-1 group/copy">
                                              <span>{Math.round(row.carteiraQtd).toLocaleString('pt-BR')}</span>
                                              {row.carteiraPedidosSet.size > 0 && (
                                                <button
                                                  type="button"
                                                  onClick={e => {
                                                    e.stopPropagation()
                                                    handleCopyPedidosList(
                                                      Array.from(row.carteiraPedidosSet),
                                                      `comp-carteira-${row.destino}`,
                                                      'pedido'
                                                    )
                                                  }}
                                                  title={`Copiar ${row.carteiraPedidosSet.size} pedido(s) em carteira de ${row.destino}`}
                                                  className={`p-0.5 rounded transition-all cursor-pointer ${
                                                    copiedPedidosKey === `comp-carteira-${row.destino}`
                                                      ? 'text-emerald-600 opacity-100'
                                                      : 'text-slate-400 hover:text-blue-600 hover:bg-blue-50 opacity-70 hover:opacity-100'
                                                  }`}
                                                >
                                                  {copiedPedidosKey === `comp-carteira-${row.destino}` ? (
                                                    <Check size={11} />
                                                  ) : (
                                                    <Copy size={11} />
                                                  )}
                                                </button>
                                              )}
                                            </div>
                                          ) : '-'}
                                        </td>
                                        <td className="py-1.5 px-2 text-center text-slate-800 font-mono font-bold whitespace-nowrap">
                                          {row.carteiraCub > 0 ? (
                                            <div className="grid grid-cols-[16px_1fr] items-center gap-1 w-[68px] mx-auto">
                                              <div className="flex justify-center items-center">
                                                {renderCubSemaforo(row.carteiraCub)}
                                              </div>
                                              <span className="text-right font-bold text-slate-800">
                                                {row.carteiraCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                              </span>
                                            </div>
                                          ) : '-'}
                                        </td>
                                      </>
                                    )}

                                    {/* EM PROCESSO */}
                                    {showProcesso && (
                                      <>
                                        <td className="py-1.5 px-2 text-center text-blue-700 bg-blue-50/30 font-mono font-semibold whitespace-nowrap">
                                          {row.processoPedidosSet.size > 0 ? row.processoPedidosSet.size.toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1.5 px-2 text-center text-blue-700 bg-blue-50/30 font-mono font-medium whitespace-nowrap">
                                          {row.processoQtd > 0 ? Math.round(row.processoQtd).toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1.5 px-2 text-center text-blue-900 bg-blue-50/30 font-mono font-bold whitespace-nowrap">
                                          {row.processoCub > 0
                                            ? row.processoCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                            : '-'}
                                        </td>
                                      </>
                                    )}

                                    {/* TOTAL PED */}
                                    <td className="py-1.5 px-2 text-center text-slate-900 bg-slate-100/40 font-mono font-bold whitespace-nowrap">
                                      {row.pedidosSet.size > 0 ? row.pedidosSet.size.toLocaleString('pt-BR') : '-'}
                                    </td>

                                    {/* TOTAL PÇS */}
                                    <td className="py-1.5 px-2 text-center text-slate-900 bg-slate-100/40 font-mono font-bold whitespace-nowrap">
                                      {row.totalQtd > 0 ? Math.round(row.totalQtd).toLocaleString('pt-BR') : '-'}
                                    </td>

                                    {/* TOTAL CUB */}
                                    <td className="py-1.5 px-2 text-center text-slate-950 bg-slate-100/40 font-mono font-black whitespace-nowrap">
                                      {row.totalCub > 0
                                        ? row.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                        : '-'}
                                    </td>
                                  </tr>
                                ))}

                                {/* Subtotal da Região (Ex: CAPITAL TOTAL) */}
                                {!isRegiaoCollapsed && (
                                  <tr className="bg-slate-100/90 text-slate-900 font-black border-y border-slate-200 divide-x divide-slate-200">
                                    <td colSpan={2} className="py-1 px-2.5 tracking-wide uppercase text-[10.5px] font-black whitespace-nowrap text-slate-900">
                                      {group.regiao} TOTAL
                                    </td>
                                    {showCarteira && (
                                      <>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-800 whitespace-nowrap font-mono">
                                          {group.carteiraPedidos > 0 ? group.carteiraPedidos.toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-800 whitespace-nowrap font-mono">
                                          {group.carteiraQtd > 0 ? (
                                            <div className="inline-flex items-center justify-center gap-1">
                                              <span>{Math.round(group.carteiraQtd).toLocaleString('pt-BR')}</span>
                                              {group.carteiraPedidosList.length > 0 && (
                                                <button
                                                  type="button"
                                                  onClick={e => {
                                                    e.stopPropagation()
                                                    handleCopyPedidosList(
                                                      group.carteiraPedidosList,
                                                      `comp-carteira-reg-${group.regiao}`,
                                                      'pedido'
                                                    )
                                                  }}
                                                  title={`Copiar ${group.carteiraPedidosList.length} pedido(s) em carteira de ${group.regiao}`}
                                                  className={`p-0.5 rounded transition-all cursor-pointer ${
                                                    copiedPedidosKey === `comp-carteira-reg-${group.regiao}`
                                                      ? 'text-emerald-600 opacity-100'
                                                      : 'text-slate-500 hover:text-blue-700 hover:bg-blue-100 opacity-80 hover:opacity-100'
                                                  }`}
                                                >
                                                  {copiedPedidosKey === `comp-carteira-reg-${group.regiao}` ? (
                                                    <Check size={11} />
                                                  ) : (
                                                    <Copy size={11} />
                                                  )}
                                                </button>
                                              )}
                                            </div>
                                          ) : '-'}
                                        </td>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 whitespace-nowrap font-mono">
                                          {group.carteiraCub > 0 ? (
                                            <div className="grid grid-cols-[16px_1fr] items-center gap-1 w-[68px] mx-auto">
                                              <div className="flex justify-center items-center">
                                                {renderCubSemaforo(group.carteiraCub)}
                                              </div>
                                              <span className="text-right font-black text-slate-900">
                                                {group.carteiraCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                              </span>
                                            </div>
                                          ) : '-'}
                                        </td>
                                      </>
                                    )}
                                    {showProcesso && (
                                      <>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-blue-700 bg-blue-50/30 whitespace-nowrap font-mono">
                                          {group.processoPedidos > 0 ? group.processoPedidos.toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-blue-700 bg-blue-50/30 whitespace-nowrap font-mono">
                                          {group.processoQtd > 0 ? Math.round(group.processoQtd).toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1 px-2 text-center text-[10.5px] font-black text-blue-900 bg-blue-50/30 whitespace-nowrap font-mono">
                                          {group.processoCub > 0 ? group.processoCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                        </td>
                                      </>
                                    )}
                                    <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 bg-slate-100/40 whitespace-nowrap font-mono">
                                      {group.totalPedidos > 0 ? group.totalPedidos.toLocaleString('pt-BR') : '-'}
                                    </td>
                                    <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-900 bg-slate-100/40 whitespace-nowrap font-mono">
                                      {group.totalQtd > 0 ? Math.round(group.totalQtd).toLocaleString('pt-BR') : '-'}
                                    </td>
                                    <td className="py-1 px-2 text-center text-[10.5px] font-black text-slate-950 bg-slate-100/40 whitespace-nowrap font-mono">
                                      {group.totalCub > 0 ? group.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            )
                          })
                        )}

                        {/* TOTAL GERAL */}
                        {comparativeDestinos.length > 0 && (
                          <tr className="bg-[#0e3b66] text-white font-extrabold uppercase text-[10px] tracking-wide border-t-2 border-[#0a2c4d] divide-x divide-white/10 sticky bottom-0 z-10 shadow-md">
                            <td colSpan={2} className="py-2.5 px-3 text-left font-black">
                              TOTAL GERAL
                            </td>
                            {showCarteira && (
                              <>
                                <td className="py-2.5 px-2 text-center font-mono font-bold text-sky-200">
                                  {compTotals.carteiraPedidos.toLocaleString('pt-BR')}
                                </td>
                                <td className="py-2.5 px-2 text-center font-mono font-bold text-sky-200">
                                  <div className="inline-flex items-center justify-center gap-1">
                                    <span>{Math.round(compTotals.carteiraQtd).toLocaleString('pt-BR')}</span>
                                    {compTotals.carteiraPedidosList.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={e => {
                                          e.stopPropagation()
                                          handleCopyPedidosList(
                                            compTotals.carteiraPedidosList,
                                            'comp-carteira-total-geral',
                                            'pedido'
                                          )
                                        }}
                                        title={`Copiar todos os ${compTotals.carteiraPedidosList.length} pedido(s) em carteira`}
                                        className={`p-0.5 rounded transition-all cursor-pointer ${
                                          copiedPedidosKey === 'comp-carteira-total-geral'
                                            ? 'text-emerald-300 opacity-100'
                                            : 'text-sky-300/80 hover:text-white hover:bg-white/15'
                                        }`}
                                      >
                                        {copiedPedidosKey === 'comp-carteira-total-geral' ? (
                                          <Check size={12} />
                                        ) : (
                                          <Copy size={12} />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 px-2 text-center font-mono font-black text-sky-100">
                                  {compTotals.carteiraCub > 0 ? (
                                    <div className="grid grid-cols-[16px_1fr] items-center gap-1 w-[68px] mx-auto">
                                      <div className="flex justify-center items-center">
                                        {renderCubSemaforo(compTotals.carteiraCub)}
                                      </div>
                                      <span className="text-right font-black text-sky-100">
                                        {compTotals.carteiraCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                      </span>
                                    </div>
                                  ) : '-'}
                                </td>
                              </>
                            )}
                            {showProcesso && (
                              <>
                                <td className="py-2.5 px-2 text-center font-mono font-bold text-sky-200 bg-[#164e85]">
                                  {compTotals.processoPedidos.toLocaleString('pt-BR')}
                                </td>
                                <td className="py-2.5 px-2 text-center font-mono font-bold text-sky-200 bg-[#164e85]">
                                  {Math.round(compTotals.processoQtd).toLocaleString('pt-BR')}
                                </td>
                                <td className="py-2.5 px-2 text-center font-mono font-black text-sky-100 bg-[#164e85]">
                                  {compTotals.processoCub > 0 ? compTotals.processoCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                </td>
                              </>
                            )}
                            <td className="py-2.5 px-2 text-center font-mono font-black text-white bg-[#0a2c4d]">
                              {compTotals.totalPedidos.toLocaleString('pt-BR')}
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono font-black text-white bg-[#0a2c4d]">
                              {Math.round(compTotals.totalQtd).toLocaleString('pt-BR')}
                            </td>
                            <td className="py-2.5 px-2 text-center font-mono font-black text-white bg-[#0a2c4d]">
                              {compTotals.totalCub > 0 ? compTotals.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

              {/* LADO DIREITO: ÁREA RESERVADA PARA TABELAS/VISÕES DO PAINEL LATERAL */}
              <div className={`space-y-3 w-full min-w-0 ${planRightTab === 'visao2' || planRightTab === 'visao3' || planRightTab === 'agingModal' || planRightTab === 'cronograma' || isLeftPanelCollapsed ? 'flex-1' : 'flex-1 xl:max-w-[700px] 2xl:max-w-[740px]'}`}>
                {/* BOTÃO EXPANDIR MOBILE SE ESTIVER RECOLHIDO */}
                {isLeftPanelCollapsed && (
                  <div className="xl:hidden flex items-center justify-between p-2.5 bg-[#0e3b66] text-white rounded-xl shadow-xs">
                    <span className="text-xs font-bold text-sky-200">Painel de Destinos & Regiões recolhido</span>
                    <button
                      type="button"
                      onClick={() => setIsLeftPanelCollapsed(false)}
                      className="flex items-center gap-1.5 px-3 py-1 bg-sky-500 hover:bg-sky-400 text-white rounded-lg text-xs font-bold cursor-pointer transition-all"
                    >
                      <PanelLeftOpen size={14} />
                      <span>Expandir Painel</span>
                    </button>
                  </div>
                )}
                {/* 4 BOTÕES DE VISÃO DO PAINEL LATERAL */}
                <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/90 shadow-2xs flex-wrap">
                  <button
                    type="button"
                    onClick={() => setPlanRightTab('linha')}
                    className={`flex-1 min-w-[110px] py-1.5 px-2.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      planRightTab === 'linha'
                        ? 'bg-[#0e3b66] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    <Boxes size={14} className={planRightTab === 'linha' ? 'text-sky-300' : 'text-slate-400'} />
                    <span>Por Linha & Itens</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPlanRightTab('datas')}
                    className={`flex-1 min-w-[125px] py-1.5 px-2.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      planRightTab === 'datas'
                        ? 'bg-[#0e3b66] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    <CalendarDays size={14} className={planRightTab === 'datas' ? 'text-sky-300' : 'text-slate-400'} />
                    <span>Dt. Pedido x Prev. Entrega</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPlanRightTab('visao3')}
                    className={`flex-1 min-w-[115px] py-1.5 px-2.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      planRightTab === 'visao3'
                        ? 'bg-[#0e3b66] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    <Activity size={14} className={planRightTab === 'visao3' ? 'text-sky-300' : 'text-slate-400'} />
                    <span>Painel Operacional</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPlanRightTab('agingModal')}
                    className={`flex-1 min-w-[125px] py-1.5 px-2.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      planRightTab === 'agingModal'
                        ? 'bg-[#0e3b66] text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    <Layers size={14} className={planRightTab === 'agingModal' ? 'text-sky-300' : 'text-slate-400'} />
                    <span>Aging x Modalidade</span>
                  </button>

                  {hasPermission('pcp-js-martins', 'sub-pcp-painel-cronograma') && (
                    <button
                      type="button"
                      onClick={() => setPlanRightTab('cronograma')}
                      className={`flex-1 min-w-[130px] py-1.5 px-2.5 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        planRightTab === 'cronograma'
                          ? 'bg-[#0e3b66] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                      }`}
                    >
                      <ClipboardList size={14} className={planRightTab === 'cronograma' ? 'text-sky-300' : 'text-slate-400'} />
                      <span>Painel Cronograma</span>
                    </button>
                  )}
                </div>

                {/* ------------------------------------------------------------ */}
                {/* VISÃO 1: POR LINHA & DETALHE DE PRODUTOS                    */}
                {/* ------------------------------------------------------------ */}
                {planRightTab === 'linha' && (
                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col">
                    {/* Cabeçalho da Tabela de Linhas */}
                    <div className="px-3.5 py-2.5 bg-[#0e3b66] text-white flex items-center justify-between border-b border-[#0a2c4d] gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Boxes size={15} className="text-sky-300 shrink-0" />
                        <span className="text-[11px] font-black tracking-wide uppercase">
                          Consolidação por Linha & Detalhe de Produtos
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-[#164e85] text-sky-100 border border-sky-500/30 font-bold whitespace-nowrap">
                          {linhaSummaries.length} linhas ({linhaTotals.totalItens} itens)
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Busca rápida interna de produtos/linhas */}
                        <div className="relative">
                          <Search className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" size={11} />
                          <input
                            type="text"
                            value={planRightSearch}
                            onChange={e => setPlanRightSearch(e.target.value)}
                            placeholder="Buscar produto ou linha..."
                            className="pl-6 pr-2 py-0.5 text-[10.5px] rounded-md bg-[#0a2c4d] text-white placeholder-slate-400 border border-sky-500/30 focus:outline-none focus:ring-1 focus:ring-sky-400 w-36 sm:w-44 transition-all"
                          />
                          {planRightSearch && (
                            <button
                              type="button"
                              onClick={() => setPlanRightSearch('')}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                              title="Limpar busca interna"
                            >
                              <X size={10} />
                            </button>
                          )}
                        </div>

                        {/* Botões Expandir / Recolher Tudo */}
                        <div className="flex items-center bg-[#072440] p-0.5 rounded-lg border border-sky-400/25">
                          <button
                            type="button"
                            onClick={() => setCollapsedLinhas(new Set())}
                            title="Expandir todas as linhas"
                            className="px-2 py-0.5 text-[9.5px] font-bold text-sky-200/90 hover:text-white hover:bg-white/10 rounded transition-all cursor-pointer"
                          >
                            Expandir
                          </button>
                          <button
                            type="button"
                            onClick={() => setCollapsedLinhas(new Set(linhaSummaries.map(l => l.linha)))}
                            title="Recolher todas as linhas"
                            className="px-2 py-0.5 text-[9.5px] font-bold text-sky-200/90 hover:text-white hover:bg-white/10 rounded transition-all cursor-pointer"
                          >
                            Recolher
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Tabela de Linhas e Itens */}
                    <div className="w-full overflow-x-auto select-text">
                      <table className="w-full border-collapse font-sans text-slate-800 text-[10.5px] table-auto">
                        <thead className="sticky top-0 z-20 bg-[#0e3b66] text-white uppercase text-[9.5px] font-black tracking-wider border-b border-[#0a2c4d]">
                          <tr className="divide-x divide-white/10 text-center select-none">
                            <th
                              onClick={() => handleLinhaSort('ibm')}
                              title="Clique para classificar por IBM"
                              className="py-2 px-2 text-center font-extrabold w-[75px] min-w-[75px] cursor-pointer hover:bg-white/10 transition-colors"
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>IBM</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {linhaSortKey === 'ibm' ? (linhaSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            <th
                              onClick={() => handleLinhaSort('item')}
                              title="Clique para classificar por Código do Item"
                              className="py-2 px-2 text-center font-extrabold w-[80px] min-w-[80px] cursor-pointer hover:bg-white/10 transition-colors"
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>ITEM</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {linhaSortKey === 'item' ? (linhaSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            <th
                              onClick={() => handleLinhaSort('linha')}
                              title="Clique para classificar por Linha / Descrição"
                              className="py-2 px-2.5 text-left font-extrabold min-w-[200px] cursor-pointer hover:bg-white/10 transition-colors"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span>LINHA / DESCRIÇÃO</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {linhaSortKey === 'linha' ? (linhaSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            <th
                              onClick={() => handleLinhaSort('totalQtd')}
                              title="Clique para classificar por Quantidade"
                              className="py-2 px-2 text-center font-extrabold w-[65px] min-w-[65px] cursor-pointer hover:bg-white/10 transition-colors"
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>QTD</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {linhaSortKey === 'totalQtd' ? (linhaSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            <th
                              onClick={() => handleLinhaSort('totalCub')}
                              title="Clique para classificar por Cubagem"
                              className="py-2 px-2 text-center font-extrabold w-[75px] min-w-[75px] cursor-pointer hover:bg-white/10 transition-colors"
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>CUBAGEM</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {linhaSortKey === 'totalCub' ? (linhaSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            <th
                              onClick={() => handleLinhaSort('totalValor')}
                              title="Clique para classificar por Valor Total"
                              className="py-2 px-2 text-center font-extrabold w-[95px] min-w-[95px] cursor-pointer hover:bg-white/10 transition-colors"
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>VALOR$</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {linhaSortKey === 'totalValor' ? (linhaSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            <th
                              onClick={() => handleLinhaSort('totalPeso')}
                              title="Clique para classificar por Peso Total"
                              className="py-2 px-2 text-center font-extrabold w-[65px] min-w-[65px] cursor-pointer hover:bg-white/10 transition-colors"
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>PESO</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {linhaSortKey === 'totalPeso' ? (linhaSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {filteredLinhaSummaries.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-8 text-center text-slate-400 text-xs font-medium">
                                Nenhum registro encontrado para os filtros ativos.
                              </td>
                            </tr>
                          ) : (
                            filteredLinhaSummaries.map(group => {
                              const isCollapsed = collapsedLinhas.has(group.linha)
                              return (
                                <React.Fragment key={group.linha}>
                                  {/* Linha Cabeçalho da Linha (Nível 1) */}
                                  <tr
                                    onClick={() => toggleCollapseLinha(group.linha)}
                                    className="bg-slate-100/90 hover:bg-slate-200/80 transition-colors cursor-pointer font-bold border-y border-slate-200 divide-x divide-slate-200/80 select-none"
                                  >
                                    <td colSpan={3} className="py-1.5 px-2.5 text-slate-900">
                                      <div className="flex items-center gap-1.5">
                                        <span className="w-4 h-4 rounded flex items-center justify-center bg-white border border-slate-300 text-[10px] font-black text-slate-700 shadow-2xs shrink-0">
                                          {isCollapsed ? '+' : '−'}
                                        </span>
                                        <span className="font-extrabold text-[11px] text-slate-900">{group.linha}</span>
                                        <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-blue-100 text-blue-800 font-extrabold ml-1 shrink-0">
                                          {group.totalItens} {group.totalItens === 1 ? 'item' : 'itens'}
                                        </span>
                                      </div>
                                    </td>
                                    <td className="py-1.5 px-2 text-center font-mono font-black text-slate-900">
                                      {Math.round(group.totalQtd).toLocaleString('pt-BR')}
                                    </td>
                                    <td className="py-1.5 px-2 text-center font-mono font-black text-slate-900">
                                      {group.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </td>
                                    <td className="py-1.5 px-2 text-center font-mono font-black text-slate-900">
                                      <span className="text-slate-400 font-normal text-[8.5px] mr-0.5">R$</span>
                                      {group.totalValor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </td>
                                    <td className="py-1.5 px-2 text-center font-mono font-black text-slate-900">
                                      {Math.round(group.totalPeso).toLocaleString('pt-BR')}
                                    </td>
                                  </tr>

                                  {/* Detalhe dos Itens dessa Linha (Nível 2) */}
                                  {!isCollapsed && group.itens.map(item => (
                                    <tr
                                      key={item.item}
                                      className="hover:bg-blue-50/40 transition-colors divide-x divide-slate-100 text-[10px]"
                                    >
                                      <td className="py-1 px-2 text-center font-mono font-medium text-slate-600 bg-slate-50/40 w-[75px] min-w-[75px]">
                                        {item.ibm || '-'}
                                      </td>
                                      <td className="py-1 px-2 text-center font-mono font-bold text-blue-700 bg-blue-50/20 w-[80px] min-w-[80px]">
                                        {item.item}
                                      </td>
                                      <td className="py-1 px-3 text-slate-700">
                                        <span className="line-clamp-1" title={item.descricao}>
                                          {item.descricao}
                                        </span>
                                      </td>
                                      <td className="py-1 px-2 text-center font-mono font-bold text-slate-800">
                                        {Math.round(item.quantidade).toLocaleString('pt-BR')}
                                      </td>
                                      <td className="py-1 px-2 text-center font-mono font-semibold text-slate-800">
                                        {item.cubagem.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </td>
                                      <td className="py-1 px-2 text-center font-mono text-slate-800">
                                        <span className="text-slate-400 font-normal text-[8.5px] mr-0.5">R$</span>
                                        {item.valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </td>
                                      <td className="py-1 px-2 text-center font-mono text-slate-700">
                                        {Math.round(item.peso).toLocaleString('pt-BR')}
                                      </td>
                                    </tr>
                                  ))}
                                </React.Fragment>
                              )
                            })
                          )}
                        </tbody>

                        {/* Rodapé Total Geral */}
                        <tfoot className="sticky bottom-0 z-20 bg-[#0e3b66] text-white font-black text-[10px] uppercase border-t-2 border-[#0a2c4d]">
                          <tr className="divide-x divide-white/10">
                            <td colSpan={3} className="py-2 px-3 tracking-wider">
                              TOTAL GERAL ({linhaTotals.totalLinhas} LINHAS / {linhaTotals.totalItens} ITENS)
                            </td>
                            <td className="py-2 px-2 text-center font-mono font-black text-white">
                              {Math.round(linhaTotals.totalQtd).toLocaleString('pt-BR')}
                            </td>
                            <td className="py-2 px-2 text-center font-mono font-black text-white">
                              {linhaTotals.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-2 px-2 text-center font-mono font-black text-white">
                              <span className="text-sky-300 font-normal text-[8.5px] mr-0.5">R$</span>
                              {linhaTotals.totalValor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="py-2 px-2 text-center font-mono font-black text-white">
                              {Math.round(linhaTotals.totalPeso).toLocaleString('pt-BR')}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}

                {/* ------------------------------------------------------------ */}
                {/* VISÃO 2: CRUZAMENTO DTPEDIDO x PREVENTREGA (CARTEIRA X PROCESSO) */}
                {/* ------------------------------------------------------------ */}
                {planRightTab === 'datas' && (
                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col w-full">
                    {/* Cabeçalho da Tabela de Datas */}
                    <div className="px-3.5 py-2.5 bg-[#0e3b66] text-white flex items-center justify-between border-b border-[#0a2c4d] gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <CalendarDays size={15} className="text-sky-300 shrink-0" />
                        <span className="text-[11px] font-black tracking-wide uppercase">
                          {isGroupByPrev
                            ? 'Cruzamento Previsão Entrega x Dt. Pedido (Carteira vs Processo)'
                            : (isAbaFiltered ? 'Cruzamento Dt. Pedido x DTPedido (Carteira vs Processo)' : 'Cruzamento Dt. Pedido x Previsão Entrega (Carteira vs Processo)')
                          }
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-[#164e85] text-sky-100 border border-sky-500/30 font-bold whitespace-nowrap">
                          {sortedDateGroups.length} datas {isGroupByPrev ? '(Prev. Entrega)' : '(Dt. Pedido)'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {/* Busca rápida de datas */}
                        <div className="relative">
                          <Search className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" size={11} />
                          <input
                            type="text"
                            value={planRightSearch}
                            onChange={e => setPlanRightSearch(e.target.value)}
                            placeholder="Buscar data (ex: 25/11)..."
                            className="pl-6 pr-2 py-0.5 text-[10.5px] rounded-md bg-[#0a2c4d] text-white placeholder-slate-400 border border-sky-500/30 focus:outline-none focus:ring-1 focus:ring-sky-400 w-36 sm:w-44 transition-all"
                          />
                          {planRightSearch && (
                            <button
                              type="button"
                              onClick={() => setPlanRightSearch('')}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                              title="Limpar busca interna"
                            >
                              <X size={10} />
                            </button>
                          )}
                        </div>

                        {/* Botão Alternar Agrupamento (Dt. Pedido vs Prev. Entrega) */}
                        <div className="flex items-center bg-[#072440] p-0.5 rounded-lg border border-sky-400/25">
                          <button
                            type="button"
                            onClick={() => {
                              setDateGroupMode('dtPedido')
                              setDateSortKey('dtPedido')
                              setDateSortAsc(false)
                              setExpandedDates(new Set())
                            }}
                            title="Agrupar por Data do Pedido"
                            className={`px-2 py-0.5 text-[9.5px] font-bold rounded transition-all cursor-pointer ${
                              dateGroupMode === 'dtPedido'
                                ? 'bg-blue-600 text-white shadow-xs'
                                : 'text-sky-200/80 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            Dt. Pedido
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDateGroupMode('prevEntrega')
                              setDateSortKey('prevEntrega')
                              setDateSortAsc(true)
                              setExpandedDates(new Set())
                            }}
                            title="Agrupar por Previsão de Entrega"
                            className={`px-2 py-0.5 text-[9.5px] font-bold rounded transition-all cursor-pointer ${
                              dateGroupMode === 'prevEntrega'
                                ? 'bg-blue-600 text-white shadow-xs'
                                : 'text-sky-200/80 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            Prev. Entrega
                          </button>
                        </div>

                        {/* Botões Expandir / Recolher Tudo */}
                        <div className="flex items-center bg-[#072440] p-0.5 rounded-lg border border-sky-400/25">
                          <button
                            type="button"
                            onClick={() => setExpandedDates(new Set(sortedDateGroups.map(d => d.dateStr)))}
                            title="Expandir todas as datas"
                            className="px-2 py-0.5 text-[9.5px] font-bold text-sky-200/90 hover:text-white hover:bg-white/10 rounded transition-all cursor-pointer"
                          >
                            Expandir
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedDates(new Set())}
                            title="Recolher todas as datas"
                            className="px-2 py-0.5 text-[9.5px] font-bold text-sky-200/90 hover:text-white hover:bg-white/10 rounded transition-all cursor-pointer"
                          >
                            Recolher
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Tabela DTPEDIDO x PREVENTREGA */}
                    <div className="w-full overflow-x-auto select-text">
                      <table className="w-full border-collapse font-sans text-slate-800 text-[10px] table-auto">
                        <thead className="sticky top-0 z-20 bg-[#0e3b66] text-white uppercase text-[8.5px] font-black tracking-wider border-b border-[#0a2c4d]">
                          {/* Super-headers */}
                          <tr className="divide-x divide-white/10 text-center">
                            <th colSpan={2} className="py-1 px-2 bg-[#0e3b66] text-white tracking-widest font-extrabold">
                              <div className="flex items-center justify-center gap-2">
                                <span>DATAS</span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    const next = dateGroupMode === 'dtPedido' ? 'prevEntrega' : 'dtPedido'
                                    setDateGroupMode(next)
                                    setDateSortKey(next)
                                    setDateSortAsc(next === 'prevEntrega')
                                    setExpandedDates(new Set())
                                  }}
                                  title={`Clique para alternar agrupamento (atualmente: ${dateGroupMode === 'dtPedido' ? 'Dt. Pedido' : 'Prev. Entrega'})`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/20 hover:bg-sky-500/35 text-sky-200 hover:text-white border border-sky-400/30 text-[8px] font-bold tracking-normal transition-all cursor-pointer normal-case shadow-2xs"
                                >
                                  <ArrowLeftRight size={10} className="text-sky-300" />
                                  <span>Alternar ({dateGroupMode === 'dtPedido' ? 'Dt. Pedido' : 'Prev. Entrega'})</span>
                                </button>
                              </div>
                            </th>
                            {showCarteira && (
                              <th colSpan={3} className="py-1 px-2 bg-[#123e6b] text-sky-200 tracking-widest font-black">
                                <div className="flex items-center justify-center gap-1.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-sky-400"></span>
                                  <span>EM CARTEIRA</span>
                                </div>
                              </th>
                            )}
                            {showProcesso && (
                              <th colSpan={3} className="py-1 px-2 bg-[#184880] text-blue-100 tracking-widest font-black">
                                <div className="flex items-center justify-center gap-1.5">
                                  <span className="w-1.5 h-1.5 rounded-full bg-blue-300"></span>
                                  <span>EM PROCESSO</span>
                                </div>
                              </th>
                            )}
                            <th colSpan={3} className="py-1 px-2 bg-[#0a2c4d] text-white tracking-widest font-black">
                              TOTAL CONSOLIDADO
                            </th>
                          </tr>

                          {/* Subcolunas com Classificação (Sort) */}
                          <tr className="divide-x divide-white/10 text-center text-[8px] select-none">
                            {/* Coluna 1 (Agrupamento Principal) */}
                            <th
                              onClick={() => handleDateSort(isGroupByPrev ? 'prevEntrega' : 'dtPedido')}
                              title={isGroupByPrev ? "Clique para classificar por Previsão de Entrega" : "Clique para classificar por Data do Pedido"}
                              className={`py-1.5 px-1.5 font-bold ${isGroupByPrev ? 'min-w-[136px]' : 'min-w-[106px]'} bg-[#0c3359] cursor-pointer hover:bg-[#14487a] transition-colors whitespace-nowrap`}
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>{isGroupByPrev ? (isAbaFiltered ? 'DTPEDIDO' : 'PREV. ENTREGA') : 'DT. PEDIDO'}</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {dateSortKey === (isGroupByPrev ? 'prevEntrega' : 'dtPedido') ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>

                            {/* Coluna 2 (Agrupamento Secundário) */}
                            <th
                              onClick={() => handleDateSort(isGroupByPrev ? 'dtPedido' : 'prevEntrega')}
                              title={isGroupByPrev ? "Clique para classificar por Data do Pedido" : (isAbaFiltered ? "Clique para classificar por Data do Pedido" : "Clique para classificar por Previsão de Entrega")}
                              className={`py-1.5 px-1.5 font-bold ${isGroupByPrev ? 'min-w-[78px]' : 'min-w-[104px]'} bg-[#0c3359] cursor-pointer hover:bg-[#14487a] transition-colors whitespace-nowrap`}
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>{isGroupByPrev ? 'DT. PEDIDO' : (isAbaFiltered ? 'DTPedido' : 'PREV. ENTREGA')}</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {dateSortKey === (isGroupByPrev ? 'dtPedido' : 'prevEntrega') ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            {/* Carteira */}
                            {showCarteira && (
                              <>
                                <th
                                  onClick={() => handleDateSort('carteiraPedidos')}
                                  title="Clique para classificar por Pedidos em Carteira"
                                  className="py-1.5 px-1 font-bold min-w-[46px] bg-[#123e6b] text-sky-100 cursor-pointer hover:bg-[#1c548e] transition-colors whitespace-nowrap"
                                >
                                  <div className="flex items-center justify-center gap-0.5">
                                    <span>PEDIDOS</span>
                                    <span className="text-[7.5px] text-sky-300 font-mono">
                                      {dateSortKey === 'carteiraPedidos' ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                    </span>
                                  </div>
                                </th>
                                <th
                                  onClick={() => handleDateSort('carteiraQtd')}
                                  title="Clique para classificar por Peças em Carteira"
                                  className="py-1.5 px-1 font-bold min-w-[46px] bg-[#123e6b] text-sky-100 cursor-pointer hover:bg-[#1c548e] transition-colors whitespace-nowrap"
                                >
                                  <div className="flex items-center justify-center gap-0.5">
                                    <span>PEÇAS</span>
                                    <span className="text-[7.5px] text-sky-300 font-mono">
                                      {dateSortKey === 'carteiraQtd' ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                    </span>
                                  </div>
                                </th>
                                <th
                                  onClick={() => handleDateSort('carteiraCub')}
                                  title="Clique para classificar por Cubagem em Carteira"
                                  className="py-1.5 px-1 font-bold min-w-[48px] bg-[#123e6b] text-sky-100 cursor-pointer hover:bg-[#1c548e] transition-colors whitespace-nowrap"
                                >
                                  <div className="flex items-center justify-center gap-0.5">
                                    <span>CUBAGEM</span>
                                    <span className="text-[7.5px] text-sky-300 font-mono">
                                      {dateSortKey === 'carteiraCub' ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                    </span>
                                  </div>
                                </th>
                              </>
                            )}
                            {/* Processo */}
                            {showProcesso && (
                              <>
                                <th
                                  onClick={() => handleDateSort('processoPedidos')}
                                  title="Clique para classificar por Pedidos em Processo"
                                  className="py-1.5 px-1 font-bold min-w-[46px] bg-[#184880] text-blue-100 cursor-pointer hover:bg-[#205b9e] transition-colors whitespace-nowrap"
                                >
                                  <div className="flex items-center justify-center gap-0.5">
                                    <span>PEDIDOS</span>
                                    <span className="text-[7.5px] text-sky-300 font-mono">
                                      {dateSortKey === 'processoPedidos' ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                    </span>
                                  </div>
                                </th>
                                <th
                                  onClick={() => handleDateSort('processoQtd')}
                                  title="Clique para classificar por Peças em Processo"
                                  className="py-1.5 px-1 font-bold min-w-[46px] bg-[#184880] text-blue-100 cursor-pointer hover:bg-[#205b9e] transition-colors whitespace-nowrap"
                                >
                                  <div className="flex items-center justify-center gap-0.5">
                                    <span>PEÇAS</span>
                                    <span className="text-[7.5px] text-sky-300 font-mono">
                                      {dateSortKey === 'processoQtd' ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                    </span>
                                  </div>
                                </th>
                                <th
                                  onClick={() => handleDateSort('processoCub')}
                                  title="Clique para classificar por Cubagem em Processo"
                                  className="py-1.5 px-1 font-bold min-w-[48px] bg-[#184880] text-blue-100 cursor-pointer hover:bg-[#205b9e] transition-colors whitespace-nowrap"
                                >
                                  <div className="flex items-center justify-center gap-0.5">
                                    <span>CUBAGEM</span>
                                    <span className="text-[7.5px] text-sky-300 font-mono">
                                      {dateSortKey === 'processoCub' ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                    </span>
                                  </div>
                                </th>
                              </>
                            )}
                            {/* Total */}
                            <th
                              onClick={() => handleDateSort('totalPedidos')}
                              title="Clique para classificar por Total de Pedidos"
                              className="py-1.5 px-1 font-bold min-w-[46px] bg-[#0a2c4d] text-white cursor-pointer hover:bg-[#124270] transition-colors whitespace-nowrap"
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>TOTAL PED</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {dateSortKey === 'totalPedidos' ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            <th
                              onClick={() => handleDateSort('totalQtd')}
                              title="Clique para classificar por Total de Peças"
                              className="py-1.5 px-1 font-bold min-w-[46px] bg-[#0a2c4d] text-white cursor-pointer hover:bg-[#124270] transition-colors whitespace-nowrap"
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>TOTAL PÇS</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {dateSortKey === 'totalQtd' ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            <th
                              onClick={() => handleDateSort('totalCub')}
                              title="Clique para classificar por Total de Cubagem"
                              className="py-1.5 px-1 font-bold min-w-[48px] bg-[#0a2c4d] text-white cursor-pointer hover:bg-[#124270] transition-colors whitespace-nowrap"
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>TOTAL CUB</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {dateSortKey === 'totalCub' ? (dateSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {filteredDateGroups.length === 0 ? (
                            <tr>
                              <td colSpan={2 + (showCarteira ? 3 : 0) + (showProcesso ? 3 : 0) + 3} className="py-8 text-center text-slate-400 text-xs font-medium">
                                Nenhum registro encontrado para os filtros ativos.
                              </td>
                            </tr>
                          ) : (
                            filteredDateGroups.map(group => {
                              const isCollapsed = !expandedDates.has(group.dateStr)
                              return (
                                <React.Fragment key={group.dateStr}>
                                  {/* Linha Grupo Principal (Nível 1) */}
                                  <tr
                                    onClick={() => {
                                      if (group.itens.length > 1) toggleCollapseDate(group.dateStr)
                                    }}
                                    className={`bg-slate-100/90 hover:bg-slate-200/80 transition-colors font-bold border-y border-slate-200 divide-x divide-slate-200/80 select-none text-[10px] ${
                                      group.itens.length > 1 ? 'cursor-pointer' : ''
                                    }`}
                                  >
                                    {/* Coluna 1 Principal */}
                                    <td className={`py-1.5 px-1.5 text-slate-900 text-center font-mono font-bold bg-slate-50/40 ${isGroupByPrev ? 'min-w-[136px]' : 'min-w-[106px]'} whitespace-nowrap`}>
                                      <div className="flex items-center justify-center gap-1">
                                        {(() => {
                                          const m = String(group.dateStr || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
                                          if (!m) return null
                                          const dow = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getDay()
                                          const label = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][dow]
                                          const isWeekend = dow === 0 || dow === 6
                                          return (
                                            <span
                                              className={`w-7 text-center text-[8px] font-extrabold px-0.5 py-0.5 rounded border shrink-0 font-sans ${
                                                isWeekend
                                                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                                                  : 'bg-slate-200/70 text-slate-600 border-slate-300/80'
                                              }`}
                                            >
                                              {label}
                                            </span>
                                          )
                                        })()}
                                        {group.itens.length > 1 && (
                                          <span className="w-3.5 h-3.5 rounded flex items-center justify-center bg-white border border-slate-300 text-[9px] font-black text-slate-700 shadow-2xs shrink-0">
                                            {isCollapsed ? '+' : '−'}
                                          </span>
                                        )}
                                        <span className="font-black text-[10.5px]">{group.dateStr}</span>
                                        {isGroupByPrev && group.prazo && (
                                          <span className={`text-[8px] font-extrabold px-1 py-0.5 rounded ${
                                            group.prazo === 'Vencido'
                                              ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                              : group.prazo === 'Bloqueado'
                                                ? 'bg-purple-100 text-purple-900 border border-purple-300 font-black'
                                                : group.prazo === 'Erro'
                                                  ? 'bg-amber-100 text-amber-900 border border-amber-300 font-black'
                                                  : group.prazo === 'D0'
                                                    ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                          }`}>
                                            {group.prazo}
                                          </span>
                                        )}
                                      </div>
                                    </td>

                                    {/* Coluna 2 Secundária */}
                                    <td className={`py-1.5 px-1.5 text-center font-mono font-bold text-blue-800 bg-blue-50/20 ${isGroupByPrev ? 'min-w-[78px]' : 'min-w-[104px]'} whitespace-nowrap`}>
                                      {group.itens.length === 1 ? (
                                        <div className="flex items-center justify-center gap-1.5">
                                          <span>{group.itens[0].dateStr}</span>
                                          {!isGroupByPrev && group.itens[0].prazo && (
                                            <span className={`text-[8px] font-extrabold px-1 py-0.5 rounded ${
                                              group.itens[0].prazo === 'Vencido'
                                                ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                                : group.itens[0].prazo === 'Bloqueado'
                                                  ? 'bg-purple-100 text-purple-900 border border-purple-300 font-black'
                                                  : group.itens[0].prazo === 'Erro'
                                                    ? 'bg-amber-100 text-amber-900 border border-amber-300 font-black'
                                                    : group.itens[0].prazo === 'D0'
                                                      ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                                            }`}>
                                              {group.itens[0].prazo}
                                            </span>
                                          )}
                                        </div>
                                      ) : (
                                        <span className="text-slate-400 font-normal text-[10px]">Várias ({group.itens.length})</span>
                                      )}
                                    </td>
                                    {/* Carteira */}
                                    {showCarteira && (
                                      <>
                                        <td className="py-1.5 px-1.5 text-center font-mono font-bold text-slate-800">
                                          {group.carteiraPedidosCount > 0 ? group.carteiraPedidosCount.toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1.5 px-1.5 text-center font-mono font-black text-slate-900">
                                          {group.carteiraQtd > 0 ? Math.round(group.carteiraQtd).toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1.5 px-1.5 text-center font-mono font-black text-slate-900">
                                          {group.carteiraCub > 0 ? group.carteiraCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                        </td>
                                      </>
                                    )}
                                    {/* Processo */}
                                    {showProcesso && (
                                      <>
                                        <td className="py-1.5 px-1.5 text-center font-mono font-bold text-blue-800 bg-blue-50/40">
                                          {group.processoPedidosCount > 0 ? group.processoPedidosCount.toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1.5 px-1.5 text-center font-mono font-black text-blue-900 bg-blue-50/40">
                                          {group.processoQtd > 0 ? Math.round(group.processoQtd).toLocaleString('pt-BR') : '-'}
                                        </td>
                                        <td className="py-1.5 px-1.5 text-center font-mono font-black text-blue-950 bg-blue-50/40">
                                          {group.processoCub > 0 ? group.processoCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                        </td>
                                      </>
                                    )}
                                    {/* Total */}
                                    <td className="py-1.5 px-1.5 text-center font-mono font-black text-slate-950 bg-slate-200/50">
                                      {group.totalPedidosCount > 0 ? group.totalPedidosCount.toLocaleString('pt-BR') : '-'}
                                    </td>
                                    <td className="py-1.5 px-1.5 text-center font-mono font-black text-slate-950 bg-slate-200/50">
                                      {group.totalQtd > 0 ? Math.round(group.totalQtd).toLocaleString('pt-BR') : '-'}
                                    </td>
                                    <td className="py-1.5 px-1.5 text-center font-mono font-black text-slate-950 bg-slate-200/50">
                                      {group.totalCub > 0 ? group.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                    </td>
                                  </tr>

                                  {/* Detalhe das datas secundárias (Nível 2 - apenas quando houver mais de uma data secundária) */}
                                  {group.itens.length > 1 && !isCollapsed && group.itens.map(item => (
                                    <tr
                                      key={item.dateStr}
                                      className="hover:bg-blue-50/30 transition-colors divide-x divide-slate-100 text-center font-mono text-[9.5px]"
                                    >
                                      <td className="py-1 px-2 text-slate-400 font-mono text-[9px] bg-slate-50/20 text-center">
                                        ↳
                                      </td>
                                      <td className="py-1 px-2 text-blue-800 font-bold bg-blue-50/20">
                                        <div className="flex items-center justify-center gap-1.5">
                                          <span>{item.dateStr}</span>
                                          {!isGroupByPrev && item.prazo && (
                                            <span className={`text-[8px] font-extrabold px-1 py-0.5 rounded ${
                                              item.prazo === 'Vencido'
                                                ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                                : item.prazo === 'Bloqueado'
                                                  ? 'bg-purple-100 text-purple-900 border border-purple-300 font-black'
                                                  : item.prazo === 'Erro'
                                                    ? 'bg-amber-100 text-amber-900 border border-amber-300 font-black'
                                                    : item.prazo === 'D0'
                                                      ? 'bg-blue-100 text-blue-800 border border-blue-200'
                                                      : 'bg-slate-100 text-slate-700 border border-slate-200'
                                            }`}>
                                              {item.prazo}
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                      {/* Carteira */}
                                      {showCarteira && (
                                        <>
                                          <td className="py-1 px-1.5 text-slate-700">
                                            {item.carteiraPedidosCount > 0 ? item.carteiraPedidosCount.toLocaleString('pt-BR') : '-'}
                                          </td>
                                          <td className="py-1 px-1.5 font-bold text-slate-800">
                                            {item.carteiraQtd > 0 ? Math.round(item.carteiraQtd).toLocaleString('pt-BR') : '-'}
                                          </td>
                                          <td className="py-1 px-1.5 font-bold text-slate-800">
                                            {item.carteiraCub > 0 ? item.carteiraCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                          </td>
                                        </>
                                      )}
                                      {/* Processo */}
                                      {showProcesso && (
                                        <>
                                          <td className="py-1 px-1.5 text-blue-700 bg-blue-50/30">
                                            {item.processoPedidosCount > 0 ? item.processoPedidosCount.toLocaleString('pt-BR') : '-'}
                                          </td>
                                          <td className="py-1 px-1.5 font-bold text-blue-800 bg-blue-50/30">
                                            {item.processoQtd > 0 ? Math.round(item.processoQtd).toLocaleString('pt-BR') : '-'}
                                          </td>
                                          <td className="py-1 px-1.5 font-bold text-blue-900 bg-blue-50/30">
                                            {item.processoCub > 0 ? item.processoCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                          </td>
                                        </>
                                      )}
                                      {/* Total */}
                                      <td className="py-1 px-1.5 font-black text-slate-900 bg-slate-100/50">
                                        {item.totalPedidosCount > 0 ? item.totalPedidosCount.toLocaleString('pt-BR') : '-'}
                                      </td>
                                      <td className="py-1 px-1.5 font-black text-slate-900 bg-slate-100/50">
                                        {item.totalQtd > 0 ? Math.round(item.totalQtd).toLocaleString('pt-BR') : '-'}
                                      </td>
                                      <td className="py-1 px-1.5 font-black text-slate-900 bg-slate-100/50">
                                        {item.totalCub > 0 ? item.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                                      </td>
                                    </tr>
                                  ))}
                                </React.Fragment>
                              )
                            })
                          )}
                        </tbody>

                        {/* Rodapé Total Geral */}
                        <tfoot className="sticky bottom-0 z-20 bg-[#0e3b66] text-white font-black text-[9px] uppercase border-t-2 border-[#0a2c4d]">
                          <tr className="divide-x divide-white/10 text-center font-mono">
                            <td colSpan={2} className="py-2 px-2 text-left font-sans tracking-wider text-white">
                              TOTAL GERAL ({sortedDateGroups.length} {isGroupByPrev ? 'DATAS DE PREVISÃO DE ENTREGA' : 'DATAS DE PEDIDO'})
                            </td>
                            {/* Carteira */}
                            {showCarteira && (
                              <>
                                <td className="py-2 px-1.5 font-bold text-sky-200">
                                  {dateTotals.carteiraPedidosSet.size.toLocaleString('pt-BR')}
                                </td>
                                <td className="py-2 px-1.5 font-bold text-sky-200">
                                  {Math.round(dateTotals.carteiraQtd).toLocaleString('pt-BR')}
                                </td>
                                <td className="py-2 px-1.5 font-bold text-sky-200">
                                  {dateTotals.carteiraCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                </td>
                              </>
                            )}
                            {/* Processo */}
                            {showProcesso && (
                              <>
                                <td className="py-2 px-1.5 font-bold text-sky-200 bg-[#123e6b]">
                                  {dateTotals.processoPedidosSet.size.toLocaleString('pt-BR')}
                                </td>
                                <td className="py-2 px-1.5 font-bold text-sky-200 bg-[#123e6b]">
                                  {Math.round(dateTotals.processoQtd).toLocaleString('pt-BR')}
                                </td>
                                <td className="py-2 px-2 text-center font-mono font-bold text-sky-200 bg-[#123e6b]">
                                  {dateTotals.processoCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                </td>
                              </>
                            )}
                            {/* Total */}
                            <td className="py-2 px-1.5 font-black text-white bg-[#072440]">
                              {dateTotals.totalPedidosSet.size.toLocaleString('pt-BR')}
                            </td>
                            <td className="py-2 px-1.5 font-black text-white bg-[#072440]">
                              {Math.round(dateTotals.totalQtd).toLocaleString('pt-BR')}
                            </td>
                            <td className="py-2 px-1.5 font-black text-white bg-[#072440]">
                              {dateTotals.totalCub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}

                {/* ------------------------------------------------------------ */}
                {/* VISÃO 3: PAINEL OPERACIONAL POR MODALIDADE (MAGALU)          */}
                {/* ------------------------------------------------------------ */}
                {planRightTab === 'visao3' && (() => {
                  gchatSummaryRef.current = `Pedidos: ${opConsPedsTotal.size.toLocaleString('pt-BR')}  |  Peças: ${Math.round(opTotalConsPecas).toLocaleString('pt-BR')}  |  Cubagem: ${Math.round(opTotalConsVol).toLocaleString('pt-BR')} m³  |  Faturamento: R$ ${opValoresCons.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${Math.round(opValoresPctMeta)}% da meta)`
                  return (
                  <div
                    ref={painelOperacionalRef}
                    className="bg-[#0a192f] rounded-2xl border border-sky-500/25 p-4 text-white shadow-2xl flex flex-col space-y-4 w-full select-text overflow-hidden"
                  >
                    {/* Barra Superior de Controles e Configuração da Visão 3 */}
                    <div className="flex items-center justify-between gap-2 flex-wrap border-b border-sky-500/20 pb-2.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Activity size={16} className="text-sky-400" />
                        <span className="text-[12px] font-black tracking-wider uppercase text-sky-100">
                          Painel Operacional por Modalidade
                        </span>
                        <span className="text-[9.5px] px-2 py-0.5 rounded-full bg-sky-950/80 text-sky-300 border border-sky-500/30 font-bold">
                          Capacidade & Giro Diário
                        </span>
                        {isLoadingPlanning && (
                          <span className="flex items-center gap-1 text-[9.5px] px-2 py-0.5 rounded-full bg-sky-950/80 text-sky-300 border border-sky-400/30 font-bold animate-pulse">
                            <RefreshCw size={10} className="animate-spin text-sky-400" />
                            <span>Sincronizando...</span>
                          </span>
                        )}

                        {/* Segmentação dos Valores em R$: Vendas e ABA (podendo marcar um ou ambos) */}
                        <div className="flex items-center gap-1 bg-[#06192e] p-0.5 rounded-lg border border-sky-500/30 shadow-xs ml-1">
                          <button
                            type="button"
                            onClick={() => {
                              setOpFiltroValores(prev => {
                                if (prev.includes('VENDAS')) {
                                  if (prev.length === 1) return prev
                                  return prev.filter(x => x !== 'VENDAS')
                                }
                                return [...prev, 'VENDAS']
                              })
                            }}
                            title="Filtrar valores para Vendas (incluindo RET, LEN e RLE)"
                            className={`px-2.5 py-0.5 rounded-md text-[10px] font-black tracking-wide uppercase transition-all cursor-pointer select-none ${
                              opFiltroValores.includes('VENDAS')
                                ? 'bg-blue-600 text-white shadow-xs'
                                : 'text-sky-300/60 hover:text-white hover:bg-white/5'
                            }`}
                          >
                            Vendas
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpFiltroValores(prev => {
                                if (prev.includes('ABA')) {
                                  if (prev.length === 1) return prev
                                  return prev.filter(x => x !== 'ABA')
                                }
                                return [...prev, 'ABA']
                              })
                            }}
                            title="Filtrar valores para ABA (Abastecimento)"
                            className={`px-2.5 py-0.5 rounded-md text-[10px] font-black tracking-wide uppercase transition-all cursor-pointer select-none ${
                              opFiltroValores.includes('ABA')
                                ? 'bg-emerald-600 text-white shadow-xs'
                                : 'text-sky-300/60 hover:text-white hover:bg-white/5'
                            }`}
                          >
                            ABA
                          </button>
                        </div>
                      </div>

                      {/* Data e hora da última atualização (também aparece no print enviado ao GChat) */}
                      {lastSyncDateStr && (
                        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-950/80 border border-sky-400/30 text-[10.5px] font-bold text-sky-100 shadow-xs">
                          <Clock size={12} className="text-sky-400 shrink-0" />
                          <span className="text-sky-300/80 font-semibold">Atualizado:</span>
                          <span className="font-mono text-white">
                            {formatDateTimeBR(lastSyncDateStr)}
                          </span>
                        </div>
                      )}

                      <div className="flex items-center gap-1.5 flex-wrap" data-html2canvas-ignore="true">
                        {/* Envio Manual Imediato p/ GChat */}
                        <button
                          type="button"
                          onClick={() => {
                            const summary = `Pedidos: ${opConsPedsTotal.size.toLocaleString('pt-BR')}  |  Peças: ${Math.round(opTotalConsPecas).toLocaleString('pt-BR')}  |  Cubagem: ${Math.round(opTotalConsVol).toLocaleString('pt-BR')} m³  |  Faturamento: R$ ${opValoresCons.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${Math.round(opValoresPctMeta)}% da meta)`
                            handleSendPainelToGchat(summary)
                          }}
                          disabled={isSendingGchat}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 disabled:opacity-50 text-white text-[10.5px] font-bold border border-emerald-400/40 transition-all cursor-pointer shadow-xs"
                          title="Capturar imagem deste painel e enviar agora para o grupo no Google Chat"
                        >
                          {isSendingGchat ? (
                            <RefreshCw size={12} className="animate-spin text-white" />
                          ) : (
                            <Send size={12} className="text-emerald-100" />
                          )}
                          <span>{isSendingGchat ? 'Enviando...' : 'Enviar GChat'}</span>
                        </button>

                        {/* Configurar Agendamentos & Webhook GChat */}
                        <button
                          type="button"
                          onClick={handleOpenGchatModal}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0d2747] hover:bg-sky-900 text-sky-100 hover:text-white text-[10.5px] font-bold border border-sky-400/35 transition-all cursor-pointer shadow-xs"
                          title="Configurar Webhook do Google Chat e horários de envio automático"
                        >
                          <span className={`w-2 h-2 rounded-full ${gchatConfig.enabled && gchatConfig.schedules.length > 0 ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                          <Clock size={12} className="text-sky-300" />
                          <span>Agendamentos{gchatConfig.enabled && gchatConfig.schedules.length > 0 ? ` (${gchatConfig.schedules.length})` : ''}</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleOpenConfigOperacional}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-950/70 hover:bg-sky-900 text-sky-200 hover:text-white text-[10.5px] font-bold border border-sky-400/30 transition-all cursor-pointer shadow-xs"
                          title="Configurar Metas e Capacidades"
                        >
                          <Settings2 size={12} className="text-sky-300" />
                          <span>Metas & Capacidades</span>
                        </button>
                      </div>
                    </div>

                    {/* Linha Superior: 3 Termômetros de Capacidade + 2 Velocímetros de Atraso */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 py-1 items-stretch justify-items-center w-full">
                      {/* Termômetro 1: CAPACIDADE ABA */}
                      {(() => {
                        const cap = capacidadeAbaM3 > 0 ? capacidadeAbaM3 : 440
                        const atual = opRows[0]?.consolidado.vol || 0
                        const isOver = atual > cap
                        const pct = Math.min(100, Math.max(8, (atual / cap) * 100))
                        return (
                          <div className="flex flex-col items-center justify-between p-2.5 rounded-xl bg-[#0c213a] border border-sky-500/25 w-full min-h-[160px] shadow-lg">
                            <span className="text-[9.5px] font-black text-amber-300 tracking-wider text-center uppercase">
                              Capacidade ABA M³
                            </span>
                            <div className="flex items-center justify-center gap-2.5 my-1">
                              {/* Tubo do Termômetro */}
                              <div className="flex items-center gap-1.5">
                                <div className="flex flex-col justify-between h-[80px] text-[7px] font-mono text-sky-300/80 font-bold py-0.5 text-right">
                                  <span>{cap}</span>
                                  <span>{Math.round(cap * 0.66)}</span>
                                  <span>{Math.round(cap * 0.33)}</span>
                                  <span>0</span>
                                </div>
                                <div className="relative w-5 h-[82px] bg-[#071526] rounded-full border-2 border-sky-400/40 p-0.5 flex flex-col justify-end overflow-hidden shadow-inner">
                                  <div
                                    className={`w-full rounded-full transition-all duration-500 ${
                                      isOver
                                        ? 'bg-gradient-to-t from-red-600 via-rose-500 to-rose-400 shadow-[0_0_10px_rgba(244,63,94,0.7)]'
                                        : 'bg-gradient-to-t from-emerald-600 via-emerald-500 to-teal-400 shadow-[0_0_10px_rgba(16,185,129,0.7)]'
                                    }`}
                                    style={{ height: `${pct}%` }}
                                  />
                                </div>
                              </div>
                              <div className="flex flex-col items-center">
                                <span className="text-[19px] sm:text-[20px] font-black text-white font-mono drop-shadow-sm">
                                  {cap}m³
                                </span>
                                <span className={`text-[8.5px] font-extrabold uppercase px-1.5 py-0.2 rounded-full border mt-0.5 ${
                                  isOver
                                    ? 'bg-rose-950/80 text-rose-300 border-rose-500/40'
                                    : 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                                }`}>
                                  {isOver ? 'Acima' : 'Dentro'}
                                </span>
                              </div>
                            </div>
                            {/* Bulbo com valor atual */}
                            <div className="px-3 py-1 rounded-full bg-[#071d37] border border-sky-400/50 text-[12px] sm:text-[13px] font-mono font-bold text-sky-100 flex items-center gap-1.5 shadow-md">
                              <span className="text-[10px] text-sky-300 font-sans font-bold tracking-wider">ATUAL:</span>
                              <span className={isOver ? 'text-rose-400 font-black' : 'text-emerald-400 font-black'}>
                                {atual.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                              </span>
                            </div>
                          </div>
                        )
                      })()}

                      {/* Termômetro 2: CAPACIDADE VENDA */}
                      {(() => {
                        const cap = capacidadeVendaM3 > 0 ? capacidadeVendaM3 : 400
                        const atual = opRows[1]?.consolidado.vol || 0
                        const isOver = atual > cap
                        const pct = Math.min(100, Math.max(8, (atual / cap) * 100))
                        return (
                          <div className="flex flex-col items-center justify-between p-2.5 rounded-xl bg-[#0c213a] border border-sky-500/25 w-full min-h-[160px] shadow-lg">
                            <span className="text-[9.5px] font-black text-amber-300 tracking-wider text-center uppercase">
                              Capacidade Venda M³
                            </span>
                            <div className="flex items-center justify-center gap-2.5 my-1">
                              <div className="flex items-center gap-1.5">
                                <div className="flex flex-col justify-between h-[80px] text-[7px] font-mono text-sky-300/80 font-bold py-0.5 text-right">
                                  <span>{cap}</span>
                                  <span>{Math.round(cap * 0.66)}</span>
                                  <span>{Math.round(cap * 0.33)}</span>
                                  <span>0</span>
                                </div>
                                <div className="relative w-5 h-[82px] bg-[#071526] rounded-full border-2 border-sky-400/40 p-0.5 flex flex-col justify-end overflow-hidden shadow-inner">
                                  <div
                                    className={`w-full rounded-full transition-all duration-500 ${
                                      isOver
                                        ? 'bg-gradient-to-t from-red-600 via-rose-500 to-rose-400 shadow-[0_0_10px_rgba(244,63,94,0.7)]'
                                        : 'bg-gradient-to-t from-emerald-600 via-emerald-500 to-teal-400 shadow-[0_0_10px_rgba(16,185,129,0.7)]'
                                    }`}
                                    style={{ height: `${pct}%` }}
                                  />
                                </div>
                              </div>
                              <div className="flex flex-col items-center">
                                <span className="text-[19px] sm:text-[20px] font-black text-white font-mono drop-shadow-sm">
                                  {cap}m³
                                </span>
                                <span className={`text-[8.5px] font-extrabold uppercase px-1.5 py-0.2 rounded-full border mt-0.5 ${
                                  isOver
                                    ? 'bg-rose-950/80 text-rose-300 border-rose-500/40'
                                    : 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                                }`}>
                                  {isOver ? 'Acima' : 'Dentro'}
                                </span>
                              </div>
                            </div>
                            <div className="px-3 py-1 rounded-full bg-[#071d37] border border-sky-400/50 text-[12px] sm:text-[13px] font-mono font-bold text-sky-100 flex items-center gap-1.5 shadow-md">
                              <span className="text-[10px] text-sky-300 font-sans font-bold tracking-wider">ATUAL:</span>
                              <span className={isOver ? 'text-rose-400 font-black' : 'text-emerald-400 font-black'}>
                                {atual.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                              </span>
                            </div>
                          </div>
                        )
                      })()}

                      {/* Termômetro 3: CAPACIDADE COURRIER PEDIDOS */}
                      {(() => {
                        const cap = capacidadeCourrierPed > 0 ? capacidadeCourrierPed : 600
                        const atual = opRows[2]?.consolidado.pedidos || 0
                        const isOver = atual > cap
                        const pct = Math.min(100, Math.max(8, (atual / cap) * 100))
                        return (
                          <div className="flex flex-col items-center justify-between p-2.5 rounded-xl bg-[#0c213a] border border-sky-500/25 w-full min-h-[160px] shadow-lg">
                            <span className="text-[9px] font-black text-amber-300 tracking-wider text-center uppercase">
                              Capacidade Courrier Pedidos
                            </span>
                            <div className="flex items-center justify-center gap-2.5 my-1">
                              <div className="flex items-center gap-1.5">
                                <div className="flex flex-col justify-between h-[80px] text-[7px] font-mono text-sky-300/80 font-bold py-0.5 text-right">
                                  <span>{cap}</span>
                                  <span>{Math.round(cap * 0.66)}</span>
                                  <span>{Math.round(cap * 0.33)}</span>
                                  <span>0</span>
                                </div>
                                <div className="relative w-5 h-[82px] bg-[#071526] rounded-full border-2 border-sky-400/40 p-0.5 flex flex-col justify-end overflow-hidden shadow-inner">
                                  <div
                                    className={`w-full rounded-full transition-all duration-500 ${
                                      isOver
                                        ? 'bg-gradient-to-t from-red-600 via-rose-500 to-rose-400 shadow-[0_0_10px_rgba(244,63,94,0.7)]'
                                        : 'bg-gradient-to-t from-emerald-600 via-emerald-500 to-teal-400 shadow-[0_0_10px_rgba(16,185,129,0.7)]'
                                    }`}
                                    style={{ height: `${pct}%` }}
                                  />
                                </div>
                              </div>
                              <div className="flex flex-col items-center">
                                <span className="text-[19px] sm:text-[20px] font-black text-white font-mono drop-shadow-sm">
                                  {cap}P
                                </span>
                                <span className={`text-[8.5px] font-extrabold uppercase px-1.5 py-0.2 rounded-full border mt-0.5 ${
                                  isOver
                                    ? 'bg-rose-950/80 text-rose-300 border-rose-500/40'
                                    : 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                                }`}>
                                  {isOver ? 'Acima' : 'Dentro'}
                                </span>
                              </div>
                            </div>
                            <div className="px-3 py-1 rounded-full bg-[#071d37] border border-sky-400/50 text-[12px] sm:text-[13px] font-mono font-bold text-sky-100 flex items-center gap-1.5 shadow-md">
                              <span className="text-[10px] text-sky-300 font-sans font-bold tracking-wider">ATUAL:</span>
                              <span className={isOver ? 'text-rose-400 font-black' : 'text-emerald-400 font-black'}>
                                {atual}
                              </span>
                            </div>
                          </div>
                        )
                      })()}

                      {/* Velocímetro 1: Atraso fat venda */}
                      {(() => {
                        const atrasos = opAtrasoVendaPedidosSet.size
                        // Ângulo do ponteiro: 0 -> 195° (verde/esquerda), 1-5 -> 270° (amarelo/centro), >5 -> 345° (vermelho/direita)
                        const angle = atrasos === 0 ? 195 : atrasos <= 5 ? 270 : 345
                        const rad = (angle * Math.PI) / 180
                        const x2 = 50 + 29 * Math.cos(rad)
                        const y2 = 50 + 29 * Math.sin(rad)
                        return (
                          <div className="flex flex-col items-center justify-between p-2.5 rounded-xl bg-[#0c213a] border border-sky-500/25 w-full min-h-[160px] shadow-lg">
                            <span className="text-[9.5px] sm:text-[10px] font-black tracking-wider text-amber-300 uppercase text-center">
                              Atraso Fat Venda
                            </span>
                            <div className="flex items-center justify-center my-auto">
                              <svg viewBox="0 0 100 62" className="w-36 h-22 sm:w-42 sm:h-24 overflow-visible drop-shadow-md">
                                {/* Fundo do velocímetro */}
                                <path d="M 12 50 A 38 38 0 0 1 88 50" fill="none" stroke="#1e293b" strokeWidth="17" />
                                {/* Faixa Verde: Bom */}
                                <path d="M 12 50 A 38 38 0 0 1 32 23" fill="none" stroke="#22c55e" strokeWidth="15" />
                                {/* Faixa Amarela: Regular */}
                                <path d="M 32 23 A 38 38 0 0 1 68 23" fill="none" stroke="#f59e0b" strokeWidth="15" />
                                {/* Faixa Vermelha: Ruim */}
                                <path d="M 68 23 A 38 38 0 0 1 88 50" fill="none" stroke="#ef4444" strokeWidth="15" />
                                {/* Textos no arco em tamanho ampliado e bem nítidos */}
                                <text x="18" y="37" fontSize="6" fill="#ffffff" fontWeight="900" textAnchor="middle">Bom</text>
                                <text x="50" y="21" fontSize="6" fill="#ffffff" fontWeight="900" textAnchor="middle">Regular</text>
                                <text x="82" y="37" fontSize="6" fill="#ffffff" fontWeight="900" textAnchor="middle">Ruim</text>
                                {/* Ponteiro */}
                                <line x1="50" y1="50" x2={x2} y2={y2} stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
                                <circle cx="50" cy="50" r="5" fill="#38bdf8" stroke="#ffffff" strokeWidth="1" />
                                {/* Valor Central Ampliado */}
                                <text x="50" y="47" fontSize="15" fontWeight="900" fill="#ffffff" textAnchor="middle" fontFamily="monospace">
                                  {atrasos}
                                </text>
                              </svg>
                            </div>
                            <span className="text-[12px] sm:text-[13px] font-black text-sky-100 text-center uppercase tracking-wide px-3.5 py-1 rounded-full bg-[#071d37] border border-sky-400/50 shadow-md">
                              {atrasos} {atrasos === 1 ? 'pedido' : 'pedidos'}
                            </span>
                          </div>
                        )
                      })()}

                      {/* Velocímetro 2: Atraso fat ABA (peças) */}
                      {(() => {
                        const atrasos = opAtrasoAbaPecas
                        // Ângulo do ponteiro: 0 -> 195° (verde), 1-100 -> 270° (amarelo), >100 -> 345° (vermelho)
                        const angle = atrasos === 0 ? 195 : atrasos <= 100 ? 270 : 345
                        const rad = (angle * Math.PI) / 180
                        const x2 = 50 + 29 * Math.cos(rad)
                        const y2 = 50 + 29 * Math.sin(rad)
                        return (
                          <div className="flex flex-col items-center justify-between p-2.5 rounded-xl bg-[#0c213a] border border-sky-500/25 w-full min-h-[160px] shadow-lg">
                            <span className="text-[9.5px] sm:text-[10px] font-black tracking-wider text-amber-300 uppercase text-center">
                              Atraso Fat ABA (Peças)
                            </span>
                            <div className="flex items-center justify-center my-auto">
                              <svg viewBox="0 0 100 62" className="w-36 h-22 sm:w-42 sm:h-24 overflow-visible drop-shadow-md">
                                <path d="M 12 50 A 38 38 0 0 1 88 50" fill="none" stroke="#1e293b" strokeWidth="17" />
                                <path d="M 12 50 A 38 38 0 0 1 32 23" fill="none" stroke="#22c55e" strokeWidth="15" />
                                <path d="M 32 23 A 38 38 0 0 1 68 23" fill="none" stroke="#f59e0b" strokeWidth="15" />
                                <path d="M 68 23 A 38 38 0 0 1 88 50" fill="none" stroke="#ef4444" strokeWidth="15" />
                                <text x="18" y="37" fontSize="6" fill="#ffffff" fontWeight="900" textAnchor="middle">Bom</text>
                                <text x="50" y="21" fontSize="6" fill="#ffffff" fontWeight="900" textAnchor="middle">Regular</text>
                                <text x="82" y="37" fontSize="6" fill="#ffffff" fontWeight="900" textAnchor="middle">Ruim</text>
                                <line x1="50" y1="50" x2={x2} y2={y2} stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round" />
                                <circle cx="50" cy="50" r="5" fill="#38bdf8" stroke="#ffffff" strokeWidth="1" />
                                <text x="50" y="47" fontSize="14" fontWeight="900" fill="#ffffff" textAnchor="middle" fontFamily="monospace">
                                  {atrasos}
                                </text>
                              </svg>
                            </div>
                            <span className="text-[12px] sm:text-[13px] font-black text-sky-100 text-center uppercase tracking-wide px-3.5 py-1 rounded-full bg-[#071d37] border border-sky-400/50 shadow-md">
                              {atrasos.toLocaleString('pt-BR')} peças
                            </span>
                          </div>
                        )
                      })()}
                    </div>

                    {/* Linha Central: Tabela Operacional Completa Conforme Layout Original */}
                    <div className="w-full select-text pt-2">
                      <div className="bg-[#0c213a] p-3 rounded-2xl border border-sky-500/25 shadow-2xl flex items-stretch gap-2.5 w-full">
                        {/* 1. Colunas de Dias / Giro (Extremo Esquerdo - Perfeitamente Alinhado Linha a Linha) */}
                        <div className="flex flex-col space-y-1 shrink-0">
                          {/* Título Superior Nível 1 (h-4 exato como o título das tabelas vizinhas) */}
                          <span className="text-[8.5px] font-black tracking-wider text-sky-300 uppercase text-center h-4 flex items-center justify-center">
                            GIRO (DIAS)
                          </span>
                          {/* Cabeçalho Nível 2 (py-1 exato como o cabeçalho das tabelas) */}
                          <div className="grid grid-cols-3 gap-1 text-[8px] font-black uppercase text-center">
                            <div className="py-1 px-1 rounded bg-[#132c4a] text-sky-200 w-8 sm:w-9 truncate">
                              GERAL
                            </div>
                            <div className="py-1 px-1 rounded bg-[#132c4a] text-sky-200 w-8 sm:w-9 truncate">
                              CART
                            </div>
                            <div className="py-1 px-1 rounded bg-[#132c4a] text-sky-200 w-8 sm:w-9 truncate">
                              PROC
                            </div>
                          </div>
                          {/* Linhas 1 a 4 por Categoria (h-7 exato, alinhado 1 a 1 com cada linha da tabela) */}
                          {opRows.map(r => (
                            <div key={r.categoria} className="grid grid-cols-3 gap-1 text-[10.5px] sm:text-[11px] font-mono font-bold text-center">
                              <div className="w-8 sm:w-9 h-7 bg-[#173252] text-slate-100 rounded flex items-center justify-center border border-sky-400/20 shadow-2xs">
                                {r.dias.geral.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                              </div>
                              <div className="w-8 sm:w-9 h-7 bg-[#173252] text-slate-100 rounded flex items-center justify-center border border-sky-400/20 shadow-2xs">
                                {r.dias.carteira.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                              </div>
                              <div className="w-8 sm:w-9 h-7 bg-[#173252] text-slate-100 rounded flex items-center justify-center border border-sky-400/20 shadow-2xs">
                                {r.dias.processo.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                              </div>
                            </div>
                          ))}
                          {/* Linha 5: Total Geral de Dias (h-7 mt-0.5 exato, alinhado ao Total Geral da tabela) */}
                          <div className="grid grid-cols-3 gap-1 text-[11.5px] sm:text-[12px] font-mono font-black text-center mt-0.5">
                            <div className="w-8 sm:w-9 h-7 bg-[#0369a1] text-white rounded flex items-center justify-center border border-sky-500/40 shadow-xs">
                              {opTotalDiasGeral.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                            </div>
                            <div className="w-8 sm:w-9 h-7 bg-[#0369a1] text-white rounded flex items-center justify-center border border-sky-500/40 shadow-xs">
                              {opTotalDiasCarteira.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                            </div>
                            <div className="w-8 sm:w-9 h-7 bg-[#0369a1] text-white rounded flex items-center justify-center border border-sky-500/40 shadow-xs">
                              {opTotalDiasProcesso.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                            </div>
                          </div>
                          {/* Espaçador invisível de rodapé para alinhar perfeitamente com os botões de faturamento */}
                          <div className="flex gap-1 pt-1 invisible pointer-events-none" aria-hidden="true">
                            <div className="py-1 px-1 h-[27px] w-full"></div>
                          </div>
                        </div>

                        {/* 2. Bloco EM CARTEIRA */}
                        <div className="flex-1 min-w-0 flex flex-col space-y-1">
                          <span className="text-[8.5px] font-black tracking-wider text-sky-300 uppercase text-center h-4 flex items-center justify-center">
                            EM CARTEIRA
                          </span>
                          {/* Cabeçalho da Tabela Carteira */}
                          <div className="grid grid-cols-4 gap-1 text-[8px] font-black uppercase text-center w-full">
                            <div className="py-1 rounded bg-[#132c4a] text-sky-100 flex items-center justify-center truncate px-0.5">
                              EM CARTEIRA
                            </div>
                            <div className="py-1 rounded bg-[#132c4a] text-sky-100 flex items-center justify-center truncate px-0.5">
                              PEDIDO
                            </div>
                            <div className="py-1 rounded bg-[#132c4a] text-sky-100 flex items-center justify-center truncate px-0.5">
                              PEÇAS
                            </div>
                            <div className="py-1 rounded bg-[#132c4a] text-sky-100 flex items-center justify-center truncate px-0.5">
                              Vol M³
                            </div>
                          </div>
                          {/* Linhas */}
                          {opRows.map(r => (
                            <div key={r.categoria} className="grid grid-cols-4 gap-1 text-[11px] sm:text-[11.5px] font-mono font-bold text-center w-full">
                              <div className="h-7 rounded bg-[#173252] text-sky-100 font-sans font-extrabold flex items-center justify-center uppercase text-[8px] sm:text-[8.5px] truncate px-0.5 border border-sky-400/20">
                                {r.categoria}
                              </div>
                              <div className="h-7 rounded bg-[#d97706]/90 hover:bg-[#d97706] text-white flex items-center justify-center shadow-2xs">
                                {r.carteira.pedidos}
                              </div>
                              <div className="h-7 rounded bg-[#d97706]/90 hover:bg-[#d97706] text-white flex items-center justify-center shadow-2xs">
                                {r.carteira.pecas}
                              </div>
                              <div className="h-7 rounded bg-[#d97706]/90 hover:bg-[#d97706] text-white flex items-center justify-center shadow-2xs">
                                {r.carteira.vol.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                              </div>
                            </div>
                          ))}
                          {/* Linha Total Geral Carteira */}
                          <div className="grid grid-cols-4 gap-1 text-[11.5px] sm:text-[12px] font-mono font-black text-center mt-0.5 w-full">
                            <div className="h-7 rounded bg-[#0284c7] text-white font-sans uppercase text-[8px] sm:text-[8.5px] flex items-center justify-center shadow-xs truncate px-0.5">
                              Total geral
                            </div>
                            <div className="h-7 rounded bg-[#0284c7] text-white flex items-center justify-center shadow-xs">
                              {opCartPedsTotal.size}
                            </div>
                            <div className="h-7 rounded bg-[#0284c7] text-white flex items-center justify-center shadow-xs">
                              {opTotalCartPecas}
                            </div>
                            <div className="h-7 rounded bg-[#0284c7] text-white flex items-center justify-center shadow-xs">
                              {opTotalCartVol.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                            </div>
                          </div>
                          {/* Rodapé Faturamento & % Carteira */}
                          <div className="flex gap-1 pt-1 w-full">
                            <div className="flex-1 py-1 px-1 rounded-lg bg-[#0369a1] text-white text-[10px] sm:text-[11px] font-mono font-black text-center shadow-xs truncate">
                              R$ {opValoresCart.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                            <div className="w-10 sm:w-12 py-1 rounded-lg bg-[#0284c7] text-white text-[10.5px] sm:text-[11px] font-mono font-black text-center shadow-xs shrink-0">
                              {Math.round(opValoresPctCarteira)}%
                            </div>
                          </div>
                        </div>

                        {/* 3. Bloco EM PROCESSO */}
                        <div className="flex-1 min-w-0 flex flex-col space-y-1">
                          <span className="text-[8.5px] font-black tracking-wider text-emerald-300 uppercase text-center h-4 flex items-center justify-center">
                            EM PROCESSO
                          </span>
                          {/* Cabeçalho Processo */}
                          <div className="grid grid-cols-4 gap-1 text-[8px] font-black uppercase text-center w-full">
                            <div className="py-1 rounded bg-[#064e3b] text-emerald-100 flex items-center justify-center truncate px-0.5">
                              EM PROCESSO
                            </div>
                            <div className="py-1 rounded bg-[#064e3b] text-emerald-100 flex items-center justify-center truncate px-0.5">
                              PEDIDO
                            </div>
                            <div className="py-1 rounded bg-[#064e3b] text-emerald-100 flex items-center justify-center truncate px-0.5">
                              PEÇAS
                            </div>
                            <div className="py-1 rounded bg-[#064e3b] text-emerald-100 flex items-center justify-center truncate px-0.5">
                              Vol M³
                            </div>
                          </div>
                          {/* Linhas */}
                          {opRows.map(r => (
                            <div key={r.categoria} className="grid grid-cols-4 gap-1 text-[11px] sm:text-[11.5px] font-mono font-bold text-center w-full">
                              <div className="h-7 rounded bg-[#173252] text-sky-100 font-sans font-extrabold flex items-center justify-center uppercase text-[8px] sm:text-[8.5px] truncate px-0.5 border border-sky-400/20">
                                {r.categoria}
                              </div>
                              <div className="h-7 rounded bg-[#059669]/90 hover:bg-[#059669] text-white flex items-center justify-center shadow-2xs">
                                {r.processo.pedidos}
                              </div>
                              <div className="h-7 rounded bg-[#059669]/90 hover:bg-[#059669] text-white flex items-center justify-center shadow-2xs">
                                {r.processo.pecas}
                              </div>
                              <div className="h-7 rounded bg-[#059669]/90 hover:bg-[#059669] text-white flex items-center justify-center shadow-2xs">
                                {r.processo.vol.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                              </div>
                            </div>
                          ))}
                          {/* Linha Total Geral Processo */}
                          <div className="grid grid-cols-4 gap-1 text-[11.5px] sm:text-[12px] font-mono font-black text-center mt-0.5 w-full">
                            <div className="h-7 rounded bg-[#047857] text-white font-sans uppercase text-[8.5px] flex items-center justify-center shadow-xs truncate px-0.5">
                              Total geral
                            </div>
                            <div className="h-7 rounded bg-[#047857] text-white flex items-center justify-center shadow-xs">
                              {opProcPedsTotal.size}
                            </div>
                            <div className="h-7 rounded bg-[#047857] text-white flex items-center justify-center shadow-xs">
                              {opTotalProcPecas}
                            </div>
                            <div className="h-7 rounded bg-[#047857] text-white flex items-center justify-center shadow-xs">
                              {opTotalProcVol.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                            </div>
                          </div>
                          {/* Rodapé Faturamento & % Processo */}
                          <div className="flex gap-1 pt-1 w-full">
                            <div className="flex-1 py-1 px-1 rounded-lg bg-[#047857] text-white text-[10px] sm:text-[11px] font-mono font-black text-center shadow-xs truncate">
                              R$ {opValoresProc.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                            <div className="w-10 sm:w-12 py-1 rounded-lg bg-[#059669] text-white text-[10.5px] sm:text-[11px] font-mono font-black text-center shadow-xs shrink-0">
                              {Math.round(opValoresPctProcesso)}%
                            </div>
                          </div>
                        </div>

                        {/* 4. Bloco EM CARTEIRA + EM PROCESSO (CONSOLIDADO) */}
                        <div className="flex-1 min-w-0 flex flex-col space-y-1">
                          <span className="text-[8.5px] font-black tracking-wider text-sky-200 uppercase text-center h-4 flex items-center justify-center">
                            EM CARTEIRA + EM PROCESSO
                          </span>
                          {/* Cabeçalho Consolidado */}
                          <div className="grid grid-cols-3 gap-1 text-[8px] font-black uppercase text-center w-full">
                            <div className="py-1 rounded bg-[#0f2e4a] text-sky-100 flex items-center justify-center truncate px-0.5">
                              Pedidos
                            </div>
                            <div className="py-1 rounded bg-[#0f2e4a] text-sky-100 flex items-center justify-center truncate px-0.5">
                              Peças
                            </div>
                            <div className="py-1 rounded bg-[#0f2e4a] text-sky-100 flex items-center justify-center truncate px-0.5">
                              Cubagem
                            </div>
                          </div>
                          {/* Linhas */}
                          {opRows.map(r => (
                            <div key={r.categoria} className="grid grid-cols-3 gap-1 text-[11px] sm:text-[11.5px] font-mono font-bold text-center w-full">
                              <div className="h-7 rounded bg-[#163b60] text-sky-100 flex items-center justify-center shadow-2xs border border-sky-500/20">
                                {r.consolidado.pedidos}
                              </div>
                              <div className="h-7 rounded bg-[#163b60] text-sky-100 flex items-center justify-center shadow-2xs border border-sky-500/20">
                                {r.consolidado.pecas}
                              </div>
                              <div className="h-7 rounded bg-[#163b60] text-sky-100 flex items-center justify-center shadow-2xs font-black border border-sky-500/20">
                                {Math.round(r.consolidado.vol)} m³
                              </div>
                            </div>
                          ))}
                          {/* Linha Total Geral Consolidado */}
                          <div className="grid grid-cols-3 gap-1 text-[11.5px] sm:text-[12px] font-mono font-black text-center mt-0.5 w-full">
                            <div className="h-7 rounded bg-[#0e2a47] text-sky-200 flex items-center justify-center shadow-xs border border-sky-400/30">
                              {opConsPedsTotal.size}
                            </div>
                            <div className="h-7 rounded bg-[#0e2a47] text-sky-200 flex items-center justify-center shadow-xs border border-sky-400/30">
                              {opTotalConsPecas}
                            </div>
                            <div className="h-7 rounded bg-[#0e2a47] text-white flex items-center justify-center shadow-xs border border-sky-400/30">
                              {Math.round(opTotalConsVol)} m³
                            </div>
                          </div>
                          {/* Rodapé Faturamento Geral, Meta & Atingimento (sem cortes/truncamento) */}
                          <div className="flex items-center gap-1 pt-1 flex-wrap w-full">
                            <div className="flex-1 min-w-fit py-1 px-1.5 rounded-lg bg-[#0e2a47] text-white text-[10px] sm:text-[10.5px] font-mono font-black shadow-xs whitespace-nowrap text-center border border-sky-500/30">
                              R$ {opValoresCons.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                            <div className="flex-1 min-w-fit py-1 px-1.5 rounded-lg bg-[#b45309] text-amber-100 text-[9.5px] sm:text-[10px] font-mono font-black shadow-xs whitespace-nowrap text-center">
                              R$ {opValoresSaldoMeta.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ({Math.round(opValoresPctMeta)}%)
                            </div>
                            <div
                              onClick={handleOpenConfigOperacional}
                              className="flex-1 min-w-fit py-1 px-1.5 rounded-lg bg-[#831843] hover:bg-[#9d174d] text-rose-100 text-[9.5px] sm:text-[10px] font-mono font-black cursor-pointer shadow-xs transition-colors whitespace-nowrap text-center"
                              title="Clique para editar a Meta"
                            >
                              META R$ {metaFaturamento.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                          </div>
                        </div>

                        {/* 5. Bloco de CAPACIDADE & VOLUME EXTRA */}
                        <div className="w-20 sm:w-22 shrink-0 flex flex-col space-y-1">
                          <span className="text-[8.5px] font-black tracking-wider text-rose-300 uppercase text-center h-4 flex items-center justify-center">
                            CAPACIDADE
                          </span>
                          <div className="w-full py-1 rounded bg-[#4c0519] text-rose-200 text-[8.5px] sm:text-[9px] font-black uppercase text-center truncate px-0.5 border border-rose-500/30">
                            CAP {opCapacidadeSoma}M³
                          </div>
                          {/* Capacidades Individuais */}
                          <div className="w-full h-7 rounded bg-[#831843]/85 text-rose-100 text-[11px] sm:text-[11.5px] font-mono font-black flex items-center justify-center shadow-2xs border border-rose-500/30">
                            {capacidadeAbaM3} M³
                          </div>
                          <div className="w-full h-7 rounded bg-[#831843]/85 text-rose-100 text-[11px] sm:text-[11.5px] font-mono font-black flex items-center justify-center shadow-2xs border border-rose-500/30">
                            {capacidadeVendaM3} M³
                          </div>
                          <div className="w-full h-7 rounded bg-[#831843]/85 text-rose-100 text-[11px] sm:text-[11.5px] font-mono font-black flex items-center justify-center shadow-2xs border border-rose-500/30">
                            {capacidadeCourrierPed} P
                          </div>
                          <div className="w-full h-7 rounded bg-[#831843]/85 text-rose-100 text-[11px] sm:text-[11.5px] font-mono font-bold flex items-center justify-center shadow-2xs border border-rose-500/30">
                            -
                          </div>
                        </div>

                        {/* 6. Extremo Direito: RODO DIAS, COURRIER DIAS & ASSINATURA MAGALU */}
                        <div className="flex flex-col justify-around items-center px-2.5 py-1.5 border-l border-sky-500/25 shrink-0 min-w-[145px] sm:min-w-[160px] self-stretch">
                          {/* Cards Superiores: RODO + COURRIER (Ampliados e com destaque) */}
                          <div className="flex items-center gap-2">
                            {/* Card RODO */}
                            <div className="flex flex-col items-center">
                              <div className="px-2.5 py-1 rounded bg-[#0284c7] text-white text-[8px] sm:text-[8.5px] font-black uppercase tracking-tight text-center w-full shadow-xs whitespace-nowrap">
                                RODO<br />DIAS EM CARTEIRA
                              </div>
                              <div className="mt-1 w-13 sm:w-14 h-8 rounded-lg bg-[#0284c7] text-white text-[13px] font-mono font-black flex items-center justify-center shadow-xs border border-sky-300/30">
                                {opTotalDiasGeral.toFixed(1)}
                              </div>
                              <div className="mt-1 w-13 sm:w-14 h-6 rounded-md bg-[#071d37] text-sky-200 border border-sky-400/30 text-[10.5px] font-mono font-black flex items-center justify-center shadow-xs">
                                {opTotalDiasCarteira.toFixed(1)}
                              </div>
                            </div>

                            <span className="text-sky-300 text-lg font-black my-auto select-none">+</span>

                            {/* Card COURRIER */}
                            <div className="flex flex-col items-center">
                              <div className="px-2.5 py-1 rounded bg-[#0d9488] text-white text-[8px] sm:text-[8.5px] font-black uppercase tracking-tight text-center w-full shadow-xs whitespace-nowrap">
                                COURRIER (RDP)<br />DIAS EM CARTEIRA
                              </div>
                              <div className="mt-1 w-13 sm:w-14 h-8 rounded-lg bg-[#0d9488] text-white text-[13px] font-mono font-black flex items-center justify-center shadow-xs border border-teal-300/30">
                                {(opRows.find(r => r.categoria === 'COURRIER')?.dias.geral ?? opRows[2]?.dias.geral ?? 0).toFixed(1)}
                              </div>
                              <div className="mt-1 w-13 sm:w-14 h-6 rounded-md bg-[#071d37] text-teal-200 border border-teal-400/30 text-[10.5px] font-mono font-black flex items-center justify-center shadow-xs">
                                {(opRows.find(r => r.categoria === 'COURRIER')?.dias.carteira ?? opRows[2]?.dias.carteira ?? 0).toFixed(1)}
                              </div>
                            </div>
                          </div>

                          {/* Estrela de 4 pontas e Marca Magalu (Centralizado e Ampliado) */}
                          <div className="flex flex-col items-center justify-center py-2 space-y-1">
                            <svg viewBox="0 0 40 40" className="w-11 h-11 fill-sky-300 drop-shadow-[0_0_8px_rgba(56,189,248,0.5)]">
                              <polygon points="20,2 24,16 38,20 24,24 20,38 16,24 2,20 16,16" />
                            </svg>
                            <span className="text-[9px] sm:text-[9.5px] text-sky-100 font-bold tracking-tight font-sans whitespace-nowrap drop-shadow-sm">
                              Johansson Martins de Meneses Gomes
                            </span>
                            <div className="flex flex-col items-center pt-0.5">
                              <span className="text-base sm:text-lg font-black tracking-tighter lowercase text-sky-400 font-sans leading-none drop-shadow-sm">
                                magalu
                              </span>
                              <div className="w-20 h-1 bg-gradient-to-r from-blue-500 via-green-400 via-yellow-400 to-red-500 rounded-full mt-1 shadow-sm" />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Modal de Configuração de Metas e Capacidades */}
                    {showConfigOperacional && createPortal(
                      <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
                        <div className="bg-[#0a192f] border border-sky-500/40 rounded-2xl p-5 shadow-2xl max-w-sm w-full space-y-4 text-white">
                          <div className="flex items-center justify-between border-b border-sky-500/30 pb-2">
                            <div className="flex items-center gap-2">
                              <Settings2 size={16} className="text-sky-300" />
                              <h3 className="text-sm font-black uppercase text-sky-100">
                                Parâmetros Operacionais
                              </h3>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowConfigOperacional(false)}
                              className="text-slate-400 hover:text-white cursor-pointer"
                            >
                              <X size={16} />
                            </button>
                          </div>

                          <div className="space-y-3 text-xs">
                            <div>
                              <label className="block text-[11px] font-bold text-sky-200 mb-1">
                                Meta de Faturamento (R$)
                              </label>
                              <input
                                type="number"
                                value={tempMetaFaturamento}
                                onChange={e => setTempMetaFaturamento(Number(e.target.value) || 0)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0c213a] border border-sky-500/40 text-white font-mono font-bold focus:outline-none focus:ring-1 focus:ring-sky-400"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-sky-200 mb-1">
                                Capacidade ABA (M³)
                              </label>
                              <input
                                type="number"
                                value={tempCapAba}
                                onChange={e => setTempCapAba(Number(e.target.value) || 0)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0c213a] border border-sky-500/40 text-white font-mono font-bold focus:outline-none focus:ring-1 focus:ring-sky-400"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-sky-200 mb-1">
                                Capacidade Venda (M³)
                              </label>
                              <input
                                type="number"
                                value={tempCapVenda}
                                onChange={e => setTempCapVenda(Number(e.target.value) || 0)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0c213a] border border-sky-500/40 text-white font-mono font-bold focus:outline-none focus:ring-1 focus:ring-sky-400"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-sky-200 mb-1">
                                Capacidade Courrier (Pedidos)
                              </label>
                              <input
                                type="number"
                                value={tempCapCourrier}
                                onChange={e => setTempCapCourrier(Number(e.target.value) || 0)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0c213a] border border-sky-500/40 text-white font-mono font-bold focus:outline-none focus:ring-1 focus:ring-sky-400"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-2 pt-2 border-t border-sky-500/30">
                            <button
                              type="button"
                              onClick={() => setShowConfigOperacional(false)}
                              className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-bold text-slate-200 transition-colors cursor-pointer"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={handleSaveConfigOperacional}
                              disabled={isSavingConfigOp}
                              className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-bold text-white transition-colors cursor-pointer shadow-xs flex items-center gap-1.5"
                            >
                              {isSavingConfigOp ? (
                                <>
                                  <RefreshCw size={13} className="animate-spin" />
                                  <span>Salvando na nuvem...</span>
                                </>
                              ) : (
                                <span>Salvar Parâmetros</span>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>,
                      document.body
                    )}

                    {/* Modal de Configuração GChat: Envio Manual + Agendamento de Horários */}
                    {showGchatModal && createPortal(
                      <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 backdrop-blur-xs p-4" data-html2canvas-ignore="true">
                        <div className="bg-[#0a192f] border border-sky-500/40 rounded-2xl p-5 shadow-2xl max-w-lg w-full space-y-4 text-white max-h-[90vh] overflow-y-auto">
                          {/* Cabeçalho */}
                          <div className="flex items-center justify-between border-b border-sky-500/30 pb-2.5">
                            <div className="flex items-center gap-2">
                              <div className="p-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/30">
                                <Send size={15} className="text-emerald-400" />
                              </div>
                              <div>
                                <h3 className="text-sm font-black uppercase text-sky-100 leading-tight">
                                  Google Chat • Envio &amp; Agendamentos
                                </h3>
                                <p className="text-[10px] text-sky-300/75">
                                  Envie a imagem do Painel Operacional manualmente ou em horários programados
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowGchatModal(false)}
                              className="text-slate-400 hover:text-white cursor-pointer p-1"
                            >
                              <X size={16} />
                            </button>
                          </div>

                          {/* Feedback */}
                          {gchatFeedback && (
                            <div className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-2 ${
                              gchatFeedback.type === 'success'
                                ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-200'
                                : gchatFeedback.type === 'error'
                                ? 'bg-rose-950/70 border-rose-500/40 text-rose-200'
                                : 'bg-sky-950/70 border-sky-500/40 text-sky-200'
                            }`}>
                              {gchatFeedback.type === 'info' && <RefreshCw size={13} className="animate-spin shrink-0" />}
                              {gchatFeedback.type === 'success' && <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />}
                              {gchatFeedback.type === 'error' && <AlertCircle size={14} className="text-rose-400 shrink-0" />}
                              <span>{gchatFeedback.text}</span>
                            </div>
                          )}

                          <div className="space-y-3.5 text-xs">
                            {/* URL do Webhook */}
                            <div>
                              <label className="block text-[11px] font-bold text-sky-200 mb-1">
                                URL do Webhook do Grupo (Google Chat)
                              </label>
                              <input
                                type="url"
                                value={tempGchatConfig.webhookUrl}
                                onChange={e => setTempGchatConfig(prev => ({ ...prev, webhookUrl: e.target.value }))}
                                placeholder="https://chat.googleapis.com/v1/spaces/..."
                                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0c213a] border border-sky-500/40 text-white font-mono text-[11px] focus:outline-none focus:ring-1 focus:ring-sky-400"
                              />
                            </div>

                            {/* Título do Card */}
                            <div>
                              <label className="block text-[11px] font-bold text-sky-200 mb-1">
                                Título da Mensagem no GChat
                              </label>
                              <input
                                type="text"
                                value={tempGchatConfig.title}
                                onChange={e => setTempGchatConfig(prev => ({ ...prev, title: e.target.value }))}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0c213a] border border-sky-500/40 text-white text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-sky-400"
                              />
                            </div>

                            {/* Bloco de Agendamentos */}
                            <div className="p-3.5 rounded-xl bg-[#0c213a] border border-sky-500/25 space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <Clock size={14} className="text-sky-400" />
                                  <span className="text-xs font-black uppercase tracking-wide text-sky-100">
                                    Envio Automático por Horário
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setTempGchatConfig(prev => ({ ...prev, enabled: !prev.enabled }))}
                                  className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase border transition-all cursor-pointer ${
                                    tempGchatConfig.enabled
                                      ? 'bg-emerald-600 text-white border-emerald-400/50'
                                      : 'bg-slate-800 text-slate-400 border-slate-600'
                                  }`}
                                >
                                  {tempGchatConfig.enabled ? 'Ativado' : 'Desativado'}
                                </button>
                              </div>

                              {/* Adicionar Horário */}
                              <div className="space-y-1.5">
                                <label className="block text-[10.5px] font-bold text-sky-300/90 uppercase">
                                  Horários Programados (HH:MM)
                                </label>
                                <div className="flex items-center gap-2">
                                  <input
                                    type="time"
                                    value={newScheduleTime}
                                    onChange={e => setNewScheduleTime(e.target.value)}
                                    className="px-2.5 py-1 rounded-lg bg-[#071526] border border-sky-500/40 text-white font-mono text-xs font-bold focus:outline-none focus:ring-1 focus:ring-sky-400"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const val = (newScheduleTime || '').trim()
                                      if (!val) return
                                      setTempGchatConfig(prev => ({
                                        ...prev,
                                        enabled: true,
                                        schedules: Array.from(new Set([...prev.schedules, val])).sort()
                                      }))
                                    }}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer transition-colors"
                                  >
                                    <Plus size={12} />
                                    <span>Adicionar</span>
                                  </button>
                                </div>

                                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                                  {tempGchatConfig.schedules.length === 0 ? (
                                    <span className="text-[11px] text-slate-400 italic">Nenhum horário configurado.</span>
                                  ) : (
                                    tempGchatConfig.schedules.map(hhmm => (
                                      <span
                                        key={hhmm}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-900/70 border border-sky-400/40 text-sky-100 font-mono text-[11px] font-black"
                                      >
                                        <Clock size={10} className="text-sky-300" />
                                        <span>{hhmm}</span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setTempGchatConfig(prev => ({
                                              ...prev,
                                              schedules: prev.schedules.filter(s => s !== hhmm)
                                            }))
                                          }
                                          className="text-rose-300 hover:text-rose-100 cursor-pointer ml-0.5"
                                          title="Remover horário"
                                        >
                                          <X size={11} />
                                        </button>
                                      </span>
                                    ))
                                  )}
                                </div>
                              </div>

                              {/* Dias da Semana */}
                              <div className="space-y-1.5 pt-1 border-t border-sky-500/20">
                                <label className="block text-[10.5px] font-bold text-sky-300/90 uppercase">
                                  Dias da Semana
                                </label>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {DIAS_SEMANA_SIGLAS.map(dia => {
                                    const active = tempGchatConfig.days.includes(dia)
                                    return (
                                      <button
                                        key={dia}
                                        type="button"
                                        onClick={() => {
                                          setTempGchatConfig(prev => ({
                                            ...prev,
                                            days: prev.days.includes(dia)
                                              ? prev.days.filter(d => d !== dia)
                                              : [...prev.days, dia]
                                          }))
                                        }}
                                        className={`px-2.5 py-1 rounded-full text-[10.5px] font-mono font-black border transition-all cursor-pointer ${
                                          active
                                            ? 'bg-blue-600 text-white border-blue-400 shadow-xs'
                                            : 'bg-[#071526] text-slate-400 border-slate-700 hover:text-white'
                                        }`}
                                      >
                                        {dia === 'SAB' ? 'SÁB' : dia}
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>

                              {/* Envio automático após Atualizar Carteira */}
                              <label className="flex items-center gap-2 pt-2 border-t border-sky-500/20 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={!!tempGchatConfig.sendAfterSync}
                                  onChange={e => setTempGchatConfig(prev => ({ ...prev, sendAfterSync: e.target.checked }))}
                                  className="rounded border-sky-400 bg-[#071526] text-emerald-500 focus:ring-0"
                                />
                                <span className="text-[11px] font-semibold text-sky-100">
                                  Também enviar automaticamente sempre que concluir &quot;Atualizar Carteira&quot;
                                </span>
                              </label>
                            </div>

                            {/* Último Envio */}
                            {gchatLastSend && (
                              <div className="p-2.5 rounded-xl bg-[#071526] border border-sky-500/20 flex items-center justify-between gap-2 text-[11px]">
                                <div className="min-w-0">
                                  <span className="text-[10px] font-bold uppercase text-sky-400 block">Último Envio Registrado</span>
                                  <span className="text-slate-200 font-semibold truncate block">
                                    {gchatLastSend.message || `${gchatLastSend.sent_at} (${gchatLastSend.origin})`}
                                  </span>
                                </div>
                                {gchatLastSend.image_url && (
                                  <a
                                    href={gchatLastSend.image_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2 py-1 rounded-lg bg-sky-900/70 hover:bg-sky-800 text-sky-200 text-[10px] font-bold shrink-0 border border-sky-500/30"
                                  >
                                    Ver Print
                                  </a>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Rodapé de Ações */}
                          <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-sky-500/30 flex-wrap">
                            <button
                              type="button"
                              onClick={() => {
                                const summary = `Pedidos: ${opConsPedsTotal.size.toLocaleString('pt-BR')}  |  Peças: ${Math.round(opTotalConsPecas).toLocaleString('pt-BR')}  |  Cubagem: ${Math.round(opTotalConsVol).toLocaleString('pt-BR')} m³  |  Faturamento: R$ ${opValoresCons.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${Math.round(opValoresPctMeta)}% da meta)`
                                handleSendPainelToGchat(summary, tempGchatConfig)
                              }}
                              disabled={isSendingGchat}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-bold text-white transition-colors cursor-pointer shadow-xs"
                            >
                              {isSendingGchat ? <RefreshCw size={13} className="animate-spin" /> : <Send size={13} />}
                              <span>{isSendingGchat ? 'Enviando...' : 'Enviar Agora (Manual)'}</span>
                            </button>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setShowGchatModal(false)}
                                className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-bold text-slate-200 transition-colors cursor-pointer"
                              >
                                Fechar
                              </button>
                              <button
                                type="button"
                                onClick={handleSaveGchatConfig}
                                disabled={isSavingGchatConfig}
                                className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-bold text-white transition-colors cursor-pointer shadow-xs flex items-center gap-1.5"
                              >
                                {isSavingGchatConfig ? (
                                  <>
                                    <RefreshCw size={13} className="animate-spin" />
                                    <span>Salvando...</span>
                                  </>
                                ) : (
                                  <>
                                    <Save size={13} />
                                    <span>Salvar Agendamentos</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>,
                      document.body
                    )}
                  </div>
                )})()}

                {/* ------------------------------------------------------------ */}
                {/* VISÃO 4: AGING X MODALIDADE / DESTINO (CARTEIRA X PROCESSO) */}
                {/* Alternância em Peças e Cubagem | Modalidade e Destino         */}
                {/* ------------------------------------------------------------ */}
                {planRightTab === 'agingModal' && (
                  <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col select-text">
                    {/* Barra de Título e Controles */}
                    <div className="px-3.5 py-2.5 bg-[#0e3b66] text-white flex items-center justify-between border-b border-[#0a2c4d] gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Layers size={16} className="text-sky-300 shrink-0" />
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-xs font-black uppercase tracking-wider text-white">
                              Aging por {agingGroupBy === 'modalidade' ? 'Modalidade' : 'Destino'} (Carteira x Processo)
                            </h3>
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#123e6b] text-sky-200 border border-sky-400/30">
                              {agingGroupBy === 'modalidade'
                                ? (agingCarteiraList.length + agingProcessoList.length)
                                : (agingCarteiraDestinosCount + agingProcessoDestinosCount)}{' '}
                              {agingGroupBy === 'modalidade' ? 'modais' : 'destinos'}
                            </span>
                          </div>
                          <p className="text-[10px] text-sky-200/80">
                            Cruzamento de prazos ({agingGroupBy === 'modalidade' ? 'Modalidade' : 'Região & Destino'} x Prazo Cliente/Aging)
                          </p>
                        </div>
                      </div>

                      {/* Controles: Alternância Modalidade/Destino, PÇS/CUB, Busca e Exportação */}
                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Toggle Agrupamento: Modalidade vs Destino */}
                        <div className="flex items-center bg-[#072440] p-0.5 rounded-lg border border-sky-400/30">
                          <button
                            type="button"
                            onClick={() => setAgingGroupBy('modalidade')}
                            title="Agrupar linhas por Modalidade Operacional"
                            className={`px-2.5 py-1 text-[10px] font-black rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                              agingGroupBy === 'modalidade'
                                ? 'bg-sky-500 text-white shadow-xs'
                                : 'text-sky-200 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <span>Modalidade</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAgingGroupBy('destino')}
                            title="Agrupar linhas por Região e Destino de Entrega"
                            className={`px-2.5 py-1 text-[10px] font-black rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                              agingGroupBy === 'destino'
                                ? 'bg-sky-500 text-white shadow-xs'
                                : 'text-sky-200 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <span>Destino</span>
                          </button>
                        </div>

                        {/* Toggle Métrica: PEDIDOS vs PÇS vs CUBAGEM */}
                        <div className="flex items-center bg-[#072440] p-0.5 rounded-lg border border-sky-400/30">
                          <button
                            type="button"
                            onClick={() => setAgingMetric('pedidos')}
                            title="Visualizar em Quantidade de Pedidos"
                            className={`px-2.5 py-1 text-[10px] font-black rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                              agingMetric === 'pedidos'
                                ? 'bg-amber-400 text-slate-950 shadow-xs'
                                : 'text-sky-200 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <span>PED</span>
                            <span className="text-[8px] font-normal opacity-80">(Pedidos)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAgingMetric('pecas')}
                            title="Visualizar em Volume de Peças"
                            className={`px-2.5 py-1 text-[10px] font-black rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                              agingMetric === 'pecas'
                                ? 'bg-amber-400 text-slate-950 shadow-xs'
                                : 'text-sky-200 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <span>PÇS</span>
                            <span className="text-[8px] font-normal opacity-80">(Peças)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setAgingMetric('cubagem')}
                            title="Visualizar em Cubagem (m³)"
                            className={`px-2.5 py-1 text-[10px] font-black rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                              agingMetric === 'cubagem'
                                ? 'bg-amber-400 text-slate-950 shadow-xs'
                                : 'text-sky-200 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <span>CUB</span>
                            <span className="text-[8px] font-normal opacity-80">(m³)</span>
                          </button>
                        </div>

                        {/* Busca Rápida */}
                        <div className="relative">
                          <Search className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" size={11} />
                          <input
                            type="text"
                            value={agingSearch}
                            onChange={e => setAgingSearch(e.target.value)}
                            placeholder={agingGroupBy === 'modalidade' ? 'Buscar modal...' : 'Buscar região/destino...'}
                            className="pl-6 pr-2 py-0.5 text-[10.5px] rounded-md bg-[#0a2c4d] text-white placeholder-slate-400 border border-sky-500/30 focus:outline-none focus:ring-1 focus:ring-sky-400 w-32 sm:w-40 transition-all"
                          />
                          {agingSearch && (
                            <button
                              type="button"
                              onClick={() => setAgingSearch('')}
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                              title="Limpar busca"
                            >
                              <X size={10} />
                            </button>
                          )}
                        </div>

                        {/* Botões Expandir / Recolher Tudo */}
                        <div className="flex items-center bg-[#072440] p-0.5 rounded-lg border border-sky-400/25 shadow-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setCollapsedAgingStatus(new Set())
                              setCollapsedAgingRegioes(new Set())
                            }}
                            title="Expandir todas as regiões e status"
                            className="px-2 py-0.5 text-[9.5px] font-bold text-sky-200/90 hover:text-white hover:bg-white/10 rounded transition-all cursor-pointer"
                          >
                            Expandir
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const allRegs = new Set<string>()
                              agingCarteiraRegiaoGroups.forEach(g => allRegs.add(`EM CARTEIRA__${g.regiao}`))
                              agingProcessoRegiaoGroups.forEach(g => allRegs.add(`EM PROCESSO__${g.regiao}`))
                              setCollapsedAgingRegioes(allRegs)
                            }}
                            title="Recolher todas as regiões"
                            className="px-2 py-0.5 text-[9.5px] font-bold text-sky-200/90 hover:text-white hover:bg-white/10 rounded transition-all cursor-pointer"
                          >
                            Recolher
                          </button>
                        </div>

                        {/* Botão Definir Ordem de Classificação */}
                        {agingGroupBy === 'destino' && (
                          <button
                            type="button"
                            onClick={() => setIsAgingOrderModalOpen(true)}
                            title="Definir ordem de classificação das Regiões e Destinos"
                            className="px-2.5 py-1 text-[10px] font-bold bg-[#072440] hover:bg-sky-600 text-sky-200 hover:text-white rounded-md border border-sky-400/30 transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
                          >
                            <ArrowUpDown size={11} className="text-amber-300 shrink-0" />
                            <span>Ordem: <strong className="text-white uppercase">{agingRegiaoSortMode}</strong></span>
                          </button>
                        )}

                        {/* Botão Filtro Rápido Só Atraso (ABA/Transf) */}
                        <button
                          type="button"
                          onClick={() => setAgingOnlyAtraso(v => !v)}
                          title="Filtrar apenas linhas com atraso pelas regras ABA / Transferência"
                          className={`px-2.5 py-1 text-[10px] font-black rounded-md border transition-all flex items-center gap-1.5 cursor-pointer shadow-xs ${
                            agingOnlyAtraso
                              ? 'bg-rose-600 border-rose-300 text-white ring-1 ring-rose-300/70'
                              : 'bg-[#072440] hover:bg-rose-700/80 border-rose-400/40 text-rose-200 hover:text-white'
                          }`}
                        >
                          <ShieldAlert size={11} />
                          <span>Atraso: {agingTotalConsolidadoAtraso > 0 ? (agingMetric !== 'cubagem' ? Math.round(agingTotalConsolidadoAtraso).toLocaleString('pt-BR') : agingTotalConsolidadoAtraso.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })) : '0'}</span>
                        </button>

                        {/* Botão Configurar Regras de Atraso ABA / Transferência */}
                        <button
                          type="button"
                          onClick={() => setIsAbaAtrasoModalOpen(true)}
                          title="Cadastrar e editar regras de atraso ABA / Transferência"
                          className="px-2.5 py-1 text-[10px] font-bold bg-[#072440] hover:bg-sky-600 text-sky-200 hover:text-white rounded-md border border-sky-400/30 transition-all flex items-center gap-1.5 cursor-pointer shadow-xs"
                        >
                          <Settings2 size={11} className="text-rose-300 shrink-0" />
                          <span>Regras ABA</span>
                        </button>

                        {/* Botão Exportar Excel */}
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              const colChave1 = agingGroupBy === 'modalidade' ? 'DESCRICAOMODAL' : 'REGIAO'
                              const colChave2 = agingGroupBy === 'modalidade' ? 'CODMODAL' : 'DESTINO'
                              const headers = ['STATUS_', colChave1, colChave2, ...agingCols.map(a => `PRAZO ${a}`), 'ATRASO (ABA/TRANSF)', 'Total Geral']
                              const dataRows: any[][] = []

                              if (agingGroupBy === 'modalidade') {
                                agingCarteiraList.forEach(m => {
                                  dataRows.push([
                                    'EM CARTEIRA',
                                    m.chavePrincipal,
                                    m.chaveSecundaria,
                                    ...agingCols.map(a => m.values.get(a) || 0),
                                    m.atrasoVal || 0,
                                    m.total
                                  ])
                                })
                                dataRows.push([
                                  'EM CARTEIRA Total',
                                  '',
                                  '',
                                  ...agingCols.map(a => agingCarteiraSubtotals.get(a) || 0),
                                  agingCarteiraAtrasoTotal || 0,
                                  agingCarteiraGrandTotal
                                ])

                                agingProcessoList.forEach(m => {
                                  dataRows.push([
                                    'EM PROCESSO',
                                    m.chavePrincipal,
                                    m.chaveSecundaria,
                                    ...agingCols.map(a => m.values.get(a) || 0),
                                    m.atrasoVal || 0,
                                    m.total
                                  ])
                                })
                                dataRows.push([
                                  'EM PROCESSO Total',
                                  '',
                                  '',
                                  ...agingCols.map(a => agingProcessoSubtotals.get(a) || 0),
                                  agingProcessoAtrasoTotal || 0,
                                  agingProcessoGrandTotal
                                ])
                              } else {
                                // MODO DESTINO: agrupado hierarquicamente por Região
                                agingCarteiraRegiaoGroups.forEach(g => {
                                  g.destinos.forEach(d => {
                                    dataRows.push([
                                      'EM CARTEIRA',
                                      g.regiao,
                                      d.destino,
                                      ...agingCols.map(a => d.values.get(a) || 0),
                                      d.atrasoVal || 0,
                                      d.total
                                    ])
                                  })
                                  dataRows.push([
                                    'EM CARTEIRA',
                                    `${g.regiao} Subtotal`,
                                    '',
                                    ...agingCols.map(a => g.subtotals.get(a) || 0),
                                    g.atrasoTotal || 0,
                                    g.total
                                  ])
                                })
                                dataRows.push([
                                  'EM CARTEIRA Total',
                                  '',
                                  '',
                                  ...agingCols.map(a => agingCarteiraSubtotals.get(a) || 0),
                                  agingCarteiraAtrasoTotal || 0,
                                  agingCarteiraGrandTotal
                                ])

                                agingProcessoRegiaoGroups.forEach(g => {
                                  g.destinos.forEach(d => {
                                    dataRows.push([
                                      'EM PROCESSO',
                                      g.regiao,
                                      d.destino,
                                      ...agingCols.map(a => d.values.get(a) || 0),
                                      d.atrasoVal || 0,
                                      d.total
                                    ])
                                  })
                                  dataRows.push([
                                    'EM PROCESSO',
                                    `${g.regiao} Subtotal`,
                                    '',
                                    ...agingCols.map(a => g.subtotals.get(a) || 0),
                                    g.atrasoTotal || 0,
                                    g.total
                                  ])
                                })
                                dataRows.push([
                                  'EM PROCESSO Total',
                                  '',
                                  '',
                                  ...agingCols.map(a => agingProcessoSubtotals.get(a) || 0),
                                  agingProcessoAtrasoTotal || 0,
                                  agingProcessoGrandTotal
                                ])
                              }

                              dataRows.push([
                                'Total Geral',
                                '',
                                '',
                                ...agingCols.map(a => agingTotalGeralPorCol.get(a) || 0),
                                agingTotalConsolidadoAtraso || 0,
                                agingTotalConsolidadoGeral
                              ])

                              const ws = XLSX.utils.aoa_to_sheet([headers, ...dataRows])
                              const wb = XLSX.utils.book_new()
                              XLSX.utils.book_append_sheet(wb, ws, `Aging_${agingGroupBy}_${agingMetric.toUpperCase()}`)
                              XLSX.writeFile(wb, `Aging_${agingGroupBy}_${agingMetric}_${new Date().toISOString().slice(0, 10)}.xlsx`)
                            } catch (err) {
                              console.error('Erro ao exportar Aging:', err)
                            }
                          }}
                          title="Exportar esta matriz para Excel"
                          className="px-2 py-1 rounded-md text-[10px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1 transition-all cursor-pointer shadow-2xs"
                        >
                          <FileSpreadsheet size={11} />
                          <span className="hidden sm:inline">Exportar Excel</span>
                        </button>
                      </div>
                    </div>

                    {/* Tabela Matriz Aging x Modalidade / Destino */}
                    <div className="w-full overflow-x-auto select-text">
                      <table className="w-full border-collapse font-sans text-slate-800 text-[11px] sm:text-[11.5px] table-auto">
                        <thead className="sticky top-0 z-20 select-none shadow-2xs">
                          {/* Super-Header */}
                          <tr className="bg-[#0e3b66] text-white text-[9.5px] uppercase font-black tracking-wider border-b border-[#0a2c4d]">
                            <th className="py-1 px-2.5 text-center bg-[#0a2c4d] text-amber-300 font-black border-r border-white/10 w-[95px] min-w-[95px]">
                              {agingMetric === 'pedidos' ? 'PEDIDOS' : (agingMetric === 'pecas' ? 'PÇS' : 'CUB (m³)')}
                            </th>
                            <th className="py-1 px-2 text-left border-r border-white/10 min-w-[130px]">
                              {agingGroupBy === 'modalidade' ? 'DESCRICAOMODAL' : 'REGIÃO'}
                            </th>
                            <th className="py-1 px-1.5 text-center border-r border-white/10 min-w-[160px]">
                              {agingGroupBy === 'modalidade' ? 'CODMODAL' : 'DESTINO'}
                            </th>
                            <th
                              colSpan={agingCols.length}
                              className="py-1 px-2 text-center bg-[#facc15] text-slate-950 font-black tracking-widest text-[11px] border-r border-amber-600"
                            >
                              AGING / PRAZO
                            </th>
                            <th
                              className="py-1 px-2 text-center bg-rose-700 text-white font-black tracking-wider text-[9.5px] border-r border-rose-900 min-w-[74px]"
                              title="Pedidos em atraso conforme regras de ABA / Transferência cadastradas"
                            >
                              ABA / TRANSF
                            </th>
                            <th className="py-1 px-2 text-center bg-[#0a2c4d] text-white font-black w-[90px] min-w-[90px] text-[10.5px]">
                              Total Geral
                            </th>
                          </tr>

                          {/* Header das Colunas e Números de Aging com Classificação */}
                          <tr className="bg-[#123e6b] text-white text-[9px] uppercase font-bold border-b border-[#0a2c4d]">
                            <th
                              onClick={() => handleAgingSort('status')}
                              title="Clique para alternar ordem dos Status (Carteira vs Processo)"
                              className="py-1 px-2 text-center border-r border-white/10 text-sky-200 cursor-pointer hover:bg-white/10 transition-colors select-none"
                            >
                              <div className="flex items-center justify-center gap-1">
                                <span>STATUS_</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {agingStatusOrder === 'carteira_first' ? '▼' : '▲'}
                                </span>
                              </div>
                            </th>
                            <th
                              onClick={() => handleAgingSort('regiao')}
                              title={`Clique para classificar por ${agingGroupBy === 'modalidade' ? 'Modalidade' : 'Região'}`}
                              className="py-1 px-2 text-left border-r border-white/10 text-sky-200 cursor-pointer hover:bg-white/10 transition-colors select-none"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span>{agingGroupBy === 'modalidade' ? 'Modalidade' : 'Região'}</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {agingSortField === 'regiao' ? (agingSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            <th
                              onClick={() => handleAgingSort('destino')}
                              title={`Clique para classificar por ${agingGroupBy === 'modalidade' ? 'Cód.' : 'Destino'}`}
                              className="py-1 px-1 text-center border-r border-white/10 text-sky-200 cursor-pointer hover:bg-white/10 transition-colors select-none"
                            >
                              <div className="flex items-center justify-center gap-1">
                                <span>{agingGroupBy === 'modalidade' ? 'Cód.' : 'Destino'}</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {agingSortField === 'destino' ? (agingSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                            {agingCols.map(col => (
                              <th
                                key={col}
                                className={`py-1.5 px-1.5 text-center font-mono font-black border-r border-white/10 ${
                                  col === 'Vencido'
                                    ? 'bg-[#4c0519] text-rose-200 min-w-[50px] text-[10.5px]'
                                    : col === 'Bloqueado'
                                      ? 'bg-[#3b0764] text-purple-200 min-w-[56px] text-[10.5px]'
                                      : col === 'Erro'
                                        ? 'bg-[#78350f] text-amber-200 min-w-[50px] text-[10.5px]'
                                        : 'bg-[#0e3b66] text-sky-100 min-w-[42px] text-[11px]'
                                }`}
                              >
                                {col}
                              </th>
                            ))}
                            <th
                              className="py-1.5 px-1.5 text-center font-mono font-black border-r border-white/10 bg-rose-900 text-rose-100 min-w-[74px] text-[10.5px]"
                              title="Atrasos identificados pelas regras ABA / Transferência (DTPEDIDO × Frequência)"
                            >
                              ATRASO
                            </th>
                            <th
                              onClick={() => handleAgingSort('total')}
                              title="Clique para classificar por Total"
                              className="py-1.5 px-2 text-center font-black border-l border-white/10 bg-[#0a2c4d] text-sky-100 text-[10.5px] cursor-pointer hover:bg-[#123e6b] transition-colors select-none"
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span>Total</span>
                                <span className="text-[7.5px] text-sky-300 font-mono">
                                  {agingSortField === 'total' ? (agingSortAsc ? '▲' : '▼') : '↕'}
                                </span>
                              </div>
                            </th>
                          </tr>
                        </thead>

                        <tbody className="divide-y divide-slate-200 text-[11px]">
                          {agingGroupBy === 'destino' ? (
                            // MODO DESTINO: HIERARQUIA STATUS -> REGIÃO -> DESTINO COM RECOLHER/EXPANDIR
                            <>
                              {(agingStatusOrder === 'processo_first' ? ['EM PROCESSO', 'EM CARTEIRA'] : ['EM CARTEIRA', 'EM PROCESSO']).map(currentStatus => {
                                const isCarteira = currentStatus === 'EM CARTEIRA'
                                const isStatusCollapsed = collapsedAgingStatus.has(currentStatus)
                                const groups = isCarteira ? agingCarteiraRegiaoGroups : agingProcessoRegiaoGroups
                                const subtotals = isCarteira ? agingCarteiraSubtotals : agingProcessoSubtotals
                                const grandTotal = isCarteira ? agingCarteiraGrandTotal : agingProcessoGrandTotal
                                const atrasoSubtotal = isCarteira ? agingCarteiraAtrasoTotal : agingProcessoAtrasoTotal

                                const statusTheme = isCarteira
                                  ? {
                                      badgeBg: 'bg-[#e0f2fe]',
                                      badgeText: 'text-[#0369a1]',
                                      badgeBorder: 'border-slate-300',
                                      totalBg: 'bg-slate-300',
                                      totalText: 'text-slate-900',
                                      totalBorder: 'border-slate-400',
                                      grandTotalBg: 'bg-slate-400/50',
                                      regSubtotalBg: 'bg-slate-200/50',
                                      regSubtotalText: 'text-slate-700',
                                      rowHover: 'hover:bg-sky-50/50',
                                      emptyBg: 'bg-slate-50',
                                    }
                                  : {
                                      badgeBg: 'bg-[#dcfce7]',
                                      badgeText: 'text-[#15803d]',
                                      badgeBorder: 'border-emerald-300',
                                      totalBg: 'bg-[#bbf7d0]',
                                      totalText: 'text-emerald-950',
                                      totalBorder: 'border-emerald-400',
                                      grandTotalBg: 'bg-emerald-300/60',
                                      regSubtotalBg: 'bg-emerald-100/60',
                                      regSubtotalText: 'text-emerald-800',
                                      rowHover: 'bg-[#f0fdf4] hover:bg-emerald-100/60',
                                      emptyBg: 'bg-[#f0fdf4]',
                                    }

                                // Se o status estiver recolhido, exibe apenas a linha de total com botão [+]
                                if (isStatusCollapsed) {
                                  return (
                                    <tr key={`collapsed_st_${currentStatus}`} className={`${statusTheme.totalBg} font-bold ${statusTheme.totalText} border-y ${statusTheme.totalBorder}`}>
                                      <td colSpan={3} className="px-3 py-1.5 text-left font-black uppercase tracking-wider text-[10px]">
                                        <button
                                          type="button"
                                          onClick={() => toggleAgingStatus(currentStatus)}
                                          className="flex items-center gap-1.5 cursor-pointer hover:underline"
                                          title={`Expandir ${currentStatus}`}
                                        >
                                          <span className="w-3.5 h-3.5 rounded bg-white text-slate-800 border border-slate-400 flex items-center justify-center text-[10px] leading-none font-mono font-black shadow-2xs">
                                            +
                                          </span>
                                          <span>{currentStatus} Total</span>
                                          <span className="text-[9px] font-normal opacity-70 lowercase ml-1">
                                            ({groups.length} regiões recolhidas - clique para expandir)
                                          </span>
                                        </button>
                                      </td>
                                      {agingCols.map(col => {
                                        const val = subtotals.get(col)
                                        const isVenc = col === 'Vencido' && val && val > 0
                                        return (
                                          <td
                                            key={col}
                                            className={`px-1.5 py-1.5 text-center font-mono font-black text-[11.5px] border-l ${statusTheme.totalBorder}/50 ${
                                              isVenc ? 'text-rose-900 bg-rose-200/50' : ''
                                            }`}
                                          >
                                            {val && val > 0 ? (
                                              agingMetric !== 'cubagem'
                                                ? Math.round(val).toLocaleString('pt-BR')
                                                : val.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                            ) : ''}
                                          </td>
                                        )
                                      })}
                                      <td
                                        className={`px-1.5 py-1.5 text-center font-mono font-black text-[11px] border-l border-rose-300 ${
                                          atrasoSubtotal > 0 ? 'bg-rose-600/20 text-rose-900' : 'text-slate-400'
                                        }`}
                                      >
                                        {atrasoSubtotal > 0 ? formatAgingVal(atrasoSubtotal) : ''}
                                      </td>
                                      <td className={`px-2 py-1.5 text-center font-mono font-black text-[12px] text-slate-950 ${statusTheme.grandTotalBg} border-l ${statusTheme.totalBorder}`}>
                                        {agingMetric !== 'cubagem'
                                          ? Math.round(grandTotal).toLocaleString('pt-BR')
                                          : grandTotal.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                      </td>
                                    </tr>
                                  )
                                }

                                // Se não houver grupos
                                if (groups.length === 0) {
                                  return (
                                    <React.Fragment key={`empty_st_${currentStatus}`}>
                                      <tr>
                                        <td colSpan={agingCols.length + 5} className={`py-3 px-4 text-center text-slate-400 italic ${statusTheme.emptyBg}`}>
                                          Nenhum registro {isCarteira ? 'em carteira' : 'em processo'} encontrado.
                                        </td>
                                      </tr>
                                    </React.Fragment>
                                  )
                                }

                                // Contagem exata de linhas que o status ocupará no tbody
                                const totalRowsInStatus = groups.reduce((acc, grp) => {
                                  const isRegCollapsed = collapsedAgingRegioes.has(`${currentStatus}__${grp.regiao}`)
                                  return acc + (isRegCollapsed ? 1 : grp.destinos.length + 1)
                                }, 0)

                                return (
                                  <React.Fragment key={`active_st_${currentStatus}`}>
                                    {groups.map((g, gIdx) => {
                                      const isFirstGroup = gIdx === 0
                                      const regKey = `${currentStatus}__${g.regiao}`
                                      const isRegCollapsed = collapsedAgingRegioes.has(regKey)

                                      // Caso a região esteja recolhida: exibe 1 linha compacta
                                      if (isRegCollapsed) {
                                        return (
                                          <tr key={`reg_collapsed_${regKey}`} className={`bg-slate-100/90 hover:bg-slate-200/80 transition-colors font-bold text-slate-800 border-b border-slate-300`}>
                                            {isFirstGroup && (
                                              <td
                                                rowSpan={totalRowsInStatus}
                                                className={`px-2 py-1.5 ${statusTheme.badgeBg} ${statusTheme.badgeText} font-black text-center align-middle border-r ${statusTheme.badgeBorder} uppercase tracking-tight text-[9.5px]`}
                                              >
                                                <div className="flex flex-col items-center justify-center gap-1.5">
                                                  <button
                                                    type="button"
                                                    onClick={() => toggleAgingStatus(currentStatus)}
                                                    className="w-3.5 h-3.5 rounded bg-white text-slate-700 border border-slate-300 hover:bg-slate-100 flex items-center justify-center text-[9px] font-black cursor-pointer shadow-2xs"
                                                    title={`Recolher ${currentStatus}`}
                                                  >
                                                    -
                                                  </button>
                                                  <span>{currentStatus}</span>
                                                </div>
                                              </td>
                                            )}
                                            <td colSpan={2} className="px-2.5 py-1.5 text-left font-black uppercase text-[10.5px] text-slate-800 border-r border-slate-300 bg-slate-200/60">
                                              <button
                                                type="button"
                                                onClick={() => toggleAgingRegiao(regKey)}
                                                className="flex items-center gap-1.5 cursor-pointer hover:text-blue-700 text-slate-900"
                                                title="Expandir destinos desta região"
                                              >
                                                <span className="w-3.5 h-3.5 rounded bg-white text-slate-700 border border-slate-400 flex items-center justify-center text-[10px] leading-none font-mono font-black shadow-2xs">
                                                  +
                                                </span>
                                                <span>{g.regiao}</span>
                                                <span className="text-[9.5px] font-normal text-slate-500 lowercase ml-1">
                                                  ({g.destinos.length} destinos recolhidos)
                                                </span>
                                              </button>
                                            </td>
                                            {agingCols.map(col => {
                                              const val = g.subtotals.get(col)
                                              const isVenc = col === 'Vencido' && val && val > 0
                                              return (
                                                <td
                                                  key={col}
                                                  className={`px-1.5 py-1.5 text-center font-mono font-bold text-[11px] border-r border-slate-200 ${
                                                    isVenc ? 'text-rose-800 bg-rose-100/60' : 'text-slate-700'
                                                  }`}
                                                >
                                                  {val && val > 0 ? (
                                                    agingMetric !== 'cubagem'
                                                      ? Math.round(val).toLocaleString('pt-BR')
                                                      : val.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                                  ) : ''}
                                                </td>
                                              )
                                            })}
                                            <td
                                              className={`px-1.5 py-1.5 text-center font-mono font-black text-[11px] border-l border-rose-200 ${
                                                g.atrasoTotal > 0 ? 'bg-rose-100/80 text-rose-800' : 'text-slate-400'
                                              }`}
                                            >
                                              {g.atrasoTotal > 0 ? formatAgingVal(g.atrasoTotal) : ''}
                                            </td>
                                            <td className="px-2 py-1.5 text-center font-mono font-bold text-[11px] text-slate-900 bg-slate-200/70 border-l border-slate-300">
                                              {agingMetric !== 'cubagem'
                                                ? Math.round(g.total).toLocaleString('pt-BR')
                                                : g.total.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                            </td>
                                          </tr>
                                        )
                                      }

                                      // Caso a região esteja expandida: renderiza destinos + subtotal da região
                                      return (
                                        <React.Fragment key={`reg_expanded_${regKey}`}>
                                          {g.destinos.map((dest, dIdx) => (
                                            <tr key={`dest_${regKey}_${dest.destino}`} className={`${statusTheme.rowHover} transition-colors`}>
                                              {isFirstGroup && dIdx === 0 && (
                                                <td
                                                  rowSpan={totalRowsInStatus}
                                                  className={`px-2 py-1.5 ${statusTheme.badgeBg} ${statusTheme.badgeText} font-black text-center align-middle border-r ${statusTheme.badgeBorder} uppercase tracking-tight text-[9.5px]`}
                                                >
                                                  <div className="flex flex-col items-center justify-center gap-1.5">
                                                    <button
                                                      type="button"
                                                      onClick={() => toggleAgingStatus(currentStatus)}
                                                      className="w-3.5 h-3.5 rounded bg-white text-slate-700 border border-slate-300 hover:bg-slate-100 flex items-center justify-center text-[9px] font-black cursor-pointer shadow-2xs"
                                                      title={`Recolher ${currentStatus}`}
                                                    >
                                                      -
                                                    </button>
                                                    <span>{currentStatus}</span>
                                                  </div>
                                                </td>
                                              )}
                                              {dIdx === 0 && (
                                                <td
                                                  rowSpan={g.destinos.length}
                                                  className="px-2 py-1.5 font-bold text-slate-700 bg-slate-50/80 text-center align-middle border-r border-slate-200 uppercase text-[10.5px] truncate max-w-[130px]"
                                                  title={g.regiao}
                                                >
                                                  <div className="flex items-center justify-center gap-1">
                                                    <button
                                                      type="button"
                                                      onClick={() => toggleAgingRegiao(regKey)}
                                                      className="w-3.5 h-3.5 rounded bg-white text-slate-700 border border-slate-300 hover:bg-slate-100 flex items-center justify-center text-[9px] font-black cursor-pointer shadow-2xs shrink-0"
                                                      title="Recolher região"
                                                    >
                                                      -
                                                    </button>
                                                    <span className="truncate">{g.regiao}</span>
                                                  </div>
                                                </td>
                                              )}
                                              <td className="px-2.5 py-1.5 text-left font-semibold text-slate-800 border-r border-slate-200 truncate max-w-[200px]" title={dest.destino}>
                                                {dest.destino}
                                              </td>
                                              {agingCols.map(col => {
                                                const val = dest.values.get(col)
                                                const isVenc = col === 'Vencido' && val && val > 0
                                                const colAtr = dest.atrasoByCol?.get(col) || 0
                                                const hasAtr = colAtr > 0 && val && val > 0
                                                const isFullAtr = hasAtr && colAtr >= val - 0.01
                                                return (
                                                  <td
                                                    key={col}
                                                    onClick={hasAtr ? () => openAtrasoDetailFor(
                                                      dest.destino,
                                                      `${currentStatus} • ${g.regiao} • Coluna ${col}`,
                                                      dest.values,
                                                      dest.atrasoByCol,
                                                      dest.atrasoRows,
                                                      col
                                                    ) : undefined}
                                                    title={hasAtr ? `${formatAgingVal(colAtr)} atrasado(s) de ${formatAgingVal(val)} nesta coluna (${col}) — clique para ver pedidos` : undefined}
                                                    className={`px-1.5 py-1 text-center font-mono text-[11.5px] border-r border-slate-100 ${
                                                      isFullAtr
                                                        ? 'bg-rose-100/90 text-rose-900 font-black ring-1 ring-inset ring-rose-300/80 cursor-pointer hover:bg-rose-200/80'
                                                        : hasAtr
                                                          ? 'bg-rose-50/90 text-rose-800 font-bold ring-1 ring-inset ring-rose-200 cursor-pointer hover:bg-rose-100/80'
                                                          : isVenc
                                                            ? 'bg-rose-50/80 text-rose-700 font-bold'
                                                            : 'text-slate-800 font-semibold'
                                                    }`}
                                                  >
                                                    {val && val > 0 ? (
                                                      <div className="flex flex-col items-center justify-center leading-tight">
                                                        <span>
                                                          {agingMetric !== 'cubagem'
                                                            ? Math.round(val).toLocaleString('pt-BR')
                                                            : val.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                                        </span>
                                                        {hasAtr && !isFullAtr && (
                                                          <span className="text-[8.5px] font-black text-rose-700 leading-none mt-0.5">
                                                            {formatAgingVal(colAtr)} atr.
                                                          </span>
                                                        )}
                                                      </div>
                                                    ) : ''}
                                                  </td>
                                                )
                                              })}
                                              <td
                                                className={`px-1.5 py-1 text-center font-mono text-[11px] border-l border-slate-200 ${
                                                  dest.atrasoVal > 0 ? 'bg-rose-50/90 text-rose-700 font-black cursor-pointer hover:bg-rose-100' : ''
                                                }`}
                                                onClick={dest.atrasoVal > 0 ? () => openAtrasoDetailFor(
                                                  dest.destino,
                                                  `${currentStatus} • ${g.regiao}`,
                                                  dest.values,
                                                  dest.atrasoByCol,
                                                  dest.atrasoRows,
                                                  null
                                                ) : undefined}
                                                title={dest.atrasoVal > 0 ? `${buildAtrasoTooltip(dest.atrasoReasons)}\n\nClique para ver onde estão os atrasos` : buildAtrasoTooltip(dest.atrasoReasons)}
                                              >
                                                {dest.atrasoVal > 0 ? (
                                                  <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-black leading-none shadow-2xs hover:bg-rose-700">
                                                    {formatAgingVal(dest.atrasoVal)}
                                                  </span>
                                                ) : ''}
                                              </td>
                                              <td className="px-2 py-1.5 text-center font-mono font-bold text-[11.5px] text-slate-950 bg-slate-100/80 border-l border-slate-300">
                                                {agingMetric !== 'cubagem'
                                                  ? Math.round(dest.total).toLocaleString('pt-BR')
                                                  : dest.total.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                              </td>
                                            </tr>
                                          ))}

                                          {/* SUB-TOTAL DA REGIÃO */}
                                          <tr className="bg-slate-100/90 font-bold text-slate-800 border-b border-slate-300">
                                            <td colSpan={2} className={`px-2.5 py-1 text-left font-black uppercase text-[10px] ${statusTheme.regSubtotalText} border-r border-slate-300 ${statusTheme.regSubtotalBg}`}>
                                              {g.regiao} Subtotal
                                            </td>
                                            {agingCols.map(col => {
                                              const val = g.subtotals.get(col)
                                              const isVenc = col === 'Vencido' && val && val > 0
                                              return (
                                                <td
                                                  key={col}
                                                  className={`px-1.5 py-1 text-center font-mono font-bold text-[11px] border-r border-slate-200 ${
                                                    isVenc ? 'text-rose-800 bg-rose-100/60' : 'text-slate-700'
                                                  }`}
                                                >
                                                  {val && val > 0 ? (
                                                    agingMetric !== 'cubagem'
                                                      ? Math.round(val).toLocaleString('pt-BR')
                                                      : val.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                                  ) : ''}
                                                </td>
                                              )
                                            })}
                                            <td
                                              className={`px-1.5 py-1 text-center font-mono font-black text-[11px] border-l border-rose-200 ${
                                                g.atrasoTotal > 0 ? 'bg-rose-100/80 text-rose-800' : 'text-slate-400'
                                              }`}
                                            >
                                              {g.atrasoTotal > 0 ? formatAgingVal(g.atrasoTotal) : ''}
                                            </td>
                                            <td className="px-2 py-1 text-center font-mono font-bold text-[11px] text-slate-900 bg-slate-200/70 border-l border-slate-300">
                                              {agingMetric !== 'cubagem'
                                                ? Math.round(g.total).toLocaleString('pt-BR')
                                                : g.total.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                            </td>
                                          </tr>
                                        </React.Fragment>
                                      )
                                    })}

                                    {/* SUBTOTAL DO STATUS */}
                                    <tr className={`${statusTheme.totalBg} font-bold ${statusTheme.totalText} border-y ${statusTheme.totalBorder}`}>
                                      <td colSpan={3} className="px-3 py-1.5 text-left font-black uppercase tracking-wider text-[10px]">
                                        <button
                                          type="button"
                                          onClick={() => toggleAgingStatus(currentStatus)}
                                          className="flex items-center gap-1.5 cursor-pointer hover:underline"
                                          title={`Recolher ${currentStatus}`}
                                        >
                                          <span className="w-3.5 h-3.5 rounded bg-white text-slate-800 border border-slate-400 flex items-center justify-center text-[10px] leading-none font-mono font-black shadow-2xs">
                                            -
                                          </span>
                                          <span>{currentStatus} Total</span>
                                        </button>
                                      </td>
                                      {agingCols.map(col => {
                                        const val = subtotals.get(col)
                                        const isVenc = col === 'Vencido' && val && val > 0
                                        return (
                                          <td
                                            key={col}
                                            className={`px-1.5 py-1.5 text-center font-mono font-black text-[11.5px] border-l ${statusTheme.totalBorder}/50 ${
                                              isVenc ? 'text-rose-900 bg-rose-200/50' : ''
                                            }`}
                                          >
                                            {val && val > 0 ? (
                                              agingMetric !== 'cubagem'
                                                ? Math.round(val).toLocaleString('pt-BR')
                                                : val.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                            ) : ''}
                                          </td>
                                        )
                                      })}
                                      <td
                                        className={`px-1.5 py-1.5 text-center font-mono font-black text-[11.5px] border-l border-rose-300 ${
                                          atrasoSubtotal > 0 ? 'bg-rose-600/20 text-rose-900' : 'text-slate-400'
                                        }`}
                                      >
                                        {atrasoSubtotal > 0 ? formatAgingVal(atrasoSubtotal) : ''}
                                      </td>
                                      <td className={`px-2 py-1.5 text-center font-mono font-black text-[12px] text-slate-950 ${statusTheme.grandTotalBg} border-l ${statusTheme.totalBorder}`}>
                                        {agingMetric !== 'cubagem'
                                          ? Math.round(grandTotal).toLocaleString('pt-BR')
                                          : grandTotal.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                      </td>
                                    </tr>
                                  </React.Fragment>
                                )
                              })}
                            </>
                          ) : (
                            // MODO MODALIDADE
                            <>
                              {(agingStatusOrder === 'processo_first' ? ['EM PROCESSO', 'EM CARTEIRA'] : ['EM CARTEIRA', 'EM PROCESSO']).map(currentStatus => {
                                const isCarteira = currentStatus === 'EM CARTEIRA'
                                const isStatusCollapsed = collapsedAgingStatus.has(currentStatus)
                                const list = isCarteira ? agingCarteiraList : agingProcessoList
                                const subtotals = isCarteira ? agingCarteiraSubtotals : agingProcessoSubtotals
                                const grandTotal = isCarteira ? agingCarteiraGrandTotal : agingProcessoGrandTotal
                                const atrasoSubtotal = isCarteira ? agingCarteiraAtrasoTotal : agingProcessoAtrasoTotal

                                const statusTheme = isCarteira
                                  ? {
                                      badgeBg: 'bg-[#e0f2fe]',
                                      badgeText: 'text-[#0369a1]',
                                      badgeBorder: 'border-slate-300',
                                      totalBg: 'bg-slate-300',
                                      totalText: 'text-slate-900',
                                      totalBorder: 'border-slate-400',
                                      grandTotalBg: 'bg-slate-400/50',
                                      rowHover: 'hover:bg-sky-50/50',
                                      emptyBg: 'bg-slate-50',
                                    }
                                  : {
                                      badgeBg: 'bg-[#dcfce7]',
                                      badgeText: 'text-[#15803d]',
                                      badgeBorder: 'border-emerald-300',
                                      totalBg: 'bg-[#bbf7d0]',
                                      totalText: 'text-emerald-950',
                                      totalBorder: 'border-emerald-400',
                                      grandTotalBg: 'bg-emerald-300/60',
                                      rowHover: 'bg-[#f0fdf4] hover:bg-emerald-100/60',
                                      emptyBg: 'bg-[#f0fdf4]',
                                    }

                                if (isStatusCollapsed) {
                                  return (
                                    <tr key={`mod_collapsed_${currentStatus}`} className={`${statusTheme.totalBg} font-bold ${statusTheme.totalText} border-y ${statusTheme.totalBorder}`}>
                                      <td colSpan={3} className="px-3 py-1.5 text-left font-black uppercase tracking-wider text-[10px]">
                                        <button
                                          type="button"
                                          onClick={() => toggleAgingStatus(currentStatus)}
                                          className="flex items-center gap-1.5 cursor-pointer hover:underline"
                                        >
                                          <span className="w-3.5 h-3.5 rounded bg-white text-slate-800 border border-slate-400 flex items-center justify-center text-[10px] leading-none font-mono font-black shadow-2xs">
                                            +
                                          </span>
                                          <span>{currentStatus} Total</span>
                                          <span className="text-[9px] font-normal opacity-70 lowercase ml-1">
                                            ({list.length} modais recolhidas - clique para expandir)
                                          </span>
                                        </button>
                                      </td>
                                      {agingCols.map(col => {
                                        const val = subtotals.get(col)
                                        const isVenc = col === 'Vencido' && val && val > 0
                                        return (
                                          <td
                                            key={col}
                                            className={`px-1.5 py-1.5 text-center font-mono font-black text-[11.5px] border-l ${statusTheme.totalBorder}/50 ${
                                              isVenc ? 'text-rose-900 bg-rose-200/50' : ''
                                            }`}
                                          >
                                            {val && val > 0 ? (
                                              agingMetric !== 'cubagem'
                                                ? Math.round(val).toLocaleString('pt-BR')
                                                : val.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                            ) : ''}
                                          </td>
                                        )
                                      })}
                                      <td
                                        className={`px-1.5 py-1.5 text-center font-mono font-black text-[11px] border-l border-rose-300 ${
                                          atrasoSubtotal > 0 ? 'bg-rose-600/20 text-rose-900' : 'text-slate-400'
                                        }`}
                                      >
                                        {atrasoSubtotal > 0 ? formatAgingVal(atrasoSubtotal) : ''}
                                      </td>
                                      <td className={`px-2 py-1.5 text-center font-mono font-black text-[12px] text-slate-950 ${statusTheme.grandTotalBg} border-l ${statusTheme.totalBorder}`}>
                                        {agingMetric !== 'cubagem'
                                          ? Math.round(grandTotal).toLocaleString('pt-BR')
                                          : grandTotal.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                      </td>
                                    </tr>
                                  )
                                }

                                if (list.length === 0) {
                                  return (
                                    <tr key={`mod_empty_${currentStatus}`}>
                                      <td colSpan={agingCols.length + 5} className={`py-3 px-4 text-center text-slate-400 italic ${statusTheme.emptyBg}`}>
                                        Nenhum registro {isCarteira ? 'em carteira' : 'em processo'} encontrado.
                                      </td>
                                    </tr>
                                  )
                                }

                                return (
                                  <React.Fragment key={`mod_active_${currentStatus}`}>
                                    {list.map((item, idx) => (
                                      <tr key={`cart_${currentStatus}_${item.chavePrincipal}_${item.chaveSecundaria}`} className={`${statusTheme.rowHover} transition-colors`}>
                                        {idx === 0 && (
                                          <td
                                            rowSpan={list.length}
                                            className={`px-2 py-1.5 ${statusTheme.badgeBg} ${statusTheme.badgeText} font-black text-center align-middle border-r ${statusTheme.badgeBorder} uppercase tracking-tight text-[9.5px]`}
                                          >
                                            <div className="flex flex-col items-center justify-center gap-1.5">
                                              <button
                                                type="button"
                                                onClick={() => toggleAgingStatus(currentStatus)}
                                                className="w-3.5 h-3.5 rounded bg-white text-slate-700 border border-slate-300 hover:bg-slate-100 flex items-center justify-center text-[9px] font-black cursor-pointer shadow-2xs"
                                                title={`Recolher ${currentStatus}`}
                                              >
                                                -
                                              </button>
                                              <span>{currentStatus}</span>
                                            </div>
                                          </td>
                                        )}
                                        <td className="px-2.5 py-1.5 text-left font-semibold text-slate-800 border-r border-slate-200 truncate max-w-[200px]" title={item.chavePrincipal}>
                                          {item.chavePrincipal}
                                        </td>
                                        <td className="px-1.5 py-1.5 text-center font-mono font-bold text-slate-600 border-r border-slate-200">
                                          {item.chaveSecundaria}
                                        </td>
                                        {agingCols.map(col => {
                                          const val = item.values.get(col)
                                          const isVenc = col === 'Vencido' && val && val > 0
                                          const colAtr = item.atrasoByCol?.get(col) || 0
                                          const hasAtr = colAtr > 0 && val && val > 0
                                          const isFullAtr = hasAtr && colAtr >= val - 0.01
                                          return (
                                            <td
                                              key={col}
                                              onClick={hasAtr ? () => openAtrasoDetailFor(
                                                `${item.chavePrincipal} (${item.chaveSecundaria})`,
                                                `${currentStatus} • Coluna ${col}`,
                                                item.values,
                                                item.atrasoByCol,
                                                item.atrasoRows,
                                                col
                                              ) : undefined}
                                              title={hasAtr ? `${formatAgingVal(colAtr)} atrasado(s) de ${formatAgingVal(val)} nesta coluna (${col}) — clique para ver pedidos` : undefined}
                                              className={`px-1.5 py-1 text-center font-mono text-[11.5px] border-r border-slate-100 ${
                                                isFullAtr
                                                  ? 'bg-rose-100/90 text-rose-900 font-black ring-1 ring-inset ring-rose-300/80 cursor-pointer hover:bg-rose-200/80'
                                                  : hasAtr
                                                    ? 'bg-rose-50/90 text-rose-800 font-bold ring-1 ring-inset ring-rose-200 cursor-pointer hover:bg-rose-100/80'
                                                    : isVenc
                                                      ? 'bg-rose-50/80 text-rose-700 font-bold'
                                                      : 'text-slate-800 font-semibold'
                                              }`}
                                            >
                                              {val && val > 0 ? (
                                                <div className="flex flex-col items-center justify-center leading-tight">
                                                  <span>
                                                    {agingMetric !== 'cubagem'
                                                      ? Math.round(val).toLocaleString('pt-BR')
                                                      : val.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                                  </span>
                                                  {hasAtr && !isFullAtr && (
                                                    <span className="text-[8.5px] font-black text-rose-700 leading-none mt-0.5">
                                                      {formatAgingVal(colAtr)} atr.
                                                    </span>
                                                  )}
                                                </div>
                                              ) : ''}
                                            </td>
                                          )
                                        })}
                                        <td
                                          className={`px-1.5 py-1 text-center font-mono text-[11px] border-l border-slate-200 ${
                                            item.atrasoVal > 0 ? 'bg-rose-50/90 text-rose-700 font-black cursor-pointer hover:bg-rose-100' : ''
                                          }`}
                                          onClick={item.atrasoVal > 0 ? () => openAtrasoDetailFor(
                                            `${item.chavePrincipal} (${item.chaveSecundaria})`,
                                            currentStatus,
                                            item.values,
                                            item.atrasoByCol,
                                            item.atrasoRows,
                                            null
                                          ) : undefined}
                                          title={item.atrasoVal > 0 ? `${buildAtrasoTooltip(item.atrasoReasons)}\n\nClique para ver onde estão os atrasos` : buildAtrasoTooltip(item.atrasoReasons)}
                                        >
                                          {item.atrasoVal > 0 ? (
                                            <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-black leading-none shadow-2xs hover:bg-rose-700">
                                              {formatAgingVal(item.atrasoVal)}
                                            </span>
                                          ) : ''}
                                        </td>
                                        <td className="px-2 py-1.5 text-center font-mono font-bold text-[11.5px] text-slate-950 bg-slate-100/80 border-l border-slate-300">
                                          {agingMetric !== 'cubagem'
                                            ? Math.round(item.total).toLocaleString('pt-BR')
                                            : item.total.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                        </td>
                                      </tr>
                                    ))}

                                    {/* SUBTOTAL DO STATUS */}
                                    <tr className={`${statusTheme.totalBg} font-bold ${statusTheme.totalText} border-y ${statusTheme.totalBorder}`}>
                                      <td colSpan={3} className="px-3 py-1.5 text-left font-black uppercase tracking-wider text-[10px]">
                                        <button
                                          type="button"
                                          onClick={() => toggleAgingStatus(currentStatus)}
                                          className="flex items-center gap-1.5 cursor-pointer hover:underline"
                                        >
                                          <span className="w-3.5 h-3.5 rounded bg-white text-slate-800 border border-slate-400 flex items-center justify-center text-[10px] leading-none font-mono font-black shadow-2xs">
                                            -
                                          </span>
                                          <span>{currentStatus} Total</span>
                                        </button>
                                      </td>
                                      {agingCols.map(col => {
                                        const val = subtotals.get(col)
                                        const isVenc = col === 'Vencido' && val && val > 0
                                        return (
                                          <td
                                            key={col}
                                            className={`px-1.5 py-1.5 text-center font-mono font-black text-[11.5px] border-l ${statusTheme.totalBorder}/50 ${
                                              isVenc ? 'text-rose-900 bg-rose-200/50' : ''
                                            }`}
                                          >
                                            {val && val > 0 ? (
                                              agingMetric !== 'cubagem'
                                                ? Math.round(val).toLocaleString('pt-BR')
                                                : val.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                            ) : ''}
                                          </td>
                                        )
                                      })}
                                      <td
                                        className={`px-1.5 py-1.5 text-center font-mono font-black text-[11.5px] border-l border-rose-300 ${
                                          atrasoSubtotal > 0 ? 'bg-rose-600/20 text-rose-900' : 'text-slate-400'
                                        }`}
                                      >
                                        {atrasoSubtotal > 0 ? formatAgingVal(atrasoSubtotal) : ''}
                                      </td>
                                      <td className={`px-2 py-1.5 text-center font-mono font-black text-[12px] text-slate-950 ${statusTheme.grandTotalBg} border-l ${statusTheme.totalBorder}`}>
                                        {agingMetric !== 'cubagem'
                                          ? Math.round(grandTotal).toLocaleString('pt-BR')
                                          : grandTotal.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                      </td>
                                    </tr>
                                  </React.Fragment>
                                )
                              })}
                            </>
                          )}
                        </tbody>

                        {/* RODAPÉ: TOTAL GERAL */}
                        <tfoot className="sticky bottom-0 z-20 shadow-lg">
                          <tr className="bg-[#0e3b66] text-white border-t-2 border-[#0a2c4d]">
                            <td colSpan={3} className="py-2 px-3 text-left font-black uppercase tracking-wider text-xs bg-[#0a2c4d]">
                              Total Geral
                            </td>
                            {agingCols.map(col => {
                              const val = agingTotalGeralPorCol.get(col)
                              const isVenc = col === 'Vencido' && val && val > 0
                              return (
                                <td
                                  key={col}
                                  className={`py-2 px-1.5 text-center font-mono font-black text-[12px] border-l border-sky-800 ${
                                    isVenc
                                      ? 'text-rose-300 bg-[#3b0713]'
                                      : col === 'Bloqueado' && val && val > 0
                                        ? 'text-purple-300 bg-[#2e1065]'
                                        : col === 'Erro' && val && val > 0
                                          ? 'text-amber-300 bg-[#3b2307]'
                                          : 'text-white'
                                  }`}
                                >
                                  {val && val > 0 ? (
                                    agingMetric !== 'cubagem'
                                      ? Math.round(val).toLocaleString('pt-BR')
                                      : val.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
                                  ) : '0'}
                                </td>
                              )
                            })}
                            <td
                              className={`py-2 px-1.5 text-center font-mono font-black text-[12px] border-l border-rose-700 ${
                                agingTotalConsolidadoAtraso > 0 ? 'bg-rose-700 text-white' : 'bg-[#3b0713] text-rose-300/70'
                              }`}
                            >
                              {agingTotalConsolidadoAtraso > 0 ? formatAgingVal(agingTotalConsolidadoAtraso) : '0'}
                            </td>
                            <td className="py-2 px-2.5 text-center font-mono font-black text-amber-300 bg-[#071d37] border-l-2 border-amber-400 text-[12.5px]">
                              {agingMetric !== 'cubagem'
                                ? Math.round(agingTotalConsolidadoGeral).toLocaleString('pt-BR')
                                : agingTotalConsolidadoGeral.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Modal de Regras de Atraso ABA / Transferência */}
                    <AbaAtrasoRulesModal
                      open={isAbaAtrasoModalOpen}
                      onClose={() => setIsAbaAtrasoModalOpen(false)}
                      config={abaAtrasoConfig}
                      onSaved={setAbaAtrasoConfig}
                    />

                    {/* Modal de Detalhe: Onde estão os atrasos (D0..D+ + Pedidos) */}
                    <AbaAtrasoDetailModal
                      detail={abaAtrasoDetail}
                      onClose={() => setAbaAtrasoDetail(null)}
                    />

                    {/* Modal para Definir Ordem de Classificação das Regiões e Destinos */}
                    {isAgingOrderModalOpen && (
                      <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 select-none">
                        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150 flex flex-col">
                          {/* Modal Header */}
                          <div className="px-4 py-3 bg-[#0e3b66] text-white flex items-center justify-between border-b border-[#0a2c4d]">
                            <div className="flex items-center gap-2">
                              <ArrowUpDown size={16} className="text-amber-300" />
                              <div>
                                <h3 className="text-xs font-black uppercase tracking-wider text-white">
                                  Ordem de Classificação
                                </h3>
                                <p className="text-[10px] text-sky-200/80">
                                  Defina como quer ordenar as Regiões e os Destinos
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsAgingOrderModalOpen(false)}
                              className="text-white/80 hover:text-white p-1 rounded-md hover:bg-white/10 transition-colors cursor-pointer"
                            >
                              <X size={15} />
                            </button>
                          </div>

                          {/* Modal Body */}
                          <div className="p-4 space-y-4 text-slate-800 text-xs max-h-[75vh] overflow-y-auto">
                            {/* Seção 1: Critério das Regiões */}
                            <div>
                              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-700 mb-1.5">
                                1. Sequência das Regiões
                              </label>
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAgingRegiaoSortMode('padrao')
                                    setAgingSortField('padrao')
                                  }}
                                  className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                                    agingRegiaoSortMode === 'padrao'
                                      ? 'bg-blue-50 border-blue-500 text-blue-950 font-bold ring-2 ring-blue-500/40 shadow-xs'
                                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <div className="font-black text-[11px] text-slate-900">Operacional Padrão</div>
                                  <div className="text-[9.5px] text-slate-500 font-normal mt-0.5">Capital ➔ Metro ➔ Interior</div>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setAgingRegiaoSortMode('volume')
                                    setAgingSortField('padrao')
                                  }}
                                  className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                                    agingRegiaoSortMode === 'volume'
                                      ? 'bg-blue-50 border-blue-500 text-blue-950 font-bold ring-2 ring-blue-500/40 shadow-xs'
                                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <div className="font-black text-[11px] text-slate-900">Maior Volume</div>
                                  <div className="text-[9.5px] text-slate-500 font-normal mt-0.5">Total decrescente de carga</div>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setAgingRegiaoSortMode('alfabetica')
                                    setAgingSortField('padrao')
                                  }}
                                  className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                                    agingRegiaoSortMode === 'alfabetica'
                                      ? 'bg-blue-50 border-blue-500 text-blue-950 font-bold ring-2 ring-blue-500/40 shadow-xs'
                                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <div className="font-black text-[11px] text-slate-900">Ordem Alfabética</div>
                                  <div className="text-[9.5px] text-slate-500 font-normal mt-0.5">De A a Z</div>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setAgingRegiaoSortMode('custom')
                                    setAgingSortField('padrao')
                                  }}
                                  className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                                    agingRegiaoSortMode === 'custom'
                                      ? 'bg-blue-50 border-blue-500 text-blue-950 font-bold ring-2 ring-blue-500/40 shadow-xs'
                                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <div className="font-black text-[11px] text-slate-900">Personalizada</div>
                                  <div className="text-[9.5px] text-slate-500 font-normal mt-0.5">Você define a ordem exata</div>
                                </button>
                              </div>
                            </div>

                            {/* Reordenação Personalizada (lista interativa com setas) */}
                            {agingRegiaoSortMode === 'custom' && (
                              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                <div className="flex items-center justify-between mb-2">
                                  <span className="text-[10px] font-black uppercase text-slate-600">
                                    Arraste/Mova as Regiões na ordem que preferir:
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setAgingCustomRegiaoOrder(defaultRegiaoPriority)}
                                    className="text-[9.5px] text-blue-600 hover:underline cursor-pointer font-bold"
                                  >
                                    Restaurar Padrão
                                  </button>
                                </div>

                                <div className="space-y-1.5">
                                  {agingCustomRegiaoOrder.map((reg, idx) => (
                                    <div
                                      key={reg}
                                      className="flex items-center justify-between px-3 py-1.5 bg-white rounded-lg border border-slate-200 shadow-2xs"
                                    >
                                      <div className="flex items-center gap-2">
                                        <span className="w-4 h-4 rounded-full bg-blue-100 text-blue-800 text-[9px] font-mono font-black flex items-center justify-center">
                                          {idx + 1}
                                        </span>
                                        <span className="font-bold text-[11px] text-slate-800">{reg}</span>
                                      </div>

                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          disabled={idx === 0}
                                          onClick={() => {
                                            if (idx > 0) {
                                              const next = [...agingCustomRegiaoOrder]
                                              const temp = next[idx]
                                              next[idx] = next[idx - 1]
                                              next[idx - 1] = temp
                                              setAgingCustomRegiaoOrder(next)
                                            }
                                          }}
                                          className="w-6 h-6 rounded flex items-center justify-center border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-300 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer text-slate-700 font-black text-[10px] transition-colors"
                                          title="Mover para cima"
                                        >
                                          ▲
                                        </button>
                                        <button
                                          type="button"
                                          disabled={idx === agingCustomRegiaoOrder.length - 1}
                                          onClick={() => {
                                            if (idx < agingCustomRegiaoOrder.length - 1) {
                                              const next = [...agingCustomRegiaoOrder]
                                              const temp = next[idx]
                                              next[idx] = next[idx + 1]
                                              next[idx + 1] = temp
                                              setAgingCustomRegiaoOrder(next)
                                            }
                                          }}
                                          className="w-6 h-6 rounded flex items-center justify-center border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-300 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer text-slate-700 font-black text-[10px] transition-colors"
                                          title="Mover para baixo"
                                        >
                                          ▼
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Seção 2: Ordenação dos Destinos dentro da Região */}
                            <div>
                              <label className="block text-[11px] font-black uppercase tracking-wider text-slate-700 mb-1.5">
                                2. Ordenação das Rotas/Destinos (dentro da Região)
                              </label>
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  onClick={() => setAgingDestinoSortMode('volume')}
                                  className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                                    agingDestinoSortMode === 'volume'
                                      ? 'bg-blue-50 border-blue-500 text-blue-950 font-bold ring-2 ring-blue-500/40 shadow-xs'
                                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <div className="font-black text-[11px] text-slate-900">Maior Volume</div>
                                  <div className="text-[9.5px] text-slate-500 font-normal mt-0.5">Destinos maiores primeiro</div>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setAgingDestinoSortMode('alfabetica')}
                                  className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer ${
                                    agingDestinoSortMode === 'alfabetica'
                                      ? 'bg-blue-50 border-blue-500 text-blue-950 font-bold ring-2 ring-blue-500/40 shadow-xs'
                                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <div className="font-black text-[11px] text-slate-900">Ordem Alfabética</div>
                                  <div className="text-[9.5px] text-slate-500 font-normal mt-0.5">Destinos de A a Z</div>
                                </button>
                              </div>
                            </div>
                          </div>

                          {/* Modal Footer */}
                          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setIsAgingOrderModalOpen(false)}
                              className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs transition-colors cursor-pointer shadow-xs"
                            >
                              Aplicar e Fechar
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ------------------------------------------------------------ */}
                {/* VISÃO 5: PAINEL DO CRONOGRAMA (GRADE DE PRODUÇÃO)            */}
                {/* ------------------------------------------------------------ */}
                {planRightTab === 'cronograma' && hasPermission('pcp-js-martins', 'sub-pcp-painel-cronograma') && (
                  <PainelCronogramaPanel />
                )}
              </div>
            </div>
          </div>
        )
      })()}

      {/* ------------------------------------------------------------------ */}
      {/* ABA 2: PROGRAMAÇÃO (EM CONSTRUÇÃO)                                 */}
      {/* ------------------------------------------------------------------ */}
      {/* ABA 5: API PCP (REVISÃO DE PEDIDOS — 18 COLUNAS + 90 DIAS + LIVE)  */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === 'api_pcp' && hasPermission('pcp-js-martins', 'sub-pcp-api-pcp') && (
        <ApiPcpTab />
      )}

      {/* ------------------------------------------------------------------ */}
      {/* ABA 6: CONTROLE DE CARGA (15 COLUNAS + LOTES EXPANSÍVEIS + LIVE)   */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === 'controle_carga' && hasPermission('pcp-js-martins', 'sub-pcp-controle-carga') && (
        <ControleCargaTab />
      )}

      {/* ------------------------------------------------------------------ */}
      {/* ABA 7: MOBILE ENTREGAS (10 COLUNAS + CONSULTA AO VIVO + DETALHES)  */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === 'mobile_entregas' && (
        <MobileEntregasTab />
      )}

      {/* ------------------------------------------------------------------ */}
      {/* ABA 8: R.P.P (PICKING PREVENTIVO, PICKING REVERSO E ESTOQUE)       */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === 'rpp' && (() => {
        const allRows = fullPlanningData.length > 0 ? fullPlanningData : getLocalData()
        const opRefDate = getOperationalReferenceDate(allRows)
        const enrichedCarteira = allRows.map((r: any) => {
          const cod = String(r.codmodal || r.CODMODAL || '').trim().toUpperCase()
          const modalidade = modalMap[cod] || String(r.descricaomodal || r.DESCRICAOMODAL || '-')
          const isAbaVendas = cod === 'RET' || cod === 'LEN' || cod === 'RLE'
          const isAba = modalidade.trim().toUpperCase() === 'ABA' && !isAbaVendas

          const rawRota = String(r.descricaorota || r.DESCRICAOROTA || '').trim()
          const rawCep = r.cep_entrega || r.CEP_ENTREGA
          const numPed = String(r.numpedven || r.NUMPEDVEN || '').trim()
          const numPedNorm = numPed.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
          const apiOrderInfo = numPedNorm ? apiCutOrdersMap.get(numPedNorm) : undefined
          const resolvedRota = apiOrderInfo?.isSedex
            ? 'SEDEX'
            : resolveRouteByCep(rawRota, rawCep, r.codmodal || r.CODMODAL, r.descricaomodal || r.DESCRICAOMODAL, numPed)

          let rotaInfo = { destino: '-', regiao: '-' }
          const filEntregaKey = String(r.filentrega || r.FILENTREGA || '').trim().toUpperCase()
          const rotaKey = resolvedRota.trim().toUpperCase()

          if (rotaKey === 'LOGPLACE') {
            rotaInfo = { destino: 'LOGPLACE', regiao: 'INTERIOR' }
          } else if (isAba || isAbaVendas) {
            rotaInfo = findRotaInfo(filEntregaKey) || findRotaInfo(rotaKey) || { destino: '-', regiao: '-' }
          } else {
            rotaInfo = findRotaInfo(rotaKey) || { destino: '-', regiao: '-' }
          }

          const regiao = rotaInfo.regiao !== '-' ? rotaInfo.regiao : 'INTERIOR'
          const destino = rotaInfo.destino !== '-' ? rotaInfo.destino : (resolvedRota || (r.filentrega || r.FILENTREGA ? `Filial ${r.filentrega || r.FILENTREGA}` : 'OUTROS'))
          const frequencia = (rotaInfo as any).frequencia && (rotaInfo as any).frequencia.length > 0
            ? (rotaInfo as any).frequencia
            : extractFrequenciaFromDestino(destino)
          const rawStatusOperacao = String(r.status_operacao || r.STATUS_OPERACAO || '')
          const apiCut = rawStatusOperacao.toUpperCase().includes('CARTEIRA') ? apiOrderInfo : undefined
          const statusOperacao = apiCut ? 'EM PROCESSO' : rawStatusOperacao
          const statusPedido = getStatusPedidoDesc(r.status !== undefined ? r.status : (r.STATUS !== undefined ? r.STATUS : ''))
          const linha = String(r.linha || r.LINHA || '')
          const fllibfat = String(r.fllibfat || r.FLLIBFAT || 'S').trim().toUpperCase()
          const tipoModal = getTipoModal(modalidade)
          const prazoFaixa = getPrazoFaixa(r, isAba, opRefDate)

          return {
            ...r,
            status_operacao: statusOperacao,
            STATUS_OPERACAO: statusOperacao,
            lote: r.lote || r.LOTE || apiCut?.lote || '',
            LOTE: r.LOTE || r.lote || apiCut?.lote || '',
            calc_promoted_by_api: Boolean(apiCut),
            calc_id_carga_api: apiCut?.id_carga || '',
            calc_codmodal: cod,
            descricaorota: resolvedRota,
            calc_regiao: regiao,
            calc_regional: ((rotaInfo as any).regional || '').trim() || '(Sem Regional)',
            calc_destino: destino,
            calc_frequencia: frequencia,
            calc_canal: Number(r.codfil ?? r.CODFIL) === 200 ? 'SITE' : 'LOJA',
            calc_modalidade: modalidade,
            calc_tipo_modal: tipoModal,
            calc_fllibfat: fllibfat,
            calc_status_op: statusOperacao,
            calc_status_pedido: statusPedido,
            calc_linha: linha,
            calc_prazo: prazoFaixa,
            calc_ped: numPed,
            calc_qtd: (() => {
              const q = Number(r.qtcomp !== undefined ? r.qtcomp : (r.QTCOMP !== undefined ? r.QTCOMP : 0))
              return q || Number(r.fisico || r.FISICO || r.qtped || r.QTPED) || 1
            })(),
            calc_cub: Number(r.cub_tot || r.CUB_TOT) || 0,
          }
        })

        return (
          <RppTab
            carteiraRows={enrichedCarteira}
            opRefDate={opRefDate}
            loadingCarteira={isLoadingPlanning}
          />
        )
      })()}

      {/* ------------------------------------------------------------------ */}
      {/* ABA: CHECK IN EXPEDIÇÃO (SUBPÁGINAS 1 A 4)                         */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === 'checkin_expedicao' && hasPermission('pcp-js-martins', 'sub-pcp-checkin-expedicao') && (
        <CheckInExpedicaoTab />
      )}

      {/* ------------------------------------------------------------------ */}
      {/* ABA 9: SAN (CONSULTA DE PEDIDOS SAN DIEGO)                         */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === 'san' && hasPermission('pcp-js-martins', 'sub-pcp-san') && (
        <SanTab />
      )}

      {/* ------------------------------------------------------------------ */}
      {activeTab === 'programacao' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 shadow-2xs flex flex-col items-center justify-center text-center space-y-6 min-h-[460px]">
          <div className="relative">
            <div className="w-20 h-20 rounded-2xl bg-linear-to-br from-amber-50 to-orange-100 border border-amber-200 flex items-center justify-center text-amber-600 shadow-inner">
              <Hammer size={38} className="animate-bounce" />
            </div>
            <div className="absolute -top-1.5 -right-1.5 p-1 rounded-full bg-blue-600 text-white shadow-xs">
              <Sparkles size={13} />
            </div>
          </div>

          <div className="max-w-md space-y-2">
            <span className="px-2.5 py-1 text-xs font-bold bg-blue-50 text-blue-700 rounded-lg border border-blue-200 uppercase tracking-wider">
              Aba: {currentTabInfo.label}
            </span>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              Módulo em Desenvolvimento
            </h2>
            <p className="text-sm text-slate-500 leading-relaxed">
              {currentTabInfo.subtitle}. Esta área consumirá diretamente a tabela da base de dados e os parâmetros configurados na aba <strong>Cadastros Auxiliares</strong>.
            </p>
          </div>

          {/* Cards de Prévia */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-2xl pt-4">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-left space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Database size={14} className="text-blue-600" />
                <span>Base Vinculada</span>
              </div>
              <p className="text-[11px] text-slate-500">Planilha PCP J'S MARTINS.xlsx estruturada e pronta para alimentar o cálculo.</p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-left space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Layers size={14} className="text-purple-600" />
                <span>Planejamento Dinâmico</span>
              </div>
              <p className="text-[11px] text-slate-500">Agrupamento por Modalidade, status de operação, cubagem de saída e linha.</p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 text-left space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <CalendarDays size={14} className="text-emerald-600" />
                <span>Programação Diária</span>
              </div>
              <p className="text-[11px] text-slate-500">Sequenciamento de pedidos e distribuição por docas e rotas.</p>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* MODAL DE SINCRONIZAÇÃO DIRETA COM ORACLE MLPDW                     */}
      {/* ------------------------------------------------------------------ */}
      {isSyncModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden flex flex-col">
            {/* Cabeçalho do Modal */}
            <div className="px-5 py-4 bg-gradient-to-r from-[#002f5c] to-[#0a4a82] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-white/10 rounded-xl">
                  <Database size={18} className="text-blue-300" />
                </div>
                <div>
                  <h3 className="text-sm font-black tracking-wide">Sincronização da Carteira</h3>
                  <p className="text-[11px] text-blue-200">Oracle MLPDW ➔ Supabase (pcp_js_martins)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSyncingOracle) setIsSyncModalOpen(false)
                }}
                disabled={isSyncingOracle}
                className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
              >
                <X size={18} />
              </button>
            </div>

            {/* Conteúdo do Modal */}
            <div className="p-5 space-y-4">
              {/* Barra de Progresso */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-600">Progresso</span>
                  <span className="text-blue-600 font-bold">{syncStatus.progress || (isSyncingOracle ? 15 : 0)}%</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                  <div
                    className={`h-full transition-all duration-500 rounded-full ${syncStatus.status === 'error'
                      ? 'bg-rose-500'
                      : syncStatus.status === 'success'
                        ? 'bg-emerald-500'
                        : 'bg-gradient-to-r from-blue-500 to-indigo-600 animate-pulse'
                      }`}
                    style={{ width: `${Math.max(5, syncStatus.progress || (isSyncingOracle ? 15 : 0))}%` }}
                  />
                </div>
              </div>

              {/* Mensagem de Status */}
              <div
                className={`p-3.5 rounded-xl border text-xs leading-relaxed ${syncStatus.status === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : syncStatus.status === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-blue-50 border-blue-200 text-blue-900'
                  }`}
              >
                <div className="flex items-start gap-2.5">
                  {syncStatus.status === 'error' ? (
                    <AlertCircle size={18} className="text-rose-600 shrink-0 mt-0.5" />
                  ) : syncStatus.status === 'success' ? (
                    <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <RefreshCw size={18} className="text-blue-600 shrink-0 mt-0.5 animate-spin" />
                  )}
                  <div className="space-y-1">
                    <p className="font-bold">
                      {syncStatus.status === 'error'
                        ? 'Status da Conexão'
                        : syncStatus.status === 'success'
                          ? 'Sincronização Concluída'
                          : 'Executando Sincronização'}
                    </p>
                    <p className="text-[11.5px] opacity-90 break-words whitespace-pre-line">
                      {syncStatus.message || (isSyncingOracle ? 'Aguardando resposta do Oracle...' : 'Pronto para atualizar.')}
                    </p>
                  </div>
                </div>
              </div>

              {/* Alerta de Orientação quando der erro de VPN ou aguardando servidor */}
              {(syncStatus.status === 'error' || syncStatus.status === 'requested') && (
                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-[11px] text-amber-900 space-y-1">
                  <p className="font-bold flex items-center gap-1.5 text-amber-800">
                    <AlertCircle size={13} /> Dica de Conexão no Servidor da Empresa:
                  </p>
                  <p>
                    1. Certifique-se de que o arquivo <strong><code>atualizar_carteira_servidor.bat</code></strong> (ou <code>sincronizador_servidor.py</code>) está aberto no servidor corporativo (ele fica ouvindo os cliques do site em segundo plano).
                  </p>
                  <p>
                    2. Você também pode dar 2 cliques diretamente no <code>atualizar_carteira_servidor.bat</code> na Área de Trabalho do servidor a qualquer momento.
                  </p>
                </div>
              )}

              {/* Etapas do Processo */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2 text-xs">
                <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">Etapas da Consulta:</div>
                <div className="grid grid-cols-1 gap-1.5">
                  <div className={`flex items-center gap-2 p-1.5 rounded-lg ${syncStatus.progress && syncStatus.progress >= 10 ? 'text-blue-800 font-bold bg-white' : 'text-slate-400'
                    }`}>
                    <span className="w-4 h-4 rounded-full border flex items-center justify-center text-[10px] font-bold bg-slate-100">1</span>
                    <span>Conexão VPN & Oracle MLPDW (DSN MLPDW)</span>
                  </div>
                  <div className={`flex items-center gap-2 p-1.5 rounded-lg ${syncStatus.progress && syncStatus.progress >= 30 ? 'text-blue-800 font-bold bg-white' : 'text-slate-400'
                    }`}>
                    <span className="w-4 h-4 rounded-full border flex items-center justify-center text-[10px] font-bold bg-slate-100">2</span>
                    <span>Execução da Query da Carteira (53 colunas)</span>
                  </div>
                  <div className={`flex items-center gap-2 p-1.5 rounded-lg ${syncStatus.progress && syncStatus.progress >= 60 ? 'text-blue-800 font-bold bg-white' : 'text-slate-400'
                    }`}>
                    <span className="w-4 h-4 rounded-full border flex items-center justify-center text-[10px] font-bold bg-slate-100">3</span>
                    <span>Gravação em Lote no Supabase (pcp_js_martins)</span>
                  </div>
                  <div className={`flex items-center gap-2 p-1.5 rounded-lg ${syncStatus.progress && syncStatus.progress >= 100 ? 'text-emerald-700 font-bold bg-emerald-50' : 'text-slate-400'
                    }`}>
                    <span className="w-4 h-4 rounded-full border flex items-center justify-center text-[10px] font-bold bg-slate-100">4</span>
                    <span>Atualização Instantânea da Página</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Rodapé do Modal */}
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              {isSyncingOracle ? (
                <button
                  type="button"
                  onClick={() => setIsSyncModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 rounded-lg shadow-2xs hover:bg-slate-100 cursor-pointer"
                >
                  Minimizar (continua em segundo plano)
                </button>
              ) : syncStatus.status === 'error' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setIsSyncModalOpen(false)}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 rounded-lg shadow-2xs hover:bg-slate-100 cursor-pointer"
                  >
                    Fechar
                  </button>
                  <button
                    type="button"
                    onClick={handleSyncOracleCarteira}
                    className="px-3.5 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-2xs cursor-pointer"
                  >
                    Tentar Novamente
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsSyncModalOpen(false)}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-2xs cursor-pointer"
                >
                  Concluir
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast Flutuante de Confirmação de Cópia de Pedidos */}
      {copyToast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-emerald-950/95 text-white text-xs font-semibold shadow-2xl border border-emerald-400/50 backdrop-blur-md animate-in slide-in-from-bottom-4 duration-200">
          <div className="p-1.5 rounded-xl bg-emerald-500/20 text-emerald-400 shrink-0">
            <Check size={14} className="text-emerald-400" />
          </div>
          <span className="font-bold text-emerald-100">{copyToast}</span>
          <button
            type="button"
            onClick={() => setCopyToast(null)}
            className="ml-1 p-1 rounded-lg hover:bg-white/10 text-emerald-300 hover:text-white cursor-pointer transition-colors"
          >
            ✕
          </button>
        </div>
      )}

      {/* Toast Flutuante de Atualização em Tempo Real Multiusuário */}
      {realtimeToast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#0a192f]/95 text-white text-xs font-semibold shadow-2xl border border-sky-400/50 backdrop-blur-md animate-in slide-in-from-bottom-4 duration-300">
          <div className="p-2 rounded-xl bg-sky-500/20 text-sky-400 shrink-0">
            <RefreshCw size={15} className="animate-spin text-sky-400" />
          </div>
          <div className="flex flex-col">
            <span className="font-bold text-sky-100">{realtimeToast}</span>
            <span className="text-[10px] text-sky-300/70">Dados mais recentes sincronizados automaticamente</span>
          </div>
          <button
            type="button"
            onClick={() => setRealtimeToast(null)}
            className="ml-2 p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer transition-colors"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  )
}

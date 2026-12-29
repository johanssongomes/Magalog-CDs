import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import * as XLSX from 'xlsx'
import {
  RefreshCw,
  Download,
  Maximize2,
  Minimize2,
  Search,
  Loader2,
  Database,
  X,
  ArrowUpDown,
  Truck,
  CalendarDays,
  Calendar,
  Clock,
  Settings2,
  Save,
  CheckCircle2,
  AlertCircle,
  Moon,
  Sun,
  Eye,
  EyeOff,
  AlertTriangle,
} from 'lucide-react'
import {
  fetchCheckInExpedicaoDataset,
  fetchExpedicaoComandas,
  triggerCheckInExpedicaoSync,
  getCheckInExpedicaoSyncStatus,
  getDefaultDateRange,
  getCheckInAutoSyncConfig,
  saveCheckInAutoSyncConfig,
  DEFAULT_CHECKIN_AUTOSYNC_CONFIG,
  getLiberacaoSaidaRules,
  saveLiberacaoSaidaRules,
  DEFAULT_LIBERACAO_SAIDA_RULES,
  type CheckInExpedicaoDataset,
  type CheckInExpedicaoSyncStatus,
  type CheckInAutoSyncConfig,
  type ExpedicaoComandaRecord,
  type LiberacaoSaidaRulesConfig,
  type ShiftRuleKey,
} from '../lib/checkInExpedicaoService'
import {
  fetchGradeCronograma,
  getGradeCronogramaCache,
  fetchPcpCargaManifest,
  fetchPcpCargaChunk,
  type GradeCronogramaRow,
  type PcpCarga,
} from '../lib/pcpCargaService'
import {
  fetchPcpApiManifest,
  fetchPcpApiChunk,
  type PcpApiOrder,
} from '../lib/pcpApiService'
import { CheckInPedidosModal, type PedidoDetailRow } from './CheckInPedidosModal'
import {
  CheckInPerformanceModal,
  parseWisTimestampMs,
  formatDurationCompact,
  formatDurationFull,
  formatDateTimeBr,
  type RoutePerformanceDetail,
  type OperatorPerformanceRow,
} from './CheckInPerformanceModal'

type CheckInOrigemStatus = 'AMBOS' | 'SO_CRONOGRAMA' | 'SEM_GRADE'

interface PrazoBucketAgg {
  qntProduto: number
  qntSeparado: number
  qntConferido: number
  qntCancelado: number
  pcsFaturada: number
  qntM3: number
  cubagemS: number
  pcsAltoBaixo: number
}

interface CheckInGroupRow {
  key: string
  origemStatus: CheckInOrigemStatus
  dataCheckin: string
  turno: string
  embarque: string
  dataComanda: string
  liberacaoSaida: string
  statusComanda: string
  destino: string
  transportador: string
  idCargaPcp: string
  cdPorta: string
  qntPedidos: number
  prazoVendas: string
  prazoVendasCount: number
  prazoVendasTooltip: string
  prazoVendasSort: number
  prazoBucketPeds: Record<string, string[]>
  prazoBucketAgg: Record<string, PrazoBucketAgg>
  searchExtra: string
  qntProduto: number
  qntSeparado: number
  qntConferido: number
  qntCancelado: number
  pcsFaturada: number
  qntM3: number
  cubagemS: number
  pcsAltoBaixo: number
  pctAltoBaixo: number
  pctSeparado: number
  pctValidada: number
  pctFaturada: number
  sepStartMs: number | null
  sepEndMs: number | null
  sepDurationMs: number | null
  valStartMs: number | null
  valEndMs: number | null
  valDurationMs: number | null
}

function normalizeId(raw: unknown): string {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  // Remove trailing .0 from numeric strings
  const cleaned = s.replace(/\.0+$/, '')
  return cleaned.replace(/^0+(?=\d)/, '')
}

/**
 * Extrai todos os IDs de carga presentes em uma célula do Cronograma
 * (suporta múltiplos IDs juntos separados por /, vírgula, +, -, espaço ou quebra de linha).
 */
function extractCargaIds(raw: unknown): string[] {
  const s = String(raw ?? '').trim()
  if (!s) return []
  const matches = s.match(/\d{4,}/g)
  if (matches && matches.length > 0) {
    return Array.from(new Set(matches.map(m => normalizeId(m)).filter(Boolean)))
  }
  const single = normalizeId(s)
  return single ? [single] : []
}

function formatDateFromRaw(raw: unknown): string {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  const mBr = s.match(/^(\d{2}\/\d{2}\/\d{4})/)
  if (mBr) return mBr[1]
  const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (mIso) return `${mIso[3]}/${mIso[2]}/${mIso[1]}`
  return s
}

function formatEmbarqueTime(raw: unknown): string {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  const mFull = s.match(/(\d{1,2}):(\d{2}):(\d{2})/)
  if (mFull) return `${mFull[1].padStart(2, '0')}:${mFull[2]}:${mFull[3]}`
  const mShort = s.match(/(\d{1,2}):(\d{2})/)
  if (mShort) return `${mShort[1].padStart(2, '0')}:${mShort[2]}:00`
  return s
}

function dateSortKey(brDate: string): number {
  const m = brDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (!m) return 0
  return Number(`${m[3]}${m[2]}${m[1]}`)
}

function getTodaySortKey(): number {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return Number(`${y}${m}${d}`)
}

const PRAZO_VENDAS_BUCKETS = ['Vencido', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D+'] as const

function parseRefDate(raw?: string): Date {
  const s = String(raw || '').trim()
  if (s && s !== '-') {
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{2,4})/)
    if (br) {
      const yyyy = br[3].length === 2 ? 2000 + Number(br[3]) : Number(br[3])
      const dt = new Date(yyyy, Number(br[2]) - 1, Number(br[1]))
      if (!Number.isNaN(dt.getTime())) return dt
    }
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (iso) {
      const dt = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
      if (!Number.isNaN(dt.getTime())) return dt
    }
  }
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

function getPrazoVendasBucket(brDate: string, refDateRaw?: string): string {
  const m = brDate.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (!m) return 'D+'
  const target = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
  const refDay = parseRefDate(refDateRaw)
  if (target.getTime() < refDay.getTime()) return 'Vencido'
  if (target.getTime() === refDay.getTime()) return 'D0'
  let count = 0
  const cur = new Date(refDay.getTime())
  while (cur.getTime() < target.getTime()) {
    cur.setDate(cur.getDate() + 1)
    const dow = cur.getDay()
    if (dow !== 0 && dow !== 6) count++
  }
  if (count <= 0) return 'D0'
  if (count === 1) return 'D1'
  if (count === 2) return 'D2'
  if (count === 3) return 'D3'
  if (count === 4) return 'D4'
  if (count === 5) return 'D5'
  if (count === 6) return 'D6'
  if (count === 7) return 'D7'
  return 'D+'
}

/**
 * Identifica se o DS_MODAL_FRETE (já normalizado sem acentos e em MAIÚSCULAS) é de Vendas.
 * Exclui todos os modais de ABA, Transferência, Reversa, Estorno, Auditoria, Telefonia e SFS.
 */
function isVendaModal(modalNorm: string): boolean {
  if (!modalNorm) return false
  // Bloqueio explícito de ABA, Transferência, Reversa e Internos
  if (
    modalNorm.includes('ABA') ||
    modalNorm.includes('PRE-FANTASTICA') ||
    modalNorm.includes('PRE FANTASTICA') ||
    modalNorm.includes('FANTASTICA') ||
    modalNorm.includes('SHIP FROM STORE') ||
    modalNorm.includes('TELEFONIA') ||
    modalNorm.includes('SO AMANHA') ||
    modalNorm.includes('PROMOCIONAL') ||
    modalNorm.includes('RESP PORTAL') ||
    modalNorm.includes('PORTAL AUTOMAT') ||
    modalNorm.includes('MULTICD') ||
    modalNorm.includes('REMANEJAMENTO') ||
    modalNorm.includes('TRANSF') ||
    modalNorm.includes('ESTORNO') ||
    modalNorm.includes('AUDITORIA') ||
    modalNorm.includes('INVENTARIO') ||
    modalNorm.includes('REVERSA') ||
    modalNorm.includes('DEVOLUCAO')
  ) {
    return false
  }
  return true
}

const NON_VENDA_API_MODS = new Set([
  'ABA', 'SPO', 'ABR', 'SOA', 'PRM', 'DIP', 'REG', 'DIN', 'EAL', 'PRF', 'POF',
  'RPA', 'TEL', 'TEP', 'SFS', 'MUL', 'DIF', 'RTY', 'RYR', 'BAL', 'TRF', 'TRANSF', 'EST',
])

function isVendaApiOrder(o: PcpApiOrder): boolean {
  const mod = String(o.modalidade || '').trim().toUpperCase()
  if (mod && NON_VENDA_API_MODS.has(mod)) return false
  if (Array.isArray(o.planos) && o.planos.length > 0) {
    const joined = o.planos.join(' ').toUpperCase()
    if (joined.includes('TRANSF') || joined.includes('ESTORNO') || joined.includes('AUDITORIA')) {
      return false
    }
  }
  return Boolean(o.data_entrega)
}

function normalizeComandaCardStatus(raw?: string): string {
  const s = String(raw || '').trim()
  if (!s || s === '-') return 'Sem Comanda'
  const up = s.toUpperCase()
  if (up.includes('AG.LIBERA') || up.includes('AG. LIBERA')) return 'Ag.Liberação'
  return s
}

function getHeatmapClass(pct: number): string {
  if (pct >= 90) return 'bg-emerald-500/85 text-slate-950 font-bold'
  if (pct >= 70) return 'bg-lime-300/90 text-slate-900 font-bold'
  if (pct >= 35) return 'bg-amber-200 text-slate-900 font-bold'
  if (pct >= 10) return 'bg-orange-400/90 text-slate-950 font-bold'
  return 'bg-rose-500/90 text-white font-bold'
}

/**
 * Divide uma busca múltipla em termos individuais (OR):
 * - Suporta separadores: vírgula, ponto e vírgula, quebra de linha, tabulação ou pipe
 * - Também suporta múltiplos códigos numéricos separados por espaço (ex.: "7973798 7973832")
 * - Mantém frases textuais intactas (ex.: "FORTALEZA F")
 */
function parseMultiSearchTerms(raw: string): string[] {
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return []
  if (/[,;\n\r\t|]/.test(trimmed)) {
    return trimmed
      .split(/[,;\n\r\t|]+/)
      .map(s => s.trim())
      .filter(Boolean)
  }
  const spaceParts = trimmed.split(/\s+/).filter(Boolean)
  if (spaceParts.length > 1 && spaceParts.every(p => /^\d{3,}$/.test(p))) {
    return spaceParts
  }
  return [trimmed]
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('pt-BR')
}

function fmtDec(n: number, dec = 1): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })
}

function formatUpdatedAtBR(iso?: string): string {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

function normalizeShiftRuleKey(raw: string): ShiftRuleKey | null {
  const s = (raw || '').trim()
  if (s.startsWith('1')) return '1º'
  if (s.startsWith('2')) return '2º'
  if (s.startsWith('3')) return '3º'
  return null
}

function parseBrDateKey(raw: string): string | null {
  const m = (raw || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{2,4})/)
  if (!m) return null
  const dd = m[1]
  const mm = m[2]
  const yyyy = m[3].length === 2 ? `20${m[3]}` : m[3]
  return `${yyyy}-${mm}-${dd}`
}

function parseTimeToSeconds(raw: string): number | null {
  const m = (raw || '').match(/(\d{2}):(\d{2})(?::(\d{2}))?/)
  if (!m) return null
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0)
}

function evaluateLiberacaoSaidaAlert(
  row: Pick<CheckInGroupRow, 'turno' | 'dataCheckin' | 'liberacaoSaida'>,
  rules: LiberacaoSaidaRulesConfig
): { flagged: boolean; reason: string } {
  const shiftKey = normalizeShiftRuleKey(row.turno)
  if (!shiftKey) return { flagged: false, reason: '' }
  const rule = rules.shifts[shiftKey]
  if (!rule || !rule.enabled || !/^\d{2}:\d{2}$/.test(rule.limitTime)) {
    return { flagged: false, reason: '' }
  }
  const limitSec = parseTimeToSeconds(rule.limitTime)
  if (limitSec === null) return { flagged: false, reason: '' }

  const checkinDateKey = parseBrDateKey(row.dataCheckin)
  const libRaw = (row.liberacaoSaida || '').trim()

  if (!libRaw || libRaw === '-') {
    if (!rules.flagMissingAfterLimit || !checkinDateKey) {
      return { flagged: false, reason: '' }
    }
    const now = new Date()
    const nowDateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const nowSec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()
    if (nowDateKey > checkinDateKey || (nowDateKey === checkinDateKey && nowSec > limitSec)) {
      return {
        flagged: true,
        reason: `Sem liberação após ${rule.limitTime} (${shiftKey} turno)`,
      }
    }
    return { flagged: false, reason: '' }
  }

  const libDateKey = parseBrDateKey(libRaw)
  const libSec = parseTimeToSeconds(libRaw)

  if (checkinDateKey && libDateKey && libDateKey > checkinDateKey) {
    return {
      flagged: true,
      reason: `Saída em dia posterior ao limite ${rule.limitTime} (${shiftKey} turno)`,
    }
  }
  if (libSec !== null && libSec > limitSec) {
    return {
      flagged: true,
      reason: `Saída após ${rule.limitTime} (${shiftKey} turno)`,
    }
  }
  return { flagged: false, reason: '' }
}

interface CheckInExpedicaoDashboardSubpageProps {
  darkMode?: boolean
  onToggleDarkMode?: () => void
  gradeSlotEl?: HTMLDivElement | null
  wisSlotEl?: HTMLDivElement | null
  ruleSlotEl?: HTMLDivElement | null
}

export const CheckInExpedicaoDashboardSubpage: React.FC<CheckInExpedicaoDashboardSubpageProps> = ({
  darkMode = false,
  onToggleDarkMode,
  gradeSlotEl,
  wisSlotEl,
  ruleSlotEl,
}) => {
  const isDark = Boolean(darkMode)
  const defaultRange = useMemo(() => getDefaultDateRange(), [])
  const [dateStart, setDateStart] = useState<string>(defaultRange.start)
  const [dateEnd, setDateEnd] = useState<string>(defaultRange.end)

  const [dataset, setDataset] = useState<CheckInExpedicaoDataset | null>(null)
  const [cronogramaRows, setCronogramaRows] = useState<GradeCronogramaRow[]>([])
  const [cargaList, setCargaList] = useState<PcpCarga[]>([])
  const [comandasList, setComandasList] = useState<ExpedicaoComandaRecord[]>([])
  const [apiOrdersList, setApiOrdersList] = useState<PcpApiOrder[]>([])
  const [releaseRules, setReleaseRules] = useState<LiberacaoSaidaRulesConfig>(DEFAULT_LIBERACAO_SAIDA_RULES)
  const [showReleaseRulesModal, setShowReleaseRulesModal] = useState<boolean>(false)
  const [draftReleaseRules, setDraftReleaseRules] = useState<LiberacaoSaidaRulesConfig>(DEFAULT_LIBERACAO_SAIDA_RULES)
  const [savingReleaseRules, setSavingReleaseRules] = useState<boolean>(false)
  const [pedidosModal, setPedidosModal] = useState<{
    open: boolean
    title: string
    subtitle: string
    rows: PedidoDetailRow[]
  }>({ open: false, title: '', subtitle: '', rows: [] })
  const [perfModal, setPerfModal] = useState<{
    open: boolean
    detail: RoutePerformanceDetail | null
  }>({ open: false, detail: null })
  const [loading, setLoading] = useState<boolean>(true)
  const [refreshing, setRefreshing] = useState<boolean>(false)
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false)
  const [hideExtraCols, setHideExtraCols] = useState<boolean>(() => {
    try {
      return localStorage.getItem('magalog_pcp_checkin_hide_extras') === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_checkin_hide_extras', hideExtraCols ? '1' : '0')
    } catch {}
  }, [hideExtraCols])

  // Sync WIS ao vivo + Auto-Sync configurável
  const [syncingWis, setSyncingWis] = useState<boolean>(false)
  const [wisStatus, setWisStatus] = useState<CheckInExpedicaoSyncStatus | null>(null)
  const [wisError, setWisError] = useState<string | null>(null)
  const pollTimerRef = useRef<number | null>(null)
  const lastManifestRef = useRef<string>('')
  const lastCronoAutoSyncRef = useRef<number>(Date.now())

  const [autoCfg, setAutoCfg] = useState<CheckInAutoSyncConfig>(DEFAULT_CHECKIN_AUTOSYNC_CONFIG)
  const [draftAutoCfg, setDraftAutoCfg] = useState<CheckInAutoSyncConfig>(DEFAULT_CHECKIN_AUTOSYNC_CONFIG)
  const [showAutoModal, setShowAutoModal] = useState<boolean>(false)
  const [savingAutoCfg, setSavingAutoCfg] = useState<boolean>(false)
  const [autoSaveMsg, setAutoSaveMsg] = useState<string | null>(null)
  const [autoCountdownSec, setAutoCountdownSec] = useState<number | null>(null)
  const autoPopoverRef = useRef<HTMLDivElement>(null)

  // Persistência de filtros no navegador (mantém todos os filtros ao dar F5)
  const FILTERS_STORAGE_KEY = 'magalog_pcp_checkin_filters_v1'
  const savedFilters = useMemo(() => {
    try {
      const raw = localStorage.getItem(FILTERS_STORAGE_KEY)
      return raw ? (JSON.parse(raw) as Record<string, any>) : {}
    } catch {
      return {}
    }
  }, [])

  // Filtros
  const [selectedDate, setSelectedDate] = useState<string>(
    typeof savedFilters.selectedDate === 'string' && savedFilters.selectedDate ? savedFilters.selectedDate : 'ALL'
  )
  const [selectedTurno, setSelectedTurno] = useState<string>(
    typeof savedFilters.selectedTurno === 'string' && savedFilters.selectedTurno ? savedFilters.selectedTurno : 'ALL'
  )
  const [selectedEmbarques, setSelectedEmbarques] = useState<string[]>(
    Array.isArray(savedFilters.selectedEmbarques) ? savedFilters.selectedEmbarques : []
  )
  const [showEmbarqueMenu, setShowEmbarqueMenu] = useState<boolean>(false)
  const embarquePopoverRef = useRef<HTMLDivElement>(null)
  const [selectedPrazoBuckets, setSelectedPrazoBuckets] = useState<string[]>(
    Array.isArray(savedFilters.selectedPrazoBuckets) ? savedFilters.selectedPrazoBuckets : []
  )
  const [selectedTransportador, setSelectedTransportador] = useState<string>(
    typeof savedFilters.selectedTransportador === 'string' && savedFilters.selectedTransportador
      ? savedFilters.selectedTransportador
      : 'ALL'
  )
  const [selectedOrigens, setSelectedOrigens] = useState<CheckInOrigemStatus[]>(
    Array.isArray(savedFilters.selectedOrigens) ? savedFilters.selectedOrigens : []
  )
  const [selectedComandaStatuses, setSelectedComandaStatuses] = useState<string[]>(
    Array.isArray(savedFilters.selectedComandaStatuses) ? savedFilters.selectedComandaStatuses : []
  )
  const [searchTerm, setSearchTerm] = useState<string>(
    typeof savedFilters.searchTerm === 'string' ? savedFilters.searchTerm : ''
  )
  const [sortCol, setSortCol] = useState<keyof CheckInGroupRow>(
    typeof savedFilters.sortCol === 'string' && savedFilters.sortCol
      ? (savedFilters.sortCol as keyof CheckInGroupRow)
      : 'embarque'
  )
  const [sortAsc, setSortAsc] = useState<boolean>(
    typeof savedFilters.sortAsc === 'boolean' ? savedFilters.sortAsc : true
  )

  useEffect(() => {
    try {
      localStorage.setItem(
        FILTERS_STORAGE_KEY,
        JSON.stringify({
          selectedDate,
          selectedTurno,
          selectedEmbarques,
          selectedPrazoBuckets,
          selectedTransportador,
          selectedOrigens,
          selectedComandaStatuses,
          searchTerm,
          sortCol,
          sortAsc,
        })
      )
    } catch {}
  }, [
    selectedDate,
    selectedTurno,
    selectedEmbarques,
    selectedPrazoBuckets,
    selectedTransportador,
    selectedOrigens,
    selectedComandaStatuses,
    searchTerm,
    sortCol,
    sortAsc,
  ])

  const loadAllSources = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true)
    else setLoading(true)

    try {
      // 1) Base WIS50 Check in Expedição (R2 + IndexedDB)
      const basePromise = fetchCheckInExpedicaoDataset(forceRefresh).catch(() => null)

      // 2) Painel Cronograma (mostra cache instantâneo e busca versão ao vivo do Google Sheets)
      const cronoPromise = (async () => {
        if (!forceRefresh) {
          const cached = await getGradeCronogramaCache().catch(() => null)
          if (cached && cached.rows.length > 0) {
            // Atualiza em segundo plano direto do Google Sheets para nunca ficar com Cronograma antigo
            fetchGradeCronograma()
              .then(live => {
                if (live.success && live.data?.rows && live.data.rows.length > 0) {
                  setCronogramaRows(live.data.rows)
                }
              })
              .catch(() => {})
            return cached.rows
          }
        }
        const live = await fetchGradeCronograma().catch(() => ({ success: false, data: undefined }))
        if (live.success && live.data?.rows) return live.data.rows
        const fallback = await getGradeCronogramaCache().catch(() => null)
        return fallback?.rows || []
      })()

      // 3) Controle de Carga / Plano Cortado do PCP (últimos 2 meses em R2/IndexedDB)
      const cargaPromise = (async () => {
        const manifest = await fetchPcpCargaManifest().catch(() => null)
        if (!manifest || !Array.isArray(manifest.chunks) || manifest.chunks.length === 0) return []
        const sortedChunks = [...manifest.chunks].sort((a, b) => b.month.localeCompare(a.month))
        const recent = sortedChunks.slice(0, 2)
        const parts = await Promise.all(
          recent.map(ch =>
            fetchPcpCargaChunk(ch.file, `${manifest.updated_at}_${ch.month}`).catch(() => [])
          )
        )
        return parts.flat()
      })()

      // 4) Liberação de Comandas (R2 pcp-comandas/ + IndexedDB)
      const comandasPromise = fetchExpedicaoComandas(forceRefresh)
        .then(r => r.records || [])
        .catch(() => [] as ExpedicaoComandaRecord[])

      // 5) API PCP Pedidos (últimos 2 meses em R2/IndexedDB) — fallback de prazos para cargas AGUARD. WIS
      const apiOrdersPromise = (async () => {
        const manifest = await fetchPcpApiManifest().catch(() => null)
        if (!manifest || !Array.isArray(manifest.chunks) || manifest.chunks.length === 0) return []
        const sortedChunks = [...manifest.chunks].sort((a, b) => b.month.localeCompare(a.month))
        const recent = sortedChunks.slice(0, 2)
        const parts = await Promise.all(
          recent.map(ch =>
            fetchPcpApiChunk(ch.file, `${manifest.updated_at}_${ch.month}`).catch(() => [])
          )
        )
        return parts.flat()
      })()

      const [baseData, cronoData, cargaData, comandasData, apiOrdersData] = await Promise.all([
        basePromise,
        cronoPromise,
        cargaPromise,
        comandasPromise,
        apiOrdersPromise,
      ])

      setDataset(baseData)
      if (baseData?.manifest?.updated_at) {
        lastManifestRef.current = baseData.manifest.updated_at
      }
      setCronogramaRows(cronoData)
      setCargaList(cargaData)
      setComandasList(comandasData)
      setApiOrdersList(apiOrdersData)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadAllSources(false)
    getCheckInAutoSyncConfig().then(cfg => {
      setAutoCfg(cfg)
      setDraftAutoCfg(cfg)
      if (cfg.dateMode === 'custom' && cfg.dateStart && cfg.dateEnd) {
        setDateStart(cfg.dateStart)
        setDateEnd(cfg.dateEnd)
      }
    })
    getLiberacaoSaidaRules().then(rules => {
      setReleaseRules(rules)
      setDraftReleaseRules(rules)
    })
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current)
    }
  }, [loadAllSources])

  // Fechar popovers (Auto-Sync e Embarque) ao clicar fora
  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (autoPopoverRef.current && !autoPopoverRef.current.contains(e.target as Node)) {
        setShowAutoModal(false)
      }
      if (embarquePopoverRef.current && !embarquePopoverRef.current.contains(e.target as Node)) {
        setShowEmbarqueMenu(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [])

  // Quando Auto-Sync está ligado, verifica novos snapshots do R2 a cada 60s (poupa tráfego na Vercel/R2)
  useEffect(() => {
    if (!autoCfg.enabled) return
    const timer = window.setInterval(async () => {
      if (syncingWis) return
      try {
        const latest = await fetchCheckInExpedicaoDataset(false)
        if (latest?.manifest?.updated_at && latest.manifest.updated_at !== lastManifestRef.current) {
          lastManifestRef.current = latest.manifest.updated_at
          setDataset(latest)
          // Atualiza Comandas quando chega novo snapshot (R2, 0 egress Supabase)
          // e limita a atualização automática do Cronograma a cada 10 minutos para economizar banda
          const nowMs = Date.now()
          if (nowMs - lastCronoAutoSyncRef.current >= 10 * 60 * 1000) {
            lastCronoAutoSyncRef.current = nowMs
            fetchGradeCronograma()
              .then(live => {
                if (live.success && live.data?.rows && live.data.rows.length > 0) {
                  setCronogramaRows(live.data.rows)
                }
              })
              .catch(() => {})
          }
          fetchExpedicaoComandas(false)
            .then(res => {
              if (res.records.length > 0) setComandasList(res.records)
            })
            .catch(() => {})
        }
      } catch {}
    }, 60000)
    return () => window.clearInterval(timer)
  }, [autoCfg.enabled, syncingWis])

  // Contador regressivo (MM:SS) indicando quanto falta para a próxima atualização automática
  useEffect(() => {
    if (!autoCfg.enabled) {
      setAutoCountdownSec(null)
      return
    }
    const intervalSec = Math.max(60, (Number(autoCfg.intervalMinutes) || 2) * 60)
    const calcRemaining = () => {
      const refIso = dataset?.manifest?.updated_at || autoCfg.updated_at
      const refMs = refIso ? new Date(refIso).getTime() : Date.now()
      if (!Number.isFinite(refMs)) return intervalSec
      const elapsedSec = Math.floor((Date.now() - refMs) / 1000)
      if (elapsedSec < 0) return intervalSec
      const rem = intervalSec - elapsedSec
      return rem > 0 ? rem : 0
    }
    setAutoCountdownSec(calcRemaining())
    const tick = window.setInterval(() => {
      setAutoCountdownSec(calcRemaining())
    }, 1000)
    return () => window.clearInterval(tick)
  }, [autoCfg.enabled, autoCfg.intervalMinutes, autoCfg.updated_at, dataset?.manifest?.updated_at])

  const handleSyncWis = async () => {
    if (!dateStart || !dateEnd) {
      setWisError('Selecione a Data Início e a Data Fim.')
      return
    }
    if (dateStart > dateEnd) {
      setWisError('A Data Início não pode ser maior que a Data Fim.')
      return
    }

    setWisError(null)
    setSyncingWis(true)
    setWisStatus({
      status: 'requested',
      message: `Enviando solicitação ao WIS50 (${dateStart} até ${dateEnd})...`,
      progress: 5,
    })

    try {
      const reqStartMs = Date.now()
      await triggerCheckInExpedicaoSync(dateStart, dateEnd)

      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current)
      pollTimerRef.current = window.setInterval(async () => {
        try {
          const st = await getCheckInExpedicaoSyncStatus()
          if (!st) return
          setWisStatus(st)

          const stTime = st.updated_at ? new Date(st.updated_at).getTime() : 0
          const isFresh = stTime >= reqStartMs - 5000

          if (isFresh && st.status === 'success') {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current)
              pollTimerRef.current = null
            }
            setSyncingWis(false)
            await loadAllSources(true)
          } else if (isFresh && st.status === 'error') {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current)
              pollTimerRef.current = null
            }
            setSyncingWis(false)
            setWisError(st.message || 'Erro na sincronização WIS50.')
          } else if (Date.now() - reqStartMs > 240000) {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current)
              pollTimerRef.current = null
            }
            setSyncingWis(false)
            setWisError('Tempo limite aguardando o sentinela. Verifique se sincronizador_servidor.py está rodando.')
          }
        } catch {}
      }, 2500)
    } catch (err: any) {
      setSyncingWis(false)
      setWisError(err?.message || 'Erro ao solicitar atualização do WIS.')
    }
  }

  const handleSaveAutoConfig = async () => {
    setSavingAutoCfg(true)
    setAutoSaveMsg(null)
    try {
      const toSave: CheckInAutoSyncConfig = {
        ...draftAutoCfg,
        intervalMinutes: Math.max(1, Math.min(120, Math.round(Number(draftAutoCfg.intervalMinutes) || 2))),
        dateStart: draftAutoCfg.dateMode === 'custom' ? dateStart : undefined,
        dateEnd: draftAutoCfg.dateMode === 'custom' ? dateEnd : undefined,
      }
      const saved = await saveCheckInAutoSyncConfig(toSave)
      setAutoCfg(saved)
      setDraftAutoCfg(saved)
      setAutoSaveMsg(
        saved.enabled
          ? `Salvo! Atualização automática a cada ${saved.intervalMinutes} min.`
          : 'Salvo! Atualização automática desativada.'
      )
      setTimeout(() => {
        setAutoSaveMsg(null)
        setShowAutoModal(false)
      }, 1500)
    } catch (err: any) {
      setAutoSaveMsg(`Erro ao salvar: ${err?.message || 'falha'}`)
    } finally {
      setSavingAutoCfg(false)
    }
  }

  // Índices de cruzamento por ID_CARGA_PCP (suporta múltiplos IDs na mesma célula da GRADE_V1 e os une na mesma linha)
  const cronoByCarga = useMemo(() => {
    const map = new Map<string, { crono: GradeCronogramaRow; allIds: string[]; groupIdKey: string }>()
    for (const r of cronogramaRows) {
      const ids = extractCargaIds(r.idCarga)
      if (ids.length === 0) continue
      const groupIdKey = ids.join(',')
      for (const id of ids) {
        // Mantém a entrada mais recente caso haja duplicidade de data
        const prev = map.get(id)
        if (!prev || dateSortKey(r.data) >= dateSortKey(prev.crono.data)) {
          map.set(id, { crono: r, allIds: ids, groupIdKey })
        }
      }
    }
    return map
  }, [cronogramaRows])

  const cargaById = useMemo(() => {
    const map = new Map<string, { destino: string; transportador: string; pecas: number; cubagem: number }>()
    for (const c of cargaList) {
      const id = normalizeId(c.id_carga)
      if (!id) continue
      let destino = String(c.plano_transporte || '').trim()
      if (!destino && Array.isArray(c.lotes) && c.lotes.length > 0) {
        const dests = Array.from(
          new Set(
            c.lotes
              .map(l => String(l.destino_filial || l.destino_cliente || '').trim())
              .filter(Boolean)
          )
        )
        destino = dests.join(' / ')
      }
      map.set(id, {
        destino,
        transportador: String(c.transportador || '').trim(),
        pecas: Number(c.pecas || 0) || 0,
        cubagem: Number(c.cubagem || 0) || 0,
      })
    }
    return map
  }, [cargaList])

  const comandaByCarga = useMemo(() => {
    const map = new Map<string, ExpedicaoComandaRecord>()
    for (const c of comandasList) {
      const id = normalizeId(c.idcarga)
      if (!id) continue
      const prev = map.get(id)
      if (!prev || Number(c.commandId || 0) >= Number(prev.commandId || 0)) {
        map.set(id, c)
      }
    }
    return map
  }, [comandasList])

  const resolveComandaForIds = useCallback(
    (ids: string[]): { dataComanda: string; liberacaoSaida: string; statusComanda: string } => {
      const isReleased = (c: ExpedicaoComandaRecord) =>
        Boolean(c.releaseOut && c.releaseOut.trim() && c.releaseOut.trim() !== '-') ||
        String(c.statusLabel || '').toLowerCase().includes('liberado')

      let best: ExpedicaoComandaRecord | undefined
      for (const id of ids) {
        const found = comandaByCarga.get(id)
        if (!found) continue
        if (!best) {
          best = found
          continue
        }
        const foundRel = isReleased(found)
        const bestRel = isReleased(best)
        // Prioriza comanda já liberada sobre comanda ainda em Ag.Liberação (evita que um lote de outra carga pendente sobrescreva a saída do ID principal)
        if (foundRel && !bestRel) {
          best = found
        } else if (foundRel === bestRel && Number(found.commandId || 0) > Number(best.commandId || 0)) {
          best = found
        }
      }
      return {
        dataComanda: best?.commandDate || '-',
        liberacaoSaida: best?.releaseOut || '-',
        statusComanda: best?.statusLabel || '-',
      }
    },
    [comandaByCarga]
  )

  const apiOrdersByCarga = useMemo(() => {
    const map = new Map<string, PcpApiOrder[]>()
    for (const o of apiOrdersList) {
      const cid = normalizeId(o.id_carga)
      if (!cid) continue
      let list = map.get(cid)
      if (!list) {
        list = []
        map.set(cid, list)
      }
      list.push(o)
    }
    return map
  }, [apiOrdersList])

  // Agregação principal por carga (replicando exatamente as fórmulas do Excel Check-in 994)
  // + Opção C: inclui cargas que estão só no Cronograma ("Aguard. WIS") e marca cargas do WIS sem Cronograma ("Sem Grade")
  const groupedRows = useMemo<CheckInGroupRow[]>(() => {
    const rawRows = dataset?.rows || []
    if (rawRows.length === 0 && cronogramaRows.length === 0) return []

    const accMap = new Map<
      string,
      {
        origemStatus: CheckInOrigemStatus
        dataCheckin: string
        turno: string
        embarque: string
        destino: string
        transportador: string
        idCargaPcp: string
        cdPortas: Set<string>
        cdCargasSet: Set<string>
        pedidosSet: Set<string>
        prazoVendasMap: Map<string, Set<string>>
        prazoBucketAggMap: Map<string, PrazoBucketAgg>
        qntProduto: number
        qntSeparado: number
        qntConferido: number
        qntCancelado: number
        pcsFaturada: number
        qntM3: number
        cubagemS: number
        pcsAltoBaixo: number
        sepStartMs: number | null
        sepEndMs: number | null
        valStartMs: number | null
        valEndMs: number | null
      }
    >()

    const seenCargaIds = new Set<string>()
    const wisDates = new Set<string>()

    for (const r of rawRows) {
      const idCargaRaw = normalizeId(r.ID_CARGA_PCP || r.CD_CARGA)
      if (idCargaRaw) seenCargaIds.add(idCargaRaw)
      const cdPortaRaw = String(r.CD_PORTA ?? '').trim()
      const cronoMatch = idCargaRaw ? cronoByCarga.get(idCargaRaw) : undefined
      const crono = cronoMatch?.crono
      const carga = idCargaRaw ? cargaById.get(idCargaRaw) : undefined

      // Se a linha da Grade tem múltiplos IDs (ex.: 7973798,7974115), tenta buscar Destino/Transp em qualquer um deles
      const firstCargaDestino =
        (carga?.destino && carga.destino.trim()) ||
        (cronoMatch?.allIds
          .map(cid => cargaById.get(cid)?.destino?.trim())
          .find(Boolean)) ||
        ''
      const firstCargaTransp =
        (carga?.transportador && carga.transportador.trim()) ||
        (cronoMatch?.allIds
          .map(cid => cargaById.get(cid)?.transportador?.trim())
          .find(Boolean)) ||
        ''

      // Data Check in e Embarque: do Cronograma (fallback para DT_CARREGAMENTO_PCP)
      const dataCheckin =
        (crono?.data && crono.data.trim()) ||
        formatDateFromRaw(r.DT_CARREGAMENTO_PCP) ||
        formatDateFromRaw(r.DT_SEPARACAO) ||
        'Sem Cronograma'

      if (dataCheckin && dataCheckin !== 'Sem Cronograma') {
        wisDates.add(dataCheckin)
      }

      const embarque =
        formatEmbarqueTime(crono?.faixaCarreg) ||
        formatEmbarqueTime(r.DT_CARREGAMENTO_PCP) ||
        '-'

      const turno = (crono?.turno && String(crono.turno).trim()) || '-'

      // Destino: se DS_MODAL_FRETE for REFAT TRANSFERENCIA, ESTORNO FILIAL ou AUDITORIA INVENTARIO -> "Reversa DQS"
      const modalNorm = String(r.DS_MODAL_FRETE ?? '')
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
      const destino =
        modalNorm === 'REFAT TRANSFERENCIA' ||
        modalNorm === 'ESTORNO FILIAL' ||
        modalNorm === 'AUDITORIA INVENTARIO'
          ? 'Reversa DQS'
          : firstCargaDestino ||
            (crono?.rota && crono.rota.trim()) ||
            '-'

      // Transportador: Cronograma -> fallback Controle de Carga
      const transportador =
        (crono?.transportador && crono.transportador.trim()) ||
        firstCargaTransp ||
        '-'

      // Se os IDs estiverem juntos na mesma linha da Grade, agrupa todos na mesma linha (ex.: 7973798,7974115)
      const groupKey = cronoMatch
        ? `GRADE|${cronoMatch.crono.data}|${cronoMatch.groupIdKey}`
        : idCargaRaw
          ? `CARGA|${idCargaRaw}`
          : `${dataCheckin}|${embarque}|${destino}|SEM_ID`
      const displayIdCarga = cronoMatch ? cronoMatch.groupIdKey : idCargaRaw || '-'

      let g = accMap.get(groupKey)
      if (!g) {
        g = {
          origemStatus: crono ? 'AMBOS' : 'SEM_GRADE',
          dataCheckin,
          turno,
          embarque,
          destino,
          transportador,
          idCargaPcp: displayIdCarga,
          cdPortas: new Set<string>(),
          cdCargasSet: new Set<string>(),
          pedidosSet: new Set<string>(),
          prazoVendasMap: new Map<string, Set<string>>(),
          prazoBucketAggMap: new Map<string, PrazoBucketAgg>(),
          qntProduto: 0,
          qntSeparado: 0,
          qntConferido: 0,
          qntCancelado: 0,
          pcsFaturada: 0,
          qntM3: 0,
          cubagemS: 0,
          pcsAltoBaixo: 0,
          sepStartMs: null,
          sepEndMs: null,
          valStartMs: null,
          valEndMs: null,
        }
        accMap.set(groupKey, g)
      } else {
        if (g.destino === '-' && destino !== '-') g.destino = destino
        if (g.transportador === '-' && transportador !== '-') g.transportador = transportador
      }
      if (cdPortaRaw) {
        g.cdPortas.add(cdPortaRaw)
      }
      const cdCargaRaw = String(r.CD_CARGA ?? '').trim()
      if (cdCargaRaw) {
        g.cdCargasSet.add(cdCargaRaw)
        const cdCargaNorm = normalizeId(cdCargaRaw)
        if (cdCargaNorm && cdCargaNorm !== cdCargaRaw) g.cdCargasSet.add(cdCargaNorm)
      }
      const pedRaw = String(r.NU_PEDIDO_ORIGEM || r.NU_PEDIDO || '').trim()
      if (pedRaw) {
        g.pedidosSet.add(pedRaw)
      }
      const qtProd = Number(r.QT_PRODUTO || 0) || 0
      const qtSepRaw = r.QT_SEPARADO
      const qtSepFilled =
        qtSepRaw !== '' && qtSepRaw !== null && qtSepRaw !== undefined && String(qtSepRaw).trim() !== ''
      const qtSepNum = qtSepFilled ? Number(qtSepRaw) : NaN
      const qtConf = Number(r.QT_CONFERIDO || 0) || 0
      const cub = Number(r.CUBAGEM || 0) || 0
      const nuNotaFilled = String(r.NU_NOTA ?? '').trim() !== ''
      const idEndBaixoRaw = String(r.ID_ENDERECO_BAIXO ?? '').trim().toUpperCase()
      const addQtSep = qtSepFilled && Number.isFinite(qtSepNum) ? qtSepNum : 0
      const addQtCanc = qtSepFilled && qtSepNum === 0 ? 1 : 0
      const addPcsFat = nuNotaFilled ? 1 : 0
      const addCubS = qtSepFilled && Number.isFinite(qtSepNum) && qtSepNum >= 0 ? cub : 0
      const addAltoBaixo = idEndBaixoRaw !== '' && idEndBaixoRaw !== 'S' ? 1 : 0

      // Prazo de entrega (DT_ENTREGA) somente para pedidos de Vendas
      if (destino !== 'Reversa DQS' && isVendaModal(modalNorm)) {
        const dtEntRaw = formatDateFromRaw(r.DT_ENTREGA)
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(dtEntRaw)) {
          let pSet = g.prazoVendasMap.get(dtEntRaw)
          if (!pSet) {
            pSet = new Set<string>()
            g.prazoVendasMap.set(dtEntRaw, pSet)
          }
          pSet.add(pedRaw || `__row_${g.qntProduto}_${g.qntSeparado}`)

          const groupCmdInfo = resolveComandaForIds(extractCargaIds(displayIdCarga))
          const bkt = getPrazoVendasBucket(dtEntRaw, groupCmdInfo.liberacaoSaida)
          let bAgg = g.prazoBucketAggMap.get(bkt)
          if (!bAgg) {
            bAgg = {
              qntProduto: 0,
              qntSeparado: 0,
              qntConferido: 0,
              qntCancelado: 0,
              pcsFaturada: 0,
              qntM3: 0,
              cubagemS: 0,
              pcsAltoBaixo: 0,
            }
            g.prazoBucketAggMap.set(bkt, bAgg)
          }
          bAgg.qntProduto += qtProd
          bAgg.qntSeparado += addQtSep
          bAgg.qntConferido += qtConf
          bAgg.qntCancelado += addQtCanc
          bAgg.pcsFaturada += addPcsFat
          bAgg.qntM3 += cub
          bAgg.cubagemS += addCubS
          bAgg.pcsAltoBaixo += addAltoBaixo
        }
      }

      g.qntProduto += qtProd
      g.qntSeparado += addQtSep
      g.qntConferido += qtConf
      g.qntCancelado += addQtCanc
      g.pcsFaturada += addPcsFat
      g.qntM3 += cub
      g.cubagemS += addCubS
      g.pcsAltoBaixo += addAltoBaixo

      // Timestamps de performance (Separação e Validação) — início quando a tarefa é gerada (DT_CONVOCACAO / DT_CONVOCACAO_2)
      const rowSepStart =
        parseWisTimestampMs(r.DT_CONVOCACAO) ??
        parseWisTimestampMs(r.DT_ACEITE) ??
        parseWisTimestampMs(r.DT_SEPARACAO)
      const rowSepEnd =
        parseWisTimestampMs(r.DT_CONCLUSAO) ??
        parseWisTimestampMs(r.DT_SEPARACAO)
      if (rowSepStart !== null && (g.sepStartMs === null || rowSepStart < g.sepStartMs)) {
        g.sepStartMs = rowSepStart
      }
      if (rowSepEnd !== null && (g.sepEndMs === null || rowSepEnd > g.sepEndMs)) {
        g.sepEndMs = rowSepEnd
      }

      const rowValStart =
        parseWisTimestampMs(r.DT_CONVOCACAO_2) ??
        parseWisTimestampMs(r.DT_ACEITE_2) ??
        parseWisTimestampMs(r.DT_INICIO_DISTRIBUICAO)
      const rowValEnd =
        parseWisTimestampMs(r.DT_CONCLUSAO_2) ??
        parseWisTimestampMs(r.DT_DISTRIBUICAO)
      if (rowValStart !== null && (g.valStartMs === null || rowValStart < g.valStartMs)) {
        g.valStartMs = rowValStart
      }
      if (rowValEnd !== null && (g.valEndMs === null || rowValEnd > g.valEndMs)) {
        g.valEndMs = rowValEnd
      }
    }

    const result: CheckInGroupRow[] = []
    for (const [key, g] of accMap.entries()) {
      const denomAtivo = Math.max(0, g.qntProduto - g.qntCancelado)
      const pctSeparado =
        g.qntProduto > 0 ? Math.min(100, ((g.qntSeparado + g.qntCancelado) / g.qntProduto) * 100) : 0
      const pctValidada =
        denomAtivo > 0 ? Math.min(100, (g.qntConferido / denomAtivo) * 100) : 0
      const pctFaturada =
        denomAtivo > 0 ? Math.min(100, (g.pcsFaturada / denomAtivo) * 100) : 0
      const pctAltoBaixo =
        g.qntProduto > 0 ? Math.max(0, ((g.qntProduto - g.pcsAltoBaixo) / g.qntProduto) * 100) : 100

      const cdPorta =
        g.cdPortas.size > 0
          ? Array.from(g.cdPortas)
              .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))
              .join(',')
          : '-'

      const rowIds = extractCargaIds(g.idCargaPcp)
      const cmdInfo = resolveComandaForIds(rowIds)

      const sortedPrazos = Array.from(g.prazoVendasMap.entries())
        .map(([dt, pSet]) => ({ dt, key: dateSortKey(dt), count: pSet.size }))
        .sort((a, b) => a.key - b.key)
      const prazoVendas = sortedPrazos.length > 0 ? sortedPrazos[0].dt : '-'
      const prazoVendasCount = sortedPrazos.length
      const prazoVendasSort = sortedPrazos.length > 0 ? sortedPrazos[0].key : 99999999
      const prazoVendasTooltip = sortedPrazos
        .map(p => `${p.dt} (${p.count} ped)`)
        .join('\n')

      const prazoBucketSets = new Map<string, Set<string>>()
      for (const [dt, pSet] of g.prazoVendasMap.entries()) {
        const bkt = getPrazoVendasBucket(dt, cmdInfo.liberacaoSaida)
        let bSet = prazoBucketSets.get(bkt)
        if (!bSet) {
          bSet = new Set<string>()
          prazoBucketSets.set(bkt, bSet)
        }
        for (const p of pSet) bSet.add(p)
      }
      const prazoBucketPeds: Record<string, string[]> = {}
      for (const [bkt, bSet] of prazoBucketSets.entries()) {
        prazoBucketPeds[bkt] = Array.from(bSet)
      }
      const prazoBucketAgg: Record<string, PrazoBucketAgg> = {}
      for (const [bkt, bAgg] of g.prazoBucketAggMap.entries()) {
        prazoBucketAgg[bkt] = bAgg
      }

      result.push({
        key,
        origemStatus: g.origemStatus,
        dataCheckin: g.dataCheckin,
        turno: g.turno,
        embarque: g.embarque,
        dataComanda: cmdInfo.dataComanda,
        liberacaoSaida: cmdInfo.liberacaoSaida,
        statusComanda: cmdInfo.statusComanda,
        destino: g.destino,
        transportador: g.transportador,
        idCargaPcp: g.idCargaPcp,
        cdPorta,
        qntPedidos: g.pedidosSet.size,
        prazoVendas,
        prazoVendasCount,
        prazoVendasTooltip,
        prazoVendasSort,
        prazoBucketPeds,
        prazoBucketAgg,
        searchExtra: `${Array.from(g.cdCargasSet).join(' ')} ${Array.from(g.pedidosSet).join(' ')}`.toLowerCase(),
        qntProduto: g.qntProduto,
        qntSeparado: g.qntSeparado,
        qntConferido: g.qntConferido,
        qntCancelado: g.qntCancelado,
        pcsFaturada: g.pcsFaturada,
        qntM3: g.qntM3,
        cubagemS: g.cubagemS,
        pcsAltoBaixo: g.pcsAltoBaixo,
        pctSeparado,
        pctValidada,
        pctFaturada,
        pctAltoBaixo,
        sepStartMs: g.sepStartMs,
        sepEndMs: g.sepEndMs,
        sepDurationMs:
          g.sepStartMs !== null && g.sepEndMs !== null && g.sepEndMs >= g.sepStartMs
            ? g.sepEndMs - g.sepStartMs
            : null,
        valStartMs: g.valStartMs,
        valEndMs: g.valEndMs,
        valDurationMs:
          g.valStartMs !== null && g.valEndMs !== null && g.valEndMs >= g.valStartMs
            ? g.valEndMs - g.valStartMs
            : null,
      })
    }

    // Opção A (parte da Opção C): Cargas que JÁ estão no Cronograma (GRADE_V1), mas ainda NÃO entraram no WIS
    const minRangeKey = dataset?.manifest?.date_start_br
      ? dateSortKey(dataset.manifest.date_start_br)
      : 0
    const maxRangeKey = dataset?.manifest?.date_end_br
      ? dateSortKey(dataset.manifest.date_end_br)
      : 0
    const addedCronoOnly = new Set<string>()

    for (const crono of cronogramaRows) {
      const ids = extractCargaIds(crono.idCarga)
      if (ids.length === 0) continue

      const cDate = String(crono.data || '').trim()
      if (!cDate) continue
      const cKey = dateSortKey(cDate)
      const inRange =
        wisDates.has(cDate) ||
        (minRangeKey > 0 && maxRangeKey > 0 && cKey >= minRangeKey && cKey <= maxRangeKey) ||
        (selectedDate !== 'ALL' && cDate === selectedDate)
      if (!inRange) continue

      // Se qualquer um dos IDs dessa linha da Grade já está no WIS, a linha consolidada já existe em WIS + Grade
      if (ids.some(id => seenCargaIds.has(id))) continue

      const groupIdKey = ids.join(',')
      const dedupKey = `${cDate}|${groupIdKey}`
      if (addedCronoOnly.has(dedupKey)) continue
      addedCronoOnly.add(dedupKey)

      const firstCargaDestino =
        ids.map(cid => cargaById.get(cid)?.destino?.trim()).find(Boolean) || ''
      const firstCargaTransp =
        ids.map(cid => cargaById.get(cid)?.transportador?.trim()).find(Boolean) || ''
      let qntPedidos = Number(crono.pedidos || 0) || 0
      const qntProd = Number(crono.pecas || 0) || 0
      const qntM3 = Number(crono.cubTotal || 0) || 0

      const cmdInfo = resolveComandaForIds(ids)

      // Fallback de prazos e pedidos de Vendas via API PCP para cargas AGUARD. WIS
      const apiPrazoMap = new Map<string, Set<string>>()
      const apiBucketAggMap = new Map<string, PrazoBucketAgg>()
      const apiAllPeds = new Set<string>()
      for (const cid of ids) {
        const orders = apiOrdersByCarga.get(cid)
        if (!orders) continue
        for (const o of orders) {
          const ped = String(o.pedido || '').trim()
          if (ped) apiAllPeds.add(ped)
          if (!isVendaApiOrder(o)) continue
          const dtBr = formatDateFromRaw(o.data_entrega)
          if (!/^\d{2}\/\d{2}\/\d{4}$/.test(dtBr)) continue
          let pSet = apiPrazoMap.get(dtBr)
          if (!pSet) {
            pSet = new Set<string>()
            apiPrazoMap.set(dtBr, pSet)
          }
          pSet.add(ped || `${cid}_${dtBr}`)

          const bkt = getPrazoVendasBucket(dtBr, cmdInfo.liberacaoSaida)
          let bAgg = apiBucketAggMap.get(bkt)
          if (!bAgg) {
            bAgg = {
              qntProduto: 0,
              qntSeparado: 0,
              qntConferido: 0,
              qntCancelado: 0,
              pcsFaturada: 0,
              qntM3: 0,
              cubagemS: 0,
              pcsAltoBaixo: 0,
            }
            apiBucketAggMap.set(bkt, bAgg)
          }
          bAgg.qntProduto += Number(o.pecas || 0) || 0
          bAgg.qntM3 += Number(o.cubagem || 0) || 0
        }
      }
      if (qntPedidos === 0 && apiAllPeds.size > 0) {
        qntPedidos = apiAllPeds.size
      }
      const sortedApiPrazos = Array.from(apiPrazoMap.entries())
        .map(([dt, pSet]) => ({ dt, key: dateSortKey(dt), count: pSet.size }))
        .sort((a, b) => a.key - b.key)
      const prazoVendas = sortedApiPrazos.length > 0 ? sortedApiPrazos[0].dt : '-'
      const prazoVendasCount = sortedApiPrazos.length
      const prazoVendasSort = sortedApiPrazos.length > 0 ? sortedApiPrazos[0].key : 99999999
      const prazoVendasTooltip = sortedApiPrazos
        .map(p => `${p.dt} (${p.count} ped • API PCP)`)
        .join('\n')
      const prazoBucketSets = new Map<string, Set<string>>()
      for (const [dt, pSet] of apiPrazoMap.entries()) {
        const bkt = getPrazoVendasBucket(dt, cmdInfo.liberacaoSaida)
        let bSet = prazoBucketSets.get(bkt)
        if (!bSet) {
          bSet = new Set<string>()
          prazoBucketSets.set(bkt, bSet)
        }
        for (const p of pSet) bSet.add(p)
      }
      const prazoBucketPeds: Record<string, string[]> = {}
      for (const [bkt, bSet] of prazoBucketSets.entries()) {
        prazoBucketPeds[bkt] = Array.from(bSet)
      }
      const prazoBucketAgg: Record<string, PrazoBucketAgg> = {}
      for (const [bkt, bAgg] of apiBucketAggMap.entries()) {
        prazoBucketAgg[bkt] = bAgg
      }

      result.push({
        key: `CRONO_ONLY|${groupIdKey}|${cDate}`,
        origemStatus: 'SO_CRONOGRAMA',
        dataCheckin: cDate,
        turno: (crono.turno && String(crono.turno).trim()) || '-',
        embarque: formatEmbarqueTime(crono.faixaCarreg) || '-',
        dataComanda: cmdInfo.dataComanda,
        liberacaoSaida: cmdInfo.liberacaoSaida,
        statusComanda: cmdInfo.statusComanda,
        destino: firstCargaDestino || (crono.rota && crono.rota.trim()) || '-',
        transportador:
          (crono.transportador && crono.transportador.trim()) ||
          firstCargaTransp ||
          '-',
        idCargaPcp: groupIdKey,
        cdPorta: '-',
        qntPedidos,
        prazoVendas,
        prazoVendasCount,
        prazoVendasTooltip,
        prazoVendasSort,
        prazoBucketPeds,
        prazoBucketAgg,
        searchExtra: Array.from(apiAllPeds).join(' ').toLowerCase(),
        qntProduto: qntProd,
        qntSeparado: 0,
        qntConferido: 0,
        qntCancelado: 0,
        pcsFaturada: 0,
        qntM3,
        cubagemS: 0,
        pcsAltoBaixo: 0,
        pctSeparado: 0,
        pctValidada: 0,
        pctFaturada: 0,
        pctAltoBaixo: 100,
        sepStartMs: null,
        sepEndMs: null,
        sepDurationMs: null,
        valStartMs: null,
        valEndMs: null,
        valDurationMs: null,
      })
    }

    return result
  }, [dataset, cronogramaRows, cronoByCarga, cargaById, apiOrdersByCarga, selectedDate, resolveComandaForIds])

  // Opções de filtros dinâmicas
  const availableDates = useMemo(() => {
    const set = new Set<string>()
    for (const r of groupedRows) {
      if (r.dataCheckin) set.add(r.dataCheckin)
    }
    return Array.from(set).sort((a, b) => dateSortKey(b) - dateSortKey(a))
  }, [groupedRows])

  const availableTurnos = useMemo(() => {
    const set = new Set<string>()
    for (const r of groupedRows) {
      if (selectedDate !== 'ALL' && r.dataCheckin !== selectedDate) continue
      if (r.turno && r.turno !== '-') set.add(r.turno)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))
  }, [groupedRows, selectedDate])

  const availableEmbarques = useMemo(() => {
    const set = new Set<string>()
    for (const r of groupedRows) {
      if (selectedDate !== 'ALL' && r.dataCheckin !== selectedDate) continue
      if (selectedTurno !== 'ALL' && r.turno !== selectedTurno) continue
      if (r.embarque && r.embarque !== '-') set.add(r.embarque)
    }
    return Array.from(set).sort()
  }, [groupedRows, selectedDate, selectedTurno])

  const availableTransportadores = useMemo(() => {
    const set = new Set<string>()
    for (const r of groupedRows) {
      if (r.transportador && r.transportador !== '-') set.add(r.transportador)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }, [groupedRows])

  const toggleOrigem = (o: CheckInOrigemStatus) => {
    setSelectedOrigens(prev => (prev.includes(o) ? prev.filter(x => x !== o) : [...prev, o]))
  }

  const toggleComandaStatus = (st: string) => {
    setSelectedComandaStatuses(prev => (prev.includes(st) ? prev.filter(x => x !== st) : [...prev, st]))
  }

  const toggleEmbarque = (emb: string) => {
    setSelectedEmbarques(prev => (prev.includes(emb) ? prev.filter(x => x !== emb) : [...prev, emb]))
  }

  const togglePrazoBucket = (bkt: string) => {
    setSelectedPrazoBuckets(prev => (prev.includes(bkt) ? prev.filter(x => x !== bkt) : [...prev, bkt]))
  }

  // Contagens por origem (WIS+Grade, Aguard. WIS, Sem Grade), Status da Comanda e Prazos Vendas (em PEDIDOS)
  const { origemCounts, comandaStatusList, prazoBucketCounts } = useMemo(() => {
    let all = 0
    let ambos = 0
    let soCrono = 0
    let semGrade = 0
    const statusMap = new Map<string, number>()
    const bktPedSets = new Map<string, Set<string>>()
    for (const b of PRAZO_VENDAS_BUCKETS) bktPedSets.set(b, new Set<string>())

    const terms = parseMultiSearchTerms(searchTerm)

    for (const r of groupedRows) {
      if (selectedDate !== 'ALL' && r.dataCheckin !== selectedDate) continue
      if (selectedTurno !== 'ALL' && r.turno !== selectedTurno) continue
      if (selectedEmbarques.length > 0 && !selectedEmbarques.includes(r.embarque)) continue
      if (selectedTransportador !== 'ALL' && r.transportador !== selectedTransportador) continue
      if (terms.length > 0) {
        const hay = `${r.destino} ${r.transportador} ${r.idCargaPcp} ${r.cdPorta} ${r.dataCheckin} ${r.turno} ${r.embarque} ${r.dataComanda} ${r.liberacaoSaida} ${r.statusComanda} ${r.searchExtra}`.toLowerCase()
        if (!terms.some(t => hay.includes(t))) continue
      }
      all++
      if (r.origemStatus === 'AMBOS') ambos++
      else if (r.origemStatus === 'SO_CRONOGRAMA') soCrono++
      else if (r.origemStatus === 'SEM_GRADE') semGrade++

      const stKey = normalizeComandaCardStatus(r.statusComanda)
      statusMap.set(stKey, (statusMap.get(stKey) || 0) + 1)

      if (selectedOrigens.length === 0 || selectedOrigens.includes(r.origemStatus)) {
        if (selectedComandaStatuses.length === 0 || selectedComandaStatuses.includes(stKey)) {
          for (const [bkt, peds] of Object.entries(r.prazoBucketPeds || {})) {
            const set = bktPedSets.get(bkt)
            if (set) {
              for (const p of peds) set.add(p)
            }
          }
        }
      }
    }

    const orderPriority = (st: string) => {
      const up = st.toUpperCase()
      if (up.includes('LIBERADO')) return 1
      if (up === 'AG.LIBERAÇÃO' || up === 'AG.LIBERACAO') return 2
      if (up.includes('PEND')) return 3
      if (up === 'SEM COMANDA') return 99
      return 50
    }

    const list = Array.from(statusMap.entries())
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => orderPriority(a.status) - orderPriority(b.status) || a.status.localeCompare(b.status, 'pt-BR'))

    const countsByBucket: Record<string, number> = {}
    for (const b of PRAZO_VENDAS_BUCKETS) {
      countsByBucket[b] = bktPedSets.get(b)?.size || 0
    }

    return {
      origemCounts: { all, ambos, soCrono, semGrade },
      comandaStatusList: list,
      prazoBucketCounts: countsByBucket,
    }
  }, [groupedRows, selectedDate, selectedTurno, selectedEmbarques, selectedTransportador, selectedOrigens, selectedComandaStatuses, searchTerm])

  // Linhas filtradas e ordenadas
  const filteredRows = useMemo(() => {
    const terms = parseMultiSearchTerms(searchTerm)
    const list = groupedRows.filter(r => {
      if (selectedDate !== 'ALL' && r.dataCheckin !== selectedDate) return false
      if (selectedTurno !== 'ALL' && r.turno !== selectedTurno) return false
      if (selectedEmbarques.length > 0 && !selectedEmbarques.includes(r.embarque)) return false
      if (selectedTransportador !== 'ALL' && r.transportador !== selectedTransportador) return false
      if (selectedOrigens.length > 0 && !selectedOrigens.includes(r.origemStatus)) return false
      if (selectedComandaStatuses.length > 0) {
        const stKey = normalizeComandaCardStatus(r.statusComanda)
        if (!selectedComandaStatuses.includes(stKey)) return false
      }
      if (selectedPrazoBuckets.length > 0) {
        const hasMatch = selectedPrazoBuckets.some(
          bkt => Array.isArray(r.prazoBucketPeds?.[bkt]) && r.prazoBucketPeds[bkt].length > 0
        )
        if (!hasMatch) return false
      }
      if (terms.length === 0) return true
      const hay = `${r.destino} ${r.transportador} ${r.idCargaPcp} ${r.cdPorta} ${r.dataCheckin} ${r.turno} ${r.embarque} ${r.dataComanda} ${r.liberacaoSaida} ${r.statusComanda} ${r.searchExtra}`.toLowerCase()
      return terms.some(t => hay.includes(t))
    })

    // Quando segmentado por um ou mais Prazos Vendas, recalcula cada linha para mostrar SOMENTE
    // as quantidades (pedidos, peças, separado, conferido, m³, %...) referentes aos pedidos selecionados!
    const projectedList =
      selectedPrazoBuckets.length === 0
        ? list
        : list.map(r => {
            const pedsSet = new Set<string>()
            let qntProduto = 0
            let qntSeparado = 0
            let qntConferido = 0
            let qntCancelado = 0
            let pcsFaturada = 0
            let qntM3 = 0
            let cubagemS = 0
            let pcsAltoBaixo = 0

            for (const bkt of selectedPrazoBuckets) {
              const peds = r.prazoBucketPeds?.[bkt]
              if (Array.isArray(peds)) {
                for (const p of peds) pedsSet.add(p)
              }
              const agg = r.prazoBucketAgg?.[bkt]
              if (agg) {
                qntProduto += agg.qntProduto
                qntSeparado += agg.qntSeparado
                qntConferido += agg.qntConferido
                qntCancelado += agg.qntCancelado
                pcsFaturada += agg.pcsFaturada
                qntM3 += agg.qntM3
                cubagemS += agg.cubagemS
                pcsAltoBaixo += agg.pcsAltoBaixo
              }
            }

            const denomAtivo = Math.max(0, qntProduto - qntCancelado)
            const pctSeparado =
              qntProduto > 0 ? Math.min(100, ((qntSeparado + qntCancelado) / qntProduto) * 100) : 0
            const pctValidada =
              denomAtivo > 0 ? Math.min(100, (qntConferido / denomAtivo) * 100) : 0
            const pctFaturada =
              denomAtivo > 0 ? Math.min(100, (pcsFaturada / denomAtivo) * 100) : 0
            const pctAltoBaixo =
              qntProduto > 0 ? Math.max(0, ((qntProduto - pcsAltoBaixo) / qntProduto) * 100) : 100

            return {
              ...r,
              qntPedidos: pedsSet.size,
              qntProduto,
              qntSeparado,
              qntConferido,
              qntCancelado,
              pcsFaturada,
              qntM3,
              cubagemS,
              pcsAltoBaixo,
              pctSeparado,
              pctValidada,
              pctFaturada,
              pctAltoBaixo,
            }
          })

    const mult = sortAsc ? 1 : -1
    projectedList.sort((a, b) => {
      if (sortCol === 'embarque') {
        const dDiff = dateSortKey(a.dataCheckin) - dateSortKey(b.dataCheckin)
        if (dDiff !== 0) return dDiff * mult
        const eDiff = a.embarque.localeCompare(b.embarque)
        if (eDiff !== 0) return eDiff * mult
        return a.destino.localeCompare(b.destino, 'pt-BR') * mult
      }
      if (sortCol === 'prazoVendas') {
        return (a.prazoVendasSort - b.prazoVendasSort) * mult
      }
      if (sortCol === 'sepDurationMs' || sortCol === 'valDurationMs') {
        const na = a[sortCol] ?? -1
        const nb = b[sortCol] ?? -1
        if (na === -1 && nb === -1) return 0
        if (na === -1) return 1
        if (nb === -1) return -1
        return (na - nb) * mult
      }
      const va = a[sortCol]
      const vb = b[sortCol]
      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * mult
      }
      return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * mult
    })

    return projectedList
  }, [groupedRows, selectedDate, selectedTurno, selectedEmbarques, selectedTransportador, selectedOrigens, selectedComandaStatuses, selectedPrazoBuckets, searchTerm, sortCol, sortAsc])

  // Totais Gerais (para Cards KPI + Rodapé)
  const totals = useMemo(() => {
    let qntPedidos = 0
    let qntProduto = 0
    let qntSeparado = 0
    let qntConferido = 0
    let qntCancelado = 0
    let pcsFaturada = 0
    let qntM3 = 0
    let cubagemS = 0
    let pcsAltoBaixo = 0

    for (const r of filteredRows) {
      qntPedidos += r.qntPedidos
      qntProduto += r.qntProduto
      qntSeparado += r.qntSeparado
      qntConferido += r.qntConferido
      qntCancelado += r.qntCancelado
      pcsFaturada += r.pcsFaturada
      qntM3 += r.qntM3
      cubagemS += r.cubagemS
      pcsAltoBaixo += r.pcsAltoBaixo
    }

    const pcsPendentes = Math.max(0, qntProduto - qntSeparado - qntCancelado)
    const pctPcs = qntProduto > 0 ? Math.min(100, ((qntSeparado + qntCancelado) / qntProduto) * 100) : 0
    const m3Pendentes = Math.max(0, qntM3 - cubagemS)
    const pctM3 = qntM3 > 0 ? Math.min(100, (cubagemS / qntM3) * 100) : 0

    const denomAtivo = Math.max(0, qntProduto - qntCancelado)
    const pctValidada = denomAtivo > 0 ? Math.min(100, (qntConferido / denomAtivo) * 100) : 0
    const pctFaturada = denomAtivo > 0 ? Math.min(100, (pcsFaturada / denomAtivo) * 100) : 0
    const pctAltoBaixo =
      qntProduto > 0 ? Math.max(0, ((qntProduto - pcsAltoBaixo) / qntProduto) * 100) : 100

    return {
      qntPedidos,
      qntProduto,
      qntSeparado,
      qntConferido,
      qntCancelado,
      pcsFaturada,
      qntM3,
      cubagemS,
      pcsAltoBaixo,
      pcsPendentes,
      pctPcs,
      m3Pendentes,
      pctM3,
      pctValidada,
      pctFaturada,
      pctAltoBaixo,
    }
  }, [filteredRows])

  const handleSort = (col: keyof CheckInGroupRow) => {
    if (sortCol === col) setSortAsc(prev => !prev)
    else {
      setSortCol(col)
      setSortAsc(true)
    }
  }

  const handleExportExcel = () => {
    if (filteredRows.length === 0) return
    const rowsExport = filteredRows.map(r => ({
      'Status Grade':
        r.origemStatus === 'SO_CRONOGRAMA'
          ? 'Aguardando WIS'
          : r.origemStatus === 'SEM_GRADE'
            ? 'Sem Grade'
            : 'WIS + Grade',
      'Qnt Separado %': `${Math.round(r.pctSeparado)}%`,
      'Qnt Validada %': `${Math.round(r.pctValidada)}%`,
      'Qnt PÇS FAT %': `${Math.round(r.pctFaturada)}%`,
      'Data Check in': r.dataCheckin,
      Turno: r.turno,
      'Veículo no Pátio': r.embarque,
      'Início Sep.': formatDateTimeBr(r.sepStartMs),
      'Fim Sep.': formatDateTimeBr(r.sepEndMs),
      'Duração Sep.': formatDurationFull(r.sepDurationMs),
      'Início Val.': formatDateTimeBr(r.valStartMs),
      'Fim Val.': formatDateTimeBr(r.valEndMs),
      'Duração Val.': formatDurationFull(r.valDurationMs),
      'Data Comanda': r.dataComanda,
      'Liberação de Saída': r.liberacaoSaida,
      'Alerta Saída': (() => {
        const al = evaluateLiberacaoSaidaAlert(r, releaseRules)
        return al.flagged ? al.reason : ''
      })(),
      'Status da Comanda': r.statusComanda,
      Destino: r.destino,
      Transportador: r.transportador,
      ID_CARGA_PCP: r.idCargaPcp,
      CD_PORTA: r.cdPorta,
      'QNT Pedidos': r.qntPedidos,
      'Prazo Vendas': r.prazoVendas,
      'Todos Prazos Vendas': r.prazoVendasTooltip.replace(/\n/g, ' | '),
      'QNT Produto': r.qntProduto,
      'QNT Separado': r.qntSeparado,
      'QNT Conferido': r.qntConferido,
      'QNT Cancelado': r.qntCancelado,
      'PÇS Faturada': r.pcsFaturada,
      'QNT M³': Number(r.qntM3.toFixed(2)),
      'Cubagem S': Number(r.cubagemS.toFixed(2)),
      PÇS_Alto_Baixo: r.pcsAltoBaixo,
      '%': `${Math.round(r.pctAltoBaixo)}%`,
    }))
    const ws = XLSX.utils.json_to_sheet(rowsExport)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Check-in 994')
    XLSX.writeFile(wb, `CheckIn_994_${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  const wrapperClass = isFullscreen
    ? `fixed inset-0 z-50 p-3 overflow-auto flex flex-col gap-3 ${isDark ? 'bg-[#070d18] text-slate-100' : 'bg-slate-100'}`
    : 'space-y-3'

  const cellBorder = isDark ? 'border-slate-700/80' : 'border-slate-300/80'
  const statusBorder = isDark ? 'border-slate-700' : 'border-slate-400/80'

  const toolbarControlsNode = (
    <>
      {dataset?.manifest?.updated_at && (
        <span
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold ${
            isDark
              ? 'bg-sky-950/80 border-sky-700/70 text-sky-200'
              : 'bg-sky-50 border-sky-200 text-[#1e4e79]'
          }`}
          title={
            dataset.manifest.date_start_br && dataset.manifest.date_end_br
              ? `Período WIS: ${dataset.manifest.date_start_br} até ${dataset.manifest.date_end_br}`
              : 'Data e hora da última atualização do WIS'
          }
        >
          <Clock size={11} className={isDark ? 'text-sky-400 shrink-0' : 'text-sky-600 shrink-0'} />
          Atualizado: {formatUpdatedAtBR(dataset.manifest.updated_at)}
        </span>
      )}

      {/* Botão + Popover Auto-Sync configurável */}
      <div className="relative" ref={autoPopoverRef}>
        <button
          type="button"
          onClick={() => {
            setDraftAutoCfg(autoCfg)
            setAutoSaveMsg(null)
            setShowAutoModal(v => !v)
          }}
          className={`px-2 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border transition-all cursor-pointer ${
            autoCfg.enabled
              ? isDark
                ? 'bg-emerald-950/80 border-emerald-600/70 text-emerald-200 hover:bg-emerald-900/80'
                : 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
              : isDark
                ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
          title="Configurar atualização automática do WIS"
        >
          <span
            className={`w-2 h-2 rounded-full ${
              autoCfg.enabled ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
            }`}
          />
          <Settings2 size={12} />
          {autoCfg.enabled ? (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <span>Auto: {autoCfg.intervalMinutes}m</span>
              {autoCountdownSec !== null && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-mono font-black leading-none">
                  {autoCountdownSec > 0
                    ? `${String(Math.floor(autoCountdownSec / 60)).padStart(2, '0')}:${String(autoCountdownSec % 60).padStart(2, '0')}`
                    : 'Sync...'}
                </span>
              )}
            </span>
          ) : (
            'Auto: OFF'
          )}
        </button>

        {showAutoModal && (
          <div
            className={`absolute right-0 mt-1.5 w-72 border rounded-xl shadow-2xl p-3.5 z-50 space-y-3 text-left ${
              isDark
                ? 'bg-[#0f172a] border-slate-700 text-slate-100'
                : 'bg-white border-slate-200 text-slate-800'
            }`}
          >
            <div
              className={`flex items-center justify-between border-b pb-2 ${
                isDark ? 'border-slate-700' : 'border-slate-100'
              }`}
            >
              <span className={`text-xs font-black ${isDark ? 'text-white' : 'text-slate-800'}`}>
                Auto-Atualização WIS50
              </span>
              <button
                type="button"
                onClick={() => setShowAutoModal(false)}
                className="text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className={`text-xs font-bold ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
                Ativar disparo automático
              </span>
              <input
                type="checkbox"
                checked={draftAutoCfg.enabled}
                onChange={e =>
                  setDraftAutoCfg(prev => ({ ...prev, enabled: e.target.checked }))
                }
                className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
              />
            </label>

            <div className="space-y-1">
              <label className={`block text-[11px] font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                Intervalo (minutos)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={draftAutoCfg.intervalMinutes}
                  onChange={e =>
                    setDraftAutoCfg(prev => ({
                      ...prev,
                      intervalMinutes: Math.max(1, Math.min(120, Number(e.target.value) || 1)),
                    }))
                  }
                  className={`w-20 px-2.5 py-1.5 rounded-lg border text-xs font-black outline-none focus:border-blue-500 ${
                    isDark
                      ? 'bg-[#0b1220] border-slate-600 text-white'
                      : 'bg-white border-slate-300 text-slate-800'
                  }`}
                />
                <div className="flex items-center gap-1">
                  {[2, 5, 10, 15].map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() =>
                        setDraftAutoCfg(prev => ({ ...prev, intervalMinutes: m }))
                      }
                      className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                        draftAutoCfg.intervalMinutes === m
                          ? isDark
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-[#1e4e79] text-white'
                          : isDark
                            ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label className={`block text-[11px] font-bold ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                Período consultado automaticamente
              </label>
              <select
                value={draftAutoCfg.dateMode}
                onChange={e =>
                  setDraftAutoCfg(prev => ({
                    ...prev,
                    dateMode: e.target.value === 'custom' ? 'custom' : 'today_plus_1',
                  }))
                }
                className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-semibold outline-none ${
                  isDark
                    ? 'bg-[#0b1220] border-slate-600 text-slate-100 [color-scheme:dark]'
                    : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                <option value="today_plus_1">Sempre Hoje até Hoje+1 (Recomendado)</option>
                <option value="custom">
                  Faixa selecionada ({dateStart} até {dateEnd})
                </option>
              </select>
            </div>

            {autoSaveMsg && (
              <div className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                {autoSaveMsg}
              </div>
            )}

            <button
              type="button"
              onClick={handleSaveAutoConfig}
              disabled={savingAutoCfg}
              className="w-full py-1.5 rounded-lg bg-[#1e4e79] hover:bg-[#163a5c] disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {savingAutoCfg ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              Gravar configuração
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => loadAllSources(true)}
        disabled={refreshing}
        className="px-2 py-1 rounded-lg bg-[#1e4e79] hover:bg-[#163a5c] disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer"
        title="Recarregar base, Cronograma e Controle de Carga"
      >
        <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
        Recarregar
      </button>
      <button
        type="button"
        onClick={() => setHideExtraCols(v => !v)}
        className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
          hideExtraCols
            ? isDark
              ? 'bg-sky-500/20 border-sky-400/50 text-sky-300 hover:bg-sky-500/30'
              : 'bg-sky-50 border-sky-300 text-sky-800 hover:bg-sky-100'
            : isDark
              ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
        }`}
        title={
          hideExtraCols
            ? 'Mostrar colunas QNT Cancelado, PÇS Faturada, QNT M³, Cubagem S, PÇS_Alto_Baixo e %'
            : 'Ocultar as 6 colunas finais (QNT Cancelado até %) para ganhar espaço'
        }
      >
        {hideExtraCols ? <Eye size={12} /> : <EyeOff size={12} />}
        {hideExtraCols ? 'Extras' : 'Ocultar Extras'}
      </button>
      <button
        type="button"
        onClick={handleExportExcel}
        disabled={filteredRows.length === 0}
        className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer"
      >
        <Download size={12} />
        Excel
      </button>
      {isFullscreen && onToggleDarkMode && (
        <button
          type="button"
          onClick={onToggleDarkMode}
          className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
            isDark
              ? 'bg-amber-400/15 border-amber-400/40 text-amber-300 hover:bg-amber-400/25'
              : 'bg-slate-900 border-slate-800 text-white hover:bg-slate-800'
          }`}
          title={isDark ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
        >
          {isDark ? <Sun size={12} /> : <Moon size={12} />}
        </button>
      )}
      {isFullscreen && releaseRulesButtonNode}
      <button
        type="button"
        onClick={() => setIsFullscreen(v => !v)}
        className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
          isDark
            ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
        }`}
        title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
      >
        {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
      </button>
    </>
  )

  const wisControlsNode = (
    <>
      {toolbarControlsNode}
      <div
        className={`flex items-center gap-1 px-2 py-0.5 rounded-lg border ${
          isDark ? 'bg-[#0b1220] border-slate-700' : 'bg-slate-50 border-slate-200'
        }`}
      >
        <Calendar size={11} className="text-slate-400 shrink-0" />
        <input
          type="date"
          value={dateStart}
          onChange={e => setDateStart(e.target.value)}
          className={`border rounded px-1.5 py-0.5 text-[11px] font-bold outline-none cursor-pointer ${
            isDark
              ? 'bg-[#111c30] border-slate-600 text-slate-100 [color-scheme:dark]'
              : 'bg-white border-slate-200 text-slate-800'
          }`}
        />
        <span className="text-[10px] font-bold text-slate-400">a</span>
        <input
          type="date"
          value={dateEnd}
          onChange={e => setDateEnd(e.target.value)}
          className={`border rounded px-1.5 py-0.5 text-[11px] font-bold outline-none cursor-pointer ${
            isDark
              ? 'bg-[#111c30] border-slate-600 text-slate-100 [color-scheme:dark]'
              : 'bg-white border-slate-200 text-slate-800'
          }`}
        />
      </div>

      <button
        type="button"
        onClick={handleSyncWis}
        disabled={syncingWis}
        className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1 shadow-2xs transition-all cursor-pointer"
      >
        {syncingWis ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
        {syncingWis ? 'WIS...' : 'Atualizar WIS'}
      </button>
    </>
  )

  const gradeControlsNode = (
    <div className="flex items-center gap-1 flex-wrap">
      <span
        className={`text-[9px] font-bold uppercase tracking-wider mr-0.5 ${
          isDark ? 'text-slate-400' : 'text-slate-500'
        }`}
      >
        Grade:
      </span>
      <button
        type="button"
        onClick={() => {
          setSelectedOrigens([])
          setSelectedComandaStatuses([])
        }}
        className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
          selectedOrigens.length === 0 && selectedComandaStatuses.length === 0
            ? isDark
              ? 'bg-sky-500 text-slate-950'
              : 'bg-slate-800 text-white'
            : isDark
              ? 'bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
        }`}
      >
        Todos ({origemCounts.all})
      </button>
      <button
        type="button"
        onClick={() => toggleOrigem('AMBOS')}
        className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
          selectedOrigens.includes('AMBOS')
            ? 'bg-emerald-600 text-white ring-1 ring-emerald-300'
            : isDark
              ? 'bg-emerald-950/70 border border-emerald-700/70 text-emerald-300 hover:bg-emerald-900/70'
              : 'bg-emerald-50 border border-emerald-200 text-emerald-800 hover:bg-emerald-100'
        }`}
      >
        WIS + Grade ({origemCounts.ambos})
      </button>
      <button
        type="button"
        onClick={() => toggleOrigem('SO_CRONOGRAMA')}
        className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
          selectedOrigens.includes('SO_CRONOGRAMA')
            ? 'bg-indigo-600 text-white ring-1 ring-indigo-300'
            : isDark
              ? 'bg-indigo-950/70 border border-indigo-700/70 text-indigo-300 hover:bg-indigo-900/70'
              : 'bg-indigo-50 border border-indigo-200 text-indigo-800 hover:bg-indigo-100'
        }`}
        title="Cargas lançadas no Cronograma (GRADE_V1) que ainda não entraram no WIS"
      >
        Aguard. WIS ({origemCounts.soCrono})
      </button>
      <button
        type="button"
        onClick={() => toggleOrigem('SEM_GRADE')}
        className={`px-2 py-1 rounded-lg text-[10px] font-bold transition-all cursor-pointer ${
          selectedOrigens.includes('SEM_GRADE')
            ? 'bg-amber-500 text-slate-950 ring-1 ring-amber-200'
            : isDark
              ? 'bg-amber-950/70 border border-amber-700/70 text-amber-300 hover:bg-amber-900/70'
              : 'bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100'
        }`}
        title="Cargas que já estão no WIS mas ainda não foram lançadas no Cronograma (GRADE_V1)"
      >
        Sem Grade ({origemCounts.semGrade})
      </button>
    </div>
  )

  const flaggedReleaseCount = useMemo(() => {
    let count = 0
    for (const r of filteredRows) {
      if (evaluateLiberacaoSaidaAlert(r, releaseRules).flagged) count++
    }
    return count
  }, [filteredRows, releaseRules])

  const activeReleaseRuleSummary = useMemo(() => {
    const parts: string[] = []
    ;(['1º', '2º', '3º'] as ShiftRuleKey[]).forEach(k => {
      const rule = releaseRules.shifts[k]
      if (rule?.enabled) parts.push(`${k}>${rule.limitTime}`)
    })
    return parts.join(' • ')
  }, [releaseRules])

  const handleSaveReleaseRules = async () => {
    setSavingReleaseRules(true)
    try {
      const saved = await saveLiberacaoSaidaRules(draftReleaseRules)
      setReleaseRules(saved)
      setDraftReleaseRules(saved)
      setShowReleaseRulesModal(false)
    } finally {
      setSavingReleaseRules(false)
    }
  }

  const openPedidosModalForRows = useCallback(
    (targetRows: CheckInGroupRow[], title: string, baseSubtitle: string) => {
      if (targetRows.length === 0) return
      const activePrazos = selectedPrazoBuckets
      const hasPrazoFilter = activePrazos.length > 0
      const targetIdToDestino = new Map<string, string>()
      const targetIdToLibSaida = new Map<string, string>()
      const cronoOnlyIds = new Set<string>()
      const rawRowIds = new Set<string>()

      for (const tr of targetRows) {
        const ids = extractCargaIds(tr.idCargaPcp)
        for (const id of ids) {
          rawRowIds.add(id)
          targetIdToDestino.set(id, tr.destino)
          targetIdToLibSaida.set(id, tr.liberacaoSaida)
          if (tr.origemStatus === 'SO_CRONOGRAMA') {
            cronoOnlyIds.add(id)
          }
        }
      }

      const detailRows: PedidoDetailRow[] = []

      // 1) Itens do WIS
      for (const r of dataset?.rows || []) {
        const cid = normalizeId(r.ID_CARGA_PCP || r.CD_CARGA)
        if (!cid || !rawRowIds.has(cid)) continue

        const modalRaw = String(r.DS_MODAL_FRETE ?? '').trim()
        const modalNorm = modalRaw
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toUpperCase()
        const destino =
          modalNorm === 'REFAT TRANSFERENCIA' ||
          modalNorm === 'ESTORNO FILIAL' ||
          modalNorm === 'AUDITORIA INVENTARIO'
            ? 'Reversa DQS'
            : targetIdToDestino.get(cid) || '-'

        const dtEntRaw = formatDateFromRaw(r.DT_ENTREGA)
        const isVenda = destino !== 'Reversa DQS' && isVendaModal(modalNorm)
        const prazoBucket =
          isVenda && /^\d{2}\/\d{2}\/\d{4}$/.test(dtEntRaw)
            ? getPrazoVendasBucket(dtEntRaw, targetIdToLibSaida.get(cid))
            : '-'

        if (hasPrazoFilter && !activePrazos.includes(prazoBucket)) continue

        detailRows.push({
          source: 'WIS',
          idCarga: cid,
          destino,
          pedido: String(r.NU_PEDIDO_ORIGEM || r.NU_PEDIDO || '').trim() || '-',
          modal: modalRaw || '-',
          prazo: /^\d{2}\/\d{2}\/\d{4}$/.test(dtEntRaw) ? dtEntRaw : '-',
          prazoBucket,
          produtoCodigo: String(r.CD_PRODUTO || '').trim(),
          produtoDesc: String(r.DS_PRODUTO || '').trim(),
          qntProduto: Number(r.QT_PRODUTO || 0) || 0,
          qntSeparado: Number(r.QT_SEPARADO || 0) || 0,
          qntConferido: Number(r.QT_CONFERIDO || 0) || 0,
          nuNota: String(r.NU_NOTA ?? '').trim(),
          cubagem: Number(r.CUBAGEM || 0) || 0,
          cdPorta: String(r.CD_PORTA ?? '').trim(),
          funcionario: String(r.NM_FUNCIONARIO || '').trim(),
          situacao: String(r.DS_SITUACAO || '').trim(),
        })
      }

      // 2) Fallback da API PCP para cargas AGUARD. WIS
      for (const cid of cronoOnlyIds) {
        const orders = apiOrdersByCarga.get(cid)
        if (!orders) continue
        for (const o of orders) {
          const dtBr = formatDateFromRaw(o.data_entrega)
          const isVenda = isVendaApiOrder(o)
          const prazoBucket =
            isVenda && /^\d{2}\/\d{2}\/\d{4}$/.test(dtBr)
              ? getPrazoVendasBucket(dtBr, targetIdToLibSaida.get(cid))
              : '-'

          if (hasPrazoFilter && !activePrazos.includes(prazoBucket)) continue

          detailRows.push({
            source: 'API_PCP',
            idCarga: cid,
            destino: targetIdToDestino.get(cid) || o.filial_destino || '-',
            pedido: String(o.pedido || '').trim() || '-',
            modal: String(o.modalidade || '').trim() || '-',
            prazo: /^\d{2}\/\d{2}\/\d{4}$/.test(dtBr) ? dtBr : '-',
            prazoBucket,
            produtoCodigo: '',
            produtoDesc: '',
            qntProduto: Number(o.pecas || 0) || 0,
            qntSeparado: 0,
            qntConferido: 0,
            nuNota: '',
            cubagem: Number(o.cubagem || 0) || 0,
            cdPorta: '-',
            funcionario: '',
            situacao: 'Aguard. WIS',
          })
        }
      }

      const subtitleParts = [baseSubtitle]
      if (hasPrazoFilter) subtitleParts.push(`Prazo: ${activePrazos.join(', ')}`)

      setPedidosModal({
        open: true,
        title,
        subtitle: subtitleParts.filter(Boolean).join(' • '),
        rows: detailRows,
      })
    },
    [dataset, apiOrdersByCarga, selectedPrazoBuckets]
  )

  const openPerformanceModalForRow = useCallback(
    (targetRow: CheckInGroupRow) => {
      const targetIds = new Set(extractCargaIds(targetRow.idCargaPcp))
      if (targetIds.size === 0) return

      let sepStartMs: number | null = null
      let sepEndMs: number | null = null
      let sepPieces = 0
      let sepCubagem = 0
      let sepHasConvoc = false
      let valStartMs: number | null = null
      let valEndMs: number | null = null
      let valPieces = 0
      let valCubagem = 0
      let valHasConvoc = false
      let nfStartMs: number | null = null
      let nfEndMs: number | null = null
      const nfSet = new Set<string>()
      let totalRows = 0

      const opMap = new Map<
        string,
        {
          activity: 'Separação' | 'Validação'
          code: string
          name: string
          startMs: number | null
          endMs: number | null
          pieces: number
          cubagem: number
          items: number
        }
      >()

      for (const r of dataset?.rows || []) {
        const cid = normalizeId(r.ID_CARGA_PCP || r.CD_CARGA)
        if (!cid || !targetIds.has(cid)) continue
        totalRows++

        const qtSepRaw = r.QT_SEPARADO
        const qtSep =
          qtSepRaw !== '' && qtSepRaw !== null && qtSepRaw !== undefined && Number.isFinite(Number(qtSepRaw))
            ? Number(qtSepRaw)
            : 0
        const qtConf = Number(r.QT_CONFERIDO || 0) || 0
        const cub = Number(r.CUBAGEM || 0) || 0

        const sConvoc = parseWisTimestampMs(r.DT_CONVOCACAO)
        if (sConvoc !== null) sepHasConvoc = true
        const sStart = sConvoc ?? parseWisTimestampMs(r.DT_ACEITE) ?? parseWisTimestampMs(r.DT_SEPARACAO)
        const sEnd = parseWisTimestampMs(r.DT_CONCLUSAO) ?? parseWisTimestampMs(r.DT_SEPARACAO)

        if (sStart !== null && (sepStartMs === null || sStart < sepStartMs)) sepStartMs = sStart
        if (sEnd !== null && (sepEndMs === null || sEnd > sepEndMs)) sepEndMs = sEnd
        sepPieces += qtSep
        if (qtSep > 0) sepCubagem += cub

        const vConvoc = parseWisTimestampMs(r.DT_CONVOCACAO_2)
        if (vConvoc !== null) valHasConvoc = true
        const vStart =
          vConvoc ?? parseWisTimestampMs(r.DT_ACEITE_2) ?? parseWisTimestampMs(r.DT_INICIO_DISTRIBUICAO)
        const vEnd = parseWisTimestampMs(r.DT_CONCLUSAO_2) ?? parseWisTimestampMs(r.DT_DISTRIBUICAO)

        if (vStart !== null && (valStartMs === null || vStart < valStartMs)) valStartMs = vStart
        if (vEnd !== null && (valEndMs === null || vEnd > valEndMs)) valEndMs = vEnd
        valPieces += qtConf
        if (qtConf > 0) valCubagem += cub

        const nuNota = String(r.NU_NOTA ?? '').trim()
        if (nuNota) nfSet.add(nuNota)
        const nfMs = parseWisTimestampMs(r.DT_NOTA_FISCAL)
        if (nfMs !== null) {
          if (nfStartMs === null || nfMs < nfStartMs) nfStartMs = nfMs
          if (nfEndMs === null || nfMs > nfEndMs) nfEndMs = nfMs
        }

        // Operador Separação
        const sepCode = String(r.CD_FUNCIONARIO ?? '').trim()
        const sepName = String(r.NM_FUNCIONARIO ?? '').trim()
        if (sepCode || sepName || sStart !== null || sEnd !== null) {
          const opKey = `SEP|${sepCode || sepName || 'SEM_ID'}`
          let op = opMap.get(opKey)
          if (!op) {
            op = {
              activity: 'Separação',
              code: sepCode,
              name: sepName || (sepCode ? `Func. ${sepCode}` : 'Não identificado'),
              startMs: null,
              endMs: null,
              pieces: 0,
              cubagem: 0,
              items: 0,
            }
            opMap.set(opKey, op)
          }
          if (sStart !== null && (op.startMs === null || sStart < op.startMs)) op.startMs = sStart
          if (sEnd !== null && (op.endMs === null || sEnd > op.endMs)) op.endMs = sEnd
          op.pieces += qtSep
          if (qtSep > 0) op.cubagem += cub
          op.items++
        }

        // Operador Validação
        const valCode = String(r.CD_FUNCIONARIO_2 ?? '').trim()
        const valName = String(r.NM_FUNCIONARIO_2 ?? '').trim()
        if (valCode || valName || vStart !== null || vEnd !== null) {
          const opKey = `VAL|${valCode || valName || 'SEM_ID'}`
          let op = opMap.get(opKey)
          if (!op) {
            op = {
              activity: 'Validação',
              code: valCode,
              name: valName || (valCode ? `Func. ${valCode}` : 'Não identificado'),
              startMs: null,
              endMs: null,
              pieces: 0,
              cubagem: 0,
              items: 0,
            }
            opMap.set(opKey, op)
          }
          if (vStart !== null && (op.startMs === null || vStart < op.startMs)) op.startMs = vStart
          if (vEnd !== null && (op.endMs === null || vEnd > op.endMs)) op.endMs = vEnd
          op.pieces += qtConf
          if (qtConf > 0) op.cubagem += cub
          op.items++
        }
      }

      const sepDurationMs =
        sepStartMs !== null && sepEndMs !== null && sepEndMs >= sepStartMs ? sepEndMs - sepStartMs : null
      const valDurationMs =
        valStartMs !== null && valEndMs !== null && valEndMs >= valStartMs ? valEndMs - valStartMs : null
      const overallEnd = valEndMs ?? sepEndMs
      const endToEndDurationMs =
        sepStartMs !== null && overallEnd !== null && overallEnd >= sepStartMs
          ? overallEnd - sepStartMs
          : null

      const operators: OperatorPerformanceRow[] = Array.from(opMap.entries())
        .map(([key, op]) => ({
          key,
          ...op,
          durationMs:
            op.startMs !== null && op.endMs !== null && op.endMs >= op.startMs ? op.endMs - op.startMs : null,
        }))
        .sort((a, b) => {
          if (a.activity !== b.activity) return a.activity === 'Separação' ? -1 : 1
          return (b.pieces || 0) - (a.pieces || 0)
        })

      setPerfModal({
        open: true,
        detail: {
          idCargaPcp: targetRow.idCargaPcp,
          destino: targetRow.destino,
          transportador: targetRow.transportador,
          dataCheckin: targetRow.dataCheckin,
          turno: targetRow.turno,
          embarque: targetRow.embarque,
          sepStartMs,
          sepEndMs,
          sepDurationMs,
          sepPieces,
          sepCubagem,
          sepStartSource: sepHasConvoc ? 'DT_CONVOCACAO' : 'DT_ACEITE / DT_SEPARACAO',
          valStartMs,
          valEndMs,
          valDurationMs,
          valPieces,
          valCubagem,
          valStartSource: valHasConvoc ? 'DT_CONVOCACAO_2' : 'DT_ACEITE_2 / DT_INICIO_DIST.',
          endToEndDurationMs,
          nfStartMs,
          nfEndMs,
          nfCount: nfSet.size,
          totalRows,
          operators,
        },
      })
    },
    [dataset]
  )

  const releaseRulesButtonNode = (
    <button
      type="button"
      onClick={() => {
        setDraftReleaseRules(releaseRules)
        setShowReleaseRulesModal(true)
      }}
      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 border transition-all cursor-pointer ${
        flaggedReleaseCount > 0
          ? isDark
            ? 'bg-rose-950/70 border-rose-500/60 text-rose-200 hover:bg-rose-900/70'
            : 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100'
          : isDark
            ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
      }`}
      title="Configurar regra de sinalização de Liberação de Saída por turno"
    >
      <Clock size={13} className={flaggedReleaseCount > 0 ? 'text-rose-500' : isDark ? 'text-sky-400' : 'text-blue-600'} />
      <span>Regra Saída</span>
      {activeReleaseRuleSummary && (
        <span
          className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
            isDark ? 'bg-slate-900/80 text-slate-300' : 'bg-slate-100 text-slate-600'
          }`}
        >
          {activeReleaseRuleSummary}
        </span>
      )}
      {flaggedReleaseCount > 0 && (
        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono font-black bg-rose-600 text-white">
          {flaggedReleaseCount}
        </span>
      )}
    </button>
  )

  return (
    <div className={wrapperClass}>
      {!isFullscreen && gradeSlotEl && createPortal(gradeControlsNode, gradeSlotEl)}
      {!isFullscreen && wisSlotEl && createPortal(wisControlsNode, wisSlotEl)}
      {!isFullscreen && ruleSlotEl && createPortal(releaseRulesButtonNode, ruleSlotEl)}
      {/* BANNER SUPERIOR CHECK-IN 994 (ESPELHO DO EXCEL MAGALOG) */}
      <div
        className={`rounded-2xl border shadow-2xs overflow-visible transition-colors ${
          isDark ? 'bg-[#0f172a] border-slate-700/80' : 'bg-white border-slate-200'
        }`}
      >
        {/* Faixa Arco-íris Magalu/Magalog */}
        <div className="h-1.5 rounded-t-2xl bg-gradient-to-r from-amber-400 via-rose-500 via-50% to-sky-500" />

        <div className="p-3 grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
          {/* BLOCO KPI ESQUERDO (2x3 igual Excel) */}
          <div
            className={`xl:col-span-3 grid grid-cols-3 border rounded-xl overflow-hidden text-center shadow-2xs ${
              isDark ? 'border-slate-600' : 'border-slate-400'
            }`}
          >
            {/* Linha 1: Peças */}
            <div
              className={`border-b border-r px-2 py-2 flex flex-col justify-center ${
                isDark
                  ? 'bg-[#162033] border-slate-600'
                  : 'bg-slate-200/80 border-slate-400'
              }`}
            >
              <span
                className={`text-xs font-bold italic leading-none ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                Pçs
              </span>
              <span
                className={`text-2xl font-black leading-tight mt-0.5 tabular-nums ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                {fmtInt(totals.qntProduto)}
              </span>
            </div>
            <div
              className={`border-b border-r px-2 py-2 flex flex-col justify-center text-white ${
                isDark ? 'bg-[#b91c1c] border-slate-600' : 'bg-[#c00000] border-slate-400'
              }`}
            >
              <span className="text-xs font-bold italic text-rose-100 leading-none">Pçs Pendentes</span>
              <span className="text-2xl font-black leading-tight mt-0.5 tabular-nums">
                {fmtInt(totals.pcsPendentes)}
              </span>
            </div>
            <div
              className={`border-b px-2 py-2 flex items-center justify-center ${
                isDark
                  ? 'bg-[#162033] border-slate-600'
                  : 'bg-slate-200/80 border-slate-400'
              }`}
            >
              <span
                className={`text-2xl font-black tabular-nums ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                {fmtDec(totals.pctPcs, 1)}%
              </span>
            </div>

            {/* Linha 2: m³ */}
            <div
              className={`border-r px-2 py-2 flex flex-col justify-center ${
                isDark
                  ? 'bg-[#162033] border-slate-600'
                  : 'bg-slate-200/80 border-slate-400'
              }`}
            >
              <span
                className={`text-xs font-bold italic leading-none ${
                  isDark ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                m³
              </span>
              <span
                className={`text-2xl font-black leading-tight mt-0.5 tabular-nums ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                {fmtInt(totals.qntM3)}
              </span>
            </div>
            <div
              className={`border-r px-2 py-2 flex flex-col justify-center text-white ${
                isDark ? 'bg-[#b91c1c] border-slate-600' : 'bg-[#c00000] border-slate-400'
              }`}
            >
              <span className="text-xs font-bold italic text-rose-100 leading-none">M³ Pendentes</span>
              <span className="text-2xl font-black leading-tight mt-0.5 tabular-nums">
                {fmtDec(totals.m3Pendentes, 2)}
              </span>
            </div>
            <div
              className={`px-2 py-2 flex items-center justify-center ${
                isDark ? 'bg-[#162033]' : 'bg-slate-200/80'
              }`}
            >
              <span
                className={`text-2xl font-black tabular-nums ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                {fmtDec(totals.pctM3, 1)}%
              </span>
            </div>
          </div>

          {/* BLOCO CENTRAL: ESQUERDA (TÍTULO + ESCALA EMBARQUE) | DIREITA (CARDS STATUS COMANDA) */}
          <div className="xl:col-span-6 grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-stretch">
            {/* COLUNA ESQUERDA: TÍTULO CHECK-IN 994 + ESCALA - EMBARQUE */}
            <div className="lg:col-span-6 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1
                    className={`text-2xl sm:text-3xl font-black italic tracking-tight leading-none ${
                      isDark ? 'text-sky-300' : 'text-[#1e4e79]'
                    }`}
                  >
                    Check-in 994
                  </h1>
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                      isDark
                        ? 'bg-slate-800 border-slate-700 text-slate-200'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                  >
                    {filteredRows.length} carga(s)
                  </span>
                </div>

                {(isFullscreen || !gradeSlotEl) && gradeControlsNode}
                {(isFullscreen || !wisSlotEl) && (
                  <div className="flex items-center gap-1.5 flex-wrap">{wisControlsNode}</div>
                )}
              </div>

              <div
                className={`border rounded-xl px-2 py-1.5 space-y-1 flex-1 flex flex-col justify-center ${
                  isDark ? 'bg-[#111c30] border-slate-700/80' : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[10px] font-bold flex items-center gap-1 uppercase tracking-wider ${
                      isDark ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    <CalendarDays size={11} />
                    Prazos Vendas (Pedidos)
                  </span>
                  {selectedPrazoBuckets.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedPrazoBuckets([])}
                      className="text-[10px] font-bold text-sky-400 hover:underline cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {PRAZO_VENDAS_BUCKETS.map(bkt => {
                    const cnt = prazoBucketCounts[bkt] || 0
                    const active = selectedPrazoBuckets.includes(bkt)
                    const hasSel = selectedPrazoBuckets.length > 0
                    const isVenc = bkt === 'Vencido'
                    const isD0 = bkt === 'D0'
                    const cardCls = active
                      ? isVenc
                        ? 'bg-rose-600 border-rose-300 text-white ring-1 ring-rose-300'
                        : isD0
                          ? 'bg-amber-400 border-amber-200 text-slate-950 ring-1 ring-amber-200'
                          : 'bg-sky-500 border-sky-200 text-slate-950 ring-1 ring-sky-200'
                      : isVenc
                        ? cnt > 0
                          ? isDark
                            ? 'bg-rose-950/75 border-rose-700/80 text-rose-200 hover:bg-rose-900/70'
                            : 'bg-rose-50 border-rose-300 text-rose-800 hover:bg-rose-100'
                          : isDark
                            ? 'bg-slate-900/60 border-slate-800 text-slate-500'
                            : 'bg-white border-slate-200 text-slate-400'
                        : isD0
                          ? cnt > 0
                            ? isDark
                              ? 'bg-amber-950/70 border-amber-700/80 text-amber-200 hover:bg-amber-900/70'
                              : 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                            : isDark
                              ? 'bg-slate-900/60 border-slate-800 text-slate-500'
                              : 'bg-white border-slate-200 text-slate-400'
                          : cnt > 0
                            ? isDark
                              ? 'bg-slate-800/90 border-slate-700 text-slate-100 hover:bg-slate-700'
                              : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                            : isDark
                              ? 'bg-slate-900/60 border-slate-800 text-slate-500'
                              : 'bg-white border-slate-200 text-slate-400'

                    return (
                      <button
                        key={bkt}
                        type="button"
                        onClick={() => togglePrazoBucket(bkt)}
                        className={`px-1 py-1 rounded-lg border flex flex-col items-center justify-center transition-all cursor-pointer leading-tight ${cardCls} ${
                          hasSel && !active ? 'opacity-45 hover:opacity-90' : ''
                        }`}
                        title={`${bkt}: ${cnt} pedido(s) de Vendas — clique para filtrar (múltipla seleção)`}
                      >
                        <span className="text-[9px] font-black uppercase tracking-tight leading-none">
                          {bkt === 'Vencido' ? 'Venc.' : bkt}
                        </span>
                        <span className="text-[12px] font-black font-mono tabular-nums leading-tight mt-0.5">
                          {cnt}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* COLUNA DIREITA: CARDS DE STATUS DA COMANDA (MÚLTIPLA SELEÇÃO) */}
            <div className="lg:col-span-6 flex items-stretch gap-1.5 overflow-x-auto">
              {comandaStatusList.map(({ status, count }) => {
                const active = selectedComandaStatuses.includes(status)
                const hasSelection = selectedComandaStatuses.length > 0
                const pct = origemCounts.all > 0 ? Math.round((count / origemCounts.all) * 100) : 0
                const up = status.toUpperCase()
                const isLib = up.includes('LIBERADO')
                const isCancel = up.includes('CANCEL')
                const isSem = up === 'SEM COMANDA'

                const cardStyle = active
                  ? isLib
                    ? 'bg-emerald-600 border-emerald-300 text-white ring-2 ring-emerald-400/70 shadow-md'
                    : isCancel
                      ? 'bg-rose-600 border-rose-300 text-white ring-2 ring-rose-400/70 shadow-md'
                      : isSem
                        ? 'bg-slate-600 border-slate-300 text-white ring-2 ring-slate-400/70 shadow-md'
                        : 'bg-amber-500 border-amber-200 text-slate-950 ring-2 ring-amber-300/80 shadow-md'
                  : isLib
                    ? isDark
                      ? 'bg-emerald-950/55 border-emerald-700/70 text-emerald-200 hover:bg-emerald-900/60'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:bg-emerald-100'
                    : isCancel
                      ? isDark
                        ? 'bg-rose-950/55 border-rose-700/70 text-rose-200 hover:bg-rose-900/60'
                        : 'bg-rose-50 border-rose-200 text-rose-900 hover:bg-rose-100'
                      : isSem
                        ? isDark
                          ? 'bg-[#111c30] border-slate-700 text-slate-200 hover:bg-slate-800/80'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        : isDark
                          ? 'bg-amber-950/55 border-amber-700/70 text-amber-200 hover:bg-amber-900/60'
                          : 'bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100'

                const numColor = active
                  ? isLib || isCancel || isSem
                    ? 'text-white'
                    : 'text-slate-950'
                  : isLib
                    ? isDark
                      ? 'text-emerald-300'
                      : 'text-emerald-700'
                    : isCancel
                      ? isDark
                        ? 'text-rose-300'
                        : 'text-rose-700'
                      : isSem
                        ? isDark
                          ? 'text-white'
                          : 'text-slate-900'
                        : isDark
                          ? 'text-amber-300'
                          : 'text-amber-700'

                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => toggleComandaStatus(status)}
                    className={`flex-1 min-w-[74px] rounded-xl border px-2 py-2 flex flex-col items-center justify-between text-center transition-all cursor-pointer select-none ${cardStyle} ${
                      hasSelection && !active ? 'opacity-50 hover:opacity-90' : ''
                    }`}
                    title={`${status}: ${count} carga(s) (${pct}%) — clique para filtrar (múltipla seleção)`}
                  >
                    <span className="text-[10px] font-extrabold leading-tight line-clamp-2 w-full">
                      {status}
                    </span>
                    <span className={`text-2xl font-black leading-none tabular-nums my-1 ${numColor}`}>
                      {count}
                    </span>
                    <span className="text-[10px] font-bold opacity-75 tabular-nums leading-none">
                      {pct}%
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* BLOCO DIREITO: CHECK IN DATA + TURNO + TRANSPORTADOR + BUSCA */}
          <div
            className={`xl:col-span-3 flex flex-col justify-between gap-1.5 border rounded-xl p-2.5 ${
              isDark ? 'bg-[#111c30] border-slate-700/80' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center gap-1.5">
              <CalendarDays size={13} className={isDark ? 'text-slate-400 shrink-0' : 'text-slate-500 shrink-0'} />
              <select
                value={selectedDate}
                onChange={e => {
                  setSelectedDate(e.target.value)
                  setSelectedTurno('ALL')
                  setSelectedEmbarques([])
                }}
                className={`flex-1 min-w-0 px-2 py-1 rounded-lg border text-xs font-bold outline-none cursor-pointer ${
                  isDark
                    ? 'border-slate-600 bg-[#0b1220] text-slate-100 [color-scheme:dark]'
                    : 'border-slate-300 bg-white text-slate-800'
                }`}
                title="Data Check in"
              >
                <option value="ALL">Data: Todas ({availableDates.length})</option>
                {availableDates.map(d => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
              <select
                value={selectedTurno}
                onChange={e => {
                  setSelectedTurno(e.target.value)
                  setSelectedEmbarques([])
                }}
                className={`w-28 shrink-0 px-2 py-1 rounded-lg border text-xs font-bold outline-none cursor-pointer ${
                  isDark
                    ? 'border-slate-600 bg-[#0b1220] text-slate-100 [color-scheme:dark]'
                    : 'border-slate-300 bg-white text-slate-800'
                }`}
                title="Filtrar por Turno"
              >
                <option value="ALL">Turno: Todos</option>
                {availableTurnos.map(t => (
                  <option key={t} value={t}>Turno {t}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <Truck size={13} className={isDark ? 'text-slate-400 shrink-0' : 'text-slate-500 shrink-0'} />
              <select
                value={selectedTransportador}
                onChange={e => setSelectedTransportador(e.target.value)}
                className={`flex-1 min-w-0 px-2 py-1 rounded-lg border text-xs font-semibold outline-none cursor-pointer ${
                  isDark
                    ? 'border-slate-600 bg-[#0b1220] text-slate-100 [color-scheme:dark]'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <option value="ALL">Transportador: Todos ({availableTransportadores.length})</option>
                {availableTransportadores.map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            {/* Multi-seleção de Escala - Embarque */}
            <div className="relative flex items-center gap-1.5" ref={embarquePopoverRef}>
              <Clock size={13} className={isDark ? 'text-slate-400 shrink-0' : 'text-slate-500 shrink-0'} />
              <button
                type="button"
                onClick={() => setShowEmbarqueMenu(v => !v)}
                className={`flex-1 min-w-0 px-2 py-1 rounded-lg border text-xs font-semibold flex items-center justify-between gap-2 outline-none cursor-pointer ${
                  selectedEmbarques.length > 0
                    ? isDark
                      ? 'border-sky-500/70 bg-sky-950/60 text-sky-200'
                      : 'border-sky-400 bg-sky-50 text-sky-900'
                    : isDark
                      ? 'border-slate-600 bg-[#0b1220] text-slate-100'
                      : 'border-slate-300 bg-white text-slate-700'
                }`}
                title="Filtrar por um ou mais horários de embarque"
              >
                <span className="truncate">
                  {selectedEmbarques.length === 0
                    ? `Embarque: Todos (${availableEmbarques.length})`
                    : selectedEmbarques.length <= 2
                      ? `Embarque: ${selectedEmbarques.map(h => h.slice(0, 5)).join(', ')}`
                      : `Embarque: ${selectedEmbarques.length} selecionados`}
                </span>
                {selectedEmbarques.length > 0 && (
                  <span
                    onClick={e => {
                      e.stopPropagation()
                      setSelectedEmbarques([])
                    }}
                    className="text-[10px] font-bold text-rose-400 hover:underline shrink-0"
                  >
                    Limpar
                  </span>
                )}
              </button>

              {showEmbarqueMenu && (
                <div
                  className={`absolute left-0 right-0 top-full mt-1 border rounded-xl shadow-2xl p-2 z-50 max-h-60 overflow-y-auto space-y-1 ${
                    isDark
                      ? 'bg-[#0f172a] border-slate-700 text-slate-100'
                      : 'bg-white border-slate-200 text-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-500/20 text-[10px] font-bold">
                    <span className="uppercase tracking-wider opacity-70">Escala - Embarque</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedEmbarques(availableEmbarques)}
                        className="text-sky-500 hover:underline cursor-pointer"
                      >
                        Todos
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedEmbarques([])}
                        className="text-rose-500 hover:underline cursor-pointer"
                      >
                        Limpar
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1 pt-0.5">
                    {availableEmbarques.map(emb => {
                      const checked = selectedEmbarques.includes(emb)
                      return (
                        <label
                          key={emb}
                          className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-mono font-bold cursor-pointer transition-colors ${
                            checked
                              ? isDark
                                ? 'bg-sky-600/30 text-sky-200'
                                : 'bg-sky-100 text-sky-900'
                              : isDark
                                ? 'hover:bg-slate-800 text-slate-200'
                                : 'hover:bg-slate-100 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEmbarque(emb)}
                            className="w-3.5 h-3.5 rounded accent-sky-500 cursor-pointer"
                          />
                          <span>{emb}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="relative">
              <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                onPaste={e => {
                  const pasted = e.clipboardData.getData('text')
                  if (/[\r\n\t]/.test(pasted)) {
                    e.preventDefault()
                    const normalized = pasted
                      .split(/[\r\n\t]+/)
                      .map(s => s.trim())
                      .filter(Boolean)
                      .join(', ')
                    setSearchTerm(prev => (prev.trim() ? `${prev.trim()}, ${normalized}` : normalized))
                  }
                }}
                placeholder="Buscar carga, CD_CARGA, pedido (vírgula, Excel)..."
                title="Você pode buscar múltiplos IDs, destinos ou portas separados por vírgula, espaço ou colando uma coluna do Excel"
                className={`w-full pl-7 pr-6 py-1 rounded-lg border text-xs outline-none focus:border-sky-500 ${
                  isDark
                    ? 'border-slate-600 bg-[#0b1220] text-slate-100 placeholder:text-slate-500'
                    : 'border-slate-300 bg-white text-slate-800 placeholder:text-slate-400'
                }`}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* BARRA DE PROGRESSO / STATUS DO SYNC WIS50 */}
      {syncingWis && wisStatus && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-800">
            <Loader2 size={14} className="animate-spin text-blue-600 shrink-0" />
            <span>{wisStatus.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-28 h-2 bg-blue-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(5, wisStatus.progress || 10))}%` }}
              />
            </div>
            <span className="text-[11px] font-black text-blue-700 w-9 text-right">
              {wisStatus.progress || 0}%
            </span>
          </div>
        </div>
      )}

      {!syncingWis && wisStatus?.status === 'success' && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 flex items-center justify-between text-xs font-semibold text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
            <span>{wisStatus.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setWisStatus(null)}
            className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {wisError && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-2 flex items-center justify-between text-xs font-semibold text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle size={14} className="text-rose-600 shrink-0" />
            <span>{wisError}</span>
          </div>
          <button
            type="button"
            onClick={() => setWisError(null)}
            className="text-rose-600 hover:text-rose-800 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* TABELA PRINCIPAL CHECK-IN 994 */}
      <div
        className={`rounded-2xl border shadow-2xs overflow-hidden transition-colors ${
          isDark ? 'bg-[#0f172a] border-slate-700/80' : 'bg-white border-slate-200'
        }`}
      >
        {loading ? (
          <div className={`p-16 flex flex-col items-center justify-center gap-3 ${isDark ? 'text-slate-300' : 'text-slate-500'}`}>
            <Loader2 size={28} className={`animate-spin ${isDark ? 'text-sky-400' : 'text-[#1e4e79]'}`} />
            <span className="text-xs font-semibold">
              Cruzando Base WIS50 × Plano Cortado (PCP) × Cronograma...
            </span>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-16 flex flex-col items-center justify-center gap-2 text-center">
            <Database size={32} className={isDark ? 'text-slate-600' : 'text-slate-300'} />
            <p className={`text-sm font-bold ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
              {groupedRows.length === 0
                ? 'Nenhuma base do Check in Expedição carregada ainda'
                : 'Nenhuma carga encontrada para os filtros selecionados'}
            </p>
            <p className="text-xs text-slate-400 max-w-md">
              {groupedRows.length === 0
                ? 'Vá na Subpágina 4, selecione a faixa de datas e clique em "Atualizar do WIS" para alimentar o painel Check-in 994.'
                : 'Limpe os filtros de Escala, Data ou Transportador para visualizar todas as cargas.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[72vh] overflow-y-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead className="sticky top-0 z-10">
                {/* Linha de agrupamento superior ("Status") */}
                <tr>
                  <th
                    colSpan={3}
                    className={`text-[10px] font-black italic uppercase tracking-wider py-1 border text-center ${
                      isDark
                        ? 'bg-[#1e293b] text-slate-100 border-slate-600'
                        : 'bg-slate-200 text-slate-800 border-slate-400'
                    }`}
                  >
                    Status
                  </th>
                  <th
                    colSpan={hideExtraCols ? 14 : 20}
                    className={isDark ? 'bg-[#0b1220] border-b border-slate-700' : 'bg-slate-50 border-b border-slate-300'}
                  />
                </tr>

                {/* Cabeçalhos das colunas */}
                <tr>
                  {/* 3 colunas Status */}
                  <th
                    onClick={() => handleSort('pctSeparado')}
                    className={`text-white font-bold italic text-[10px] px-2 py-1.5 border text-center whitespace-nowrap cursor-pointer ${
                      isDark
                        ? 'bg-[#1e40af] border-slate-600 hover:bg-[#1d4ed8]'
                        : 'bg-[#4f81bd] border-slate-400 hover:bg-[#3e6ea8]'
                    }`}
                  >
                    Qnt Separado
                  </th>
                  <th
                    onClick={() => handleSort('pctValidada')}
                    className={`text-white font-bold italic text-[10px] px-2 py-1.5 border text-center whitespace-nowrap cursor-pointer ${
                      isDark
                        ? 'bg-[#1e40af] border-slate-600 hover:bg-[#1d4ed8]'
                        : 'bg-[#4f81bd] border-slate-400 hover:bg-[#3e6ea8]'
                    }`}
                  >
                    Qnt Validada
                  </th>
                  <th
                    onClick={() => handleSort('pctFaturada')}
                    className={`text-white font-bold italic text-[10px] px-2 py-1.5 border text-center whitespace-nowrap cursor-pointer ${
                      isDark
                        ? 'bg-[#1e40af] border-slate-600 hover:bg-[#1d4ed8]'
                        : 'bg-[#4f81bd] border-slate-400 hover:bg-[#3e6ea8]'
                    }`}
                  >
                    Qnt PÇS FAT
                  </th>

                  {/* Colunas da grade principal */}
                  {(
                    [
                      { key: 'dataCheckin', label: 'Data Check in', align: 'center' },
                      { key: 'turno', label: 'Turno', align: 'center' },
                      { key: 'embarque', label: 'Veículo no Pátio', align: 'center' },
                      { key: 'sepDurationMs', label: 'Tempo', align: 'center' },
                      { key: 'dataComanda', label: 'Data Comanda', align: 'center' },
                      { key: 'liberacaoSaida', label: 'Liberação de Saída', align: 'center' },
                      { key: 'statusComanda', label: 'Status da Comanda', align: 'center' },
                      { key: 'destino', label: 'Destino', align: 'left' },
                      { key: 'transportador', label: 'Transportador', align: 'left' },
                      { key: 'idCargaPcp', label: 'ID_CARGA_PCP', align: 'center' },
                      { key: 'cdPorta', label: 'CD_PORTA', align: 'center' },
                      { key: 'qntPedidos', label: 'QNT Pedidos', align: 'center' },
                      { key: 'qntProduto', label: 'QNT Produto', align: 'center' },
                      { key: 'qntSeparado', label: 'QNT Separado', align: 'center' },
                      { key: 'qntConferido', label: 'QNT Conferido', align: 'center' },
                      ...(!hideExtraCols
                        ? ([
                            { key: 'qntCancelado', label: 'QNT Cancelado', align: 'center', accent: 'text-yellow-300' },
                            { key: 'pcsFaturada', label: 'PÇS Faturada', align: 'center' },
                            { key: 'qntM3', label: 'QNT M³', align: 'center' },
                            { key: 'cubagemS', label: 'Cubagem S', align: 'center' },
                            { key: 'pcsAltoBaixo', label: 'PÇS_Alto_Baixo', align: 'center' },
                            { key: 'pctAltoBaixo', label: '%', align: 'center' },
                          ] as const)
                        : []),
                    ] as Array<{
                      key: keyof CheckInGroupRow
                      label: string
                      align: 'left' | 'center' | 'right'
                      accent?: string
                    }>
                  ).map(col => (
                    <th
                      key={col.key}
                      onClick={() => handleSort(col.key)}
                      className={`${
                        isDark
                          ? 'bg-[#0c1a33] border-slate-700 hover:bg-[#13284d]'
                          : 'bg-[#1f3864] border-slate-500/60 hover:bg-[#16294a]'
                      } ${col.accent || 'text-white'} font-bold italic text-[10px] px-2 py-1.5 border whitespace-nowrap cursor-pointer select-none ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        {col.label}
                        <ArrowUpDown
                          size={9}
                          className={sortCol === col.key ? 'text-amber-300' : 'text-slate-400/70'}
                        />
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {filteredRows.map(row => {
                  const rowBg = isDark
                    ? row.origemStatus === 'SO_CRONOGRAMA'
                      ? 'bg-indigo-950/60 hover:bg-indigo-900/60'
                      : row.origemStatus === 'SEM_GRADE'
                        ? 'bg-amber-950/45 hover:bg-amber-900/50'
                        : 'odd:bg-[#111c30] even:bg-[#0b1323] hover:bg-sky-950/70'
                    : row.origemStatus === 'SO_CRONOGRAMA'
                      ? 'bg-indigo-50/75 hover:bg-indigo-100/80'
                      : row.origemStatus === 'SEM_GRADE'
                        ? 'bg-amber-50/75 hover:bg-amber-100/80'
                        : 'odd:bg-[#edf2f8] even:bg-white hover:bg-blue-100/70'
                  const txtStrong = isDark ? 'text-white' : 'text-slate-900'
                  const txtMain = isDark ? 'text-slate-100' : 'text-slate-800'
                  const txtMuted = isDark ? 'text-slate-300' : 'text-slate-700'
                  return (
                  <tr
                    key={row.key}
                    className={`${rowBg} transition-colors`}
                  >
                    {/* 3 colunas Status com mapa de calor */}
                    <td
                      className={`px-2 py-1 text-center border ${statusBorder} whitespace-nowrap tabular-nums ${getHeatmapClass(row.pctSeparado)}`}
                    >
                      {Math.round(row.pctSeparado)}%
                    </td>
                    <td
                      className={`px-2 py-1 text-center border ${statusBorder} whitespace-nowrap tabular-nums ${getHeatmapClass(row.pctValidada)}`}
                    >
                      {Math.round(row.pctValidada)}%
                    </td>
                    <td
                      className={`px-2 py-1 text-center border ${statusBorder} whitespace-nowrap tabular-nums ${getHeatmapClass(row.pctFaturada)}`}
                    >
                      {Math.round(row.pctFaturada)}%
                    </td>

                    {/* Dados da carga */}
                    <td className={`px-2 py-1 text-center font-semibold ${txtMain} border ${cellBorder} whitespace-nowrap`}>
                      {row.dataCheckin}
                    </td>
                    <td className={`px-2 py-1 text-center font-bold ${txtMuted} border ${cellBorder} whitespace-nowrap`}>
                      {row.turno}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono font-semibold ${txtMuted} border ${cellBorder} whitespace-nowrap`}>
                      {row.embarque}
                    </td>
                    <td className={`px-2 py-1 text-center border ${cellBorder} whitespace-nowrap`}>
                      {row.sepStartMs !== null || row.valStartMs !== null ? (
                        <button
                          type="button"
                          onClick={() => openPerformanceModalForRow(row)}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-mono font-bold transition-colors cursor-pointer ${
                            isDark
                              ? 'bg-sky-500/15 border-sky-500/40 text-sky-300 hover:bg-sky-500/30'
                              : 'bg-sky-50 border-sky-200 text-sky-800 hover:bg-sky-100'
                          }`}
                          title="Clique para ver o detalhamento de início/fim da separação, validação e operadores"
                        >
                          <Clock size={11} className="shrink-0" />
                          <span>{formatDurationCompact(row.sepDurationMs ?? row.valDurationMs)}</span>
                        </button>
                      ) : (
                        <span className={txtMuted}>-</span>
                      )}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono text-[10px] ${txtMuted} border ${cellBorder} whitespace-nowrap`}>
                      {row.dataComanda}
                    </td>
                    <td
                      className={`px-2 py-1 text-center font-mono text-[10px] border ${cellBorder} whitespace-nowrap ${(() => {
                        const al = evaluateLiberacaoSaidaAlert(row, releaseRules)
                        if (!al.flagged) return txtMuted
                        return isDark
                          ? 'bg-rose-950/80 text-rose-300 font-bold'
                          : 'bg-rose-50 text-rose-700 font-bold'
                      })()}`}
                      title={evaluateLiberacaoSaidaAlert(row, releaseRules).reason || undefined}
                    >
                      {(() => {
                        const al = evaluateLiberacaoSaidaAlert(row, releaseRules)
                        if (!al.flagged) return row.liberacaoSaida
                        return (
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border ${
                              isDark
                                ? 'bg-rose-500/20 border-rose-500/50 text-rose-200'
                                : 'bg-rose-100 border-rose-300 text-rose-800'
                            }`}
                          >
                            <AlertTriangle size={11} className="shrink-0 text-rose-500" />
                            {row.liberacaoSaida}
                          </span>
                        )
                      })()}
                    </td>
                    <td className={`px-2 py-1 text-center border ${cellBorder} whitespace-nowrap`}>
                      {row.statusComanda === '-' ? (
                        <span className={txtMuted}>-</span>
                      ) : row.statusComanda.toLowerCase().includes('liberado') ? (
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            isDark
                              ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                              : 'bg-emerald-100 border border-emerald-300 text-emerald-800'
                          }`}
                        >
                          {row.statusComanda}
                        </span>
                      ) : (
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            isDark
                              ? 'bg-amber-500/20 border border-amber-500/40 text-amber-300'
                              : 'bg-amber-100 border border-amber-300 text-amber-800'
                          }`}
                        >
                          {row.statusComanda}
                        </span>
                      )}
                    </td>
                    <td
                      className={`px-2 py-1 text-left font-bold ${txtStrong} border ${cellBorder} whitespace-nowrap max-w-[230px] truncate`}
                      title={row.destino}
                    >
                      {row.destino}
                    </td>
                    <td
                      className={`px-2 py-1 text-left font-medium ${txtMuted} border ${cellBorder} whitespace-nowrap max-w-[160px] truncate`}
                      title={row.transportador}
                    >
                      {row.transportador}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono font-semibold ${txtMain} border ${cellBorder} whitespace-nowrap`}>
                      <div className="inline-flex items-center gap-1.5">
                        <span>{row.idCargaPcp}</span>
                        {row.origemStatus === 'SO_CRONOGRAMA' && (
                          <span
                            className="px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9px] font-sans font-bold uppercase tracking-tight"
                            title="Lançado na Grade/Cronograma, aguardando entrada no WIS50"
                          >
                            Aguard. WIS
                          </span>
                        )}
                        {row.origemStatus === 'SEM_GRADE' && (
                          <span
                            className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[9px] font-sans font-bold uppercase tracking-tight"
                            title="Presente no WIS50, ainda não lançado na Grade/Cronograma"
                          >
                            Sem Grade
                          </span>
                        )}
                      </div>
                    </td>
                    <td className={`px-2 py-1 text-center font-mono ${txtMuted} border ${cellBorder} whitespace-nowrap`}>
                      {row.cdPorta}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono font-bold ${txtMain} border ${cellBorder} whitespace-nowrap tabular-nums`}>
                      {row.qntPedidos > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            openPedidosModalForRows(
                              [row],
                              `Pedidos da Carga ${row.idCargaPcp}`,
                              `${row.destino} • ${row.transportador} • ${row.dataCheckin}`
                            )
                          }
                          className={`underline decoration-dotted underline-offset-2 font-mono font-bold cursor-pointer transition-colors ${
                            isDark
                              ? 'text-sky-300 hover:text-sky-200'
                              : 'text-blue-700 hover:text-blue-900'
                          }`}
                          title="Clique para ver os detalhes dos pedidos desta carga"
                        >
                          {fmtInt(row.qntPedidos)}
                        </button>
                      ) : (
                        ''
                      )}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono font-bold ${txtStrong} border ${cellBorder} whitespace-nowrap tabular-nums`}>
                      {fmtInt(row.qntProduto)}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono font-semibold ${txtMain} border ${cellBorder} whitespace-nowrap tabular-nums`}>
                      {row.qntSeparado > 0 ? fmtInt(row.qntSeparado) : ''}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono font-semibold ${txtMain} border ${cellBorder} whitespace-nowrap tabular-nums`}>
                      {row.qntConferido > 0 ? fmtInt(row.qntConferido) : ''}
                    </td>
                    {!hideExtraCols && (
                      <>
                        <td className={`px-2 py-1 text-center font-mono font-semibold ${row.qntCancelado > 0 && isDark ? 'text-amber-300' : txtMain} border ${cellBorder} whitespace-nowrap tabular-nums`}>
                          {fmtInt(row.qntCancelado)}
                        </td>
                        <td className={`px-2 py-1 text-center font-mono font-semibold ${txtMain} border ${cellBorder} whitespace-nowrap tabular-nums`}>
                          {row.pcsFaturada > 0 ? fmtInt(row.pcsFaturada) : ''}
                        </td>
                        <td className={`px-2 py-1 text-center font-mono ${txtMain} border ${cellBorder} whitespace-nowrap tabular-nums`}>
                          {fmtDec(row.qntM3, 1)}
                        </td>
                        <td className={`px-2 py-1 text-center font-mono ${txtMain} border ${cellBorder} whitespace-nowrap tabular-nums`}>
                          {fmtDec(row.cubagemS, 1)}
                        </td>
                        <td className={`px-2 py-1 text-center font-mono font-semibold ${txtMain} border ${cellBorder} whitespace-nowrap tabular-nums`}>
                          {fmtInt(row.pcsAltoBaixo)}
                        </td>
                        <td className={`px-2 py-1 text-center font-mono font-semibold ${txtMain} border ${cellBorder} whitespace-nowrap tabular-nums`}>
                          {Math.round(row.pctAltoBaixo)}%
                        </td>
                      </>
                    )}
                  </tr>
                  )
                })}
              </tbody>

              {/* RODAPÉ TOTAL GERAL */}
              <tfoot className="sticky bottom-0 z-10">
                <tr className={`${isDark ? 'bg-[#0c1a33]' : 'bg-[#1f3864]'} text-white font-black text-[11px]`}>
                  <td
                    className={`px-2 py-1.5 text-center border border-slate-400 tabular-nums ${getHeatmapClass(totals.pctPcs)}`}
                  >
                    {Math.round(totals.pctPcs)}%
                  </td>
                  <td
                    className={`px-2 py-1.5 text-center border border-slate-400 tabular-nums ${getHeatmapClass(totals.pctValidada)}`}
                  >
                    {Math.round(totals.pctValidada)}%
                  </td>
                  <td
                    className={`px-2 py-1.5 text-center border border-slate-400 tabular-nums ${getHeatmapClass(totals.pctFaturada)}`}
                  >
                    {Math.round(totals.pctFaturada)}%
                  </td>
                  <td colSpan={11} className="px-2.5 py-1.5 text-left uppercase tracking-wider border border-slate-500/60">
                    Total Geral ({filteredRows.length} cargas)
                  </td>
                  <td className="px-2 py-1.5 text-center font-mono border border-slate-500/60 tabular-nums">
                    {totals.qntPedidos > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          openPedidosModalForRows(
                            filteredRows,
                            `Todos os Pedidos Filtrados (${filteredRows.length} cargas)`,
                            searchTerm.trim()
                              ? `Busca: ${searchTerm.trim()}`
                              : selectedDate !== 'ALL'
                                ? `Data: ${selectedDate}`
                                : 'Todas as datas exibidas'
                          )
                        }
                        className="underline decoration-dotted underline-offset-2 text-sky-300 hover:text-white font-mono font-bold cursor-pointer transition-colors"
                        title="Clique para ver os detalhes de todos os pedidos filtrados"
                      >
                        {fmtInt(totals.qntPedidos)}
                      </button>
                    ) : (
                      fmtInt(totals.qntPedidos)
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-center font-mono border border-slate-500/60 tabular-nums">
                    {fmtInt(totals.qntProduto)}
                  </td>
                  <td className="px-2 py-1.5 text-center font-mono border border-slate-500/60 tabular-nums">
                    {fmtInt(totals.qntSeparado)}
                  </td>
                  <td className="px-2 py-1.5 text-center font-mono border border-slate-500/60 tabular-nums">
                    {fmtInt(totals.qntConferido)}
                  </td>
                  {!hideExtraCols && (
                    <>
                      <td className="px-2 py-1.5 text-center font-mono text-yellow-300 border border-slate-500/60 tabular-nums">
                        {fmtInt(totals.qntCancelado)}
                      </td>
                      <td className="px-2 py-1.5 text-center font-mono border border-slate-500/60 tabular-nums">
                        {fmtInt(totals.pcsFaturada)}
                      </td>
                      <td className="px-2 py-1.5 text-center font-mono border border-slate-500/60 tabular-nums">
                        {fmtDec(totals.qntM3, 1)}
                      </td>
                      <td className="px-2 py-1.5 text-center font-mono border border-slate-500/60 tabular-nums">
                        {fmtDec(totals.cubagemS, 1)}
                      </td>
                      <td className="px-2 py-1.5 text-center font-mono border border-slate-500/60 tabular-nums">
                        {fmtInt(totals.pcsAltoBaixo)}
                      </td>
                      <td className="px-2 py-1.5 text-center font-mono border border-slate-500/60 tabular-nums">
                        {Math.round(totals.pctAltoBaixo)}%
                      </td>
                    </>
                  )}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* MODAL DE CONFIGURAÇÃO DA REGRA DE LIBERAÇÃO DE SAÍDA POR TURNO */}
      {showReleaseRulesModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
            onClick={() => setShowReleaseRulesModal(false)}
          >
            <div
              className={`w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden ${
                isDark
                  ? 'bg-[#0f172a] border-slate-700 text-slate-100'
                  : 'bg-white border-slate-200 text-slate-900'
              }`}
              onClick={e => e.stopPropagation()}
            >
              <div
                className={`px-4 py-3 border-b flex items-center justify-between ${
                  isDark ? 'border-slate-700 bg-slate-900/60' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500">
                    <Clock size={16} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black leading-tight">Regra de Liberação de Saída</h3>
                    <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Sinaliza em vermelho quando a saída ultrapassar o horário limite do turno.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowReleaseRulesModal(false)}
                  className={`p-1.5 rounded-lg cursor-pointer ${
                    isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-200 text-slate-500'
                  }`}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-4 space-y-3">
                {(['1º', '2º', '3º'] as ShiftRuleKey[]).map(shiftKey => {
                  const rule = draftReleaseRules.shifts[shiftKey]
                  return (
                    <div
                      key={shiftKey}
                      className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border ${
                        rule.enabled
                          ? isDark
                            ? 'bg-rose-950/25 border-rose-500/40'
                            : 'bg-rose-50/70 border-rose-200'
                          : isDark
                            ? 'bg-slate-900/40 border-slate-700'
                            : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={e =>
                            setDraftReleaseRules(prev => ({
                              ...prev,
                              shifts: {
                                ...prev.shifts,
                                [shiftKey]: { ...prev.shifts[shiftKey], enabled: e.target.checked },
                              },
                            }))
                          }
                          className="w-4 h-4 accent-rose-600 cursor-pointer"
                        />
                        <span className="text-xs font-black">{shiftKey} Turno</span>
                      </label>

                      <div className="flex items-center gap-2">
                        <span className={`text-[11px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                          Saída &gt;
                        </span>
                        <input
                          type="time"
                          value={rule.limitTime}
                          disabled={!rule.enabled}
                          onChange={e =>
                            setDraftReleaseRules(prev => ({
                              ...prev,
                              shifts: {
                                ...prev.shifts,
                                [shiftKey]: { ...prev.shifts[shiftKey], limitTime: e.target.value || '10:00' },
                              },
                            }))
                          }
                          className={`px-2 py-1 rounded-lg border text-xs font-mono font-bold outline-none disabled:opacity-40 ${
                            isDark
                              ? 'bg-[#0b1220] border-slate-600 text-slate-100'
                              : 'bg-white border-slate-300 text-slate-900'
                          }`}
                        />
                      </div>
                    </div>
                  )
                })}

                <label
                  className={`flex items-start gap-2.5 px-3 py-2.5 rounded-xl border cursor-pointer select-none ${
                    isDark ? 'bg-slate-900/40 border-slate-700' : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={draftReleaseRules.flagMissingAfterLimit}
                    onChange={e =>
                      setDraftReleaseRules(prev => ({
                        ...prev,
                        flagMissingAfterLimit: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 mt-0.5 accent-rose-600 cursor-pointer"
                  />
                  <div>
                    <div className="text-xs font-bold">Sinalizar também sem liberação (-)</div>
                    <div className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                      Se marcado, cargas ainda sem liberação após o horário limite também ficam vermelhas.
                    </div>
                  </div>
                </label>
              </div>

              <div
                className={`px-4 py-3 border-t flex items-center justify-between gap-2 ${
                  isDark ? 'border-slate-700 bg-slate-900/60' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setDraftReleaseRules(DEFAULT_LIBERACAO_SAIDA_RULES)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                    isDark
                      ? 'border-slate-600 text-slate-300 hover:bg-slate-800'
                      : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Restaurar padrão
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowReleaseRulesModal(false)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                      isDark
                        ? 'border-slate-600 text-slate-300 hover:bg-slate-800'
                        : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveReleaseRules}
                    disabled={savingReleaseRules}
                    className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {savingReleaseRules ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                    Salvar regra
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      <CheckInPedidosModal
        isOpen={pedidosModal.open}
        onClose={() => setPedidosModal(prev => ({ ...prev, open: false }))}
        title={pedidosModal.title}
        subtitle={pedidosModal.subtitle}
        rows={pedidosModal.rows}
        darkMode={isDark}
      />

      <CheckInPerformanceModal
        isOpen={perfModal.open}
        onClose={() => setPerfModal(prev => ({ ...prev, open: false }))}
        detail={perfModal.detail}
        darkMode={isDark}
      />
    </div>
  )
}

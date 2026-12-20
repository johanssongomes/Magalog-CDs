import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import * as XLSX from 'xlsx'
import {
  RefreshCw,
  Search,
  Download,
  FileSpreadsheet,
  Filter,
  X,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Zap,
  Cloud,
  Database,
  Clock,
  AlertCircle,
  CheckCircle2,
  Package,
  Boxes,
  Scale,
  DollarSign,
  Truck,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Layers,
  ChevronsUpDown,
  Table2,
  ClipboardCopy,
  Sheet,
  Link2,
  Save,
  Lock,
  Plus,
  Trash2,
  ExternalLink,
} from 'lucide-react'
import {
  PCP_CARGA_STATUS_MAP,
  type PcpCarga,
  type PcpCargaManifest,
  type PcpCargaSyncStatus,
  getCargaStatusLabel,
  formatDateBR,
  formatDateTimeBR,
  fetchPcpCargaManifest,
  fetchPcpCargaChunk,
  getPcpCargaSyncStatus,
  triggerPcpCargaSync,
  resetPcpCargaSyncStatus,
  runPcpCargaLiveQuery,
  DEFAULT_GRADE_SHEET_URL,
  parseGradeSheetUrls,
  getPcpCargaGradeConfig,
  savePcpCargaGradeConfig,
  getGradeLotesCache,
  fetchGradeLotes,
} from '../lib/pcpCargaService'

type SortKey =
  | 'filial'
  | 'id_carga'
  | 'status_id'
  | 'data_criacao'
  | 'data_carregamento'
  | 'transportador'
  | 'tipo_veiculo'
  | 'capacidade_veiculo'
  | 'plano_transporte'
  | 'total_lotes'
  | 'total_pedidos'
  | 'pecas'
  | 'cubagem'
  | 'peso'
  | 'valor'

const VENDA_MODAL_CODES = new Set([
  'PRO', 'RD1', 'ROM', 'TRA',
  'CDO', 'COG', 'COP', 'COU', 'CSE', 'SED',
  'RET', 'RLE', 'LEN',
])

const ABA_MODAL_CODES = new Set([
  'DIN', 'DIP', 'EAL', 'PRF', 'PRM', 'REG', 'RPA', 'SOA', 'SPO', 'TEL', 'TEP',
])

function resolveResumoModal(modalidade?: string | null): 'VENDA' | 'ABA' | '' {
  const parts = String(modalidade || '')
    .toUpperCase()
    .split(/[,;\s/+]+/)
    .map(s => s.trim())
    .filter(Boolean)
  if (parts.length === 0) return ''
  if (parts.some(p => VENDA_MODAL_CODES.has(p))) return 'VENDA'
  if (parts.some(p => ABA_MODAL_CODES.has(p))) return 'ABA'
  return ''
}

function formatDecimalComma(v: number, maxDecimals: number = 4): string {
  if (!Number.isFinite(v)) return '0'
  const rounded = Number(v.toFixed(maxDecimals))
  return String(rounded).replace('.', ',')
}

const ALL_STATUS_IDS = Object.keys(PCP_CARGA_STATUS_MAP).map(Number)

function getStatusBadgeClass(statusId: number): string {
  switch (statusId) {
    case 6:
      return 'bg-emerald-50 text-emerald-700 border-emerald-200'
    case 3:
      return 'bg-blue-50 text-blue-700 border-blue-200'
    case 5:
      return 'bg-cyan-50 text-cyan-700 border-cyan-200'
    case 2:
      return 'bg-amber-50 text-amber-700 border-amber-200'
    case 4:
      return 'bg-rose-50 text-rose-700 border-rose-200'
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200'
  }
}

function formatUpdatedAtBR(iso?: string | null): string {
  if (!iso) return '-'
  try {
    const d = new Date(iso)
    if (isNaN(d.getTime())) return iso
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

function formatCurrencyBR(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function formatNumBR(v: number, decimals: number = 2): string {
  return v.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

export const ControleCargaTab: React.FC = () => {
  // Base sincronizada no Supabase Storage
  const [manifest, setManifest] = useState<PcpCargaManifest | null>(null)
  const [cargas, setCargas] = useState<PcpCarga[]>([])
  const [loadingBase, setLoadingBase] = useState(true)
  const [loadingProgress, setLoadingProgress] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)

  // Status de sincronização
  const [syncStatus, setSyncStatus] = useState<PcpCargaSyncStatus>({ status: 'idle' })
  const [isTriggeringSync, setIsTriggeringSync] = useState(false)

  // Consulta ao vivo
  const [liveMode, setLiveMode] = useState(false)
  const [liveCargas, setLiveCargas] = useState<PcpCarga[]>([])
  const [liveLoading, setLiveLoading] = useState(false)
  const [liveInfo, setLiveInfo] = useState<string | null>(null)
  const [liveError, setLiveError] = useState<string | null>(null)

  // Filtros
  const [selectedStatuses, setSelectedStatuses] = useState<number[]>([])
  const [statusMenuOpen, setStatusMenuOpen] = useState(false)
  const statusMenuRef = useRef<HTMLDivElement>(null)

  const [loadDateStart, setLoadDateStart] = useState('')
  const [loadDateEnd, setLoadDateEnd] = useState('')
  const [batchDateStart, setBatchDateStart] = useState('')
  const [batchDateEnd, setBatchDateEnd] = useState('')
  const [selectedLine, setSelectedLine] = useState('')
  const [selectedPlan, setSelectedPlan] = useState('')
  const [selectedCarrier, setSelectedCarrier] = useState('')
  const [selectedOrderClass, setSelectedOrderClass] = useState('')
  const [userFilter, setUserFilter] = useState('')
  const [idsInput, setIdsInput] = useState('')
  const [quickSearch, setQuickSearch] = useState('')

  // Alternador de visão da tabela: Cargas (15 cols + expansível) vs Cronograma (13 cols A..M por lote)
  const [viewMode, setViewMode] = useState<'cargas' | 'cronograma'>('cargas')
  const [selectedCronogramaKeys, setSelectedCronogramaKeys] = useState<Record<string, boolean>>({})
  const [copiedCronogramaKeys, setCopiedCronogramaKeys] = useState<Record<string, boolean>>({})

  // Conferência automática contra a planilha da Grade (Google Sheets) para impedir duplicidade
  const [gradeLotesSet, setGradeLotesSet] = useState<Set<string>>(() => new Set())
  const [gradeLoading, setGradeLoading] = useState(false)
  const [gradeInfo, setGradeInfo] = useState<string | null>(null)
  const [gradeError, setGradeError] = useState<string | null>(null)
  const [gradeSheetUrls, setGradeSheetUrls] = useState<string[]>([DEFAULT_GRADE_SHEET_URL])
  const [newGradeUrl, setNewGradeUrl] = useState('')
  const [gradeLoteCol, setGradeLoteCol] = useState('M')
  const [gradeGid, setGradeGid] = useState('')
  const [gradeTabName, setGradeTabName] = useState('')
  const [showGradeConfig, setShowGradeConfig] = useState(false)
  const [savingGradeCfg, setSavingGradeCfg] = useState(false)
  const gradeCheckedOnceRef = useRef(false)

  // Expansão de linhas (lotes embutidos)
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({})

  // Ordenação e paginação
  const [sortKey, setSortKey] = useState<SortKey>('data_carregamento')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)

  // Toast de cópia
  const [copiedToast, setCopiedToast] = useState<string | null>(null)

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  const copyText = useCallback((text: string, label: string) => {
    if (!text) return
    navigator.clipboard.writeText(text).then(() => {
      setCopiedToast(`${label} copiado!`)
      setTimeout(() => setCopiedToast(null), 2200)
    }).catch(() => {})
  }, [])

  const loadBaseFromStorage = useCallback(async () => {
    setLoadingBase(true)
    setLoadError(null)
    setLoadingProgress('Lendo manifesto de Controle de Carga...')
    try {
      const m = await fetchPcpCargaManifest()
      if (!m || !m.chunks || m.chunks.length === 0) {
        setManifest(null)
        setCargas([])
        setLoadingBase(false)
        setLoadingProgress('')
        return
      }
      setManifest(m)
      setLoadingProgress(`Carregando ${m.chunks.length} mês(es) (${m.total_cargas.toLocaleString('pt-BR')} cargas)...`)

      const cacheKey = m.updated_at || String(Date.now())
      const chunkArrays = await Promise.all(
        m.chunks.map(c => fetchPcpCargaChunk(c.file, cacheKey))
      )
      const merged: PcpCarga[] = []
      const seen = new Set<string>()
      for (const arr of chunkArrays) {
        for (const item of arr) {
          if (item.id_carga && !seen.has(item.id_carga)) {
            seen.add(item.id_carga)
            merged.push(item)
          }
        }
      }
      setCargas(merged)
      setLoadingProgress('')
    } catch (err: any) {
      setLoadError(err?.message || 'Erro ao carregar Controle de Carga do Supabase Storage.')
    } finally {
      setLoadingBase(false)
    }
  }, [])

  const handleCheckGrade = useCallback(async (overrideUrls?: string | string[], overrideCol?: string, forceRediscover?: boolean) => {
    setGradeLoading(true)
    setGradeError(null)
    const res = await fetchGradeLotes(
      overrideUrls ?? gradeSheetUrls,
      overrideCol ?? gradeLoteCol,
      forceRediscover ? '' : gradeGid,
      forceRediscover ? '' : gradeTabName
    )
    setGradeLoading(false)
    if (!res.success) {
      setGradeError(res.error || 'Não foi possível verificar os lotes na Grade.')
      return
    }
    if (res.gid) setGradeGid(res.gid)
    if (res.tabName) setGradeTabName(res.tabName)
    const nextSet = new Set(res.lotes)
    setGradeLotesSet(nextSet)
    setGradeInfo(`Grade verificada às ${res.checked_at} (${res.tabName || 'GRADE'} • ${res.count.toLocaleString('pt-BR')} lotes)`)
    // Desmarca automaticamente qualquer linha que já tenha sido lançada na Grade
    setSelectedCronogramaKeys(prev => {
      const cleaned: Record<string, boolean> = {}
      for (const [k, v] of Object.entries(prev)) {
        const loteId = k.split('::')[1] || ''
        if (v && !nextSet.has(loteId)) cleaned[k] = true
      }
      return cleaned
    })
  }, [gradeSheetUrls, gradeLoteCol, gradeGid, gradeTabName])

  useEffect(() => {
    loadBaseFromStorage()
    getPcpCargaSyncStatus().then(setSyncStatus)
    getPcpCargaGradeConfig().then(cfg => {
      setGradeSheetUrls(cfg.sheetUrls && cfg.sheetUrls.length > 0 ? cfg.sheetUrls : [cfg.sheetUrl])
      setGradeLoteCol(cfg.loteColumn)
    })
    // Carrega cache instantâneo da Grade (<0.2s) para já pintar os lotes lançados imediatamente
    getGradeLotesCache().then(cached => {
      if (cached && cached.lotes.length > 0) {
        setGradeLotesSet(new Set(cached.lotes))
        setGradeInfo(`Cache da Grade (${cached.checked_at || 'recente'} • ${cached.tabName || 'GRADE'} • ${cached.count.toLocaleString('pt-BR')} lotes)`)
      }
    })
  }, [loadBaseFromStorage])

  // Verifica automaticamente a Grade na primeira vez que entrar na Visão Cronograma
  useEffect(() => {
    if (viewMode === 'cronograma' && !gradeCheckedOnceRef.current) {
      gradeCheckedOnceRef.current = true
      handleCheckGrade()
    }
  }, [viewMode, handleCheckGrade])

  const handleAddGradeUrl = () => {
    const incoming = parseGradeSheetUrls(newGradeUrl)
    if (incoming.length === 0) {
      setGradeError('Cole um link válido do Google Sheets para adicionar.')
      return
    }
    setGradeError(null)
    setGradeSheetUrls(prev => parseGradeSheetUrls([...prev, ...incoming]))
    setNewGradeUrl('')
  }

  const handleRemoveGradeUrl = (urlToRemove: string) => {
    setGradeSheetUrls(prev => prev.filter(u => u !== urlToRemove))
  }

  const handleSaveGradeConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    const pendingUrls = newGradeUrl.trim() ? parseGradeSheetUrls(newGradeUrl) : []
    const finalUrls = parseGradeSheetUrls([...gradeSheetUrls, ...pendingUrls])
    if (finalUrls.length === 0) {
      setGradeError('Informe pelo menos um link válido do Google Sheets.')
      return
    }
    setSavingGradeCfg(true)
    setGradeError(null)
    const res = await savePcpCargaGradeConfig(finalUrls, gradeLoteCol)
    setSavingGradeCfg(false)
    if (!res.success) {
      setGradeError(res.error || 'Erro ao salvar configuração da Grade.')
      return
    }
    setGradeSheetUrls(finalUrls)
    setNewGradeUrl('')
    setShowGradeConfig(false)
    setGradeGid('')
    setGradeTabName('')
    await handleCheckGrade(finalUrls, gradeLoteCol, true)
  }

  // Polling enquanto sincronização estiver em andamento
  const prevSyncStateRef = useRef<string>('idle')
  useEffect(() => {
    const active = syncStatus.status === 'requested' || syncStatus.status === 'running'
    if (prevSyncStateRef.current !== 'completed' && syncStatus.status === 'completed') {
      loadBaseFromStorage()
    }
    prevSyncStateRef.current = syncStatus.status
    if (!active) return

    const timer = setInterval(async () => {
      const st = await getPcpCargaSyncStatus()
      setSyncStatus(st)
      if (st.status === 'completed') {
        loadBaseFromStorage()
      }
    }, 3000)
    return () => clearInterval(timer)
  }, [syncStatus.status, loadBaseFromStorage])

  const handleTriggerSync = async (days: number, force: boolean = false) => {
    setIsTriggeringSync(true)
    const res = await triggerPcpCargaSync(days, force)
    setIsTriggeringSync(false)
    if (res.success) {
      setSyncStatus({
        status: 'requested',
        days_window: days,
        message: res.message,
        updated_at: new Date().toISOString(),
      })
    } else {
      setSyncStatus({
        status: 'error',
        message: res.message,
        updated_at: new Date().toISOString(),
      })
    }
  }

  const activeSource = liveMode ? liveCargas : cargas

  // Opções únicas para os selects
  const filterOptions = useMemo(() => {
    const plans = new Set<string>()
    const carriers = new Set<string>()
    const lines = new Set<string>()
    const orderClasses = new Set<string>()
    const statusCounts: Record<number, number> = {}

    for (const c of activeSource) {
      if (c.plano_transporte) plans.add(c.plano_transporte)
      if (c.transportador) carriers.add(c.transportador)
      statusCounts[c.status_id] = (statusCounts[c.status_id] || 0) + 1
      for (const l of c.lotes || []) {
        if (l.linha_producao) lines.add(l.linha_producao)
        if (l.tipo_pedido) orderClasses.add(l.tipo_pedido)
      }
    }

    return {
      plans: Array.from(plans).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      carriers: Array.from(carriers).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      lines: Array.from(lines).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      orderClasses: Array.from(orderClasses).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      statusCounts,
    }
  }, [activeSource])

  // Parsing de múltiplos IDs (carga ou lote)
  const parsedIds = useMemo(() => {
    if (!idsInput.trim()) return []
    return idsInput
      .split(/[,;\s\n]+/)
      .map(s => s.trim())
      .filter(Boolean)
  }, [idsInput])

  // Filtragem local (respeitando filtros no nível da carga E no nível dos lotes embutidos)
  const filteredCargas = useMemo(() => {
    const idSet = parsedIds.length > 0 ? new Set(parsedIds) : null
    const q = quickSearch.trim().toLowerCase()
    const uq = userFilter.trim().toLowerCase()
    const hasExplicitBatchFilter =
      !!batchDateStart ||
      !!batchDateEnd ||
      !!selectedLine ||
      !!selectedOrderClass ||
      !!uq

    const result: PcpCarga[] = []

    for (const c of activeSource) {
      // 1. Filtros no nível da carga
      if (selectedStatuses.length > 0 && !selectedStatuses.includes(c.status_id)) continue

      if (loadDateStart || loadDateEnd) {
        const dLoad = (c.data_carregamento || '').slice(0, 10)
        if (!dLoad) continue
        if (loadDateStart && dLoad < loadDateStart) continue
        if (loadDateEnd && dLoad > loadDateEnd) continue
      }

      if (selectedPlan && c.plano_transporte !== selectedPlan) continue
      if (selectedCarrier && c.transportador !== selectedCarrier) continue

      const cargaMatchesId = idSet ? idSet.has(c.id_carga) : true
      const hayCarga = q
        ? `${c.id_carga} ${c.transportador} ${c.plano_transporte} ${c.tipo_veiculo} ${getCargaStatusLabel(c.status_id)}`.toLowerCase()
        : ''
      const cargaMatchesQuick = q ? hayCarga.includes(q) : true

      // 2. Filtros no nível dos lotes (filtra os lotes da carga e recalcula os totais!)
      const needFilterLotes =
        hasExplicitBatchFilter ||
        (!!idSet && !cargaMatchesId) ||
        (!!q && !cargaMatchesQuick)

      if (!needFilterLotes) {
        result.push(c)
        continue
      }

      const origLotes = c.lotes || []
      if (origLotes.length === 0) {
        // Fallback raro quando a carga não trouxe lista de lotes
        if (idSet && !cargaMatchesId) continue
        if (q && !cargaMatchesQuick) continue
        if (selectedLine || selectedOrderClass || uq) continue
        if (batchDateStart || batchDateEnd) {
          const dCre = (c.data_criacao || '').slice(0, 10)
          if (!dCre) continue
          if (batchDateStart && dCre < batchDateStart) continue
          if (batchDateEnd && dCre > batchDateEnd) continue
        }
        result.push(c)
        continue
      }

      const matchedLotes = origLotes.filter(l => {
        if (batchDateStart || batchDateEnd) {
          const dGen = (l.data_geracao || '').slice(0, 10)
          if (!dGen) return false
          if (batchDateStart && dGen < batchDateStart) return false
          if (batchDateEnd && dGen > batchDateEnd) return false
        }
        if (selectedLine && l.linha_producao !== selectedLine) return false
        if (selectedOrderClass && l.tipo_pedido !== selectedOrderClass) return false
        if (uq && !(l.usuario || '').toLowerCase().includes(uq)) return false
        if (idSet && !cargaMatchesId && !idSet.has(l.id)) return false
        if (q && !cargaMatchesQuick) {
          const hayLote = `${l.id} ${l.destino_filial} ${l.destino_cliente} ${l.usuario} ${l.modalidade} ${l.linha_producao} ${l.tipo_pedido}`.toLowerCase()
          if (!hayLote.includes(q)) return false
        }
        return true
      })

      if (matchedLotes.length === 0) continue

      if (matchedLotes.length === origLotes.length) {
        result.push(c)
      } else {
        // Recalcula os totalizadores da carga para refletir APENAS os lotes filtrados
        let pedidos = 0
        let pecas = 0
        let cubagem = 0
        let peso = 0
        let valor = 0
        for (const l of matchedLotes) {
          pedidos += l.pedidos || 0
          pecas += l.pecas || 0
          cubagem += l.cubagem || 0
          peso += l.peso || 0
          valor += l.valor || 0
        }
        result.push({
          ...c,
          lotes: matchedLotes,
          total_lotes: matchedLotes.length,
          total_pedidos: pedidos,
          pecas,
          cubagem: Math.round(cubagem * 10000) / 10000,
          peso: Math.round(peso * 100) / 100,
          valor: Math.round(valor * 100) / 100,
        })
      }
    }

    return result
  }, [
    activeSource,
    selectedStatuses,
    loadDateStart,
    loadDateEnd,
    batchDateStart,
    batchDateEnd,
    selectedPlan,
    selectedCarrier,
    selectedLine,
    selectedOrderClass,
    userFilter,
    parsedIds,
    quickSearch,
  ])

  // Ordenação
  const sortedCargas = useMemo(() => {
    const arr = [...filteredCargas]
    const dir = sortDir === 'asc' ? 1 : -1
    arr.sort((a, b) => {
      const va = a[sortKey]
      const vb = b[sortKey]
      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * dir
      }
      return String(va || '').localeCompare(String(vb || ''), 'pt-BR', { numeric: true }) * dir
    })
    return arr
  }, [filteredCargas, sortKey, sortDir])

  // KPIs dinâmicos sobre o resultado filtrado
  const kpis = useMemo(() => {
    let totalLotes = 0
    let totalPedidos = 0
    let totalPecas = 0
    let totalCubagem = 0
    let totalPeso = 0
    let totalValor = 0

    for (const c of filteredCargas) {
      totalLotes += c.total_lotes || 0
      totalPedidos += c.total_pedidos || 0
      totalPecas += c.pecas || 0
      totalCubagem += c.cubagem || 0
      totalPeso += c.peso || 0
      totalValor += c.valor || 0
    }

    return {
      totalCargas: filteredCargas.length,
      totalLotes,
      totalPedidos,
      totalPecas,
      totalCubagem,
      totalPeso,
      totalValor,
    }
  }, [filteredCargas])

  // Linhas achatadas da Visão Cronograma (1 linha por lote filtrado — colunas A..M)
  const cronogramaRows = useMemo(() => {
    const rows: Array<{
      rowKey: string
      usuario: string
      data_geracao: string
      id_carga: string
      destino_filial: string
      destino_cliente: string
      modal: 'VENDA' | 'ABA' | ''
      modalidade: string
      id_lote: string
      pedidos: number
      pecas: number
      cubagem: number
      peso: number
      valor: number
    }> = []

    for (const c of sortedCargas) {
      for (const l of c.lotes || []) {
        const loteId = l.id || '-'
        rows.push({
          rowKey: `${c.id_carga}::${loteId}`,
          usuario: l.usuario || '-',
          data_geracao: formatDateTimeBR(l.data_geracao),
          id_carga: c.id_carga,
          destino_filial: l.destino_filial || '-',
          destino_cliente: l.destino_cliente || '-',
          modal: resolveResumoModal(l.modalidade),
          modalidade: l.modalidade || '-',
          id_lote: loteId,
          pedidos: l.pedidos || 0,
          pecas: l.pecas || 0,
          cubagem: l.cubagem || 0,
          peso: l.peso || 0,
          valor: l.valor || 0,
        })
      }
    }
    return rows
  }, [sortedCargas])

  // Contagem de lotes PENDENTES (não lançados na Grade) por ID Carga
  const pendingCountByCarga = useMemo(() => {
    const map: Record<string, number> = {}
    for (const r of cronogramaRows) {
      if (!gradeLotesSet.has(r.id_lote)) {
        map[r.id_carga] = (map[r.id_carga] || 0) + 1
      }
    }
    return map
  }, [cronogramaRows, gradeLotesSet])

  // Separa lotes já lançados na Grade vs pendentes
  const pendingCronogramaRows = useMemo(
    () => cronogramaRows.filter(r => !gradeLotesSet.has(r.id_lote)),
    [cronogramaRows, gradeLotesSet]
  )
  const launchedInGradeCount = cronogramaRows.length - pendingCronogramaRows.length

  // Linhas atualmente marcadas na Visão Cronograma (sempre ignorando lotes já lançados na Grade)
  const selectedCronogramaRows = useMemo(
    () => pendingCronogramaRows.filter(r => !!selectedCronogramaKeys[r.rowKey]),
    [pendingCronogramaRows, selectedCronogramaKeys]
  )

  // Paginação (adaptada para Visão Cargas ou Visão Cronograma)
  const activeTotalCount = viewMode === 'cronograma' ? cronogramaRows.length : sortedCargas.length
  const totalPages = Math.max(1, Math.ceil(activeTotalCount / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedCargas = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return sortedCargas.slice(start, start + pageSize)
  }, [sortedCargas, safePage, pageSize])

  const pagedCronograma = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return cronogramaRows.slice(start, start + pageSize)
  }, [cronogramaRows, safePage, pageSize])

  useEffect(() => {
    setPage(1)
  }, [
    selectedStatuses,
    loadDateStart,
    loadDateEnd,
    batchDateStart,
    batchDateEnd,
    selectedPlan,
    selectedCarrier,
    selectedLine,
    selectedOrderClass,
    userFilter,
    idsInput,
    quickSearch,
    liveMode,
    viewMode,
  ])

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir('desc')
    }
  }

  const toggleStatus = (id: number) => {
    setSelectedStatuses(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    )
  }

  const toggleExpandRow = (idCarga: string) => {
    setExpandedIds(prev => ({ ...prev, [idCarga]: !prev[idCarga] }))
  }

  const allPageExpanded = pagedCargas.length > 0 && pagedCargas.every(c => expandedIds[c.id_carga])
  const toggleExpandPage = () => {
    if (allPageExpanded) {
      setExpandedIds(prev => {
        const next = { ...prev }
        for (const c of pagedCargas) delete next[c.id_carga]
        return next
      })
    } else {
      setExpandedIds(prev => {
        const next = { ...prev }
        for (const c of pagedCargas) next[c.id_carga] = true
        return next
      })
    }
  }

  const clearAllFilters = () => {
    setSelectedStatuses([])
    setLoadDateStart('')
    setLoadDateEnd('')
    setBatchDateStart('')
    setBatchDateEnd('')
    setSelectedLine('')
    setSelectedPlan('')
    setSelectedCarrier('')
    setSelectedOrderClass('')
    setUserFilter('')
    setIdsInput('')
    setQuickSearch('')
    setLiveMode(false)
    setLiveInfo(null)
    setLiveError(null)
  }

  const hasActiveFilters =
    selectedStatuses.length > 0 ||
    !!loadDateStart ||
    !!loadDateEnd ||
    !!batchDateStart ||
    !!batchDateEnd ||
    !!selectedLine ||
    !!selectedPlan ||
    !!selectedCarrier ||
    !!selectedOrderClass ||
    !!userFilter ||
    parsedIds.length > 0 ||
    !!quickSearch

  // Consulta ao Vivo na API Magalu
  const handleLiveQuery = async () => {
    setLiveLoading(true)
    setLiveError(null)
    setLiveInfo(null)

    const filters: Record<string, any> = { limit: 500 }
    if (loadDateStart || loadDateEnd) {
      filters.startDate = loadDateStart || loadDateEnd
      filters.endDate = loadDateEnd || loadDateStart
    }
    if (batchDateStart || batchDateEnd) {
      filters.startDateCreated = batchDateStart || batchDateEnd
      filters.endDateCreated = batchDateEnd || batchDateStart
    }
    if (selectedStatuses.length > 0) filters.status = selectedStatuses.join(',')
    if (selectedLine) {
      const up = selectedLine.toUpperCase()
      if (up.includes('RODO')) filters.productionLine = 'RODO'
      else if (up.includes('COURIER')) filters.productionLine = 'COURIER'
      else if (up.includes('SORTER')) filters.productionLine = 'SORTER'
      else filters.productionLine = selectedLine
    }
    if (selectedOrderClass) filters.orderClassification = selectedOrderClass
    if (userFilter.trim()) filters.user = userFilter.trim()

    if (parsedIds.length > 0) {
      // Detecta se parece ID de carga (7 dígitos) ou lote (6-7 dígitos); envia como shipmentId por padrão
      filters.shipmentId = parsedIds.join(',')
    }

    // Se nenhum filtro de data ou ID foi informado, consulta os últimos 2 dias por padrão
    if (!filters.startDate && !filters.startDateCreated && !filters.shipmentId && !filters.batchId) {
      const today = new Date()
      const yesterday = new Date(today.getTime() - 86400000)
      const fmt = (d: Date) => d.toISOString().slice(0, 10)
      filters.startDateCreated = fmt(yesterday)
      filters.endDateCreated = fmt(today)
    }

    const res = await runPcpCargaLiveQuery(filters)
    setLiveLoading(false)
    if (!res.success) {
      setLiveError(res.error || 'Não foi possível consultar a API ao vivo.')
      return
    }
    setLiveCargas(res.records)
    setLiveMode(true)
    setLiveInfo(
      `Consulta ao vivo retornou ${res.records.length.toLocaleString('pt-BR')} carga(s) (total API: ${res.totalRecords.toLocaleString('pt-BR')}) via ${res.source === 'local' ? 'servidor local' : 'sentinela corporativo'}.`
    )
  }

  // Formata um array de linhas da Visão Cronograma para colar no Google Sheets (C → M, sem cabeçalho)
  const copyCronogramaRowsToSheets = (rowsToCopy: typeof cronogramaRows, label: string) => {
    if (rowsToCopy.length === 0) return
    const lines = rowsToCopy.map(r =>
      [
        r.id_carga,
        r.destino_filial,
        r.destino_cliente,
        r.modal,
        r.modalidade,
        r.id_lote,
        String(r.pedidos),
        String(r.pecas),
        formatDecimalComma(r.cubagem, 4),
        formatDecimalComma(r.peso, 3),
        r.valor.toFixed(2).replace('.', ','),
      ].join('\t')
    )
    copyText(lines.join('\n'), label)
    setCopiedCronogramaKeys(prev => {
      const next = { ...prev }
      for (const r of rowsToCopy) next[r.rowKey] = true
      return next
    })
  }

  // Copiar linhas da Visão Cronograma (selecionadas, ou todas PENDENTES se nenhuma estiver marcada; bloqueia lotes já na Grade)
  const handleCopyCronogramaSheets = () => {
    if (selectedCronogramaRows.length > 0) {
      copyCronogramaRowsToSheets(
        selectedCronogramaRows,
        `${selectedCronogramaRows.length} lote(s) selecionado(s) (C→M)`
      )
    } else if (pendingCronogramaRows.length > 0) {
      copyCronogramaRowsToSheets(
        pendingCronogramaRows,
        `${pendingCronogramaRows.length} lote(s) pendente(s) (colunas C→M) para o Google Sheets`
      )
    }
  }

  // Copiar em 1 clique TODOS os lotes PENDENTES de um ID de Carga específico (C → M)
  const handleCopySingleCargaCronograma = (idCarga: string) => {
    const rowsOfCarga = pendingCronogramaRows.filter(r => r.id_carga === idCarga)
    if (rowsOfCarga.length === 0) return
    copyCronogramaRowsToSheets(
      rowsOfCarga,
      `Carga ${idCarga} (${rowsOfCarga.length} lote${rowsOfCarga.length > 1 ? 's' : ''} pendente${rowsOfCarga.length > 1 ? 's' : ''}, C→M)`
    )
  }

  const toggleCronogramaRowSelect = (rowKey: string, idLote: string) => {
    if (gradeLotesSet.has(idLote)) return
    setSelectedCronogramaKeys(prev => {
      const next = { ...prev }
      if (next[rowKey]) delete next[rowKey]
      else next[rowKey] = true
      return next
    })
  }

  const selectablePageCronograma = pagedCronograma.filter(r => !gradeLotesSet.has(r.id_lote))
  const allPageCronogramaSelected =
    selectablePageCronograma.length > 0 && selectablePageCronograma.every(r => !!selectedCronogramaKeys[r.rowKey])

  const toggleSelectAllPageCronograma = () => {
    setSelectedCronogramaKeys(prev => {
      const next = { ...prev }
      if (allPageCronogramaSelected) {
        for (const r of selectablePageCronograma) delete next[r.rowKey]
      } else {
        for (const r of selectablePageCronograma) next[r.rowKey] = true
      }
      return next
    })
  }

  // Exportação XLS (Cronograma — exatamente as 13 colunas A..M com Modal preenchido)
  const handleExportCronogramaExcel = () => {
    if (cronogramaRows.length === 0) return
    const sheetData = cronogramaRows.map(r => ({
      'Usuário': r.usuario,
      'Data de geração': r.data_geracao,
      'ID de carga': r.id_carga,
      'Destino Filial': r.destino_filial,
      'Destino cliente - GEO/LOC': r.destino_cliente,
      'Modal': r.modal,
      'Modalidade': r.modalidade,
      'ID de lote': r.id_lote,
      'Total de pedidos do lote': r.pedidos,
      'Peças do lote': r.pecas,
      'Cubagem do lote': r.cubagem,
      'Peso do lote': r.peso,
      'Valor do lote': r.valor,
    }))
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.json_to_sheet(sheetData)
    XLSX.utils.book_append_sheet(wb, ws, 'Cronograma')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    XLSX.writeFile(wb, `Cronograma_Cargas_CD994_${stamp}.xlsx`)
  }

  // Exportação Excel (.xlsx) com 2 abas: Cargas + Lotes
  const handleExportExcel = () => {
    if (sortedCargas.length === 0) return
    const cargasSheet = sortedCargas.map(c => ({
      'Filial': c.filial,
      'ID de carga': c.id_carga,
      'Status da carga': getCargaStatusLabel(c.status_id),
      'Data de criação': formatDateBR(c.data_criacao),
      'Data e Hora do carregamento': formatDateTimeBR(c.data_carregamento),
      'Transportador': c.transportador,
      'Tipo do veículo': c.tipo_veiculo,
      'Capacidade do veículo (m³)': c.capacidade_veiculo,
      'Plano de transporte': c.plano_transporte,
      'Total de lotes da carga': c.total_lotes,
      'Total de pedidos da carga': c.total_pedidos,
      'Peças da carga': c.pecas,
      'Cubagem da carga (m³)': c.cubagem,
      'Peso da carga (kg)': c.peso,
      'Valor da carga (R$)': c.valor,
    }))

    const lotesSheet: Record<string, any>[] = []
    for (const c of sortedCargas) {
      for (const l of c.lotes || []) {
        lotesSheet.push({
          'ID de carga': c.id_carga,
          'Status da carga': getCargaStatusLabel(c.status_id),
          'Data carregamento': formatDateTimeBR(c.data_carregamento),
          'Plano de transporte': c.plano_transporte,
          'ID de lote': l.id,
          'Consolidação': l.consolidacao,
          'Agrupar por Item': l.agrupar_item,
          'Data de geração': formatDateTimeBR(l.data_geracao),
          'Modalidade': l.modalidade,
          'Closeness': l.closeness ? 'Sim' : 'Não',
          'Tipo Pedido': l.tipo_pedido,
          'Linha de produção': l.linha_producao,
          'Classificação': l.classificacao,
          'Usuário': l.usuario,
          'Destino Filial': l.destino_filial,
          'Destino Cliente': l.destino_cliente,
          'Pedidos do lote': l.pedidos,
          'Peças do lote': l.pecas,
          'Cubagem do lote (m³)': l.cubagem,
          'Peso do lote (kg)': l.peso,
          'Valor do lote (R$)': l.valor,
        })
      }
    }

    const wb = XLSX.utils.book_new()
    const wsCargas = XLSX.utils.json_to_sheet(cargasSheet)
    XLSX.utils.book_append_sheet(wb, wsCargas, 'Cargas')
    if (lotesSheet.length > 0) {
      const wsLotes = XLSX.utils.json_to_sheet(lotesSheet)
      XLSX.utils.book_append_sheet(wb, wsLotes, 'Lotes')
    }
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    XLSX.writeFile(wb, `Controle_de_Carga_CD994_${stamp}.xlsx`)
  }

  // Exportação CSV
  const handleExportCsv = () => {
    if (sortedCargas.length === 0) return
    const headers = [
      'Filial',
      'ID de carga',
      'Status da carga',
      'Data de criação',
      'Data e Hora do carregamento',
      'Transportador',
      'Tipo do veículo',
      'Capacidade do veículo',
      'Plano de transporte',
      'Total de lotes da carga',
      'Total de pedidos da carga',
      'Peças da carga',
      'Cubagem da carga',
      'Peso da carga',
      'Valor da carga',
    ]
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = [headers.map(esc).join(';')]
    for (const c of sortedCargas) {
      lines.push(
        [
          c.filial,
          c.id_carga,
          getCargaStatusLabel(c.status_id),
          formatDateBR(c.data_criacao),
          formatDateTimeBR(c.data_carregamento),
          c.transportador,
          c.tipo_veiculo,
          c.capacidade_veiculo.toFixed(2).replace('.', ','),
          c.plano_transporte,
          c.total_lotes,
          c.total_pedidos,
          c.pecas,
          c.cubagem.toFixed(2).replace('.', ','),
          c.peso.toFixed(2).replace('.', ','),
          c.valor.toFixed(2).replace('.', ','),
        ]
          .map(esc)
          .join(';')
      )
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    a.href = url
    a.download = `Controle_de_Carga_CD994_${stamp}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={11} className="opacity-40" />
    return sortDir === 'asc' ? <ArrowUp size={11} className="text-blue-600" /> : <ArrowDown size={11} className="text-blue-600" />
  }

  const isSyncRunning = syncStatus.status === 'requested' || syncStatus.status === 'running'

  return (
    <div className="space-y-4">
      {/* Toast de cópia */}
      {copiedToast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-lg">
          <CheckCircle2 size={15} className="text-emerald-400" />
          {copiedToast}
        </div>
      )}

      {/* CABEÇALHO & AÇÕES */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white flex items-center justify-center shadow-sm">
              <Truck size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-black text-slate-900 tracking-tight">
                  Controle de Carga — CD 994
                </h2>
                {liveMode ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                    <Zap size={10} /> API AO VIVO
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-1">
                    <Cloud size={10} /> Base {manifest?.days_window || 90} dias
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                <span className="flex items-center gap-1">
                  <Clock size={11} />
                  Última sync: <strong className="text-slate-700">{formatUpdatedAtBR(manifest?.updated_at)}</strong>
                </span>
                {manifest && (
                  <>
                    <span>•</span>
                    <span>
                      Período: <strong className="text-slate-700">{formatDateBR(manifest.date_from)}</strong> a{' '}
                      <strong className="text-slate-700">{formatDateBR(manifest.date_to)}</strong>
                    </span>
                    <span>•</span>
                    <span>
                      Base total: <strong className="text-slate-700">{manifest.total_cargas.toLocaleString('pt-BR')}</strong> cargas /{' '}
                      <strong className="text-slate-700">{manifest.total_lotes.toLocaleString('pt-BR')}</strong> lotes
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Botões de ação */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => handleTriggerSync(7, false)}
              disabled={isTriggeringSync || isSyncRunning}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer transition-colors"
              title="Atualiza rapidamente os últimos 7 dias de cargas na API Magalu"
            >
              <Zap size={13} className={isSyncRunning ? 'animate-pulse' : ''} />
              Atualizar Agora (7d)
            </button>

            <button
              type="button"
              onClick={() => handleTriggerSync(90, false)}
              disabled={isTriggeringSync || isSyncRunning}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer transition-colors"
              title="Sincroniza os últimos 90 dias completos de Controle de Carga"
            >
              <RefreshCw size={13} className={isSyncRunning ? 'animate-spin' : ''} />
              Sincronizar 90 dias
            </button>

            <button
              type="button"
              onClick={loadBaseFromStorage}
              disabled={loadingBase}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              title="Recarrega os dados do Supabase Storage"
            >
              <Database size={13} className={loadingBase ? 'animate-spin' : ''} />
              Recarregar
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={sortedCargas.length === 0}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              title="Exportar Cargas e Lotes filtrados para Excel (.xlsx)"
            >
              <FileSpreadsheet size={13} />
              Excel
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={sortedCargas.length === 0}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              title="Exportar Cargas filtradas para CSV"
            >
              <Download size={13} />
              CSV
            </button>
          </div>
        </div>

        {/* Banner de progresso de sincronização */}
        {syncStatus.status !== 'idle' && syncStatus.message && (
          <div
            className={`mt-3 px-3.5 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
              syncStatus.status === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-700'
                : syncStatus.status === 'completed'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-blue-50 border-blue-200 text-blue-700'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              {syncStatus.status === 'error' ? (
                <AlertCircle size={14} />
              ) : syncStatus.status === 'completed' ? (
                <CheckCircle2 size={14} />
              ) : (
                <RefreshCw size={14} className="animate-spin" />
              )}
              <span>{syncStatus.message}</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                await resetPcpCargaSyncStatus()
                setSyncStatus({ status: 'idle' })
              }}
              className="text-[11px] font-bold underline opacity-75 hover:opacity-100 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Banner de modo Consulta ao Vivo */}
        {liveMode && liveInfo && (
          <div className="mt-3 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-1.5">
              <Zap size={14} className="text-emerald-600" />
              {liveInfo}
            </span>
            <button
              type="button"
              onClick={() => {
                setLiveMode(false)
                setLiveInfo(null)
              }}
              className="px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 font-bold text-[11px] hover:bg-emerald-100 cursor-pointer"
            >
              Voltar p/ Base 90d
            </button>
          </div>
        )}

        {liveError && (
          <div className="mt-3 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-1.5">
              <AlertCircle size={14} />
              {liveError}
            </span>
            <button
              type="button"
              onClick={() => setLiveError(null)}
              className="text-[11px] font-bold underline cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}
      </div>

      {/* KPIs RESUMO */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Truck size={12} className="text-blue-600" /> Cargas
          </div>
          <div className="text-lg font-black text-slate-900 mt-0.5">
            {kpis.totalCargas.toLocaleString('pt-BR')}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Layers size={12} className="text-indigo-600" /> Lotes
          </div>
          <div className="text-lg font-black text-indigo-700 mt-0.5">
            {kpis.totalLotes.toLocaleString('pt-BR')}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Package size={12} className="text-cyan-600" /> Pedidos
          </div>
          <div className="text-lg font-black text-cyan-700 mt-0.5">
            {kpis.totalPedidos.toLocaleString('pt-BR')}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Boxes size={12} className="text-amber-600" /> Peças
          </div>
          <div className="text-lg font-black text-amber-700 mt-0.5">
            {kpis.totalPecas.toLocaleString('pt-BR')}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Boxes size={12} className="text-purple-600" /> Cubagem
          </div>
          <div className="text-lg font-black text-purple-700 mt-0.5">
            {formatNumBR(kpis.totalCubagem, 2)} <span className="text-xs font-bold">m³</span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Scale size={12} className="text-slate-600" /> Peso
          </div>
          <div className="text-lg font-black text-slate-800 mt-0.5">
            {formatNumBR(kpis.totalPeso, 0)} <span className="text-xs font-bold">kg</span>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <DollarSign size={12} className="text-emerald-600" /> Valor Total
          </div>
          <div className="text-base font-black text-emerald-700 mt-0.5 truncate" title={formatCurrencyBR(kpis.totalValor)}>
            {formatCurrencyBR(kpis.totalValor)}
          </div>
        </div>
      </div>

      {/* PILLS DE STATUS RÁPIDO */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[11px] font-bold text-slate-500 uppercase mr-1">Status da Carga:</span>
        {ALL_STATUS_IDS.map(stId => {
          const active = selectedStatuses.includes(stId)
          const count = filterOptions.statusCounts[stId] || 0
          return (
            <button
              key={stId}
              type="button"
              onClick={() => toggleStatus(stId)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                active
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
              }`}
            >
              <span>{getCargaStatusLabel(stId)}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                  active ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {count.toLocaleString('pt-BR')}
              </span>
            </button>
          )
        })}
      </div>

      {/* PAINEL DE FILTROS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs font-black text-slate-800 uppercase tracking-wide">
            <Filter size={14} className="text-blue-600" />
            Filtros de Controle de Carga
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLiveQuery}
              disabled={liveLoading}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="Consulta diretamente na API PCP Magalu com os filtros preenchidos"
            >
              <Zap size={13} className={liveLoading ? 'animate-pulse' : ''} />
              {liveLoading ? 'Consultando API...' : 'Buscar na API ao Vivo'}
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <X size={13} /> Limpar Filtros
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-2.5">
          {/* Data de Carregamento */}
          <div className="col-span-1 sm:col-span-2 grid grid-cols-2 gap-1.5">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Carregamento (De)
              </label>
              <input
                type="date"
                value={loadDateStart}
                onChange={e => setLoadDateStart(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Carregamento (Até)
              </label>
              <input
                type="date"
                value={loadDateEnd}
                onChange={e => setLoadDateEnd(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Data de Geração do Lote */}
          <div className="col-span-1 sm:col-span-2 grid grid-cols-2 gap-1.5">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Geração Lote (De)
              </label>
              <input
                type="date"
                value={batchDateStart}
                onChange={e => setBatchDateStart(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Geração Lote (Até)
              </label>
              <input
                type="date"
                value={batchDateEnd}
                onChange={e => setBatchDateEnd(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Linha de Produção */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Linha de Produção
            </label>
            <select
              value={selectedLine}
              onChange={e => setSelectedLine(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todas</option>
              {filterOptions.lines.map(l => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>

          {/* Status Multi-select */}
          <div className="relative" ref={statusMenuRef}>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Status ({selectedStatuses.length || 'Todos'})
            </label>
            <button
              type="button"
              onClick={() => setStatusMenuOpen(v => !v)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white flex items-center justify-between cursor-pointer"
            >
              <span className="truncate">
                {selectedStatuses.length === 0
                  ? 'Todos os status'
                  : `${selectedStatuses.length} selecionado(s)`}
              </span>
              <ChevronDown size={13} className="text-slate-400 shrink-0" />
            </button>
            {statusMenuOpen && (
              <div className="absolute right-0 mt-1 w-60 bg-white border border-slate-200 rounded-xl shadow-lg z-30 p-1.5 space-y-0.5">
                {ALL_STATUS_IDS.map(stId => {
                  const checked = selectedStatuses.includes(stId)
                  return (
                    <button
                      key={stId}
                      type="button"
                      onClick={() => toggleStatus(stId)}
                      className="w-full px-2 py-1.5 rounded-lg text-left text-xs hover:bg-slate-50 flex items-center justify-between cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center ${
                            checked ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300'
                          }`}
                        >
                          {checked && <Check size={10} />}
                        </span>
                        <span className="font-medium text-slate-700">{getCargaStatusLabel(stId)}</span>
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {(filterOptions.statusCounts[stId] || 0).toLocaleString('pt-BR')}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Plano de Transporte */}
          <div className="col-span-1 sm:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Plano de Transporte ({filterOptions.plans.length})
            </label>
            <select
              value={selectedPlan}
              onChange={e => setSelectedPlan(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todos os planos</option>
              {filterOptions.plans.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>

          {/* Transportadora */}
          <div className="col-span-1 sm:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Transportadora ({filterOptions.carriers.length})
            </label>
            <select
              value={selectedCarrier}
              onChange={e => setSelectedCarrier(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todas as transportadoras</option>
              {filterOptions.carriers.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>

          {/* Tipo de Pedido */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Tipo de Pedido
            </label>
            <select
              value={selectedOrderClass}
              onChange={e => setSelectedOrderClass(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todos</option>
              {filterOptions.orderClasses.map(oc => (
                <option key={oc} value={oc}>{oc}</option>
              ))}
            </select>
          </div>

          {/* Usuário */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Usuário (Lote)
            </label>
            <input
              type="text"
              value={userFilter}
              onChange={e => setUserFilter(e.target.value)}
              placeholder="Nome ou login..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Busca Rápida */}
          <div className="col-span-1 sm:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Busca Rápida
            </label>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={quickSearch}
                onChange={e => setQuickSearch(e.target.value)}
                placeholder="Carga, lote, plano, transportador, destino..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Múltiplos IDs de Carga ou Lote */}
          <div className="col-span-1 sm:col-span-2 lg:col-span-4">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              IDs de Carga ou Lote (múltiplos separados por vírgula, espaço ou linha){' '}
              {parsedIds.length > 0 && (
                <span className="text-blue-600 font-black">• {parsedIds.length} ID(s)</span>
              )}
            </label>
            <textarea
              rows={1}
              value={idsInput}
              onChange={e => setIdsInput(e.target.value)}
              placeholder="Ex: 7551477, 7551878, 1005132..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
            />
          </div>
        </div>
      </div>

      {/* TABELA PRINCIPAL (15 COLUNAS + LOTES EXPANSÍVEIS) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* Barra superior da tabela */}
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5 text-xs text-slate-600 flex-wrap">
            <span className="font-bold text-slate-900">
              {viewMode === 'cronograma'
                ? `${cronogramaRows.length.toLocaleString('pt-BR')} lote(s) em ${sortedCargas.length.toLocaleString('pt-BR')} carga(s)`
                : `${sortedCargas.length.toLocaleString('pt-BR')} carga(s) encontrada(s)`}
            </span>

            {/* Alternador Visão Cargas / Visão Cronograma */}
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => setViewMode('cargas')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  viewMode === 'cargas'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Truck size={12} /> Visão Cargas
              </button>
              <button
                type="button"
                onClick={() => setViewMode('cronograma')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  viewMode === 'cronograma'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Table2 size={12} /> Visão Cronograma ({cronogramaRows.length.toLocaleString('pt-BR')})
              </button>
            </div>

            {viewMode === 'cargas' ? (
              <button
                type="button"
                onClick={toggleExpandPage}
                disabled={pagedCargas.length === 0}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <ChevronsUpDown size={12} />
                {allPageExpanded ? 'Recolher lotes da página' : 'Expandir lotes da página'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleCopyCronogramaSheets}
                  disabled={pendingCronogramaRows.length === 0}
                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  title="Copia somente os lotes pendentes (não lançados na Grade), colunas C até M, sem cabeçalho"
                >
                  <ClipboardCopy size={12} />
                  {selectedCronogramaRows.length > 0
                    ? `Copiar Selecionados (${selectedCronogramaRows.length}) (C → M)`
                    : `Copiar Pendentes (${pendingCronogramaRows.length}) (C → M)`}
                </button>
                {selectedCronogramaRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedCronogramaKeys({})}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <X size={11} /> Limpar seleção
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExportCronogramaExcel}
                  disabled={cronogramaRows.length === 0}
                  className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  title="Exporta Excel (.xlsx) recortado nas 13 colunas (A → M) do Cronograma"
                >
                  <FileSpreadsheet size={12} />
                  Exportar XLS (Cronograma)
                </button>
                <button
                  type="button"
                  onClick={() => handleCheckGrade()}
                  disabled={gradeLoading}
                  className="px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title="Reconsulta a planilha da Grade (Google Sheets) para marcar em verde os lotes já lançados"
                >
                  <Sheet size={12} className={gradeLoading ? 'animate-spin' : ''} />
                  {gradeLoading ? 'Verificando Grade...' : 'Verificar Grade'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowGradeConfig(v => !v)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  title="Gerenciar os links das planilhas semanais da Grade"
                >
                  <Link2 size={12} /> Links da Grade ({gradeSheetUrls.length})
                </button>
                {cronogramaRows.length > 0 && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white border border-slate-200 text-slate-700">
                    <span className="text-emerald-700">{launchedInGradeCount} na Grade</span>
                    {' • '}
                    <span className="text-amber-700">{pendingCronogramaRows.length} pendente(s)</span>
                  </span>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">Linhas/página:</span>
            <select
              value={pageSize}
              onChange={e => {
                setPageSize(Number(e.target.value))
                setPage(1)
              }}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700"
            >
              {[25, 50, 100, 250].map(sz => (
                <option key={sz} value={sz}>{sz}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Barra de status e configuração da Grade (Google Sheets) na Visão Cronograma */}
        {viewMode === 'cronograma' && (gradeInfo || gradeError || showGradeConfig) && (
          <div className="px-4 py-2 border-b border-slate-200 bg-emerald-50/40 space-y-2 text-xs">
            {(gradeInfo || gradeError) && (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                {gradeError ? (
                  <span className="text-rose-700 font-semibold flex items-center gap-1.5">
                    <AlertCircle size={13} /> {gradeError}
                  </span>
                ) : (
                  <span className="text-emerald-800 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 size={13} className="text-emerald-600" /> {gradeInfo} — lotes já lançados ficam em verde e bloqueados contra cópia duplicada.
                  </span>
                )}
              </div>
            )}

            {showGradeConfig && (
              <form onSubmit={handleSaveGradeConfig} className="space-y-2 pt-1">
                <div className="space-y-1.5">
                  <label className="block text-[10px] font-bold text-slate-600 uppercase">
                    Planilhas da Grade ativas (lidas e unificadas juntas — a última da lista tem prioridade)
                  </label>
                  <div className="space-y-1">
                    {gradeSheetUrls.map((url, idx) => {
                      const isLast = idx === gradeSheetUrls.length - 1
                      const idMatch = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
                      const shortId = idMatch?.[1] || url
                      return (
                        <div
                          key={`${url}-${idx}`}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px]"
                        >
                          <span
                            className={`px-1.5 py-0.5 rounded font-black text-[10px] shrink-0 ${
                              isLast ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            #{idx + 1}{isLast ? ' • Atual' : ''}
                          </span>
                          <span className="flex-1 min-w-0 truncate font-mono text-slate-700" title={url}>
                            {url}
                          </span>
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1 rounded hover:bg-slate-100 text-slate-500 hover:text-blue-600 shrink-0"
                            title={`Abrir planilha ${shortId}`}
                          >
                            <ExternalLink size={12} />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleRemoveGradeUrl(url)}
                            disabled={gradeSheetUrls.length <= 1}
                            className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer shrink-0"
                            title="Remover planilha"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="flex items-end gap-2 flex-wrap">
                  <div className="flex-1 min-w-[260px]">
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      Adicionar novo link do Google Sheets
                    </label>
                    <input
                      type="text"
                      value={newGradeUrl}
                      onChange={e => setNewGradeUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddGradeUrl}
                    className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={12} /> Adicionar
                  </button>
                  <div className="w-24">
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      Col. Lote
                    </label>
                    <input
                      type="text"
                      value={gradeLoteCol}
                      onChange={e => setGradeLoteCol(e.target.value.toUpperCase().slice(0, 2))}
                      placeholder="M"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-center text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingGradeCfg}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save size={12} /> {savingGradeCfg ? 'Salvando...' : 'Salvar e Verificar'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

        {loadingBase ? (
          <div className="py-16 text-center space-y-2">
            <RefreshCw size={24} className="animate-spin text-blue-600 mx-auto" />
            <p className="text-sm font-bold text-slate-700">{loadingProgress || 'Carregando Controle de Carga...'}</p>
          </div>
        ) : loadError ? (
          <div className="py-12 text-center space-y-2 text-rose-600">
            <AlertCircle size={24} className="mx-auto" />
            <p className="text-sm font-bold">{loadError}</p>
          </div>
        ) : sortedCargas.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <Truck size={28} className="text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-600">
              {cargas.length === 0 && !liveMode
                ? 'Nenhuma carga sincronizada ainda. Clique em "Sincronizar 90 dias" acima.'
                : 'Nenhuma carga encontrada com os filtros aplicados.'}
            </p>
          </div>
        ) : viewMode === 'cronograma' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white text-[10px] uppercase tracking-wider">
                  <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap bg-slate-800">A • Usuário</th>
                  <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap bg-slate-800">B • Data de geração</th>
                  <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={allPageCronogramaSelected}
                        onChange={toggleSelectAllPageCronograma}
                        className="w-3.5 h-3.5 rounded accent-emerald-500 cursor-pointer"
                        title="Marcar ou desmarcar todos os lotes desta página"
                      />
                      <span>C • ID Carga</span>
                    </label>
                  </th>
                  <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">D • Filial</th>
                  <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap">E • Rota (GEO/LOC)</th>
                  <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">F • Modal</th>
                  <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">G • Modalidade</th>
                  <th className="px-2.5 py-2.5 text-left font-bold whitespace-nowrap">H • Lote</th>
                  <th className="px-2.5 py-2.5 text-right font-bold whitespace-nowrap">I • Pedidos</th>
                  <th className="px-2.5 py-2.5 text-right font-bold whitespace-nowrap">J • Peças</th>
                  <th className="px-2.5 py-2.5 text-right font-bold whitespace-nowrap">K • M³</th>
                  <th className="px-2.5 py-2.5 text-right font-bold whitespace-nowrap">L • Peso</th>
                  <th className="px-2.5 py-2.5 text-right font-bold whitespace-nowrap">M • Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedCronograma.map((r, idx) => {
                  const isInGrade = gradeLotesSet.has(r.id_lote)
                  const isSel = !isInGrade && !!selectedCronogramaKeys[r.rowKey]
                  const isCopied = !!copiedCronogramaKeys[r.rowKey]
                  const pendingCargaCount = pendingCountByCarga[r.id_carga] || 0
                  return (
                    <tr
                      key={`${r.rowKey}-${idx}`}
                      className={`transition-colors ${
                        isInGrade
                          ? 'bg-emerald-100/80 hover:bg-emerald-100 border-l-4 border-l-emerald-500'
                          : isSel
                          ? 'bg-blue-50/70 hover:bg-blue-50'
                          : isCopied
                          ? 'bg-amber-50/40 hover:bg-amber-50/70'
                          : 'bg-white hover:bg-blue-50/40'
                      }`}
                    >
                      <td className={`px-2.5 py-2 whitespace-nowrap ${isInGrade ? 'text-emerald-900 font-semibold' : 'text-slate-600 bg-slate-50/60'}`}>
                        {r.usuario}
                      </td>
                      <td className={`px-2.5 py-2 text-center font-mono whitespace-nowrap ${isInGrade ? 'text-emerald-900' : 'text-slate-600 bg-slate-50/60'}`}>
                        {r.data_geracao}
                      </td>
                      <td className="px-2.5 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isSel}
                            disabled={isInGrade}
                            onChange={() => toggleCronogramaRowSelect(r.rowKey, r.id_lote)}
                            className="w-3.5 h-3.5 rounded accent-emerald-600 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                            title={isInGrade ? 'Lote já lançado na Grade (bloqueado contra duplicidade)' : 'Selecionar este lote para copiar'}
                          />
                          <span>{r.id_carga}</span>
                          {isInGrade ? (
                            <span
                              className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] font-sans font-black inline-flex items-center gap-1"
                              title="Lote já lançado na Grade — bloqueado para não duplicar"
                            >
                              <Lock size={9} /> Na Grade
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleCopySingleCargaCronograma(r.id_carga)}
                                disabled={pendingCargaCount === 0}
                                className="px-1.5 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-700 text-slate-500 text-[10px] font-sans font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                                title={`Copiar todos os ${pendingCargaCount} lote(s) pendente(s) da carga ${r.id_carga} (colunas C → M)`}
                              >
                                <Copy size={10} />
                                {pendingCargaCount > 1 ? `${pendingCargaCount}` : ''}
                              </button>
                              {isCopied && (
                                <span
                                  className="inline-flex items-center text-emerald-600"
                                  title="Copiado nesta sessão (clique em Verificar Grade após colar na planilha)"
                                >
                                  <CheckCircle2 size={12} />
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-center font-mono text-slate-700 whitespace-nowrap">{r.destino_filial}</td>
                      <td className="px-2.5 py-2 text-slate-700 max-w-[220px] truncate" title={r.destino_cliente}>{r.destino_cliente}</td>
                      <td className="px-2.5 py-2 text-center whitespace-nowrap">
                        {r.modal ? (
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black border ${
                              r.modal === 'VENDA'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : 'bg-purple-50 text-purple-700 border-purple-200'
                            }`}
                          >
                            {r.modal}
                          </span>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2 text-center font-semibold text-slate-800 whitespace-nowrap">{r.modalidade}</td>
                      <td className="px-2.5 py-2 font-mono font-bold text-indigo-700 whitespace-nowrap">{r.id_lote}</td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900">{r.pedidos.toLocaleString('pt-BR')}</td>
                      <td className="px-2.5 py-2 text-right font-mono text-slate-700">{r.pecas.toLocaleString('pt-BR')}</td>
                      <td className="px-2.5 py-2 text-right font-mono text-slate-700 whitespace-nowrap">{formatDecimalComma(r.cubagem, 4)}</td>
                      <td className="px-2.5 py-2 text-right font-mono text-slate-700 whitespace-nowrap">{formatDecimalComma(r.peso, 3)}</td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">{formatCurrencyBR(r.valor)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white text-[10px] uppercase tracking-wider">
                  <th className="px-2 py-2.5 text-center w-8">#</th>
                  {(
                    [
                      ['filial', 'Filial', 'text-center'],
                      ['id_carga', 'ID de carga', 'text-left'],
                      ['status_id', 'Status da carga', 'text-left'],
                      ['data_criacao', 'Data de criação', 'text-center'],
                      ['data_carregamento', 'Data e Hora do carregamento', 'text-center'],
                      ['transportador', 'Transportador', 'text-left'],
                      ['tipo_veiculo', 'Tipo do veículo', 'text-left'],
                      ['capacidade_veiculo', 'Capacidade', 'text-right'],
                      ['plano_transporte', 'Plano de transporte', 'text-left'],
                      ['total_lotes', 'Lotes', 'text-right'],
                      ['total_pedidos', 'Pedidos', 'text-right'],
                      ['pecas', 'Peças', 'text-right'],
                      ['cubagem', 'Cubagem', 'text-right'],
                      ['peso', 'Peso', 'text-right'],
                      ['valor', 'Valor da carga', 'text-right'],
                    ] as Array<[SortKey, string, string]>
                  ).map(([key, label, align]) => (
                    <th
                      key={key}
                      onClick={() => handleSort(key)}
                      className={`px-2.5 py-2.5 font-bold whitespace-nowrap cursor-pointer select-none hover:bg-slate-800 ${align}`}
                    >
                      <span className="inline-flex items-center gap-1">
                        {label}
                        {renderSortIcon(key)}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedCargas.map(c => {
                  const isExp = !!expandedIds[c.id_carga]
                  const lotes = c.lotes || []
                  return (
                    <React.Fragment key={c.id_carga}>
                      <tr
                        className={`hover:bg-blue-50/40 transition-colors ${
                          isExp ? 'bg-blue-50/30' : 'bg-white'
                        }`}
                      >
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => toggleExpandRow(c.id_carga)}
                            className="p-1 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                            title={isExp ? 'Recolher lotes' : `Ver ${lotes.length} lote(s) da carga`}
                          >
                            {isExp ? <ChevronDown size={14} className="text-blue-600" /> : <ChevronRight size={14} />}
                          </button>
                        </td>
                        <td className="px-2.5 py-2 text-center font-mono text-slate-600">{c.filial}</td>
                        <td className="px-2.5 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => copyText(c.id_carga, `Carga ${c.id_carga}`)}
                            className="inline-flex items-center gap-1 hover:text-blue-600 cursor-pointer group"
                            title="Clique para copiar o ID de carga"
                          >
                            {c.id_carga}
                            <Copy size={11} className="opacity-0 group-hover:opacity-70" />
                          </button>
                        </td>
                        <td className="px-2.5 py-2 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(
                              c.status_id
                            )}`}
                          >
                            {getCargaStatusLabel(c.status_id)}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-center font-mono text-slate-600 whitespace-nowrap">
                          {formatDateBR(c.data_criacao)}
                        </td>
                        <td className="px-2.5 py-2 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {formatDateTimeBR(c.data_carregamento)}
                        </td>
                        <td className="px-2.5 py-2 text-slate-700 max-w-[220px] truncate" title={c.transportador}>
                          {c.transportador || '-'}
                        </td>
                        <td className="px-2.5 py-2 text-slate-600 whitespace-nowrap">{c.tipo_veiculo || '-'}</td>
                        <td className="px-2.5 py-2 text-right font-mono text-slate-600 whitespace-nowrap">
                          {formatNumBR(c.capacidade_veiculo, 2)} m³
                        </td>
                        <td className="px-2.5 py-2 font-semibold text-slate-800 max-w-[240px] truncate" title={c.plano_transporte}>
                          {c.plano_transporte || '-'}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold text-indigo-700">
                          {c.total_lotes.toLocaleString('pt-BR')}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold text-slate-900">
                          {c.total_pedidos.toLocaleString('pt-BR')}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono text-slate-700">
                          {c.pecas.toLocaleString('pt-BR')}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono text-slate-700 whitespace-nowrap">
                          {formatNumBR(c.cubagem, 2)} m³
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono text-slate-700 whitespace-nowrap">
                          {formatNumBR(c.peso, 2)} kg
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                          {formatCurrencyBR(c.valor)}
                        </td>
                      </tr>

                      {/* SUB-TABELA EXPANSÍVEL DE LOTES DA CARGA */}
                      {isExp && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={16} className="px-4 py-3 border-b border-slate-200">
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2 text-[11px] font-black text-slate-700 uppercase">
                                <Layers size={13} className="text-indigo-600" />
                                Lotes da Carga {c.id_carga} ({lotes.length})
                              </div>
                              {lotes.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyText(
                                      lotes.map(l => l.id).filter(Boolean).join(','),
                                      `${lotes.length} lote(s)`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-blue-50 hover:border-blue-300 text-[11px] font-bold text-slate-700 flex items-center gap-1 cursor-pointer"
                                >
                                  <Copy size={11} /> Copiar todos os lotes ({lotes.length})
                                </button>
                              )}
                            </div>

                            {lotes.length === 0 ? (
                              <p className="text-xs text-slate-500 italic">Nenhum lote detalhado retornado para esta carga.</p>
                            ) : (
                              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                                <table className="w-full text-[11px] border-collapse">
                                  <thead>
                                    <tr className="bg-slate-100 text-slate-600 text-[10px] uppercase">
                                      <th className="px-2 py-1.5 text-left font-bold">ID Lote</th>
                                      <th className="px-2 py-1.5 text-left font-bold">Consolidação</th>
                                      <th className="px-2 py-1.5 text-center font-bold">Data Geração</th>
                                      <th className="px-2 py-1.5 text-left font-bold">Modalidade</th>
                                      <th className="px-2 py-1.5 text-center font-bold">Closeness</th>
                                      <th className="px-2 py-1.5 text-left font-bold">Tipo Pedido</th>
                                      <th className="px-2 py-1.5 text-left font-bold">Linha Prod.</th>
                                      <th className="px-2 py-1.5 text-left font-bold">Classificação</th>
                                      <th className="px-2 py-1.5 text-left font-bold">Usuário</th>
                                      <th className="px-2 py-1.5 text-left font-bold">Destino Filial</th>
                                      <th className="px-2 py-1.5 text-left font-bold">Destino Cliente</th>
                                      <th className="px-2 py-1.5 text-right font-bold">Pedidos</th>
                                      <th className="px-2 py-1.5 text-right font-bold">Peças</th>
                                      <th className="px-2 py-1.5 text-right font-bold">Cubagem</th>
                                      <th className="px-2 py-1.5 text-right font-bold">Peso</th>
                                      <th className="px-2 py-1.5 text-right font-bold">Valor</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {lotes.map((l, idx) => (
                                      <tr key={`${c.id_carga}-${l.id}-${idx}`} className="hover:bg-indigo-50/30">
                                        <td className="px-2 py-1.5 font-mono font-bold text-indigo-700 whitespace-nowrap">
                                          <button
                                            type="button"
                                            onClick={() => copyText(l.id, `Lote ${l.id}`)}
                                            className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                                            title="Copiar ID do lote"
                                          >
                                            {l.id}
                                            <Copy size={10} className="opacity-50" />
                                          </button>
                                        </td>
                                        <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap">{l.consolidacao || '-'}</td>
                                        <td className="px-2 py-1.5 text-center font-mono text-slate-600 whitespace-nowrap">
                                          {formatDateTimeBR(l.data_geracao)}
                                        </td>
                                        <td className="px-2 py-1.5 text-slate-700 whitespace-nowrap">{l.modalidade || '-'}</td>
                                        <td className="px-2 py-1.5 text-center">
                                          {l.closeness ? (
                                            <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-bold text-[10px]">Sim</span>
                                          ) : (
                                            <span className="text-slate-400">Não</span>
                                          )}
                                        </td>
                                        <td className="px-2 py-1.5 font-semibold text-slate-700 whitespace-nowrap">{l.tipo_pedido || '-'}</td>
                                        <td className="px-2 py-1.5 whitespace-nowrap">
                                          {l.linha_producao ? (
                                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                                              {l.linha_producao}
                                            </span>
                                          ) : (
                                            '-'
                                          )}
                                        </td>
                                        <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap">{l.classificacao || '-'}</td>
                                        <td className="px-2 py-1.5 text-slate-600 whitespace-nowrap">{l.usuario || '-'}</td>
                                        <td className="px-2 py-1.5 text-slate-700 max-w-[180px] truncate" title={l.destino_filial}>
                                          {l.destino_filial || '-'}
                                        </td>
                                        <td className="px-2 py-1.5 text-slate-700 max-w-[180px] truncate" title={l.destino_cliente}>
                                          {l.destino_cliente || '-'}
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono font-bold text-slate-800">{l.pedidos}</td>
                                        <td className="px-2 py-1.5 text-right font-mono text-slate-700">{l.pecas}</td>
                                        <td className="px-2 py-1.5 text-right font-mono text-slate-700 whitespace-nowrap">
                                          {formatNumBR(l.cubagem, 2)} m³
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono text-slate-700 whitespace-nowrap">
                                          {formatNumBR(l.peso, 2)} kg
                                        </td>
                                        <td className="px-2 py-1.5 text-right font-mono font-bold text-emerald-700 whitespace-nowrap">
                                          {formatCurrencyBR(l.valor)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* PAGINAÇÃO */}
        {activeTotalCount > 0 && (
          <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 flex-wrap text-xs">
            <span className="text-slate-600">
              Exibindo{' '}
              <strong>
                {((safePage - 1) * pageSize + 1).toLocaleString('pt-BR')}–
                {Math.min(safePage * pageSize, activeTotalCount).toLocaleString('pt-BR')}
              </strong>{' '}
              de <strong>{activeTotalCount.toLocaleString('pt-BR')}</strong>{' '}
              {viewMode === 'cronograma' ? 'lotes' : 'cargas'}
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage(1)}
                disabled={safePage <= 1}
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronsLeft size={13} />
              </button>
              <button
                type="button"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer flex items-center gap-1 font-bold"
              >
                <ChevronLeft size={13} /> Anterior
              </button>
              <span className="px-3 font-mono font-bold text-slate-700">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer flex items-center gap-1 font-bold"
              >
                Próxima <ChevronRight size={13} />
              </button>
              <button
                type="button"
                onClick={() => setPage(totalPages)}
                disabled={safePage >= totalPages}
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                <ChevronsRight size={13} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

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
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  ExternalLink,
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
} from 'lucide-react'
import {
  PCP_API_STATUS_MAP,
  PCP_API_ORDER_TYPE_MAP,
  type PcpApiOrder,
  type PcpApiManifest,
  type PcpApiSyncStatus,
  getStatusLabel,
  getOrderTypeLabel,
  formatIsoDateBR,
  parseTransportPlanUrl,
  fetchPcpApiManifest,
  fetchPcpApiChunk,
  getPcpApiSyncStatus,
  triggerPcpApiSync,
  resetPcpApiSyncStatus,
  runPcpApiLiveQuery,
} from '../lib/pcpApiService'

type SortKey =
  | 'status_id'
  | 'id_carga'
  | 'data_carga'
  | 'planos'
  | 'lote'
  | 'pedido'
  | 'closeness'
  | 'tipo_entrega_id'
  | 'modalidade'
  | 'cep'
  | 'filial_destino'
  | 'data_corte'
  | 'data_entrega'
  | 'data_liberacao'
  | 'cubagem'
  | 'valor'
  | 'peso'
  | 'pecas'

const ALL_STATUS_IDS = Object.keys(PCP_API_STATUS_MAP).map(Number)

function getStatusBadgeClass(statusId: number): string {
  switch (statusId) {
    case 4:
      return 'bg-emerald-50 text-emerald-700 border-emerald-200'
    case 2:
      return 'bg-blue-50 text-blue-700 border-blue-200'
    case 3:
      return 'bg-cyan-50 text-cyan-700 border-cyan-200'
    case 1:
    case 9:
    case 10:
    case 11:
    case 12:
    case 20:
    case 21:
      return 'bg-purple-50 text-purple-700 border-purple-200'
    case 5:
    case 6:
    case 15:
    case 19:
      return 'bg-rose-50 text-rose-700 border-rose-200'
    case 17:
    case 7:
      return 'bg-slate-100 text-slate-500 border-slate-200'
    default:
      return 'bg-amber-50 text-amber-700 border-amber-200'
  }
}

function formatDateTimeBR(iso?: string | null): string {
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

export const ApiPcpTab: React.FC = () => {
  // Dados sincronizados (Supabase Storage)
  const [manifest, setManifest] = useState<PcpApiManifest | null>(null)
  const [orders, setOrders] = useState<PcpApiOrder[]>([])
  const [loadingBase, setLoadingBase] = useState(true)
  const [loadingProgress, setLoadingProgress] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)

  // Status de sincronização (via performance_metrics)
  const [syncStatus, setSyncStatus] = useState<PcpApiSyncStatus>({ status: 'idle' })
  const [isTriggeringSync, setIsTriggeringSync] = useState(false)

  // Modo Consulta ao Vivo
  const [liveMode, setLiveMode] = useState(false)
  const [liveOrders, setLiveOrders] = useState<PcpApiOrder[]>([])
  const [liveLoading, setLiveLoading] = useState(false)
  const [liveInfo, setLiveInfo] = useState<string | null>(null)
  const [liveError, setLiveError] = useState<string | null>(null)

  // Filtros (espelhando a tela Revisão de Pedidos -> Pedidos)
  const [selectedStatuses, setSelectedStatuses] = useState<number[]>([])
  const [statusMenuOpen, setStatusMenuOpen] = useState(false)
  const statusMenuRef = useRef<HTMLDivElement>(null)

  const [selectedPlan, setSelectedPlan] = useState('')
  const [selectedOrderType, setSelectedOrderType] = useState('')
  const [selectedModal, setSelectedModal] = useState('')
  const [cutDateStart, setCutDateStart] = useState('')
  const [cutDateEnd, setCutDateEnd] = useState('')
  const [deliveryDateStart, setDeliveryDateStart] = useState('')
  const [deliveryDateEnd, setDeliveryDateEnd] = useState('')
  const [liberationDateStart, setLiberationDateStart] = useState('')
  const [liberationDateEnd, setLiberationDateEnd] = useState('')
  const [orderIdsInput, setOrderIdsInput] = useState('')
  const [quickSearch, setQuickSearch] = useState('')
  const [cepPresenceFilter, setCepPresenceFilter] = useState<'all' | 'with_cep' | 'without_cep'>('all')

  // Ordenação e paginação
  const [sortKey, setSortKey] = useState<SortKey>('data_liberacao')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)

  // Feedback de cópia
  const [copiedToast, setCopiedToast] = useState<string | null>(null)

  // Fecha dropdown de status ao clicar fora
  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (statusMenuRef.current && !statusMenuRef.current.contains(e.target as Node)) {
        setStatusMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  // Carrega manifest + chunks mensais do Supabase Storage
  const loadSyncedBase = useCallback(async () => {
    setLoadingBase(true)
    setLoadError(null)
    setLoadingProgress('Consultando índice da base sincronizada...')
    try {
      const m = await fetchPcpApiManifest()
      setManifest(m)
      if (!m || !m.chunks || m.chunks.length === 0) {
        setOrders([])
        setLoadingProgress('')
        setLoadingBase(false)
        return
      }

      const chunks = m.chunks
      setLoadingProgress(`Carregando ${chunks.length} mês(es) em paralelo (${m.total_orders.toLocaleString('pt-BR')} pedidos)...`)
      const chunkArrays = await Promise.all(
        chunks.map(ch => fetchPcpApiChunk(ch.file, m.updated_at))
      )
      const all: PcpApiOrder[] = []
      for (let i = 0; i < chunkArrays.length; i++) {
        const rows = chunkArrays[i]
        for (let j = 0; j < rows.length; j++) {
          all.push(rows[j])
        }
      }
      setOrders(all)
      setLoadingProgress('')
    } catch (err: any) {
      setLoadError(err?.message || 'Erro ao carregar base da API PCP.')
    } finally {
      setLoadingBase(false)
    }
  }, [])

  // Carga inicial
  useEffect(() => {
    loadSyncedBase()
    getPcpApiSyncStatus().then(setSyncStatus)
  }, [loadSyncedBase])

  // Polling de progresso enquanto sincronização estiver rodando (recarrega base ao publicar novos lotes)
  const lastLoadedOrdersRef = useRef<number>(0)
  useEffect(() => {
    if (syncStatus.status !== 'running' && syncStatus.status !== 'requested') return
    const timer = setInterval(async () => {
      const st = await getPcpApiSyncStatus()
      setSyncStatus(st)
      if (st.status === 'completed') {
        loadSyncedBase()
      } else if (st.status === 'running' && st.total_orders && st.total_orders > lastLoadedOrdersRef.current + 1500) {
        lastLoadedOrdersRef.current = st.total_orders
        loadSyncedBase()
      }
    }, 4000)
    return () => clearInterval(timer)
  }, [syncStatus.status, loadSyncedBase])

  // Fonte ativa (base sincronizada 90d ou resultado da consulta ao vivo)
  const activeDataset = liveMode ? liveOrders : orders

  // Opções dinâmicas de filtros extraídas da base carregada
  const { modalOptions, planOptions, statusCounts } = useMemo(() => {
    const modals = new Set<string>()
    const plans = new Set<string>()
    const sCounts: Record<number, number> = {}

    for (let i = 0; i < activeDataset.length; i++) {
      const o = activeDataset[i]
      if (o.modalidade) modals.add(o.modalidade)
      sCounts[o.status_id] = (sCounts[o.status_id] || 0) + 1
      for (let j = 0; j < o.planos.length; j++) {
        plans.add(o.planos[j])
      }
    }

    return {
      modalOptions: Array.from(modals).sort(),
      planOptions: Array.from(plans).sort(),
      statusCounts: sCounts,
    }
  }, [activeDataset])

  // Parse dos IDs de pedidos digitados/colados (separados por vírgula, espaço, quebra de linha ou ;)
  const parsedOrderIds = useMemo(() => {
    if (!orderIdsInput.trim()) return []
    return Array.from(
      new Set(
        orderIdsInput
          .split(/[,;\s\n]+/)
          .map(s => s.trim())
          .filter(Boolean)
      )
    )
  }, [orderIdsInput])

  // Filtragem local instantânea
  const filteredOrders = useMemo(() => {
    const statusSet = selectedStatuses.length > 0 ? new Set(selectedStatuses) : null
    const idSet = parsedOrderIds.length > 0 ? new Set(parsedOrderIds) : null
    const planLower = selectedPlan.trim().toLowerCase()
    const quickLower = quickSearch.trim().toLowerCase()

    return activeDataset.filter(o => {
      if (statusSet && !statusSet.has(o.status_id)) return false
      if (selectedOrderType && String(o.tipo_entrega_id) !== selectedOrderType) return false
      if (selectedModal && o.modalidade !== selectedModal) return false

      if (planLower) {
        const hasPlan = o.planos.some(p => p.toLowerCase().includes(planLower))
        if (!hasPlan) return false
      }

      if (cutDateStart && (!o.data_corte || o.data_corte < cutDateStart)) return false
      if (cutDateEnd && (!o.data_corte || o.data_corte > cutDateEnd)) return false

      if (deliveryDateStart && (!o.data_entrega || o.data_entrega < deliveryDateStart)) return false
      if (deliveryDateEnd && (!o.data_entrega || o.data_entrega > deliveryDateEnd)) return false

      if (liberationDateStart && (!o.data_liberacao || o.data_liberacao < liberationDateStart)) return false
      if (liberationDateEnd && (!o.data_liberacao || o.data_liberacao > liberationDateEnd)) return false

      if (idSet && !idSet.has(o.pedido) && !(o.lote && idSet.has(o.lote))) return false

      if (cepPresenceFilter === 'with_cep' && !String(o.cep || '').trim()) return false
      if (cepPresenceFilter === 'without_cep' && String(o.cep || '').trim() !== '') return false

      if (quickLower) {
        const hay = `${o.pedido} ${o.id_carga} ${o.lote} ${o.cep} ${o.filial_destino} ${o.modalidade} ${o.planos.join(' ')}`.toLowerCase()
        if (!hay.includes(quickLower)) return false
      }

      return true
    })
  }, [
    activeDataset,
    selectedStatuses,
    selectedOrderType,
    selectedModal,
    selectedPlan,
    cutDateStart,
    cutDateEnd,
    deliveryDateStart,
    deliveryDateEnd,
    liberationDateStart,
    liberationDateEnd,
    parsedOrderIds,
    quickSearch,
    cepPresenceFilter,
  ])

  // Ordenação
  const sortedOrders = useMemo(() => {
    const copy = [...filteredOrders]
    const dir = sortDir === 'asc' ? 1 : -1
    copy.sort((a, b) => {
      if (sortKey === 'cubagem' || sortKey === 'valor' || sortKey === 'peso' || sortKey === 'pecas' || sortKey === 'status_id' || sortKey === 'tipo_entrega_id') {
        return (a[sortKey] - b[sortKey]) * dir
      }
      if (sortKey === 'planos') {
        return (a.planos[0] || '').localeCompare(b.planos[0] || '') * dir
      }
      return String(a[sortKey] || '').localeCompare(String(b[sortKey] || '')) * dir
    })
    return copy
  }, [filteredOrders, sortKey, sortDir])

  // Reseta página ao alterar filtros
  useEffect(() => {
    setPage(1)
  }, [
    selectedStatuses,
    selectedOrderType,
    selectedModal,
    selectedPlan,
    cutDateStart,
    cutDateEnd,
    deliveryDateStart,
    deliveryDateEnd,
    liberationDateStart,
    liberationDateEnd,
    orderIdsInput,
    quickSearch,
    cepPresenceFilter,
    liveMode,
  ])

  // KPIs dinâmicos sobre a seleção filtrada
  const kpis = useMemo(() => {
    let totalPecas = 0
    let totalCubagem = 0
    let totalPeso = 0
    let totalValor = 0
    let emCarga = 0
    let emCarteira = 0

    for (let i = 0; i < filteredOrders.length; i++) {
      const o = filteredOrders[i]
      totalPecas += o.pecas
      totalCubagem += o.cubagem
      totalPeso += o.peso
      totalValor += o.valor
      if (o.status_id === 4) emCarga++
      else if (o.status_id === 2) emCarteira++
    }

    return {
      totalPedidos: filteredOrders.length,
      totalPecas,
      totalCubagem,
      totalPeso,
      totalValor,
      emCarga,
      emCarteira,
    }
  }, [filteredOrders])

  // Contagens dedicadas: Pedidos PROGRAMADOS (tipo_entrega_id = 3) em 2 - Carteira (status_id = 2)
  // Separados entre COM CEP (PROG. CARTEIRA) e SEM CEP (ECOM)
  const { programadosComCepCount, programadosEcomSemCepCount } = useMemo(() => {
    let comCep = 0
    let semCep = 0
    for (let i = 0; i < activeDataset.length; i++) {
      const o = activeDataset[i]
      if (o.status_id === 2 && o.tipo_entrega_id === 3) {
        if (String(o.cep || '').trim()) comCep++
        else semCep++
      }
    }
    return { programadosComCepCount: comCep, programadosEcomSemCepCount: semCep }
  }, [activeDataset])

  const isProgramadosCarteiraActive =
    selectedStatuses.length === 1 &&
    selectedStatuses[0] === 2 &&
    selectedOrderType === '3' &&
    cepPresenceFilter === 'with_cep'

  const isEcomSemCepActive =
    selectedStatuses.length === 1 &&
    selectedStatuses[0] === 2 &&
    selectedOrderType === '3' &&
    cepPresenceFilter === 'without_cep'

  const handleToggleProgramadosCarteira = () => {
    if (isProgramadosCarteiraActive) {
      setSelectedStatuses([])
      setSelectedOrderType('')
      setCepPresenceFilter('all')
    } else {
      setSelectedStatuses([2])
      setSelectedOrderType('3')
      setCepPresenceFilter('with_cep')
    }
  }

  const handleToggleEcomSemCep = () => {
    if (isEcomSemCepActive) {
      setSelectedStatuses([])
      setSelectedOrderType('')
      setCepPresenceFilter('all')
    } else {
      setSelectedStatuses([2])
      setSelectedOrderType('3')
      setCepPresenceFilter('without_cep')
    }
  }

  const totalPages = Math.max(1, Math.ceil(sortedOrders.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedOrders = useMemo(() => {
    const from = (safePage - 1) * pageSize
    return sortedOrders.slice(from, from + pageSize)
  }, [sortedOrders, safePage, pageSize])

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir('desc')
    }
  }

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={11} className="text-slate-400 opacity-60 shrink-0" />
    return sortDir === 'asc'
      ? <ArrowUp size={11} className="text-cyan-300 shrink-0" />
      : <ArrowDown size={11} className="text-cyan-300 shrink-0" />
  }

  const copyText = (text: string, label: string) => {
    const done = () => {
      setCopiedToast(label)
      setTimeout(() => setCopiedToast(null), 2200)
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => {
        const ta = document.createElement('textarea')
        ta.value = text
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
        done()
      })
    } else {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
      done()
    }
  }

  const handleTriggerSync = async (days: number, force: boolean = false, fast: boolean = false) => {
    setIsTriggeringSync(true)
    const res = await triggerPcpApiSync(days, force, fast)
    setSyncStatus({
      status: res.success ? 'requested' : 'error',
      message: res.message,
      days_window: days,
    })
    setIsTriggeringSync(false)
  }

  const handleLiveQuery = async () => {
    setLiveLoading(true)
    setLiveError(null)
    setLiveInfo(null)
    try {
      const filters: Record<string, any> = { limit: 100, offset: 0 }
      if (parsedOrderIds.length > 0) filters.orderIds = parsedOrderIds.join(',')
      if (selectedStatuses.length > 0) filters.status = selectedStatuses.join(',')
      if (selectedOrderType) filters.typeOrders = selectedOrderType
      if (cutDateStart) filters.cutDateStart = cutDateStart
      if (cutDateEnd) filters.cutDateEnd = cutDateEnd
      if (deliveryDateStart) filters.deliveryDateStart = deliveryDateStart
      if (deliveryDateEnd) filters.deliveryDateEnd = deliveryDateEnd
      if (liberationDateStart) filters.liberationDateStart = liberationDateStart
      if (liberationDateEnd) filters.liberationDateEnd = liberationDateEnd

      const res = await runPcpApiLiveQuery(filters)
      if (!res.success) {
        setLiveError(res.error || 'Falha ao consultar API PCP ao vivo.')
      } else {
        setLiveOrders(res.records)
        setLiveMode(true)
        setLiveInfo(
          `Consulta ao vivo (${res.source === 'local' ? 'Servidor Local' : 'Sentinela Corporativo'}): ${res.records.length.toLocaleString('pt-BR')} exibidos de ${res.totalRecords.toLocaleString('pt-BR')} encontrados na API.`
        )
      }
    } catch (err: any) {
      setLiveError(err?.message || 'Erro inesperado na consulta ao vivo.')
    } finally {
      setLiveLoading(false)
    }
  }

  const clearAllFilters = () => {
    setSelectedStatuses([])
    setSelectedPlan('')
    setSelectedOrderType('')
    setSelectedModal('')
    setCutDateStart('')
    setCutDateEnd('')
    setDeliveryDateStart('')
    setDeliveryDateEnd('')
    setLiberationDateStart('')
    setLiberationDateEnd('')
    setOrderIdsInput('')
    setQuickSearch('')
    setCepPresenceFilter('all')
    setLiveMode(false)
    setLiveInfo(null)
    setLiveError(null)
  }

  // Exportação Excel (.xlsx)
  const handleExportExcel = () => {
    if (sortedOrders.length === 0) return
    const rows = sortedOrders.map(o => ({
      'Status do pedido': getStatusLabel(o.status_id),
      'ID Carga': o.id_carga || '-',
      'Data Carga': formatIsoDateBR(o.data_carga),
      'Plano de Transporte': o.planos.join(' | ') || '-',
      'Lote': o.lote || '-',
      'Pedido': o.pedido,
      'Closeness': o.closeness || '',
      'Tipo de entrega': getOrderTypeLabel(o.tipo_entrega_id),
      'Modalidade': o.modalidade || '-',
      'CEP': o.cep || '',
      'Filial de Destino': o.filial_destino || '',
      'Data de corte': formatIsoDateBR(o.data_corte),
      'Data de entrega': formatIsoDateBR(o.data_entrega),
      'Data de liberação': formatIsoDateBR(o.data_liberacao),
      'Cubagem do pedido (m³)': Number(o.cubagem.toFixed(4)),
      'Valor do pedido (R$)': Number(o.valor.toFixed(2)),
      'Peso do pedido (kg)': Number(o.peso.toFixed(2)),
      'Total de peças': o.pecas,
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'API PCP')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    XLSX.writeFile(wb, `API_PCP_CD994_${stamp}.xlsx`)
  }

  // Exportação CSV (ponto e vírgula, UTF-8 com BOM para abrir direto no Excel PT-BR)
  const handleExportCsv = () => {
    if (sortedOrders.length === 0) return
    const headers = [
      'Status do pedido',
      'ID Carga',
      'Data Carga',
      'Plano de Transporte',
      'Lote',
      'Pedido',
      'Closeness',
      'Tipo de entrega',
      'Modalidade',
      'CEP',
      'Filial de Destino',
      'Data de corte',
      'Data de entrega',
      'Data de liberação',
      'Cubagem do pedido',
      'Valor do pedido',
      'Peso do pedido',
      'Total de peças',
    ]
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = [headers.map(esc).join(';')]
    for (const o of sortedOrders) {
      lines.push(
        [
          getStatusLabel(o.status_id),
          o.id_carga || '-',
          formatIsoDateBR(o.data_carga),
          o.planos.join(' | ') || '-',
          o.lote || '-',
          o.pedido,
          o.closeness || '',
          getOrderTypeLabel(o.tipo_entrega_id),
          o.modalidade || '-',
          o.cep || '',
          o.filial_destino || '',
          formatIsoDateBR(o.data_corte),
          formatIsoDateBR(o.data_entrega),
          formatIsoDateBR(o.data_liberacao),
          o.cubagem.toFixed(2).replace('.', ','),
          o.valor.toFixed(2).replace('.', ','),
          o.peso.toFixed(2).replace('.', ','),
          o.pecas,
        ]
          .map(esc)
          .join(';')
      )
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    a.href = url
    a.download = `API_PCP_CD994_${stamp}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const toggleStatus = (id: number) => {
    setSelectedStatuses(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }

  const isSyncRunning = syncStatus.status === 'running' || syncStatus.status === 'requested'
  const syncPct =
    syncStatus.target_days && syncStatus.synced_days !== undefined
      ? Math.min(100, Math.round((syncStatus.synced_days / Math.max(1, syncStatus.target_days)) * 100))
      : 0

  return (
    <div className="space-y-4">
      {/* Toast de cópia */}
      {copiedToast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl border border-cyan-500/40">
          <CheckCircle2 size={14} className="text-emerald-400" />
          <span>{copiedToast}</span>
        </div>
      )}

      {/* CABEÇALHO E CONTROLES DE SINCRONIZAÇÃO */}
      <div className="bg-gradient-to-r from-[#07152e] via-[#0c2348] to-[#07152e] rounded-2xl p-4 border border-blue-500/25 shadow-md text-white">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shadow-lg shadow-amber-500/20 shrink-0">
              <Zap size={20} className="text-slate-950" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-black tracking-tight text-white">
                  API PCP — Revisão de Pedidos (CD-994)
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400/20 text-amber-300 border border-amber-400/30">
                  planejamento.magazineluiza.com.br
                </span>
                {manifest && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                    Janela {manifest.days_window}d ({formatIsoDateBR(manifest.date_from)} a {formatIsoDateBR(manifest.date_to)})
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 mt-1 text-[11px] text-slate-300 flex-wrap">
                <span className="flex items-center gap-1">
                  <Clock size={12} className="text-cyan-400" />
                  Última sincronização: <strong className="text-cyan-200">{formatDateTimeBR(manifest?.updated_at)}</strong>
                </span>
                {manifest && (
                  <span className="flex items-center gap-1">
                    <Database size={12} className="text-cyan-400" />
                    Base nuvem: <strong className="text-white">{manifest.total_orders.toLocaleString('pt-BR')}</strong> pedidos ({manifest.synced_days}/{manifest.target_days} dias)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => handleTriggerSync(90, false, true)}
              disabled={isTriggeringSync || isSyncRunning}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold shadow cursor-pointer transition"
              title="Atualização ultrarrápida (~30s): puxa todos os status ativos + todos os pedidos da sua carteira atual (funciona 24h)"
            >
              <RefreshCw size={13} className={isSyncRunning ? 'animate-spin' : ''} />
              <span>Atualizar Agora (~30s)</span>
            </button>

            <button
              type="button"
              onClick={() => handleTriggerSync(90, false)}
              disabled={isTriggeringSync || isSyncRunning}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-slate-950 text-xs font-black shadow cursor-pointer transition"
              title="Sincroniza os últimos 90 dias (Data de Liberação / Corte) com cache inteligente"
            >
              <Cloud size={13} />
              <span>Sincronizar 90 dias</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setLiveMode(false)
                loadSyncedBase()
              }}
              disabled={loadingBase}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 cursor-pointer transition"
              title="Recarrega os chunks mais recentes do Supabase"
            >
              <RefreshCw size={13} className={loadingBase ? 'animate-spin' : ''} />
              <span>Recarregar</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={sortedOrders.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold shadow cursor-pointer transition"
            >
              <FileSpreadsheet size={13} />
              <span>Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={sortedOrders.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-white text-xs font-bold border border-slate-500/40 cursor-pointer transition"
            >
              <Download size={13} />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Barra de progresso da sincronização */}
        {(isSyncRunning || syncStatus.status === 'error') && (
          <div className="mt-3 pt-3 border-t border-white/10">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className={`font-semibold flex items-center gap-1.5 ${syncStatus.status === 'error' ? 'text-rose-300' : 'text-cyan-200'}`}>
                {syncStatus.status === 'error' ? <AlertCircle size={14} /> : <RefreshCw size={13} className="animate-spin" />}
                {syncStatus.message || 'Sincronizando com a API PCP...'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {isSyncRunning && syncStatus.target_days ? (
                  <span className="font-mono font-bold text-amber-300">{syncPct}%</span>
                ) : null}
                <button
                  type="button"
                  onClick={async () => {
                    await resetPcpApiSyncStatus()
                    setSyncStatus({ status: 'idle' })
                  }}
                  className="text-[10px] text-slate-300 hover:text-white underline cursor-pointer"
                  title="Limpar barra de status caso a janela do sincronizador tenha sido fechada manualmente"
                >
                  Ocultar/Resetar
                </button>
              </div>
            </div>
            {isSyncRunning && (
              <div className="w-full h-2 bg-slate-900/80 rounded-full overflow-hidden border border-white/10">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 via-blue-400 to-amber-400 transition-all duration-500"
                  style={{ width: `${Math.max(5, syncPct)}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* CARDS DE KPIs (DINÂMICOS SOBRE OS PEDIDOS FILTRADOS) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Package size={13} className="text-blue-600" /> Pedidos Filtrados
          </span>
          <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">
            {kpis.totalPedidos.toLocaleString('pt-BR')}
          </p>
          <span className="text-[10px] text-slate-400">
            {liveMode ? 'Consulta ao vivo' : `De ${orders.length.toLocaleString('pt-BR')} na base`}
          </span>
        </div>

        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Truck size={13} className="text-emerald-600" /> Em Carga / Carteira
          </span>
          <p className="text-lg font-black text-emerald-700 mt-1 tabular-nums">
            {kpis.emCarga.toLocaleString('pt-BR')}{' '}
            <span className="text-xs font-bold text-blue-600">/ {kpis.emCarteira.toLocaleString('pt-BR')}</span>
          </p>
          <span className="text-[10px] text-slate-400">Status 4 / Status 2</span>
        </div>

        <button
          type="button"
          onClick={handleToggleProgramadosCarteira}
          title={
            isProgramadosCarteiraActive
              ? 'Clique para remover o filtro de Programados em Carteira (com CEP)'
              : 'Clique para filtrar somente pedidos PROGRAMADOS em 2 - Carteira COM CEP'
          }
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
            isProgramadosCarteiraActive
              ? 'bg-sky-50 border-sky-500 ring-2 ring-sky-400/50 shadow-sm'
              : 'bg-white border-slate-200 hover:border-sky-400 hover:bg-sky-50/40 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-bold text-sky-700 uppercase flex items-center gap-1 truncate">
              <Clock size={13} className="text-sky-600 shrink-0" /> Prog. Carteira
            </span>
            {isProgramadosCarteiraActive && (
              <span className="px-1.5 py-0.5 rounded bg-sky-600 text-white text-[9px] font-bold uppercase shrink-0">
                Ativo
              </span>
            )}
          </div>
          <p className="text-xl font-black text-sky-700 mt-1 tabular-nums">
            {programadosComCepCount.toLocaleString('pt-BR')}
          </p>
          <span className="text-[10px] text-slate-500">
            {isProgramadosCarteiraActive ? 'Clique para limpar' : 'Com CEP · 2 - Carteira'}
          </span>
        </button>

        <button
          type="button"
          onClick={handleToggleEcomSemCep}
          title={
            isEcomSemCepActive
              ? 'Clique para remover o filtro ECOM (Programados sem CEP)'
              : 'Clique para filtrar somente pedidos PROGRAMADOS em 2 - Carteira SEM CEP (ECOM)'
          }
          className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
            isEcomSemCepActive
              ? 'bg-orange-50 border-orange-500 ring-2 ring-orange-400/50 shadow-sm'
              : 'bg-white border-slate-200 hover:border-orange-400 hover:bg-orange-50/40 shadow-2xs'
          }`}
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-bold text-orange-700 uppercase flex items-center gap-1 truncate">
              <Zap size={13} className="text-orange-600 shrink-0" /> ECOM
            </span>
            {isEcomSemCepActive && (
              <span className="px-1.5 py-0.5 rounded bg-orange-600 text-white text-[9px] font-bold uppercase shrink-0">
                Ativo
              </span>
            )}
          </div>
          <p className="text-xl font-black text-orange-700 mt-1 tabular-nums">
            {programadosEcomSemCepCount.toLocaleString('pt-BR')}
          </p>
          <span className="text-[10px] text-slate-500">
            {isEcomSemCepActive ? 'Clique para limpar' : 'Sem CEP · 2 - Carteira'}
          </span>
        </button>

        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Boxes size={13} className="text-indigo-600" /> Total de Peças
          </span>
          <p className="text-xl font-black text-indigo-700 mt-1 tabular-nums">
            {kpis.totalPecas.toLocaleString('pt-BR')}
          </p>
          <span className="text-[10px] text-slate-400">Soma das peças</span>
        </div>

        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Layers size={13} className="text-purple-600" /> Cubagem Total
          </span>
          <p className="text-xl font-black text-purple-700 mt-1 tabular-nums">
            {kpis.totalCubagem.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{' '}
            <span className="text-xs font-normal">m³</span>
          </p>
          <span className="text-[10px] text-slate-400">Metragem cúbica</span>
        </div>

        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Scale size={13} className="text-amber-600" /> Peso Total
          </span>
          <p className="text-xl font-black text-amber-700 mt-1 tabular-nums">
            {kpis.totalPeso.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}{' '}
            <span className="text-xs font-normal">kg</span>
          </p>
          <span className="text-[10px] text-slate-400">Peso líquido</span>
        </div>

        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <span className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <DollarSign size={13} className="text-slate-600" /> Valor Total
          </span>
          <p className="text-lg font-black text-slate-900 mt-1 tabular-nums">
            {kpis.totalValor >= 1_000_000
              ? `R$ ${(kpis.totalValor / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`
              : formatCurrencyBR(kpis.totalValor)}
          </p>
          <span className="text-[10px] text-slate-400">Soma dos pedidos</span>
        </div>
      </div>

      {/* PAINEL DE FILTROS (IGUAL À TELA REVISÃO DE PEDIDOS -> PEDIDOS) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-bold">
              <Filter size={13} /> Filtros
            </span>
            {liveMode && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold">
                <Zap size={12} /> Modo Consulta ao Vivo
                <button
                  type="button"
                  onClick={() => {
                    setLiveMode(false)
                    setLiveInfo(null)
                  }}
                  className="ml-1 underline hover:text-amber-950 cursor-pointer"
                >
                  Voltar p/ Base 90d
                </button>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleLiveQuery}
              disabled={liveLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs cursor-pointer transition"
              title="Consulta diretamente na API PCP Magalu com os filtros / IDs informados"
            >
              <Zap size={13} className={liveLoading ? 'animate-pulse' : ''} />
              <span>{liveLoading ? 'Consultando API...' : 'Buscar na API ao Vivo'}</span>
            </button>
            <button
              type="button"
              onClick={clearAllFilters}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition"
            >
              <X size={13} />
              <span>Limpar</span>
            </button>
          </div>
        </div>

        {liveInfo && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
            <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
            <span>{liveInfo}</span>
          </div>
        )}

        {(liveError || loadError) && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
            <AlertCircle size={14} className="shrink-0" />
            <span>{liveError || loadError}</span>
          </div>
        )}

        {/* Linha 1: Status, Plano de Transporte, Tipo de Entrega, Modalidade */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Multi-select Status do pedido */}
          <div className="relative" ref={statusMenuRef}>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Status do pedido</label>
            <button
              type="button"
              onClick={() => setStatusMenuOpen(v => !v)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs bg-slate-50 hover:bg-slate-100 border border-slate-300 rounded-lg text-slate-800 font-medium cursor-pointer"
            >
              <span className="truncate">
                {selectedStatuses.length === 0
                  ? 'Todos os status (23)'
                  : selectedStatuses.length === 1
                    ? getStatusLabel(selectedStatuses[0])
                    : `${selectedStatuses.length} selecionados`}
              </span>
              <ChevronDown size={14} className="text-slate-500 shrink-0" />
            </button>

            {statusMenuOpen && (
              <div className="absolute left-0 right-0 mt-1 z-40 bg-white border border-slate-200 rounded-xl shadow-xl max-h-72 overflow-y-auto p-1.5">
                <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100 mb-1">
                  <button
                    type="button"
                    onClick={() => setSelectedStatuses([])}
                    className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedStatuses([2, 3, 4])}
                    className="text-[11px] font-bold text-emerald-600 hover:underline cursor-pointer"
                  >
                    Ativos (2,3,4)
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatusMenuOpen(false)}
                    className="text-[11px] font-bold text-slate-500 hover:underline cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
                {ALL_STATUS_IDS.map(id => {
                  const checked = selectedStatuses.includes(id)
                  const cnt = statusCounts[id] || 0
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => toggleStatus(id)}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left text-xs cursor-pointer transition ${
                        checked ? 'bg-blue-50 text-blue-800 font-bold' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            checked ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'
                          }`}
                        >
                          {checked && <Check size={11} />}
                        </span>
                        <span className="truncate">{PCP_API_STATUS_MAP[id]}</span>
                      </span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {cnt.toLocaleString('pt-BR')}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Plano de transporte */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Plano de Transporte</label>
            <input
              type="text"
              list="api-pcp-plans-list"
              value={selectedPlan}
              onChange={e => setSelectedPlan(e.target.value)}
              placeholder="Todos ou digite parte do plano..."
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <datalist id="api-pcp-plans-list">
              {planOptions.slice(0, 300).map(p => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </div>

          {/* Tipo de entrega */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Tipo de entrega</label>
            <select
              value={selectedOrderType}
              onChange={e => setSelectedOrderType(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todos os tipos (4)</option>
              {Object.entries(PCP_API_ORDER_TYPE_MAP).map(([id, label]) => (
                <option key={id} value={id}>
                  {id} - {label}
                </option>
              ))}
            </select>
          </div>

          {/* Modalidade */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Modalidade</label>
            <select
              value={selectedModal}
              onChange={e => setSelectedModal(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todas as modalidades ({modalOptions.length})</option>
              {modalOptions.map(m => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Linha 2: Datas (Corte, Entrega, Liberação) + Busca Rápida */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Intervalo Data de corte</label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="date"
                value={cutDateStart}
                onChange={e => setCutDateStart(e.target.value)}
                className="px-2 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
              />
              <input
                type="date"
                value={cutDateEnd}
                onChange={e => setCutDateEnd(e.target.value)}
                className="px-2 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Intervalo Data de entrega</label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="date"
                value={deliveryDateStart}
                onChange={e => setDeliveryDateStart(e.target.value)}
                className="px-2 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
              />
              <input
                type="date"
                value={deliveryDateEnd}
                onChange={e => setDeliveryDateEnd(e.target.value)}
                className="px-2 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Intervalo Data de liberação</label>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="date"
                value={liberationDateStart}
                onChange={e => setLiberationDateStart(e.target.value)}
                className="px-2 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
              />
              <input
                type="date"
                value={liberationDateEnd}
                onChange={e => setLiberationDateEnd(e.target.value)}
                className="px-2 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Busca rápida (Carga, Lote, CEP, Filial)
            </label>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={quickSearch}
                onChange={e => setQuickSearch(e.target.value)}
                placeholder="Ex.: 7089736, 15122122, 60115280, 752..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Linha 3: Busca por múltiplos IDs de pedidos ou lotes */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] font-bold text-slate-600">
              Pedidos ou Lotes (múltiplos — separe por vírgula, espaço ou quebra de linha)
            </label>
            {parsedOrderIds.length > 0 && (
              <span className="text-[11px] font-bold text-blue-600">
                {parsedOrderIds.length} código(s) informado(s)
              </span>
            )}
          </div>
          <textarea
            rows={2}
            value={orderIdsInput}
            onChange={e => setOrderIdsInput(e.target.value)}
            placeholder="Cole aqui um ou vários números de pedidos ou lotes (ex.: 1188291193, 1004775, 15122122)..."
            className="w-full px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
          />
        </div>
      </div>

      {/* TABELA COM TODAS AS 18 COLUNAS OFICIAIS */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* Barra superior da tabela */}
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span className="font-bold text-slate-800">
              {sortedOrders.length.toLocaleString('pt-BR')} pedido(s)
            </span>
            {sortedOrders.length > 0 && (
              <span>
                • Exibindo{' '}
                <strong>
                  {((safePage - 1) * pageSize + 1).toLocaleString('pt-BR')}–
                  {Math.min(safePage * pageSize, sortedOrders.length).toLocaleString('pt-BR')}
                </strong>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {sortedOrders.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const ids = Array.from(new Set(sortedOrders.slice(0, 5000).map(o => o.pedido))).join(', ')
                  copyText(ids, `${Math.min(sortedOrders.length, 5000)} pedido(s) copiados!`)
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-700 cursor-pointer"
                title="Copiar lista de pedidos filtrados separados por vírgula"
              >
                <Copy size={12} />
                <span>Copiar Pedidos</span>
              </button>
            )}

            <div className="flex items-center gap-1.5 text-xs text-slate-600">
              <span>Por página:</span>
              <select
                value={pageSize}
                onChange={e => {
                  setPageSize(Number(e.target.value))
                  setPage(1)
                }}
                className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-800"
              >
                {[25, 50, 100, 250].map(n => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Estado de carregamento ou vazio */}
        {loadingBase ? (
          <div className="p-12 flex flex-col items-center justify-center text-slate-500 gap-3">
            <RefreshCw size={28} className="animate-spin text-blue-600" />
            <p className="text-sm font-bold text-slate-700">Carregando base da API PCP...</p>
            {loadingProgress && <p className="text-xs text-slate-500">{loadingProgress}</p>}
          </div>
        ) : sortedOrders.length === 0 ? (
          <div className="p-12 flex flex-col items-center justify-center text-center text-slate-500 gap-2">
            <Database size={32} className="text-slate-300" />
            <p className="text-sm font-bold text-slate-700">
              {activeDataset.length === 0
                ? 'Nenhuma sincronização encontrada ainda na nuvem.'
                : 'Nenhum pedido encontrado para os filtros aplicados.'}
            </p>
            <p className="text-xs text-slate-400 max-w-md">
              {activeDataset.length === 0
                ? 'Clique em "Sincronizar 90 dias" ou "Atualizar 7d" acima para puxar os pedidos diretamente da API PCP Magalu.'
                : 'Ajuste os filtros ou clique em "Buscar na API ao Vivo" para consultar diretamente no servidor da Magalu.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[68vh]">
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead className="sticky top-0 z-20 bg-[#0b2244] text-white text-[11px] uppercase tracking-wide">
                <tr>
                  {(
                    [
                      ['status_id', 'Status do pedido'],
                      ['id_carga', 'ID Carga'],
                      ['data_carga', 'Data Carga'],
                      ['planos', 'Plano de Transporte'],
                      ['lote', 'Lote'],
                      ['pedido', 'Pedido'],
                      ['closeness', 'Closeness'],
                      ['tipo_entrega_id', 'Tipo de entrega'],
                      ['modalidade', 'Modalidade'],
                      ['cep', 'CEP'],
                      ['filial_destino', 'Filial de Destino'],
                      ['data_corte', 'Data de corte'],
                      ['data_entrega', 'Data de entrega'],
                      ['data_liberacao', 'Data de liberação'],
                      ['cubagem', 'Cubagem do pedido'],
                      ['valor', 'Valor do pedido'],
                      ['peso', 'Peso do pedido'],
                      ['pecas', 'Total de peças'],
                    ] as Array<[SortKey, string]>
                  ).map(([key, label]) => (
                    <th
                      key={key}
                      onClick={() => handleSort(key)}
                      className="px-3 py-2.5 font-bold border-b border-blue-900/60 cursor-pointer hover:bg-blue-900/50 select-none transition"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>{label}</span>
                        {renderSortIcon(key)}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {paginatedOrders.map((o, idx) => (
                  <tr
                    key={`${o.pedido}_${idx}`}
                    className="hover:bg-blue-50/50 transition-colors"
                  >
                    {/* 1. Status do pedido */}
                    <td className="px-3 py-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${getStatusBadgeClass(
                          o.status_id
                        )}`}
                      >
                        {getStatusLabel(o.status_id)}
                      </span>
                    </td>

                    {/* 2. ID Carga */}
                    <td className="px-3 py-2 font-mono text-slate-700 font-semibold">
                      {o.id_carga || '-'}
                    </td>

                    {/* 3. Data Carga */}
                    <td className="px-3 py-2 font-mono text-slate-600">
                      {formatIsoDateBR(o.data_carga)}
                    </td>

                    {/* 4. Plano de Transporte */}
                    <td className="px-3 py-2 max-w-[340px] whitespace-normal">
                      {o.planos.length === 0 ? (
                        <span className="text-slate-400">-</span>
                      ) : (
                        <div className="flex flex-col gap-0.5">
                          {o.planos.map((p, pIdx) => {
                            const href = parseTransportPlanUrl(p)
                            return href ? (
                              <a
                                key={pIdx}
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:underline leading-tight"
                              >
                                <span>{p}</span>
                                <ExternalLink size={10} className="shrink-0 opacity-60" />
                              </a>
                            ) : (
                              <span key={pIdx} className="text-[11px] text-slate-700 leading-tight">
                                {p}
                              </span>
                            )
                          })}
                        </div>
                      )}
                    </td>

                    {/* 5. Lote */}
                    <td className="px-3 py-2 font-mono text-slate-700">
                      {o.lote || '-'}
                    </td>

                    {/* 6. Pedido */}
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => copyText(o.pedido, `Pedido ${o.pedido} copiado!`)}
                        className="inline-flex items-center gap-1 font-mono font-bold text-slate-900 hover:text-blue-600 cursor-pointer"
                        title="Clique para copiar o número do pedido"
                      >
                        <span>{o.pedido}</span>
                        <Copy size={11} className="text-slate-400" />
                      </button>
                    </td>

                    {/* 7. Closeness */}
                    <td className="px-3 py-2 text-slate-600">
                      {o.closeness || '-'}
                    </td>

                    {/* 8. Tipo de entrega */}
                    <td className="px-3 py-2">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-bold">
                        {getOrderTypeLabel(o.tipo_entrega_id)}
                      </span>
                    </td>

                    {/* 9. Modalidade */}
                    <td className="px-3 py-2">
                      <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">
                        {o.modalidade || '-'}
                      </span>
                    </td>

                    {/* 10. CEP */}
                    <td className="px-3 py-2 font-mono text-slate-700">
                      {o.cep || '-'}
                    </td>

                    {/* 11. Filial de Destino */}
                    <td className="px-3 py-2 font-mono text-slate-700 font-semibold text-center">
                      {o.filial_destino || '-'}
                    </td>

                    {/* 12. Data de corte */}
                    <td className="px-3 py-2 font-mono text-slate-700">
                      {formatIsoDateBR(o.data_corte)}
                    </td>

                    {/* 13. Data de entrega */}
                    <td className="px-3 py-2 font-mono text-slate-700">
                      {formatIsoDateBR(o.data_entrega)}
                    </td>

                    {/* 14. Data de liberação */}
                    <td className="px-3 py-2 font-mono text-slate-700">
                      {formatIsoDateBR(o.data_liberacao)}
                    </td>

                    {/* 15. Cubagem do pedido */}
                    <td className="px-3 py-2 font-mono text-right text-slate-800 tabular-nums">
                      {o.cubagem.toFixed(2)} m³
                    </td>

                    {/* 16. Valor do pedido */}
                    <td className="px-3 py-2 font-mono text-right font-semibold text-slate-900 tabular-nums">
                      {formatCurrencyBR(o.valor)}
                    </td>

                    {/* 17. Peso do pedido */}
                    <td className="px-3 py-2 font-mono text-right text-slate-700 tabular-nums">
                      {o.peso.toFixed(2)} kg
                    </td>

                    {/* 18. Total de peças */}
                    <td className="px-3 py-2 font-mono text-right font-bold text-slate-900 tabular-nums">
                      {o.pecas.toLocaleString('pt-BR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Paginação */}
        {sortedOrders.length > 0 && (
          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between flex-wrap gap-2 text-xs text-slate-600">
            <span>
              Página <strong>{safePage.toLocaleString('pt-BR')}</strong> de{' '}
              <strong>{totalPages.toLocaleString('pt-BR')}</strong>
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage(1)}
                disabled={safePage <= 1}
                className="p-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                title="Primeira página"
              >
                <ChevronsLeft size={14} />
              </button>
              <button
                type="button"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="p-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                title="Página anterior"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="p-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                title="Próxima página"
              >
                <ChevronRight size={14} />
              </button>
              <button
                type="button"
                onClick={() => setPage(totalPages)}
                disabled={safePage >= totalPages}
                className="p-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                title="Última página"
              >
                <ChevronsRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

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
  Zap,
  Cloud,
  Database,
  Clock,
  AlertCircle,
  CheckCircle2,
  Package,
  Truck,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  MapPin,
  User,
  FileText,
  Eye,
  Navigation,
  AlertTriangle,
  Activity,
  List,
} from 'lucide-react'
import { MobileTrackingSubpage } from './MobileTrackingSubpage'
import {
  MOBILE_ENTREGAS_STATUS_LIST,
  MOBILE_ENTREGAS_MODALITY_OPTIONS,
  type MobileDeliveryOrder,
  type MobileEntregasManifest,
  type MobileEntregasSyncStatus,
  type MobileEntregasLiveFilters,
  fetchMobileEntregasSnapshot,
  getMobileEntregasSyncStatus,
  triggerMobileEntregasSync,
  resetMobileEntregasSyncStatus,
  runMobileEntregasLiveQuery,
} from '../lib/mobileEntregasService'
import { formatDateBR, formatDateTimeBR } from '../lib/pcpCargaService'

type SortKey =
  | 'uuid'
  | 'pedido_gemco'
  | 'pedido_cliente'
  | 'romaneio'
  | 'id_carga'
  | 'modalidade'
  | 'transportadora'
  | 'status_nome'
  | 'data_importacao'
  | 'data_status'

const OCCURRENCE_STATUS_IDS = new Set([7, 28, 38, 47, 62, 79, 95, 97, 199, 210])
const IN_ROUTE_STATUS_IDS = new Set([1, 92, 219, 220, 221, 225])

function getStatusBadgeClass(statusId: number, finalizado: boolean): string {
  if (OCCURRENCE_STATUS_IDS.has(statusId)) {
    return 'bg-rose-50 text-rose-700 border-rose-200'
  }
  if (finalizado || statusId === 2 || statusId === 222 || statusId === 223 || statusId === 224) {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  }
  if (IN_ROUTE_STATUS_IDS.has(statusId)) {
    return 'bg-blue-50 text-blue-700 border-blue-200'
  }
  return 'bg-slate-100 text-slate-600 border-slate-200'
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

export const MobileEntregasTab: React.FC = () => {
  // Subpáginas dentro de Entregas: Lista de Pedidos | Mobile Tracking
  const [subPage, setSubPage] = useState<'pedidos' | 'tracking'>('pedidos')

  // Snapshot sincronizado no Supabase Storage
  const [manifest, setManifest] = useState<MobileEntregasManifest | null>(null)
  const [orders, setOrders] = useState<MobileDeliveryOrder[]>([])
  const [loadingBase, setLoadingBase] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  // Status de sincronização
  const [syncStatus, setSyncStatus] = useState<MobileEntregasSyncStatus>({ status: 'idle' })
  const [isTriggeringSync, setIsTriggeringSync] = useState(false)

  // Consulta ao vivo
  const [liveMode, setLiveMode] = useState(false)
  const [liveOrders, setLiveOrders] = useState<MobileDeliveryOrder[]>([])
  const [liveTotalApi, setLiveTotalApi] = useState(0)
  const [liveLoading, setLiveLoading] = useState(false)
  const [liveInfo, setLiveInfo] = useState<string | null>(null)
  const [liveError, setLiveError] = useState<string | null>(null)

  // Filtros espelhados de mobile-entregas.magazineluiza.com.br/order
  const [uuidInput, setUuidInput] = useState('')
  const [gemcoInput, setGemcoInput] = useState('')
  const [clienteInput, setClienteInput] = useState('')
  const [romaneioInput, setRomaneioInput] = useState('')
  const [cargaInput, setCargaInput] = useState('')
  const [selectedModalityGroup, setSelectedModalityGroup] = useState('')
  const [carrierInput, setCarrierInput] = useState('')
  const [selectedStatuses, setSelectedStatuses] = useState<number[]>([])
  const [statusMenuOpen, setStatusMenuOpen] = useState(false)
  const statusMenuRef = useRef<HTMLDivElement>(null)
  const [importInit, setImportInit] = useState('')
  const [importEnd, setImportEnd] = useState('')
  const [deliveryInit, setDeliveryInit] = useState('')
  const [deliveryEnd, setDeliveryEnd] = useState('')
  const [quickSearch, setQuickSearch] = useState('')

  // Modal de detalhes do pedido (GET /v1/delivery/{id})
  const [detailOrder, setDetailOrder] = useState<MobileDeliveryOrder | null>(null)
  const [detailData, setDetailData] = useState<any>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  // Ordenação e paginação
  const [sortKey, setSortKey] = useState<SortKey>('data_importacao')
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

  const loadSnapshot = useCallback(async () => {
    setLoadingBase(true)
    setLoadError(null)
    try {
      const { manifest: m, records } = await fetchMobileEntregasSnapshot()
      setManifest(m)
      setOrders(records)
    } catch (err: any) {
      setLoadError(err?.message || 'Erro ao carregar Mobile Entregas.')
    } finally {
      setLoadingBase(false)
    }
  }, [])

  useEffect(() => {
    loadSnapshot()
    getMobileEntregasSyncStatus().then(setSyncStatus)
  }, [loadSnapshot])

  // Polling durante sincronização
  const prevSyncRef = useRef<string>('idle')
  useEffect(() => {
    const active = syncStatus.status === 'requested' || syncStatus.status === 'running'
    if (prevSyncRef.current !== 'completed' && syncStatus.status === 'completed') {
      loadSnapshot()
    }
    prevSyncRef.current = syncStatus.status
    if (!active) return
    const timer = setInterval(async () => {
      const st = await getMobileEntregasSyncStatus()
      setSyncStatus(st)
      if (st.status === 'completed') loadSnapshot()
    }, 3000)
    return () => clearInterval(timer)
  }, [syncStatus.status, loadSnapshot])

  const handleTriggerSync = async () => {
    setIsTriggeringSync(true)
    const res = await triggerMobileEntregasSync(2)
    setIsTriggeringSync(false)
    setSyncStatus({
      status: res.success ? 'requested' : 'error',
      message: res.message,
      updated_at: new Date().toISOString(),
    })
  }

  const activeSource = liveMode ? liveOrders : orders

  // Filtragem local sobre snapshot ou resultado ao vivo
  const filteredOrders = useMemo(() => {
    const parseList = (s: string) =>
      s
        .split(/[;,\s\n]+/)
        .map(x => x.trim().toLowerCase())
        .filter(Boolean)

    const uuids = parseList(uuidInput)
    const gemcos = parseList(gemcoInput)
    const clientes = parseList(clienteInput)
    const rom = romaneioInput.trim().toLowerCase()
    const carga = cargaInput.trim().toLowerCase()
    const carrierQ = carrierInput.trim().toLowerCase()
    const q = quickSearch.trim().toLowerCase()
    const modOpt = MOBILE_ENTREGAS_MODALITY_OPTIONS.find(m => m.label === selectedModalityGroup)

    return activeSource.filter(o => {
      if (selectedStatuses.length > 0 && !selectedStatuses.includes(o.status_id)) return false
      if (uuids.length > 0 && !uuids.some(u => o.uuid.toLowerCase().includes(u))) return false
      if (gemcos.length > 0 && !gemcos.includes(o.pedido_gemco.toLowerCase())) return false
      if (clientes.length > 0 && !clientes.includes(o.pedido_cliente.toLowerCase())) return false
      if (rom && !o.romaneio.toLowerCase().includes(rom)) return false
      if (carga && !o.id_carga.toLowerCase().includes(carga)) return false
      if (modOpt && !modOpt.codes.includes(o.modalidade.toUpperCase())) return false
      if (carrierQ && !o.transportadora.toLowerCase().includes(carrierQ)) return false

      if (importInit || importEnd) {
        const d = (o.data_importacao || '').slice(0, 10)
        if (!d) return false
        if (importInit && d < importInit) return false
        if (importEnd && d > importEnd) return false
      }
      if (deliveryInit || deliveryEnd) {
        const d = (o.data_status || '').slice(0, 10)
        if (!d) return false
        if (deliveryInit && d < deliveryInit) return false
        if (deliveryEnd && d > deliveryEnd) return false
      }
      if (q) {
        const hay = `${o.uuid} ${o.pedido_gemco} ${o.pedido_cliente} ${o.romaneio} ${o.id_carga} ${o.modalidade} ${o.transportadora} ${o.motorista} ${o.status_nome}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [
    activeSource,
    selectedStatuses,
    uuidInput,
    gemcoInput,
    clienteInput,
    romaneioInput,
    cargaInput,
    selectedModalityGroup,
    carrierInput,
    importInit,
    importEnd,
    deliveryInit,
    deliveryEnd,
    quickSearch,
  ])

  const sortedOrders = useMemo(() => {
    const arr = [...filteredOrders]
    const dir = sortDir === 'asc' ? 1 : -1
    arr.sort((a, b) =>
      String(a[sortKey] || '').localeCompare(String(b[sortKey] || ''), 'pt-BR', { numeric: true }) * dir
    )
    return arr
  }, [filteredOrders, sortKey, sortDir])

  const kpis = useMemo(() => {
    let entregues = 0
    let emRota = 0
    let ocorrencias = 0
    const carriers = new Set<string>()
    for (const o of filteredOrders) {
      if (o.transportadora) carriers.add(o.transportadora)
      if (OCCURRENCE_STATUS_IDS.has(o.status_id)) ocorrencias++
      else if (o.finalizado || o.status_id === 2 || o.status_id === 222 || o.status_id === 223 || o.status_id === 224) entregues++
      else emRota++
    }
    return {
      total: filteredOrders.length,
      entregues,
      emRota,
      ocorrencias,
      transportadoras: carriers.size,
    }
  }, [filteredOrders])

  const totalPages = Math.max(1, Math.ceil(sortedOrders.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedOrders = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return sortedOrders.slice(start, start + pageSize)
  }, [sortedOrders, safePage, pageSize])

  useEffect(() => {
    setPage(1)
  }, [
    uuidInput,
    gemcoInput,
    clienteInput,
    romaneioInput,
    cargaInput,
    selectedModalityGroup,
    carrierInput,
    selectedStatuses,
    importInit,
    importEnd,
    deliveryInit,
    deliveryEnd,
    quickSearch,
    liveMode,
  ])

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir('desc')
    }
  }

  const toggleStatus = (id: number) => {
    setSelectedStatuses(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]))
  }

  const clearFilters = () => {
    setUuidInput('')
    setGemcoInput('')
    setClienteInput('')
    setRomaneioInput('')
    setCargaInput('')
    setSelectedModalityGroup('')
    setCarrierInput('')
    setSelectedStatuses([])
    setImportInit('')
    setImportEnd('')
    setDeliveryInit('')
    setDeliveryEnd('')
    setQuickSearch('')
    setLiveMode(false)
    setLiveInfo(null)
    setLiveError(null)
  }

  const hasActiveFilters =
    !!uuidInput ||
    !!gemcoInput ||
    !!clienteInput ||
    !!romaneioInput ||
    !!cargaInput ||
    !!selectedModalityGroup ||
    !!carrierInput ||
    selectedStatuses.length > 0 ||
    !!importInit ||
    !!importEnd ||
    !!deliveryInit ||
    !!deliveryEnd ||
    !!quickSearch

  // Consulta ao Vivo na API Mobile Entregas
  const handleLiveQuery = async () => {
    setLiveLoading(true)
    setLiveError(null)
    setLiveInfo(null)

    const filters: MobileEntregasLiveFilters = { limit: 50, maxPages: 4 }
    if (uuidInput.trim()) filters['order.uuid'] = uuidInput.trim()
    if (gemcoInput.trim()) filters['backoffice.id'] = gemcoInput.trim()
    if (clienteInput.trim()) filters['order.customer.id'] = clienteInput.trim()
    if (romaneioInput.trim()) filters['packing.list'] = romaneioInput.trim()
    if (cargaInput.trim()) filters['load.id'] = cargaInput.trim()

    const modOpt = MOBILE_ENTREGAS_MODALITY_OPTIONS.find(m => m.label === selectedModalityGroup)
    if (modOpt) filters.modality = modOpt.codes

    if (selectedStatuses.length > 0) filters['status.id'] = selectedStatuses.map(String)

    if (importInit || importEnd) {
      filters['import.init'] = importInit || importEnd
      filters['import.end'] = importEnd || importInit
    }
    if (deliveryInit || deliveryEnd) {
      filters['delivery.init'] = deliveryInit || deliveryEnd
      filters['delivery.end'] = deliveryEnd || deliveryInit
    }

    const res = await runMobileEntregasLiveQuery(filters)
    setLiveLoading(false)
    if (!res.success) {
      setLiveError(res.error || 'Erro ao consultar Mobile Entregas ao vivo.')
      return
    }
    setLiveOrders(res.records)
    setLiveTotalApi(res.totalRecords)
    setLiveMode(true)
    setLiveInfo(
      `API ao Vivo retornou ${res.records.length.toLocaleString('pt-BR')} pedido(s) (total na API: ${res.totalRecords.toLocaleString('pt-BR')}) via ${res.source === 'local' ? 'servidor local' : 'sentinela corporativo'}.`
    )
  }

  // Abrir detalhes do pedido (GET /v1/delivery/{id})
  const handleOpenDetail = async (order: MobileDeliveryOrder) => {
    setDetailOrder(order)
    setDetailData(null)
    setDetailError(null)
    setDetailLoading(true)
    const res = await runMobileEntregasLiveQuery({ detailId: order.id })
    setDetailLoading(false)
    if (!res.success || !res.detail) {
      setDetailError(res.error || 'Não foi possível carregar os detalhes completos deste pedido.')
      return
    }
    const raw = res.detail
    const unwrapped = Array.isArray(raw?.records) && raw.records.length > 0 ? raw.records[0] : raw
    setDetailData(unwrapped)
  }

  const handleExportExcel = () => {
    if (sortedOrders.length === 0) return
    const sheetData = sortedOrders.map(o => ({
      'UUID': o.uuid,
      'Pedido Gemco': o.pedido_gemco,
      'Pedido Cliente': o.pedido_cliente,
      'Romaneio': o.romaneio || 'N/A',
      'Id de Carga': o.id_carga || 'N/A',
      'Modalidade': o.modalidade,
      'Transportadora': o.transportadora,
      'Motorista': o.motorista,
      'Status': o.status_nome,
      'Data importação': formatDateTimeBR(o.data_importacao),
      'Data do Status': formatDateTimeBR(o.data_status),
    }))
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.json_to_sheet(sheetData)
    XLSX.utils.book_append_sheet(wb, ws, 'Mobile Entregas')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    XLSX.writeFile(wb, `Mobile_Entregas_${stamp}.xlsx`)
  }

  const handleExportCsv = () => {
    if (sortedOrders.length === 0) return
    const headers = [
      'UUID', 'Pedido Gemco', 'Pedido Cliente', 'Romaneio', 'Id de Carga',
      'Modalidade', 'Transportadora', 'Status', 'Data importação', 'Data do Status',
    ]
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = [headers.map(esc).join(';')]
    for (const o of sortedOrders) {
      lines.push(
        [
          o.uuid,
          o.pedido_gemco,
          o.pedido_cliente,
          o.romaneio || 'N/A',
          o.id_carga || 'N/A',
          o.modalidade,
          o.transportadora,
          o.status_nome,
          formatDateTimeBR(o.data_importacao),
          formatDateTimeBR(o.data_status),
        ].map(esc).join(';')
      )
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    a.href = url
    a.download = `Mobile_Entregas_${stamp}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={11} className="opacity-40" />
    return sortDir === 'asc' ? <ArrowUp size={11} className="text-blue-400" /> : <ArrowDown size={11} className="text-blue-400" />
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

      {/* SUBPÁGINAS DE ENTREGAS: LISTA DE PEDIDOS | MOBILE TRACKING */}
      <div className="bg-white rounded-2xl border border-slate-200 p-1.5 shadow-2xs flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSubPage('pedidos')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer transition-all ${
              subPage === 'pedidos'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <List size={14} />
            Lista de Pedidos
          </button>
          <button
            type="button"
            onClick={() => setSubPage('tracking')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 cursor-pointer transition-all ${
              subPage === 'tracking'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Activity size={14} />
            Mobile Tracking
          </button>
        </div>
        <span className="text-[11px] text-slate-400 px-2 hidden sm:inline">
          {subPage === 'tracking'
            ? 'Visão gerencial por Transportadora, Data, Região e Status'
            : 'Consulta e rastreamento individual de pedidos do Mobile Entregas'}
        </span>
      </div>

      {subPage === 'tracking' ? (
        <MobileTrackingSubpage
          orders={activeSource}
          loadingBase={loadingBase}
          liveMode={liveMode}
          onRefreshSnapshot={handleTriggerSync}
          isSyncRunning={isSyncRunning}
          onInspectOrder={handleOpenDetail}
          onCopyText={copyText}
        />
      ) : (
        <>

      {/* CABEÇALHO & AÇÕES */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-600 to-blue-700 text-white flex items-center justify-center shadow-sm">
              <Navigation size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-black text-slate-900 tracking-tight">
                  Mobile Entregas — Lista de Pedidos
                </h2>
                {liveMode ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                    <Zap size={10} /> API AO VIVO ({liveTotalApi.toLocaleString('pt-BR')} na API)
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 flex items-center gap-1">
                    <Cloud size={10} /> Snapshot Recente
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
                      Snapshot: <strong className="text-slate-700">{manifest.total_snapshot.toLocaleString('pt-BR')}</strong> pedidos recentes
                      {' '}(use <strong>Buscar na API ao Vivo</strong> para pesquisar qualquer pedido/romaneio/carga)
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleTriggerSync}
              disabled={isTriggeringSync || isSyncRunning}
              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-2xs cursor-pointer"
              title="Atualiza os 1.000 pedidos mais recentes do Mobile Entregas"
            >
              <RefreshCw size={13} className={isSyncRunning ? 'animate-spin' : ''} />
              Atualizar Snapshot
            </button>

            <button
              type="button"
              onClick={loadSnapshot}
              disabled={loadingBase}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Database size={13} className={loadingBase ? 'animate-spin' : ''} />
              Recarregar
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={sortedOrders.length === 0}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet size={13} />
              Excel
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={sortedOrders.length === 0}
              className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={13} />
              CSV
            </button>
          </div>
        </div>

        {/* Banners de status */}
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
            <span className="font-semibold flex items-center gap-2">
              {syncStatus.status === 'error' ? <AlertCircle size={14} /> : syncStatus.status === 'completed' ? <CheckCircle2 size={14} /> : <RefreshCw size={14} className="animate-spin" />}
              {syncStatus.message}
            </span>
            <button
              type="button"
              onClick={async () => {
                await resetMobileEntregasSyncStatus()
                setSyncStatus({ status: 'idle' })
              }}
              className="text-[11px] font-bold underline cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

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
              Voltar p/ Snapshot
            </button>
          </div>
        )}

        {liveError && (
          <div className="mt-3 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-1.5">
              <AlertCircle size={14} /> {liveError}
            </span>
            <button type="button" onClick={() => setLiveError(null)} className="text-[11px] font-bold underline cursor-pointer">
              Fechar
            </button>
          </div>
        )}
      </div>

      {/* KPIs RESUMO */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Package size={12} className="text-blue-600" /> Pedidos Listados
          </div>
          <div className="text-lg font-black text-slate-900 mt-0.5">{kpis.total.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <CheckCircle2 size={12} className="text-emerald-600" /> Entregues / Finalizados
          </div>
          <div className="text-lg font-black text-emerald-700 mt-0.5">{kpis.entregues.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Truck size={12} className="text-sky-600" /> Em Rota / Pendentes
          </div>
          <div className="text-lg font-black text-sky-700 mt-0.5">{kpis.emRota.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <AlertTriangle size={12} className="text-rose-600" /> Ocorrências / Insucesso
          </div>
          <div className="text-lg font-black text-rose-700 mt-0.5">{kpis.ocorrencias.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase flex items-center gap-1">
            <Truck size={12} className="text-indigo-600" /> Transportadoras
          </div>
          <div className="text-lg font-black text-indigo-700 mt-0.5">{kpis.transportadoras.toLocaleString('pt-BR')}</div>
        </div>
      </div>

      {/* PAINEL DE FILTROS (ESPELHANDO mobile-entregas.magazineluiza.com.br/order) */}
      <form
        onSubmit={e => {
          e.preventDefault()
          handleLiveQuery()
        }}
        className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs font-black text-slate-800 uppercase tracking-wide">
            <Filter size={14} className="text-blue-600" />
            Buscar Pedidos (Mobile Entregas)
            <span className="text-[10px] font-medium normal-case text-slate-400 ml-1">
              • Pressione Enter em qualquer campo para buscar ao vivo
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={liveLoading}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="Consulta diretamente na API Mobile Entregas com os filtros preenchidos"
            >
              <Zap size={13} className={liveLoading ? 'animate-pulse' : ''} />
              {liveLoading ? 'Consultando API...' : 'Buscar na API ao Vivo'}
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <X size={13} /> Limpar
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {/* UUID */}
          <div className="xl:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              UUID (separados por ;)
            </label>
            <input
              type="text"
              value={uuidInput}
              onChange={e => setUuidInput(e.target.value)}
              placeholder="Ex: afac3b7b-c712-4701-ad1d-77453287d25c"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Pedido Gemco */}
          <div className="xl:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Pedido Gemco (separados por ;)
            </label>
            <input
              type="text"
              value={gemcoInput}
              onChange={e => setGemcoInput(e.target.value)}
              placeholder="Ex: 1197418882; 1189817630"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Pedido Cliente */}
          <div className="xl:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Pedido Cliente (separados por ;)
            </label>
            <input
              type="text"
              value={clienteInput}
              onChange={e => setClienteInput(e.target.value)}
              placeholder="Ex: 1590370114304154"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Romaneio */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Romaneio</label>
            <input
              type="text"
              value={romaneioInput}
              onChange={e => setRomaneioInput(e.target.value)}
              placeholder="Nº do romaneio"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* ID de Carga */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">ID de Carga</label>
            <input
              type="text"
              value={cargaInput}
              onChange={e => setCargaInput(e.target.value)}
              placeholder="Nº da carga"
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Modalidade */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Modalidade</label>
            <select
              value={selectedModalityGroup}
              onChange={e => setSelectedModalityGroup(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todas</option>
              {MOBILE_ENTREGAS_MODALITY_OPTIONS.map(m => (
                <option key={m.label} value={m.label}>{m.label}</option>
              ))}
            </select>
          </div>

          {/* Transportadora */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Transportadora</label>
            <input
              type="text"
              value={carrierInput}
              onChange={e => setCarrierInput(e.target.value)}
              placeholder="Filtrar transportadora..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Status (Multi-select com os 20 status oficiais) */}
          <div className="relative xl:col-span-2" ref={statusMenuRef}>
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
                  ? 'Todos os 20 status'
                  : `${selectedStatuses.length} status selecionado(s)`}
              </span>
              <ChevronDown size={13} className="text-slate-400 shrink-0" />
            </button>
            {statusMenuOpen && (
              <div className="absolute right-0 mt-1 w-80 max-h-72 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg z-30 p-1.5 space-y-0.5">
                {MOBILE_ENTREGAS_STATUS_LIST.map(st => {
                  const checked = selectedStatuses.includes(st.id)
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => toggleStatus(st.id)}
                      className="w-full px-2 py-1.5 rounded-lg text-left text-xs hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                    >
                      <span
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          checked ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300'
                        }`}
                      >
                        {checked && <Check size={10} />}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400 w-6">{st.id}</span>
                      <span className="font-medium text-slate-700 truncate">{st.name}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {/* Período de Importação */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Importação (Início)</label>
            <input
              type="date"
              value={importInit}
              onChange={e => setImportInit(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Importação (Fim)</label>
            <input
              type="date"
              value={importEnd}
              onChange={e => setImportEnd(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Período de Entrega */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Entrega (Início)</label>
            <input
              type="date"
              value={deliveryInit}
              onChange={e => setDeliveryInit(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Entrega (Fim)</label>
            <input
              type="date"
              value={deliveryEnd}
              onChange={e => setDeliveryEnd(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* Busca Rápida */}
          <div className="xl:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Busca Rápida Local</label>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={quickSearch}
                onChange={e => setQuickSearch(e.target.value)}
                placeholder="Qualquer campo: pedido, motorista, status..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        </div>
      </form>

      {/* TABELA PRINCIPAL (10 COLUNAS OFICIAIS + DETALHES AO CLICAR) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-900">
            {sortedOrders.length.toLocaleString('pt-BR')} pedido(s) exibido(s)
          </span>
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

        {loadingBase ? (
          <div className="py-16 text-center space-y-2">
            <RefreshCw size={24} className="animate-spin text-blue-600 mx-auto" />
            <p className="text-sm font-bold text-slate-700">Carregando Mobile Entregas...</p>
          </div>
        ) : loadError ? (
          <div className="py-12 text-center space-y-2 text-rose-600">
            <AlertCircle size={24} className="mx-auto" />
            <p className="text-sm font-bold">{loadError}</p>
          </div>
        ) : sortedOrders.length === 0 ? (
          <div className="py-14 text-center space-y-3">
            <Navigation size={28} className="text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-600">
              Nenhum pedido encontrado na base local com esses filtros.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleLiveQuery}
                disabled={liveLoading}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Zap size={13} />
                {liveLoading ? 'Consultando API...' : 'Buscar na API ao Vivo agora'}
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white text-[10px] uppercase tracking-wider">
                  {(
                    [
                      ['uuid', 'UUID', 'text-left'],
                      ['pedido_gemco', 'Pedido Gemco', 'text-left'],
                      ['pedido_cliente', 'Pedido Cliente', 'text-left'],
                      ['romaneio', 'Romaneio', 'text-left'],
                      ['id_carga', 'Id de Carga', 'text-left'],
                      ['modalidade', 'Modalidade', 'text-center'],
                      ['transportadora', 'Transportadora', 'text-left'],
                      ['status_nome', 'Status', 'text-left'],
                      ['data_importacao', 'Data importação', 'text-center'],
                      ['data_status', 'Data do Status', 'text-center'],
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
                  <th className="px-2.5 py-2.5 text-center font-bold whitespace-nowrap">Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedOrders.map((o, idx) => (
                  <tr key={`${o.id}-${o.uuid}-${idx}`} className="hover:bg-blue-50/40 bg-white transition-colors">
                    <td className="px-2.5 py-2 font-mono text-[11px] text-slate-600 max-w-[160px] truncate" title={o.uuid}>
                      <button
                        type="button"
                        onClick={() => copyText(o.uuid, 'UUID')}
                        className="inline-flex items-center gap-1 hover:text-blue-600 cursor-pointer group"
                      >
                        <span className="truncate max-w-[130px]">{o.uuid || '-'}</span>
                        <Copy size={10} className="opacity-0 group-hover:opacity-70 shrink-0" />
                      </button>
                    </td>
                    <td className="px-2.5 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => copyText(o.pedido_gemco, `Pedido ${o.pedido_gemco}`)}
                        className="inline-flex items-center gap-1 hover:text-blue-600 cursor-pointer group"
                      >
                        {o.pedido_gemco || '-'}
                        <Copy size={10} className="opacity-0 group-hover:opacity-70" />
                      </button>
                    </td>
                    <td className="px-2.5 py-2 font-mono text-slate-700 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => copyText(o.pedido_cliente, `Pedido Cliente ${o.pedido_cliente}`)}
                        className="inline-flex items-center gap-1 hover:text-blue-600 cursor-pointer group"
                      >
                        {o.pedido_cliente || '-'}
                        <Copy size={10} className="opacity-0 group-hover:opacity-70" />
                      </button>
                    </td>
                    <td className="px-2.5 py-2 font-mono text-slate-700 whitespace-nowrap">
                      {o.romaneio || <span className="text-slate-400">N/A</span>}
                    </td>
                    <td className="px-2.5 py-2 font-mono text-slate-700 whitespace-nowrap">
                      {o.id_carga || <span className="text-slate-400">N/A</span>}
                    </td>
                    <td className="px-2.5 py-2 text-center whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                        {o.modalidade || '-'}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-slate-700 max-w-[230px] truncate" title={`${o.transportadora}${o.motorista ? ` • Motorista: ${o.motorista}` : ''}`}>
                      {o.transportadora || '-'}
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(
                          o.status_id,
                          o.finalizado
                        )}`}
                      >
                        {o.status_nome || `Status ${o.status_id}`}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-center font-mono text-slate-600 whitespace-nowrap" title={formatDateTimeBR(o.data_importacao)}>
                      {formatDateBR(o.data_importacao)}
                    </td>
                    <td className="px-2.5 py-2 text-center font-mono font-semibold text-slate-800 whitespace-nowrap" title={formatDateTimeBR(o.data_status)}>
                      {formatDateBR(o.data_status)}
                    </td>
                    <td className="px-2.5 py-2 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleOpenDetail(o)}
                        className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-slate-700 hover:text-blue-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        title="Consultar detalhes completos (cliente, endereço, NF e histórico de eventos)"
                      >
                        <Eye size={11} /> Ver
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* PAGINAÇÃO */}
        {sortedOrders.length > 0 && (
          <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 flex-wrap text-xs">
            <span className="text-slate-600">
              Exibindo{' '}
              <strong>
                {((safePage - 1) * pageSize + 1).toLocaleString('pt-BR')}–
                {Math.min(safePage * pageSize, sortedOrders.length).toLocaleString('pt-BR')}
              </strong>{' '}
              de <strong>{sortedOrders.length.toLocaleString('pt-BR')}</strong> pedidos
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

      {/* MODAL DE DETALHES COMPLETOS DO PEDIDO (compartilhado entre Lista de Pedidos e Mobile Tracking) */}
        </>
      )}

      {detailOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Package size={15} className="text-blue-600" />
                  Detalhes da Entrega — Pedido {detailOrder.pedido_gemco}
                </h3>
                <p className="text-[11px] text-slate-500 font-mono">
                  UUID: {detailOrder.uuid} • ID Entrega: {detailOrder.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOrder(null)}
                className="p-1.5 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {detailLoading ? (
                <div className="py-12 text-center space-y-2">
                  <RefreshCw size={22} className="animate-spin text-blue-600 mx-auto" />
                  <p className="font-bold text-slate-600">Consultando detalhes ao vivo na API Mobile Entregas...</p>
                </div>
              ) : detailError ? (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-semibold flex items-center gap-2">
                  <AlertCircle size={16} /> {detailError}
                </div>
              ) : detailData ? (
                (() => {
                  const eventsList: any[] = Array.isArray(detailData.events) ? detailData.events : []
                  const latestEvent = eventsList[0] || null
                  const addr = detailData.address || null
                  const formattedAddr = addr
                    ? [
                        addr.street,
                        addr.number,
                        addr.complement,
                        addr.neighborhood,
                        addr.city ? `${addr.city}${addr.state ? ` - ${addr.state}` : ''}` : addr.state,
                        addr.zipcode ? `/ ${addr.zipcode}` : '',
                      ]
                        .filter(Boolean)
                        .join(', ')
                        .replace(', / ', ' / ')
                    : '-'

                  const cargaStr = detailData.load?.id || detailOrder.id_carga || '-'
                  const tipoCargaStr = detailData.load?.type || detailData.load?.typeDescription || '-'
                  const romaneioStr = detailData.packingList || detailOrder.romaneio || '-'
                  const nfStr = detailData.invoice?.number
                    ? `${detailData.invoice.number} / ${detailData.invoice.serie ?? '-'}`
                    : '-'
                  const statusStr = latestEvent?.status?.name || detailOrder.status_nome || '-'
                  const dataCapturaStr = latestEvent?.eventDate
                    ? formatDateTimeBR(String(latestEvent.eventDate).replace('T', ' ').slice(0, 19))
                    : formatDateTimeBR(detailOrder.data_status)
                  const dataProcStr = latestEvent?.createdAt
                    ? formatDateTimeBR(String(latestEvent.createdAt).replace('T', ' ').slice(0, 19))
                    : formatDateTimeBR(detailOrder.data_importacao)
                  const transportadorStr =
                    latestEvent?.deliveryman?.carrier?.companyName ||
                    latestEvent?.deliveryman?.carrier?.tradingName ||
                    detailOrder.transportadora ||
                    '-'
                  const entregadorStr = latestEvent?.deliveryman?.name || detailOrder.motorista || '-'
                  const obsStr =
                    latestEvent?.observation ||
                    latestEvent?.observations ||
                    detailData.observation ||
                    detailData.observations ||
                    '-'

                  const summaryFields: Array<{ label: string; value: string; mono?: boolean }> = [
                    { label: 'Pedido', value: detailData.backofficeId || detailOrder.pedido_gemco || '-', mono: true },
                    { label: 'Seller', value: detailData.seller?.name || '-' },
                    { label: 'Nota Fiscal', value: nfStr, mono: true },
                    { label: 'Carga / Tipo / Romaneio', value: `${cargaStr} / ${tipoCargaStr} / ${romaneioStr}`, mono: true },
                    { label: 'Status do Pedido', value: statusStr },
                    { label: 'Data de Captura', value: dataCapturaStr, mono: true },
                    { label: 'Data de Processamento', value: dataProcStr, mono: true },
                    { label: 'Transportador', value: transportadorStr },
                    { label: 'Entregador', value: entregadorStr },
                    { label: 'Observações', value: String(obsStr) },
                    { label: 'Endereço', value: formattedAddr },
                  ]

                  return (
                    <>
                      {/* Ficha completa espelhando o detalhamento oficial */}
                      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
                        {summaryFields.map(f => (
                          <div key={f.label} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 hover:bg-slate-50/70">
                            <span className="text-[11px] font-bold text-slate-500">{f.label}</span>
                            <span className={`text-xs font-semibold text-slate-900 sm:text-right ${f.mono ? 'font-mono' : ''}`}>
                              {f.value}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Cliente & Filial Origem */}
                      {(detailData.customer?.name || detailData.originBranchId || detailData.branchId) && (
                        <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <User size={13} className="text-blue-600" />
                            <span className="text-[11px] font-bold text-slate-500 uppercase">Cliente:</span>
                            <span className="text-xs font-bold text-slate-900">{detailData.customer?.name || '-'}</span>
                          </div>
                          <div className="flex items-center gap-3 text-[11px] text-slate-600">
                            <span>Filial Origem: <strong className="text-slate-900">{detailData.originBranchId || '-'}</strong></span>
                            <span>•</span>
                            <span>Filial: <strong className="text-slate-900">{detailData.branchId || '-'}</strong></span>
                          </div>
                        </div>
                      )}

                      {/* Linha do tempo de eventos */}
                      <div>
                        <h4 className="text-[11px] font-black text-slate-700 uppercase mb-2 flex items-center gap-1.5">
                          <Clock size={13} className="text-indigo-600" />
                          Histórico de Eventos ({eventsList.length})
                        </h4>
                        {eventsList.length === 0 ? (
                          <p className="text-xs text-slate-400 italic">Nenhum evento retornado pela API.</p>
                        ) : (
                          <div className="space-y-2">
                            {eventsList.map((ev: any, idx: number) => (
                              <div key={ev.id || idx} className="p-3 rounded-xl border border-slate-200 bg-white flex items-start justify-between gap-3">
                                <div className="space-y-0.5">
                                  <div className="font-bold text-slate-900">
                                    {ev.status?.name || `Status ${ev.status?.id}`}
                                  </div>
                                  {ev.deliveryman?.name && (
                                    <div className="text-[11px] text-slate-600">
                                      Entregador: <strong>{ev.deliveryman.name}</strong>
                                      {ev.deliveryman.carrier?.companyName ? ` (${ev.deliveryman.carrier.companyName})` : ''}
                                    </div>
                                  )}
                                  {(ev.observation || ev.observations) && (
                                    <div className="text-[11px] text-slate-500">
                                      Obs.: {ev.observation || ev.observations}
                                    </div>
                                  )}
                                </div>
                                <span className="font-mono text-[11px] text-slate-500 shrink-0">
                                  {formatDateTimeBR(String(ev.eventDate || '').replace('T', ' ').slice(0, 19))}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )
                })()
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

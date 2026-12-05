import React, { useState, useEffect, useMemo } from 'react'
import * as XLSX from 'xlsx'
import {
  Truck,
  Calendar,
  MapPin,
  BarChart3,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Package,
  FileSpreadsheet,
  Filter,
  X,
  ChevronRight,
  ChevronDown,
  User,
  Activity,
  RefreshCw,
} from 'lucide-react'
import type { MobileDeliveryOrder } from '../lib/mobileEntregasService'
import { formatDateBR } from '../lib/pcpCargaService'
import { supabase } from '../lib/supabase'
import { INITIAL_FILIAL_ROTA_PARAMS } from '../data/pcp_filial_rotas_params'

interface MobileTrackingSubpageProps {
  orders: MobileDeliveryOrder[]
  loadingBase: boolean
  liveMode: boolean
  onRefreshSnapshot: () => void
  isSyncRunning: boolean
}

type TrackingView = 'transportadora' | 'data' | 'regiao' | 'status'
type DeliveryStateFilter = 'all' | 'entregue' | 'em_rota' | 'ocorrencia' | 'atrasado'

const OCCURRENCE_STATUS_IDS = new Set([7, 28, 38, 47, 62, 79, 95, 97, 199, 210])
const DELIVERED_STATUS_IDS = new Set([2, 222, 223, 224])

function classifyOrderState(o: MobileDeliveryOrder): 'ocorrencia' | 'entregue' | 'em_rota' {
  if (OCCURRENCE_STATUS_IDS.has(o.status_id)) return 'ocorrencia'
  if (o.finalizado || DELIVERED_STATUS_IDS.has(o.status_id)) return 'entregue'
  return 'em_rota'
}

function isOrderDelayed(o: MobileDeliveryOrder, todayIso: string): boolean {
  const prev = (o.previsao_entrega || '').slice(0, 10)
  if (!prev) return false
  const state = classifyOrderState(o)
  if (state === 'entregue') {
    const dtStat = (o.data_status || '').slice(0, 10)
    return !!dtStat && dtStat > prev
  }
  return todayIso > prev
}

interface AggBucket {
  key: string
  label: string
  total: number
  entregues: number
  emRota: number
  ocorrencias: number
  atrasados: number
  children?: Map<string, AggBucket>
}

function createBucket(key: string, label: string): AggBucket {
  return { key, label, total: 0, entregues: 0, emRota: 0, ocorrencias: 0, atrasados: 0 }
}

function addOrderToBucket(b: AggBucket, state: 'ocorrencia' | 'entregue' | 'em_rota', delayed: boolean) {
  b.total += 1
  if (state === 'entregue') b.entregues += 1
  else if (state === 'ocorrencia') b.ocorrencias += 1
  else b.emRota += 1
  if (delayed) b.atrasados += 1
}

function pct(part: number, total: number): number {
  if (!total) return 0
  return Math.round((part / total) * 1000) / 10
}

export const MobileTrackingSubpage: React.FC<MobileTrackingSubpageProps> = ({
  orders,
  loadingBase,
  liveMode,
  onRefreshSnapshot,
  isSyncRunning,
}) => {
  const [view, setView] = useState<TrackingView>('transportadora')
  const [dateField, setDateField] = useState<'data_importacao' | 'data_status'>('data_importacao')
  const [dateStart, setDateStart] = useState('')
  const [dateEnd, setDateEnd] = useState('')
  const [selectedCarrier, setSelectedCarrier] = useState('')
  const [selectedModality, setSelectedModality] = useState('')
  const [stateFilter, setStateFilter] = useState<DeliveryStateFilter>('all')
  const [regionFilter, setRegionFilter] = useState('')
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({})

  // Cruzamento opcional de Região (CAPITAL / RMF / INTERIOR) via base PCP no Supabase
  const [orderRegionMap, setOrderRegionMap] = useState<Record<string, { regiao: string; rota: string }>>({})
  const [loadingRegions, setLoadingRegions] = useState(false)

  // Mapa estático de rota -> região a partir dos parâmetros do CD 994
  const routeToRegionMap = useMemo(() => {
    const map: Record<string, string> = {}
    for (const r of INITIAL_FILIAL_ROTA_PARAMS) {
      const rota = String(r.filialRota || '').trim().toUpperCase()
      const dest = String(r.destino || '').trim().toUpperCase()
      const reg = String(r.regiao || '').trim().toUpperCase()
      const normReg = reg === 'METROPOLITANA' ? 'RMF' : reg
      if (rota && normReg) map[rota] = normReg
      if (dest && normReg) map[dest] = normReg
    }
    return map
  }, [])

  // Busca em lotes os pedidos na tabela pcp_js_martins para enriquecer Região automaticamente
  useEffect(() => {
    const gemcoIds = Array.from(
      new Set(orders.map(o => String(o.pedido_gemco || '').trim()).filter(Boolean))
    )
    if (gemcoIds.length === 0) return

    let cancelled = false
    const loadRegions = async () => {
      setLoadingRegions(true)
      const nextMap: Record<string, { regiao: string; rota: string }> = {}
      const batchSize = 200
      const limitedIds = gemcoIds.slice(0, 1200)
      try {
        for (let i = 0; i < limitedIds.length; i += batchSize) {
          if (cancelled) return
          const slice = limitedIds.slice(i, i + batchSize)
          const { data } = await supabase
            .from('pcp_js_martins')
            .select('numpedven, descricaorota')
            .in('numpedven', slice)
          for (const row of data || []) {
            const ped = String((row as any).numpedven || '').trim()
            const rota = String((row as any).descricaorota || '').trim()
            if (!ped) continue
            const upRota = rota.toUpperCase()
            let reg = routeToRegionMap[upRota] || ''
            if (!reg) {
              if (upRota.includes('FORTALEZA')) reg = 'CAPITAL'
              else if (upRota.includes('CAUCAIA') || upRota.includes('MARACANAU') || upRota.includes('EUSEBIO') || upRota.includes('PACAJUS') || upRota.includes('HORIZONTE')) reg = 'RMF'
              else if (upRota) reg = 'INTERIOR'
            }
            nextMap[ped] = { regiao: reg || 'NÃO MAPEADA', rota: rota || '-' }
          }
        }
        if (!cancelled) setOrderRegionMap(nextMap)
      } catch {} finally {
        if (!cancelled) setLoadingRegions(false)
      }
    }
    loadRegions()
    return () => {
      cancelled = true
    }
  }, [orders, routeToRegionMap])

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), [])

  // Opções únicas para os filtros
  const filterOptions = useMemo(() => {
    const carriers = new Set<string>()
    const modalities = new Set<string>()
    for (const o of orders) {
      if (o.transportadora) carriers.add(o.transportadora)
      if (o.modalidade) modalities.add(o.modalidade)
    }
    return {
      carriers: Array.from(carriers).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      modalities: Array.from(modalities).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    }
  }, [orders])

  // Filtragem principal
  const filtered = useMemo(() => {
    return orders.filter(o => {
      if (selectedCarrier && o.transportadora !== selectedCarrier) return false
      if (selectedModality && o.modalidade !== selectedModality) return false

      if (dateStart || dateEnd) {
        const dt = (o[dateField] || '').slice(0, 10)
        if (!dt) return false
        if (dateStart && dt < dateStart) return false
        if (dateEnd && dt > dateEnd) return false
      }

      if (stateFilter !== 'all') {
        const st = classifyOrderState(o)
        if (stateFilter === 'atrasado') {
          if (!isOrderDelayed(o, todayIso)) return false
        } else if (st !== stateFilter) {
          return false
        }
      }

      if (regionFilter) {
        const reg = orderRegionMap[o.pedido_gemco]?.regiao || 'NÃO MAPEADA'
        if (reg !== regionFilter) return false
      }

      return true
    })
  }, [orders, selectedCarrier, selectedModality, dateField, dateStart, dateEnd, stateFilter, regionFilter, orderRegionMap, todayIso])

  // KPIs gerais
  const kpis = useMemo(() => {
    const total = filtered.length
    let entregues = 0
    let emRota = 0
    let ocorrencias = 0
    let atrasados = 0
    for (const o of filtered) {
      const st = classifyOrderState(o)
      if (st === 'entregue') entregues++
      else if (st === 'ocorrencia') ocorrencias++
      else emRota++
      if (isOrderDelayed(o, todayIso)) atrasados++
    }
    return { total, entregues, emRota, ocorrencias, atrasados }
  }, [filtered, todayIso])

  // Agregação 1: Por Transportadora (com filhos por Motorista)
  const byCarrier = useMemo(() => {
    const map = new Map<string, AggBucket>()
    for (const o of filtered) {
      const key = o.transportadora || 'Sem Transportadora'
      let b = map.get(key)
      if (!b) {
        b = createBucket(key, key)
        b.children = new Map()
        map.set(key, b)
      }
      const st = classifyOrderState(o)
      const delayed = isOrderDelayed(o, todayIso)
      addOrderToBucket(b, st, delayed)

      const drvKey = o.motorista || 'Sem Motorista Informado'
      let cb = b.children!.get(drvKey)
      if (!cb) {
        cb = createBucket(drvKey, drvKey)
        b.children!.set(drvKey, cb)
      }
      addOrderToBucket(cb, st, delayed)
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total)
  }, [filtered, todayIso])

  // Agregação 2: Por Data
  const byDate = useMemo(() => {
    const map = new Map<string, AggBucket>()
    for (const o of filtered) {
      const rawDt = (o[dateField] || '').slice(0, 10) || 'Sem Data'
      let b = map.get(rawDt)
      if (!b) {
        b = createBucket(rawDt, rawDt === 'Sem Data' ? rawDt : formatDateBR(rawDt))
        map.set(rawDt, b)
      }
      addOrderToBucket(b, classifyOrderState(o), isOrderDelayed(o, todayIso))
    }
    return Array.from(map.values()).sort((a, b) => b.key.localeCompare(a.key))
  }, [filtered, dateField, todayIso])

  // Agregação 3: Por Região (com filhos por Transportadora)
  const byRegion = useMemo(() => {
    const map = new Map<string, AggBucket>()
    for (const o of filtered) {
      const reg = orderRegionMap[o.pedido_gemco]?.regiao || 'NÃO MAPEADA'
      let b = map.get(reg)
      if (!b) {
        b = createBucket(reg, reg)
        b.children = new Map()
        map.set(reg, b)
      }
      const st = classifyOrderState(o)
      const delayed = isOrderDelayed(o, todayIso)
      addOrderToBucket(b, st, delayed)

      const trKey = o.transportadora || 'Sem Transportadora'
      let cb = b.children!.get(trKey)
      if (!cb) {
        cb = createBucket(trKey, trKey)
        b.children!.set(trKey, cb)
      }
      addOrderToBucket(cb, st, delayed)
    }
    const orderRank: Record<string, number> = { CAPITAL: 1, RMF: 2, INTERIOR: 3, 'NÃO MAPEADA': 4 }
    return Array.from(map.values()).sort((a, b) => (orderRank[a.key] || 9) - (orderRank[b.key] || 9))
  }, [filtered, orderRegionMap, todayIso])

  // Agregação 4: Por Status e por Modalidade
  const byStatus = useMemo(() => {
    const map = new Map<string, { id: number; name: string; state: string; total: number; atrasados: number }>()
    for (const o of filtered) {
      const key = `${o.status_id}::${o.status_nome}`
      let item = map.get(key)
      if (!item) {
        item = {
          id: o.status_id,
          name: o.status_nome || `Status ${o.status_id}`,
          state: classifyOrderState(o),
          total: 0,
          atrasados: 0,
        }
        map.set(key, item)
      }
      item.total += 1
      if (isOrderDelayed(o, todayIso)) item.atrasados += 1
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total)
  }, [filtered, todayIso])

  const byModality = useMemo(() => {
    const map = new Map<string, AggBucket>()
    for (const o of filtered) {
      const mod = o.modalidade || 'Sem Modalidade'
      let b = map.get(mod)
      if (!b) {
        b = createBucket(mod, mod)
        map.set(mod, b)
      }
      addOrderToBucket(b, classifyOrderState(o), isOrderDelayed(o, todayIso))
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total)
  }, [filtered, todayIso])

  const toggleExpand = (k: string) => {
    setExpandedKeys(prev => ({ ...prev, [k]: !prev[k] }))
  }

  const hasFilters = !!(dateStart || dateEnd || selectedCarrier || selectedModality || stateFilter !== 'all' || regionFilter)
  const clearFilters = () => {
    setDateStart('')
    setDateEnd('')
    setSelectedCarrier('')
    setSelectedModality('')
    setStateFilter('all')
    setRegionFilter('')
  }

  const handleExportExcel = () => {
    if (filtered.length === 0) return
    const mapBuckets = (arr: AggBucket[], colName: string) =>
      arr.map(b => ({
        [colName]: b.label,
        'Total Pedidos': b.total,
        'Entregues': b.entregues,
        '% Entrega': `${pct(b.entregues, b.total).toFixed(1).replace('.', ',')}%`,
        'Em Rota / Pendentes': b.emRota,
        'Ocorrências': b.ocorrencias,
        'Atrasados (SLA)': b.atrasados,
      }))

    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapBuckets(byCarrier, 'Transportadora')), 'Por Transportadora')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapBuckets(byDate, 'Data')), 'Por Data')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapBuckets(byRegion, 'Região')), 'Por Região')
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        byStatus.map(s => ({
          'Código Status': s.id,
          'Status': s.name,
          'Total': s.total,
          '% Participação': `${pct(s.total, kpis.total).toFixed(1).replace('.', ',')}%`,
          'Atrasados': s.atrasados,
        }))
      ),
      'Por Status'
    )
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    XLSX.writeFile(wb, `Mobile_Tracking_CD994_${stamp}.xlsx`)
  }

  const renderProgressBar = (entregues: number, ocorrencias: number, total: number) => {
    const pEnt = pct(entregues, total)
    const pOcc = pct(ocorrencias, total)
    return (
      <div className="flex items-center gap-2 min-w-[120px]">
        <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden flex">
          <div className="bg-emerald-500 h-full transition-all" style={{ width: `${pEnt}%` }} />
          <div className="bg-rose-500 h-full transition-all" style={{ width: `${pOcc}%` }} />
        </div>
        <span className="font-mono text-[11px] font-bold text-slate-700 w-11 text-right">
          {pEnt.toFixed(1).replace('.', ',')}%
        </span>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* CABEÇALHO DO MOBILE TRACKING */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-sky-600 text-white flex items-center justify-center shadow-sm">
            <Activity size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-black text-slate-900 tracking-tight">
                Mobile Tracking — Painel Analítico de Entregas
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                {liveMode ? 'Base Ao Vivo' : 'Base CD 994'} • {orders.length.toLocaleString('pt-BR')} pedidos
              </span>
              {loadingRegions && (
                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                  <RefreshCw size={10} className="animate-spin" /> Cruzando regiões...
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Acompanhamento consolidado de status por Transportadora, Motorista, Data, Região e Estado da Entrega (SLA).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefreshSnapshot}
            disabled={isSyncRunning}
            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={13} className={isSyncRunning ? 'animate-spin' : ''} />
            Atualizar Base CD 994
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filtered.length === 0}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet size={13} />
            Exportar Tracking (.xlsx)
          </button>
        </div>
      </div>

      {/* KPIs DE PERFORMANCE */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <button
          type="button"
          onClick={() => setStateFilter('all')}
          className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
            stateFilter === 'all' ? 'bg-slate-900 text-white border-slate-900 shadow-sm' : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className={`text-[10px] font-bold uppercase flex items-center gap-1 ${stateFilter === 'all' ? 'text-slate-300' : 'text-slate-500'}`}>
            <Package size={12} /> Total Analisado
          </div>
          <div className="text-xl font-black mt-1">{kpis.total.toLocaleString('pt-BR')}</div>
          <div className={`text-[10px] mt-0.5 ${stateFilter === 'all' ? 'text-slate-400' : 'text-slate-400'}`}>100% da seleção</div>
        </button>

        <button
          type="button"
          onClick={() => setStateFilter(s => (s === 'entregue' ? 'all' : 'entregue'))}
          className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
            stateFilter === 'entregue' ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-white border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className={`text-[10px] font-bold uppercase flex items-center gap-1 ${stateFilter === 'entregue' ? 'text-emerald-100' : 'text-slate-500'}`}>
            <CheckCircle2 size={12} className={stateFilter === 'entregue' ? 'text-white' : 'text-emerald-600'} /> Entregues
          </div>
          <div className={`text-xl font-black mt-1 ${stateFilter === 'entregue' ? 'text-white' : 'text-emerald-700'}`}>
            {kpis.entregues.toLocaleString('pt-BR')}
          </div>
          <div className={`text-[10px] font-bold mt-0.5 ${stateFilter === 'entregue' ? 'text-emerald-100' : 'text-emerald-600'}`}>
            {pct(kpis.entregues, kpis.total).toFixed(1).replace('.', ',')}% concluído
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStateFilter(s => (s === 'em_rota' ? 'all' : 'em_rota'))}
          className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
            stateFilter === 'em_rota' ? 'bg-sky-600 text-white border-sky-600 shadow-sm' : 'bg-white border-slate-200 hover:border-sky-300'
          }`}
        >
          <div className={`text-[10px] font-bold uppercase flex items-center gap-1 ${stateFilter === 'em_rota' ? 'text-sky-100' : 'text-slate-500'}`}>
            <Truck size={12} className={stateFilter === 'em_rota' ? 'text-white' : 'text-sky-600'} /> Em Rota / Pendentes
          </div>
          <div className={`text-xl font-black mt-1 ${stateFilter === 'em_rota' ? 'text-white' : 'text-sky-700'}`}>
            {kpis.emRota.toLocaleString('pt-BR')}
          </div>
          <div className={`text-[10px] font-bold mt-0.5 ${stateFilter === 'em_rota' ? 'text-sky-100' : 'text-sky-600'}`}>
            {pct(kpis.emRota, kpis.total).toFixed(1).replace('.', ',')}% em trânsito
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStateFilter(s => (s === 'ocorrencia' ? 'all' : 'ocorrencia'))}
          className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
            stateFilter === 'ocorrencia' ? 'bg-rose-600 text-white border-rose-600 shadow-sm' : 'bg-white border-slate-200 hover:border-rose-300'
          }`}
        >
          <div className={`text-[10px] font-bold uppercase flex items-center gap-1 ${stateFilter === 'ocorrencia' ? 'text-rose-100' : 'text-slate-500'}`}>
            <AlertTriangle size={12} className={stateFilter === 'ocorrencia' ? 'text-white' : 'text-rose-600'} /> Ocorrências
          </div>
          <div className={`text-xl font-black mt-1 ${stateFilter === 'ocorrencia' ? 'text-white' : 'text-rose-700'}`}>
            {kpis.ocorrencias.toLocaleString('pt-BR')}
          </div>
          <div className={`text-[10px] font-bold mt-0.5 ${stateFilter === 'ocorrencia' ? 'text-rose-100' : 'text-rose-600'}`}>
            {pct(kpis.ocorrencias, kpis.total).toFixed(1).replace('.', ',')}% insucesso
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStateFilter(s => (s === 'atrasado' ? 'all' : 'atrasado'))}
          className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
            stateFilter === 'atrasado' ? 'bg-amber-600 text-white border-amber-600 shadow-sm' : 'bg-white border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className={`text-[10px] font-bold uppercase flex items-center gap-1 ${stateFilter === 'atrasado' ? 'text-amber-100' : 'text-slate-500'}`}>
            <Clock size={12} className={stateFilter === 'atrasado' ? 'text-white' : 'text-amber-600'} /> Atrasados (SLA)
          </div>
          <div className={`text-xl font-black mt-1 ${stateFilter === 'atrasado' ? 'text-white' : 'text-amber-700'}`}>
            {kpis.atrasados.toLocaleString('pt-BR')}
          </div>
          <div className={`text-[10px] font-bold mt-0.5 ${stateFilter === 'atrasado' ? 'text-amber-100' : 'text-amber-600'}`}>
            {pct(kpis.atrasados, kpis.total).toFixed(1).replace('.', ',')}% fora do prazo
          </div>
        </button>
      </div>

      {/* BARRA DE FILTROS DO TRACKING */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5">
            <Filter size={13} className="text-indigo-600" /> Filtros do Tracking
          </span>
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <X size={12} /> Limpar Filtros
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Base de Data</label>
            <select
              value={dateField}
              onChange={e => setDateField(e.target.value as any)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="data_importacao">Data de Importação</option>
              <option value="data_status">Data do Status</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Data (De)</label>
            <input
              type="date"
              value={dateStart}
              onChange={e => setDateStart(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Data (Até)</label>
            <input
              type="date"
              value={dateEnd}
              onChange={e => setDateEnd(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Transportadora</label>
            <select
              value={selectedCarrier}
              onChange={e => setSelectedCarrier(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todas ({filterOptions.carriers.length})</option>
              {filterOptions.carriers.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Modalidade</label>
            <select
              value={selectedModality}
              onChange={e => setSelectedModality(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todas</option>
              {filterOptions.modalities.map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Região</label>
            <select
              value={regionFilter}
              onChange={e => setRegionFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todas</option>
              <option value="CAPITAL">CAPITAL</option>
              <option value="RMF">RMF</option>
              <option value="INTERIOR">INTERIOR</option>
              <option value="NÃO MAPEADA">NÃO MAPEADA</option>
            </select>
          </div>
        </div>
      </div>

      {/* ABAS DE VISÃO ANALÍTICA */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-white border border-slate-200">
            {(
              [
                ['transportadora', 'Por Transportadora', <Truck size={12} key="t" />],
                ['data', 'Por Data', <Calendar size={12} key="d" />],
                ['regiao', 'Por Região', <MapPin size={12} key="r" />],
                ['status', 'Por Status & Modalidade', <BarChart3 size={12} key="s" />],
              ] as Array<[TrackingView, string, React.ReactNode]>
            ).map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setView(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  view === id ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {icon} {label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500">
            {view === 'transportadora' && 'Clique em uma transportadora para expandir por Motorista'}
            {view === 'regiao' && 'Clique em uma região para expandir por Transportadora'}
          </span>
        </div>

        {loadingBase ? (
          <div className="py-14 text-center space-y-2">
            <RefreshCw size={22} className="animate-spin text-blue-600 mx-auto" />
            <p className="text-xs font-bold text-slate-600">Carregando dados de Tracking...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-14 text-center text-slate-500 text-xs font-semibold">
            Nenhum pedido encontrado com os filtros selecionados.
          </div>
        ) : view === 'transportadora' || view === 'regiao' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white text-[10px] uppercase tracking-wider">
                  <th className="px-3 py-2.5 text-left font-bold">
                    {view === 'transportadora' ? 'Transportadora (clique p/ Motoristas)' : 'Região (clique p/ Transportadoras)'}
                  </th>
                  <th className="px-3 py-2.5 text-right font-bold">Total</th>
                  <th className="px-3 py-2.5 text-right font-bold">Entregues</th>
                  <th className="px-3 py-2.5 text-right font-bold">Em Rota</th>
                  <th className="px-3 py-2.5 text-right font-bold">Ocorrências</th>
                  <th className="px-3 py-2.5 text-right font-bold">Atrasados</th>
                  <th className="px-3 py-2.5 text-left font-bold">% Eficiência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(view === 'transportadora' ? byCarrier : byRegion).map(b => {
                  const expKey = `${view}::${b.key}`
                  const isExp = !!expandedKeys[expKey]
                  const childRows = b.children ? Array.from(b.children.values()).sort((x, y) => y.total - x.total) : []
                  return (
                    <React.Fragment key={b.key}>
                      <tr
                        onClick={() => toggleExpand(expKey)}
                        className="hover:bg-blue-50/40 bg-white cursor-pointer transition-colors"
                      >
                        <td className="px-3 py-2.5 font-bold text-slate-900 flex items-center gap-2">
                          {isExp ? <ChevronDown size={14} className="text-blue-600 shrink-0" /> : <ChevronRight size={14} className="text-slate-400 shrink-0" />}
                          <span>{b.label}</span>
                          <span className="text-[10px] font-normal text-slate-400">({childRows.length})</span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">{b.total.toLocaleString('pt-BR')}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700">{b.entregues.toLocaleString('pt-BR')}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-sky-700">{b.emRota.toLocaleString('pt-BR')}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-rose-700">{b.ocorrencias.toLocaleString('pt-BR')}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-amber-700">{b.atrasados.toLocaleString('pt-BR')}</td>
                        <td className="px-3 py-2.5">{renderProgressBar(b.entregues, b.ocorrencias, b.total)}</td>
                      </tr>
                      {isExp && childRows.map(ch => (
                        <tr key={`${b.key}-${ch.key}`} className="bg-slate-50/80 hover:bg-slate-100/70">
                          <td className="pl-10 pr-3 py-2 text-slate-700 font-medium flex items-center gap-1.5">
                            {view === 'transportadora' ? <User size={11} className="text-slate-400" /> : <Truck size={11} className="text-slate-400" />}
                            {ch.label}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-slate-800">{ch.total.toLocaleString('pt-BR')}</td>
                          <td className="px-3 py-2 text-right font-mono text-emerald-700">{ch.entregues.toLocaleString('pt-BR')}</td>
                          <td className="px-3 py-2 text-right font-mono text-sky-700">{ch.emRota.toLocaleString('pt-BR')}</td>
                          <td className="px-3 py-2 text-right font-mono text-rose-700">{ch.ocorrencias.toLocaleString('pt-BR')}</td>
                          <td className="px-3 py-2 text-right font-mono text-amber-700">{ch.atrasados.toLocaleString('pt-BR')}</td>
                          <td className="px-3 py-2">{renderProgressBar(ch.entregues, ch.ocorrencias, ch.total)}</td>
                        </tr>
                      ))}
                    </React.Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : view === 'data' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white text-[10px] uppercase tracking-wider">
                  <th className="px-3 py-2.5 text-left font-bold">
                    {dateField === 'data_importacao' ? 'Data de Importação' : 'Data do Status'}
                  </th>
                  <th className="px-3 py-2.5 text-right font-bold">Total</th>
                  <th className="px-3 py-2.5 text-right font-bold">Entregues</th>
                  <th className="px-3 py-2.5 text-right font-bold">Em Rota</th>
                  <th className="px-3 py-2.5 text-right font-bold">Ocorrências</th>
                  <th className="px-3 py-2.5 text-right font-bold">Atrasados</th>
                  <th className="px-3 py-2.5 text-left font-bold">% Conclusão</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byDate.map(b => (
                  <tr key={b.key} className="hover:bg-blue-50/40 bg-white">
                    <td className="px-3 py-2.5 font-mono font-bold text-slate-900">{b.label}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900">{b.total.toLocaleString('pt-BR')}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700">{b.entregues.toLocaleString('pt-BR')}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-sky-700">{b.emRota.toLocaleString('pt-BR')}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-rose-700">{b.ocorrencias.toLocaleString('pt-BR')}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-amber-700">{b.atrasados.toLocaleString('pt-BR')}</td>
                    <td className="px-3 py-2.5">{renderProgressBar(b.entregues, b.ocorrencias, b.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            {/* Ranking por Status */}
            <div className="overflow-x-auto">
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-black text-slate-700 uppercase">
                Distribuição por Status ({byStatus.length})
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-600 text-[10px] uppercase">
                    <th className="px-3 py-2 text-left font-bold">Status</th>
                    <th className="px-3 py-2 text-right font-bold">Qtd</th>
                    <th className="px-3 py-2 text-right font-bold">%</th>
                    <th className="px-3 py-2 text-right font-bold">Atrasados</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {byStatus.map(s => (
                    <tr key={`${s.id}-${s.name}`} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-semibold text-slate-800">
                        <span className="font-mono text-[10px] text-slate-400 mr-1.5">[{s.id}]</span>
                        {s.name}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{s.total.toLocaleString('pt-BR')}</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-600">{pct(s.total, kpis.total).toFixed(1).replace('.', ',')}%</td>
                      <td className="px-3 py-2 text-right font-mono text-amber-700">{s.atrasados.toLocaleString('pt-BR')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Ranking por Modalidade */}
            <div className="overflow-x-auto">
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 text-[11px] font-black text-slate-700 uppercase">
                Distribuição por Modalidade ({byModality.length})
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-slate-600 text-[10px] uppercase">
                    <th className="px-3 py-2 text-left font-bold">Modalidade</th>
                    <th className="px-3 py-2 text-right font-bold">Total</th>
                    <th className="px-3 py-2 text-right font-bold">Entregues</th>
                    <th className="px-3 py-2 text-right font-bold">Ocorr.</th>
                    <th className="px-3 py-2 text-left font-bold">% Entrega</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {byModality.map(b => (
                    <tr key={b.key} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono font-bold text-slate-900">{b.label}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{b.total.toLocaleString('pt-BR')}</td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-700">{b.entregues.toLocaleString('pt-BR')}</td>
                      <td className="px-3 py-2 text-right font-mono text-rose-700">{b.ocorrencias.toLocaleString('pt-BR')}</td>
                      <td className="px-3 py-2">{renderProgressBar(b.entregues, b.ocorrencias, b.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

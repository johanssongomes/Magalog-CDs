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
  Eye,
  Copy,
} from 'lucide-react'
import type { MobileDeliveryOrder } from '../lib/mobileEntregasService'
import { formatDateBR, formatDateTimeBR } from '../lib/pcpCargaService'
import { supabase } from '../lib/supabase'

interface MobileTrackingSubpageProps {
  orders: MobileDeliveryOrder[]
  loadingBase: boolean
  liveMode: boolean
  onRefreshSnapshot: () => void
  isSyncRunning: boolean
  onInspectOrder: (order: MobileDeliveryOrder) => void
  onCopyText: (text: string, label: string) => void
}

type TrackingView = 'transportadora' | 'data' | 'uf' | 'status'
type DeliveryStateFilter = 'all' | 'entregue' | 'em_rota' | 'ocorrencia' | 'atrasado'

const OCCURRENCE_STATUS_IDS = new Set([7, 28, 38, 47, 62, 79, 95, 97, 199, 210])
const DELIVERED_STATUS_IDS = new Set([2, 222, 223, 224])

const VENDA_MODAL_CODES = new Set([
  'PRO', 'RD1', 'ROM', 'TRA',
  'CDO', 'CD0', 'COG', 'COP', 'COU', 'CSE', 'SED',
  'RET', 'RLE', 'LEN', 'SFS', 'FFD',
])
const ABA_MODAL_CODES = new Set([
  'DIN', 'DIP', 'EAL', 'PRF', 'PRM', 'REG', 'RPA', 'SOA', 'SPO', 'TEL', 'TEP',
])

function resolveModalGroup(modalidade?: string | null): 'VENDA' | 'ABA' | 'OUTROS' {
  const parts = String(modalidade || '')
    .toUpperCase()
    .split(/[,;\s/+]+/)
    .map(s => s.trim())
    .filter(Boolean)
  if (parts.some(p => VENDA_MODAL_CODES.has(p))) return 'VENDA'
  if (parts.some(p => ABA_MODAL_CODES.has(p))) return 'ABA'
  return 'OUTROS'
}

function cepToUF(rawCep?: string | null, rawRota?: string | null): string {
  const digits = String(rawCep || '').replace(/\D/g, '')
  if (digits.length >= 5) {
    const p2 = Number(digits.slice(0, 2))
    const p3 = Number(digits.slice(0, 3))
    if (p2 >= 60 && p2 <= 63) return 'CE'
    if (p2 === 64) return 'PI'
    if (p2 === 65) return 'MA'
    if (p2 === 59) return 'RN'
    if (p2 === 58) return 'PB'
    if (p2 >= 50 && p2 <= 56) return 'PE'
    if (p2 === 57) return 'AL'
    if (p2 === 49) return 'SE'
    if (p2 >= 40 && p2 <= 48) return 'BA'
    if (p2 >= 1 && p2 <= 19) return 'SP'
    if (p2 >= 20 && p2 <= 28) return 'RJ'
    if (p2 === 29) return 'ES'
    if (p2 >= 30 && p2 <= 39) return 'MG'
    if (p3 === 689) return 'AP'
    if (p2 >= 66 && p2 <= 68) return 'PA'
    if (p3 === 693) return 'RR'
    if (p3 === 699) return 'AC'
    if (p2 === 69) return 'AM'
    if (p2 >= 70 && p2 <= 73) return 'DF'
    if (p2 >= 74 && p2 <= 76) return 'GO'
    if (p2 === 77) return 'TO'
    if (p2 === 78) return 'MT'
    if (p2 === 79) return 'MS'
    if (p2 >= 80 && p2 <= 87) return 'PR'
    if (p2 >= 88 && p2 <= 89) return 'SC'
    if (p2 >= 90 && p2 <= 99) return 'RS'
  }
  const rota = String(rawRota || '').toUpperCase()
  if (
    /\bCE\b/.test(rota) ||
    rota.includes('FORTALEZA') ||
    rota.includes('CAUCAIA') ||
    rota.includes('MARACANAU') ||
    rota.includes('SOBRAL') ||
    rota.includes('JUAZEIRO') ||
    rota.includes('CRATEUS') ||
    rota.includes('IGUATU') ||
    rota.includes('ARACATI') ||
    rota.includes('QUIXERAMOBIM') ||
    rota.includes('PACAJUS')
  ) {
    return 'CE'
  }
  const ufMatch = rota.match(/\b(CE|PI|MA|RN|PB|PE|AL|SE|BA|SP|RJ|MG|PA|AM|DF|GO|TO|MT|MS|PR|SC|RS)\b/)
  if (ufMatch) return ufMatch[1]
  return 'NÃO MAPEADA'
}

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

function getStatusPillClass(state: 'ocorrencia' | 'entregue' | 'em_rota'): string {
  if (state === 'ocorrencia') return 'bg-rose-50 text-rose-700 border-rose-200'
  if (state === 'entregue') return 'bg-emerald-50 text-emerald-700 border-emerald-200'
  return 'bg-sky-50 text-sky-700 border-sky-200'
}

interface AggBucket {
  key: string
  label: string
  total: number
  entregues: number
  emRota: number
  ocorrencias: number
  atrasados: number
  orders?: MobileDeliveryOrder[]
  children?: Map<string, AggBucket>
}

function createBucket(key: string, label: string): AggBucket {
  return { key, label, total: 0, entregues: 0, emRota: 0, ocorrencias: 0, atrasados: 0 }
}

function addOrderToBucket(
  b: AggBucket,
  state: 'ocorrencia' | 'entregue' | 'em_rota',
  delayed: boolean,
  order?: MobileDeliveryOrder
) {
  b.total += 1
  if (state === 'entregue') b.entregues += 1
  else if (state === 'ocorrencia') b.ocorrencias += 1
  else b.emRota += 1
  if (delayed) b.atrasados += 1
  if (order) {
    if (!b.orders) b.orders = []
    b.orders.push(order)
  }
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
  onInspectOrder,
  onCopyText,
}) => {
  const [view, setView] = useState<TrackingView>('transportadora')
  const [dateField, setDateField] = useState<'data_importacao' | 'data_status'>('data_importacao')
  const [dateStart, setDateStart] = useState('')
  const [dateEnd, setDateEnd] = useState('')
  const [selectedCarrier, setSelectedCarrier] = useState('')
  const [selectedModality, setSelectedModality] = useState('')
  const [stateFilter, setStateFilter] = useState<DeliveryStateFilter>('all')
  const [ufFilter, setUfFilter] = useState('')
  const [filialOrigemFilter, setFilialOrigemFilter] = useState('')
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({})
  const [expandedDrivers, setExpandedDrivers] = useState<Record<string, boolean>>({})

  // Cruzamento de UF (CE e demais estados) e Filial Origem (filorig) via tabela pcp_js_martins
  const [orderUfMap, setOrderUfMap] = useState<Record<string, string>>({})
  const [orderFilialOrigemMap, setOrderFilialOrigemMap] = useState<Record<string, string>>({})
  const [loadingUfs, setLoadingUfs] = useState(false)

  useEffect(() => {
    const gemcoIds = Array.from(
      new Set(orders.map(o => String(o.pedido_gemco || '').trim()).filter(Boolean))
    )
    if (gemcoIds.length === 0) return

    let cancelled = false
    const loadUfs = async () => {
      setLoadingUfs(true)
      const nextMap: Record<string, string> = {}
      const nextFilialMap: Record<string, string> = {}
      const batchSize = 200
      const limitedIds = gemcoIds.slice(0, 1600)
      try {
        for (let i = 0; i < limitedIds.length; i += batchSize) {
          if (cancelled) return
          const slice = limitedIds.slice(i, i + batchSize)
          const { data } = await supabase
            .from('pcp_js_martins')
            .select('numpedven, cep_entrega, descricaorota, filorig')
            .in('numpedven', slice)
          for (const row of data || []) {
            const ped = String((row as any).numpedven || '').trim()
            if (!ped) continue
            nextMap[ped] = cepToUF((row as any).cep_entrega, (row as any).descricaorota)
            const fo = (row as any).filorig
            if (fo !== null && fo !== undefined && String(fo).trim() !== '') {
              nextFilialMap[ped] = String(fo).trim()
            }
          }
        }
        if (!cancelled) {
          setOrderUfMap(nextMap)
          setOrderFilialOrigemMap(nextFilialMap)
        }
      } catch {} finally {
        if (!cancelled) setLoadingUfs(false)
      }
    }
    loadUfs()
    return () => {
      cancelled = true
    }
  }, [orders])

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), [])

  // Opções únicas para os filtros
  const filterOptions = useMemo(() => {
    const carriers = new Set<string>()
    const modalities = new Set<string>()
    const ufs = new Set<string>(['CE'])
    const filiaisOrigem = new Set<string>()
    for (const o of orders) {
      if (o.transportadora) carriers.add(o.transportadora)
      if (o.modalidade) modalities.add(o.modalidade)
      const uf = orderUfMap[o.pedido_gemco]
      if (uf && uf !== 'NÃO MAPEADA') ufs.add(uf)
      const fo = String(o.filial_origem || orderFilialOrigemMap[o.pedido_gemco] || '').trim()
      if (fo) filiaisOrigem.add(fo)
    }
    const ufList = Array.from(ufs).sort((a, b) => (a === 'CE' ? -1 : b === 'CE' ? 1 : a.localeCompare(b)))
    const filialList = Array.from(filiaisOrigem).sort((a, b) => {
      if (a === '994') return -1
      if (b === '994') return 1
      const na = Number(a)
      const nb = Number(b)
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
      return a.localeCompare(b, 'pt-BR')
    })
    return {
      carriers: Array.from(carriers).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      modalities: Array.from(modalities).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      ufs: ufList,
      filiaisOrigem: filialList,
    }
  }, [orders, orderUfMap, orderFilialOrigemMap])

  // Filtragem principal
  const filtered = useMemo(() => {
    return orders.filter(o => {
      if (selectedCarrier && o.transportadora !== selectedCarrier) return false

      if (selectedModality) {
        if (selectedModality === '__VENDA__') {
          if (resolveModalGroup(o.modalidade) !== 'VENDA') return false
        } else if (selectedModality === '__ABA__') {
          if (resolveModalGroup(o.modalidade) !== 'ABA') return false
        } else if (o.modalidade !== selectedModality) {
          return false
        }
      }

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

      if (ufFilter) {
        const uf = orderUfMap[o.pedido_gemco] || 'NÃO MAPEADA'
        if (uf !== ufFilter) return false
      }

      if (filialOrigemFilter) {
        const fo = String(o.filial_origem || orderFilialOrigemMap[o.pedido_gemco] || '').trim() || 'NÃO MAPEADA'
        if (fo !== filialOrigemFilter) return false
      }

      return true
    })
  }, [orders, selectedCarrier, selectedModality, dateField, dateStart, dateEnd, stateFilter, ufFilter, filialOrigemFilter, orderUfMap, orderFilialOrigemMap, todayIso])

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

  // Agregação 1: Por Transportadora -> Motorista -> Pedidos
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
      addOrderToBucket(cb, st, delayed, o)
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

  // Agregação 3: Por UF (CE no topo, expansível por Transportadora)
  const byUf = useMemo(() => {
    const map = new Map<string, AggBucket>()
    for (const o of filtered) {
      const uf = orderUfMap[o.pedido_gemco] || 'NÃO MAPEADA'
      let b = map.get(uf)
      if (!b) {
        b = createBucket(uf, uf === 'CE' ? 'CE — Ceará' : uf)
        b.children = new Map()
        map.set(uf, b)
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
    return Array.from(map.values()).sort((a, b) => {
      if (a.key === 'CE') return -1
      if (b.key === 'CE') return 1
      if (a.key === 'NÃO MAPEADA') return 1
      if (b.key === 'NÃO MAPEADA') return -1
      return b.total - a.total
    })
  }, [filtered, orderUfMap, todayIso])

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

  const toggleDriverExpand = (k: string) => {
    setExpandedDrivers(prev => ({ ...prev, [k]: !prev[k] }))
  }

  const hasFilters = !!(dateStart || dateEnd || selectedCarrier || selectedModality || stateFilter !== 'all' || ufFilter || filialOrigemFilter)
  const clearFilters = () => {
    setDateStart('')
    setDateEnd('')
    setSelectedCarrier('')
    setSelectedModality('')
    setStateFilter('all')
    setUfFilter('')
    setFilialOrigemFilter('')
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
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapBuckets(byUf, 'UF')), 'Por UF')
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
              {loadingUfs && (
                <span className="text-[11px] text-slate-400 flex items-center gap-1">
                  <RefreshCw size={10} className="animate-spin" /> Cruzando UFs (CE)...
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Acompanhamento consolidado por Transportadora, Motorista (com pedidos expansíveis), Data, UF (CE) e Modalidade de Vendas.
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
          <div className="text-[10px] mt-0.5 text-slate-400">100% da seleção</div>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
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

          {/* Modalidade com grupos VENDA / ABA + siglas individuais */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Modalidade (Vendas / ABA)</label>
            <select
              value={selectedModality}
              onChange={e => setSelectedModality(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todas</option>
              <option value="__VENDA__">Todas as Vendas (VENDA)</option>
              <option value="__ABA__">Abastecimento (ABA)</option>
              <option disabled>──────────────</option>
              {filterOptions.modalities.map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          {/* Região / UF (CE no topo) */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">UF / Região</label>
            <select
              value={ufFilter}
              onChange={e => setUfFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todas as UFs</option>
              {filterOptions.ufs.map(u => (
                <option key={u} value={u}>{u === 'CE' ? 'CE — Ceará' : u}</option>
              ))}
              <option value="NÃO MAPEADA">NÃO MAPEADA</option>
            </select>
          </div>

          {/* Filial Origem */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Filial Origem</label>
            <select
              value={filialOrigemFilter}
              onChange={e => setFilialOrigemFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todas ({filterOptions.filiaisOrigem.length})</option>
              {filterOptions.filiaisOrigem.map(f => (
                <option key={f} value={f}>{f === '994' ? '994 — CD Fortaleza' : `Filial ${f}`}</option>
              ))}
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
                ['uf', 'Por UF (CE)', <MapPin size={12} key="r" />],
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
            {view === 'transportadora' && 'Clique na Transportadora p/ ver Motoristas • Clique no Motorista p/ abrir os Pedidos'}
            {view === 'uf' && 'Clique na UF para expandir por Transportadora'}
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
        ) : view === 'transportadora' || view === 'uf' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900 text-white text-[10px] uppercase tracking-wider">
                  <th className="px-3 py-2.5 text-left font-bold">
                    {view === 'transportadora' ? 'Transportadora → Motorista → Pedidos' : 'UF → Transportadoras'}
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
                {(view === 'transportadora' ? byCarrier : byUf).map(b => {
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

                      {isExp && childRows.map(ch => {
                        const drvExpKey = `${b.key}::${ch.key}`
                        const isDrvExp = view === 'transportadora' && !!expandedDrivers[drvExpKey]
                        const drvOrders = ch.orders || []
                        return (
                          <React.Fragment key={`${b.key}-${ch.key}`}>
                            <tr
                              onClick={() => view === 'transportadora' && toggleDriverExpand(drvExpKey)}
                              className={`bg-slate-50/80 hover:bg-indigo-50/60 transition-colors ${view === 'transportadora' ? 'cursor-pointer' : ''}`}
                            >
                              <td className="pl-8 pr-3 py-2 text-slate-800 font-semibold flex items-center gap-1.5">
                                {view === 'transportadora' ? (
                                  <>
                                    {isDrvExp ? (
                                      <ChevronDown size={13} className="text-indigo-600 shrink-0" />
                                    ) : (
                                      <ChevronRight size={13} className="text-slate-400 shrink-0" />
                                    )}
                                    <User size={12} className="text-indigo-500 shrink-0" />
                                  </>
                                ) : (
                                  <Truck size={11} className="text-slate-400 shrink-0" />
                                )}
                                <span>{ch.label}</span>
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold text-slate-800">{ch.total.toLocaleString('pt-BR')}</td>
                              <td className="px-3 py-2 text-right font-mono text-emerald-700">{ch.entregues.toLocaleString('pt-BR')}</td>
                              <td className="px-3 py-2 text-right font-mono text-sky-700">{ch.emRota.toLocaleString('pt-BR')}</td>
                              <td className="px-3 py-2 text-right font-mono text-rose-700">{ch.ocorrencias.toLocaleString('pt-BR')}</td>
                              <td className="px-3 py-2 text-right font-mono text-amber-700">{ch.atrasados.toLocaleString('pt-BR')}</td>
                              <td className="px-3 py-2">{renderProgressBar(ch.entregues, ch.ocorrencias, ch.total)}</td>
                            </tr>

                            {/* SUB-TABELA EXPANSÍVEL DE PEDIDOS DO MOTORISTA */}
                            {isDrvExp && (
                              <tr className="bg-indigo-50/30">
                                <td colSpan={7} className="px-6 py-3 border-b border-indigo-100">
                                  <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                                    <div className="text-[11px] font-black text-indigo-900 uppercase flex items-center gap-1.5">
                                      <Package size={13} className="text-indigo-600" />
                                      Pedidos de {ch.label} ({drvOrders.length})
                                    </div>
                                    <button
                                      type="button"
                                      onClick={e => {
                                        e.stopPropagation()
                                        const list = drvOrders.map(x => x.pedido_gemco).filter(Boolean).join(',')
                                        onCopyText(list, `${drvOrders.length} pedido(s) de ${ch.label}`)
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      <Copy size={11} /> Copiar todos os pedidos ({drvOrders.length})
                                    </button>
                                  </div>

                                  <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white max-h-[360px] overflow-y-auto">
                                    <table className="w-full text-[11px] border-collapse">
                                      <thead className="sticky top-0 bg-slate-100 text-slate-600 text-[10px] uppercase z-10">
                                        <tr>
                                          <th className="px-2.5 py-1.5 text-left font-bold">Pedido Gemco</th>
                                          <th className="px-2.5 py-1.5 text-left font-bold">Pedido Cliente</th>
                                          <th className="px-2.5 py-1.5 text-left font-bold">Romaneio</th>
                                          <th className="px-2.5 py-1.5 text-center font-bold">Modalidade</th>
                                          <th className="px-2.5 py-1.5 text-center font-bold">Filial Orig.</th>
                                          <th className="px-2.5 py-1.5 text-center font-bold">UF</th>
                                          <th className="px-2.5 py-1.5 text-left font-bold">Status</th>
                                          <th className="px-2.5 py-1.5 text-center font-bold">Importação</th>
                                          <th className="px-2.5 py-1.5 text-center font-bold">Data Status</th>
                                          <th className="px-2.5 py-1.5 text-center font-bold">Previsão</th>
                                          <th className="px-2.5 py-1.5 text-center font-bold">Detalhes</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {drvOrders.map((ord, oIdx) => {
                                          const oState = classifyOrderState(ord)
                                          const oDelayed = isOrderDelayed(ord, todayIso)
                                          const oUf = orderUfMap[ord.pedido_gemco] || '-'
                                          const oFilialOrig = String(ord.filial_origem || orderFilialOrigemMap[ord.pedido_gemco] || '').trim() || '-'
                                          return (
                                            <tr key={`${ord.id}-${oIdx}`} className="hover:bg-blue-50/40">
                                              <td className="px-2.5 py-1.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                                                <button
                                                  type="button"
                                                  onClick={e => {
                                                    e.stopPropagation()
                                                    onCopyText(ord.pedido_gemco, `Pedido ${ord.pedido_gemco}`)
                                                  }}
                                                  className="inline-flex items-center gap-1 hover:text-blue-600 cursor-pointer"
                                                >
                                                  {ord.pedido_gemco || '-'}
                                                  <Copy size={10} className="opacity-40" />
                                                </button>
                                              </td>
                                              <td className="px-2.5 py-1.5 font-mono text-slate-600 whitespace-nowrap">{ord.pedido_cliente || '-'}</td>
                                              <td className="px-2.5 py-1.5 font-mono text-slate-600 whitespace-nowrap">{ord.romaneio || 'N/A'}</td>
                                              <td className="px-2.5 py-1.5 text-center whitespace-nowrap">
                                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                                                  {ord.modalidade || '-'}
                                                </span>
                                              </td>
                                              <td className="px-2.5 py-1.5 text-center font-mono font-bold text-indigo-700 whitespace-nowrap">
                                                {oFilialOrig}
                                              </td>
                                              <td className="px-2.5 py-1.5 text-center font-mono font-bold text-slate-700 whitespace-nowrap">
                                                {oUf}
                                              </td>
                                              <td className="px-2.5 py-1.5 whitespace-nowrap">
                                                <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusPillClass(oState)}`}>
                                                  {ord.status_nome || `Status ${ord.status_id}`}
                                                </span>
                                              </td>
                                              <td className="px-2.5 py-1.5 text-center font-mono text-slate-600 whitespace-nowrap" title={formatDateTimeBR(ord.data_importacao)}>
                                                {formatDateBR(ord.data_importacao)}
                                              </td>
                                              <td className="px-2.5 py-1.5 text-center font-mono text-slate-700 whitespace-nowrap" title={formatDateTimeBR(ord.data_status)}>
                                                {formatDateBR(ord.data_status)}
                                              </td>
                                              <td className={`px-2.5 py-1.5 text-center font-mono whitespace-nowrap ${oDelayed ? 'text-rose-600 font-bold' : 'text-slate-600'}`}>
                                                {formatDateBR(ord.previsao_entrega)}
                                              </td>
                                              <td className="px-2.5 py-1.5 text-center whitespace-nowrap">
                                                <button
                                                  type="button"
                                                  onClick={e => {
                                                    e.stopPropagation()
                                                    onInspectOrder(ord)
                                                  }}
                                                  className="px-2 py-0.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-slate-700 hover:text-blue-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                                >
                                                  <Eye size={10} /> Ver
                                                </button>
                                              </td>
                                            </tr>
                                          )
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        )
                      })}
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

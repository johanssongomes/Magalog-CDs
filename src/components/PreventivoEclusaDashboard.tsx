import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  RefreshCw,
  Download,
  ChevronDown,
  X,
  Copy,
  Check,
  Search,
  Filter,
  Loader2,
  Database,
  Radio,
  TrendingUp,
} from 'lucide-react'
import * as XLSX from 'xlsx'
import {
  fetchNsEclusaSnapshot,
  fetchNsEclusaLiveOverlay,
  saveNsEclusaLiveOverlay,
  type NsEclusaManifest,
  type NsEclusaLiveOverlay,
  type NsEclusaLiveDeliveredItem,
  type NsEclusaLiveStatusItem,
} from '../lib/nsEclusaService'
import { runMobileEntregasLiveQuery, type MobileDeliveryOrder } from '../lib/mobileEntregasService'
import { querySanBatchStatus } from '../lib/sanService'

function inferSanBucketOverride(lastEvent: string): 'em_rota' | 'insucesso' | undefined {
  const s = (lastEvent || '').toLowerCase()
  if (!s) return undefined
  if (s.includes('insucesso') || s.includes('ausente') || s.includes('recus') || s.includes('não localiz') || s.includes('nao localiz') || s.includes('devolu')) {
    return 'insucesso'
  }
  if (s.includes('em rota') || s.includes('saiu para entrega')) {
    return 'em_rota'
  }
  return undefined
}

function isMobileOrderDelivered(rec: MobileDeliveryOrder): boolean {
  if (rec.status_id === 2 || rec.status_id === 222) return true
  const s = (rec.status_nome || '').toLowerCase()
  if (!s) return false
  if (s.includes('devolvid') || s.includes('roubo') || s.includes('avaria') || s.includes('base do transportador') || s.includes('centro de distribui')) {
    return false
  }
  return s.includes('entrega realizada') || s.includes('entregue na loja') || s.includes('entregue ao cliente') || s === 'entregue' || s === 'finalizado'
}

const FILTER_STORAGE_KEY = 'magalog_ns_eclusa_filters_v1'

const FILTER_FIELDS = [
  { key: 'Vencimento Cliente', label: 'Vencimento Cliente' },
  { key: 'CD_Resp', label: 'CD_Resp' },
  { key: 'Mot_Considerar', label: 'Mot_Considerar' },
  { key: 'Malha', label: 'Malha' },
  { key: 'Em Devolução?', label: 'Em Devolução?' },
  { key: 'Houve Insucesso?', label: 'Houve Insucesso?' },
  { key: 'transportador (grupo)', label: 'transportador (grupo)' },
  { key: 'uf_cliente', label: 'uf_cliente' },
  { key: 'Faixa prazo', label: 'Faixa prazo' },
  { key: 'tipo_malha', label: 'tipo_malha' },
  { key: 'situacao', label: 'situacao' },
  { key: 'Status Etapa (grupo)', label: 'Status Etapa (grupo)' },
] as const

type BucketType = 'finalizado' | 'em_rota' | 'insucesso' | 'nao_rota' | 'ag_saida'

interface AggRow {
  key: string
  finalizado: number
  emRota: number
  insucesso: number
  naoRota: number
  agSaida: number
  qtdPedido: number
  nsSum: number
  nsCount: number
  pctNs: number
  pctFinalizado: number
  pctImpctEmRota: number
  pctImpctInsucesso: number
  pctImpctNaoRota: number
  pctImpctAgSaida: number
  pctImpctTT: number
}

interface MultiSelectDropdownProps {
  label: string
  options: string[]
  selected: string[]
  onChange: (next: string[]) => void
}

const MultiSelectDropdown: React.FC<MultiSelectDropdownProps> = ({ label, options, selected, onChange }) => {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const filteredOpts = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return options
    return options.filter(o => o.toLowerCase().includes(q))
  }, [options, search])

  const summary =
    selected.length === 0
      ? '(Tudo)'
      : selected.length === 1
      ? selected[0]
      : `${selected.length} selecionados`

  const toggleVal = (val: string) => {
    if (selected.includes(val)) {
      onChange(selected.filter(x => x !== val))
    } else {
      onChange([...selected, val])
    }
  }

  return (
    <div ref={ref} className="relative min-w-0">
      <div className="text-[10px] font-bold text-slate-600 truncate mb-0.5" title={label}>
        {label}
      </div>
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        className={`w-full flex items-center justify-between gap-1 px-2 py-1 text-[11px] rounded border transition-colors cursor-pointer ${
          selected.length > 0
            ? 'bg-blue-50 border-blue-400 text-blue-900 font-bold'
            : 'bg-white border-slate-300 text-slate-700 hover:border-slate-400'
        }`}
        title={`${label}: ${summary}`}
      >
        <span className="truncate">{summary}</span>
        <ChevronDown size={12} className="shrink-0 text-slate-400" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1 z-40 w-56 bg-white rounded-xl border border-slate-200 shadow-xl p-2 space-y-1.5">
          {options.length > 6 && (
            <div className="relative">
              <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Filtrar..."
                className="w-full pl-6 pr-2 py-1 text-[11px] border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
              />
            </div>
          )}
          <div className="flex items-center justify-between text-[10px] px-1">
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-blue-600 hover:underline font-bold cursor-pointer"
            >
              (Tudo)
            </button>
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-red-600 hover:underline font-semibold cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>
          <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
            {filteredOpts.map(opt => {
              const checked = selected.includes(opt)
              return (
                <label
                  key={opt}
                  className="flex items-center gap-2 px-1.5 py-1 text-[11px] hover:bg-slate-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleVal(opt)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span className="truncate text-slate-700" title={opt}>
                    {opt || '(Vazio)'}
                  </span>
                </label>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function classifyBucket(statusEtapa: string, statusGrupo: string, dtFinalizado: string): BucketType {
  const se = (statusEtapa || '').trim().toLowerCase()
  const sg = (statusGrupo || '').trim().toLowerCase()
  if (se === 'finalizado' || sg === 'finalizado' || (dtFinalizado && dtFinalizado.trim() !== '')) {
    return 'finalizado'
  }
  if (se.includes('insucesso')) return 'insucesso'
  if (se.includes('não em rota') || se.includes('nao em rota') || se.includes('ag. ret')) return 'nao_rota'
  if (se.includes('em rota')) return 'em_rota'
  if (se.includes('ag. saida') || se.includes('faturar') || sg.includes('ag. saida') || sg.includes('faturar')) {
    return 'ag_saida'
  }
  return 'nao_rota'
}

function parsePctVal(raw: string): number | null {
  const s = (raw || '').replace('%', '').replace(',', '.').trim()
  if (!s) return null
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return n <= 1 ? n * 100 : n
}

function fmtInt(n: number): string {
  return n.toLocaleString('pt-BR')
}

function fmtPct(n: number): string {
  return `${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
}

function getRowColorClass(pctFinalizado: number): string {
  if (pctFinalizado >= 99.995) return 'text-[#1d5fa7] font-bold'
  if (pctFinalizado >= 96) return 'text-[#2e7d32] font-bold'
  if (pctFinalizado >= 94) return 'text-[#c62828] font-bold'
  return 'text-[#7b556a] font-semibold'
}

export const PreventivoEclusaDashboard: React.FC<{ onGoToBase?: () => void }> = ({ onGoToBase }) => {
  const [manifest, setManifest] = useState<NsEclusaManifest | null>(null)
  const [columns, setColumns] = useState<string[]>([])
  const [rows, setRows] = useState<string[][]>([])
  const [loading, setLoading] = useState(true)

  const [filters, setFilters] = useState<Record<string, string[]>>(() => {
    try {
      const saved = localStorage.getItem(FILTER_STORAGE_KEY)
      return saved ? JSON.parse(saved) : {}
    } catch {
      return {}
    }
  })

  const [sortCol, setSortCol] = useState<keyof AggRow>('pctImpctTT')
  const [sortAsc, setSortAsc] = useState(false)

  // Modal de detalhamento de pedidos ao clicar em um transportador/pendência
  const [drilldown, setDrilldown] = useState<{
    title: string
    carrier?: string
    bucket?: BucketType | 'pendentes' | 'todos'
  } | null>(null)
  const [copiedOrders, setCopiedOrders] = useState(false)
  const [copiedWhatsapp, setCopiedWhatsapp] = useState(false)

  // Verificação em massa via Mobile Entregas ao Vivo
  const [liveOverlay, setLiveOverlay] = useState<NsEclusaLiveOverlay | null>(null)
  const [applyLiveOverlay, setApplyLiveOverlay] = useState(true)
  const [checkingLive, setCheckingLive] = useState(false)
  const [liveProgress, setLiveProgress] = useState<{ done: number; total: number; found: number; msg: string } | null>(null)
  const [liveError, setLiveError] = useState<string | null>(null)
  const cancelLiveRef = useRef(false)

  const loadData = async () => {
    setLoading(true)
    const snap = await fetchNsEclusaSnapshot()
    setManifest(snap.manifest)
    setColumns(snap.columns)
    setRows(snap.rows)
    if (snap.manifest?.updated_at) {
      const ov = await fetchNsEclusaLiveOverlay(snap.manifest.updated_at)
      setLiveOverlay(ov)
    } else {
      setLiveOverlay(null)
    }
    setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(filters))
    } catch {}
  }, [filters])

  const colIndex = useMemo(() => {
    const map: Record<string, number> = {}
    columns.forEach((c, i) => {
      map[c.trim()] = i
    })
    return map
  }, [columns])

  const getCell = (row: string[], colName: string): string => {
    const idx = colIndex[colName]
    return idx !== undefined ? (row[idx] || '').trim() : ''
  }

  // Opções únicas para cada um dos 12 filtros
  const filterOptions = useMemo(() => {
    const map: Record<string, string[]> = {}
    for (const f of FILTER_FIELDS) {
      const idx = colIndex[f.key]
      if (idx === undefined) {
        map[f.key] = []
        continue
      }
      const set = new Set<string>()
      for (let i = 0; i < rows.length; i++) {
        set.add((rows[i][idx] || '').trim())
      }
      map[f.key] = Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'))
    }
    return map
  }, [rows, colIndex])

  const activeFilterCount = useMemo(
    () => Object.values(filters).reduce((acc, arr) => acc + (arr && arr.length > 0 ? 1 : 0), 0),
    [filters]
  )

  const filteredRows = useMemo(() => {
    const activeEntries = Object.entries(filters).filter(([, vals]) => vals && vals.length > 0)
    if (activeEntries.length === 0) return rows
    const compiled = activeEntries
      .map(([k, vals]) => ({ idx: colIndex[k], set: new Set(vals) }))
      .filter(x => x.idx !== undefined)
    if (compiled.length === 0) return rows

    return rows.filter(r => {
      for (const c of compiled) {
        if (!c.set.has((r[c.idx] || '').trim())) return false
      }
      return true
    })
  }, [rows, filters, colIndex])

  const getPedidoGemcoForRow = (row: string[]): string => {
    const gIdx = colIndex['pedido_gemco']
    const sIdx = colIndex['pedido_site']
    const pIdx = colIndex['pedido_pacote']
    return (
      (gIdx !== undefined ? (row[gIdx] || '').trim() : '') ||
      (sIdx !== undefined ? (row[sIdx] || '').trim() : '') ||
      (pIdx !== undefined ? (row[pIdx] || '').trim() : '')
    )
  }

  const getPedidoSiteForRow = (row: string[]): string => {
    const sIdx = colIndex['pedido_site']
    const gIdx = colIndex['pedido_gemco']
    const pIdx = colIndex['pedido_pacote']
    return (
      (sIdx !== undefined ? (row[sIdx] || '').trim() : '') ||
      (gIdx !== undefined ? (row[gIdx] || '').trim() : '') ||
      (pIdx !== undefined ? (row[pIdx] || '').trim() : '')
    )
  }

  const getRowLiveDelivered = (row: string[]): NsEclusaLiveDeliveredItem | undefined => {
    if (!liveOverlay?.delivered) return undefined
    const gemco = getPedidoGemcoForRow(row)
    const site = getPedidoSiteForRow(row)
    return (gemco && liveOverlay.delivered[gemco]) || (site && liveOverlay.delivered[site]) || undefined
  }

  const getRowLiveStatus = (row: string[]): NsEclusaLiveStatusItem | undefined => {
    if (!liveOverlay?.latest_status) return undefined
    const gemco = getPedidoGemcoForRow(row)
    const site = getPedidoSiteForRow(row)
    return (gemco && liveOverlay.latest_status[gemco]) || (site && liveOverlay.latest_status[site]) || undefined
  }

  const getRowBucket = (row: string[], useLive: boolean): BucketType => {
    const seIdx = colIndex['Status Etapa']
    const sgIdx = colIndex['Status Etapa (grupo)']
    const dfIdx = colIndex['dt_finalizado']
    const baseBucket = classifyBucket(
      seIdx !== undefined ? row[seIdx] || '' : '',
      sgIdx !== undefined ? row[sgIdx] || '' : '',
      dfIdx !== undefined ? row[dfIdx] || '' : ''
    )
    if (baseBucket === 'finalizado') return 'finalizado'
    if (useLive && liveOverlay) {
      if (getRowLiveDelivered(row)) {
        return 'finalizado'
      }
      const st = getRowLiveStatus(row)
      if (st?.bucket_override) {
        return st.bucket_override
      }
    }
    return baseBucket
  }

  const aggregateBy = (groupCol: string, useLive: boolean): { list: AggRow[]; total: AggRow } => {
    const gIdx = colIndex[groupCol]
    const nsIdx = colIndex['Percent_NS']

    const grandTotal = filteredRows.length
    const map = new Map<string, AggRow>()

    const makeEmpty = (key: string): AggRow => ({
      key,
      finalizado: 0,
      emRota: 0,
      insucesso: 0,
      naoRota: 0,
      agSaida: 0,
      qtdPedido: 0,
      nsSum: 0,
      nsCount: 0,
      pctNs: 0,
      pctFinalizado: 0,
      pctImpctEmRota: 0,
      pctImpctInsucesso: 0,
      pctImpctNaoRota: 0,
      pctImpctAgSaida: 0,
      pctImpctTT: 0,
    })

    const total = makeEmpty('Total geral')

    for (let i = 0; i < filteredRows.length; i++) {
      const r = filteredRows[i]
      const k = (gIdx !== undefined ? (r[gIdx] || '').trim() : '') || '(Sem informação)'
      let agg = map.get(k)
      if (!agg) {
        agg = makeEmpty(k)
        map.set(k, agg)
      }

      const bucket = getRowBucket(r, useLive)
      const nsVal = nsIdx !== undefined ? parsePctVal(r[nsIdx] || '') : null

      for (const target of [agg, total]) {
        target.qtdPedido++
        if (bucket === 'finalizado') target.finalizado++
        else if (bucket === 'em_rota') target.emRota++
        else if (bucket === 'insucesso') target.insucesso++
        else if (bucket === 'nao_rota') target.naoRota++
        else target.agSaida++

        if (nsVal !== null) {
          target.nsSum += nsVal
          target.nsCount++
        }
      }
    }

    const finalize = (a: AggRow) => {
      const q = a.qtdPedido || 1
      a.pctNs = a.nsCount > 0 ? a.nsSum / a.nsCount : 100
      a.pctFinalizado = (a.finalizado / q) * 100
      a.pctImpctEmRota = (a.emRota / q) * 100
      a.pctImpctInsucesso = (a.insucesso / q) * 100
      a.pctImpctNaoRota = (a.naoRota / q) * 100
      a.pctImpctAgSaida = (a.agSaida / q) * 100
      const pending = a.qtdPedido - a.finalizado
      a.pctImpctTT = grandTotal > 0 ? (pending / grandTotal) * 100 : 0
    }

    finalize(total)
    const list = Array.from(map.values())
    list.forEach(finalize)

    return { list, total }
  }

  const baseCdRespData = useMemo(() => aggregateBy('CD_Resp', false), [filteredRows, colIndex])
  const cdRespData = useMemo(
    () => (applyLiveOverlay && liveOverlay ? aggregateBy('CD_Resp', true) : baseCdRespData),
    [filteredRows, colIndex, applyLiveOverlay, liveOverlay, baseCdRespData]
  )

  const liveStats = useMemo(() => {
    const baseFin = baseCdRespData.total.finalizado
    const liveFin = cdRespData.total.finalizado
    const deltaFin = Math.max(0, liveFin - baseFin)
    const basePct = baseCdRespData.total.pctFinalizado
    const livePct = cdRespData.total.pctFinalizado
    const pendingNow = Math.max(0, cdRespData.total.qtdPedido - liveFin)
    return { baseFin, liveFin, deltaFin, basePct, livePct, deltaPct: livePct - basePct, pendingNow }
  }, [baseCdRespData, cdRespData])

  const microData = useMemo(() => {
    const res = aggregateBy('transportador (grupo)', applyLiveOverlay && Boolean(liveOverlay))
    const sorted = [...res.list].sort((a, b) => {
      const va = a[sortCol]
      const vb = b[sortCol]
      let cmp = 0
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = va - vb
      } else {
        cmp = String(va).localeCompare(String(vb), 'pt-BR')
      }
      return sortAsc ? cmp : -cmp
    })
    return { list: sorted, total: res.total }
  }, [filteredRows, colIndex, sortCol, sortAsc, applyLiveOverlay, liveOverlay])

  const handleCheckDeliveredLive = async () => {
    if (!manifest?.updated_at || checkingLive) return
    const existingDelivered: Record<string, NsEclusaLiveDeliveredItem> = {
      ...(liveOverlay?.manifest_version === manifest.updated_at ? liveOverlay.delivered : {}),
    }

    // Coleta apenas os pedido_gemco pendentes no filtro atual
    const pendingSet = new Set<string>()
    for (let i = 0; i < filteredRows.length; i++) {
      const r = filteredRows[i]
      if (getRowBucket(r, true) === 'finalizado') continue
      const gemco = getPedidoGemcoForRow(r)
      if (gemco) pendingSet.add(gemco)
    }

    const pendingIds = Array.from(pendingSet)
    if (pendingIds.length === 0) {
      setLiveError(null)
      setLiveProgress({ done: 0, total: 0, found: 0, msg: 'Todos os pedidos filtrados já constam como finalizados!' })
      setTimeout(() => setLiveProgress(null), 3500)
      return
    }

    cancelLiveRef.current = false
    setCheckingLive(true)
    setLiveError(null)
    setApplyLiveOverlay(true)

    const batchSize = 50
    const batches: string[][] = []
    for (let i = 0; i < pendingIds.length; i += batchSize) {
      batches.push(pendingIds.slice(i, i + batchSize))
    }

    let checkedCount = 0
    let newlyFound = 0
    let firstErr: string | null = null
    setLiveProgress({
      done: 0,
      total: pendingIds.length,
      found: 0,
      msg: `Consultando ${pendingIds.length} pendentes no Mobile Entregas (lotes de ${batchSize})...`,
    })

    // Executa 2 lotes em paralelo para ser rápido e gentil com o Sentinela
    const concurrency = 2
    for (let bi = 0; bi < batches.length; bi += concurrency) {
      if (cancelLiveRef.current) break
      const sliceBatches = batches.slice(bi, bi + concurrency)
      const results = await Promise.all(
        sliceBatches.map(async b => {
          const res = await runMobileEntregasLiveQuery({
            'backoffice.id': b.join(','),
            limit: 100,
          })
          return { batch: b, res }
        })
      )

      for (const { batch, res } of results) {
        checkedCount += batch.length
        if (!res.success) {
          if (!firstErr) firstErr = res.error || 'Erro na consulta ao vivo do Mobile Entregas.'
          continue
        }
        for (const rec of res.records || []) {
          const key = String(rec.pedido_gemco || '').trim()
          if (key && isMobileOrderDelivered(rec)) {
            if (!existingDelivered[key]) newlyFound++
            existingDelivered[key] = {
              status_id: rec.status_id,
              status_nome: rec.status_nome || 'Entregue',
              data_status: rec.data_status || '',
              source: 'mobile',
            }
          }
        }
      }

      const partialOverlay: NsEclusaLiveOverlay = {
        manifest_version: manifest.updated_at,
        checked_at: new Date().toISOString(),
        total_checked: checkedCount,
        delivered: { ...existingDelivered },
        latest_status: liveOverlay?.latest_status ? { ...liveOverlay.latest_status } : undefined,
      }
      setLiveOverlay(partialOverlay)
      setLiveProgress({
        done: checkedCount,
        total: pendingIds.length,
        found: newlyFound,
        msg: `Mobile Entregas: verificados ${checkedCount} de ${pendingIds.length} pendentes · +${newlyFound} entregues`,
      })
    }

    const finalOverlay: NsEclusaLiveOverlay = {
      manifest_version: manifest.updated_at,
      checked_at: new Date().toISOString(),
      total_checked: checkedCount,
      delivered: existingDelivered,
      latest_status: liveOverlay?.latest_status ? { ...liveOverlay.latest_status } : undefined,
    }
    setLiveOverlay(finalOverlay)
    await saveNsEclusaLiveOverlay(finalOverlay)

    setCheckingLive(false)
    if (firstErr && newlyFound === 0) {
      setLiveError(firstErr)
    }
    setTimeout(() => setLiveProgress(null), 4000)
  }

  const handleCheckSanDiegoLive = async () => {
    if (!manifest?.updated_at || checkingLive) return
    const existingDelivered: Record<string, NsEclusaLiveDeliveredItem> = {
      ...(liveOverlay?.manifest_version === manifest.updated_at ? liveOverlay.delivered : {}),
    }
    const existingStatuses: Record<string, NsEclusaLiveStatusItem> = {
      ...(liveOverlay?.manifest_version === manifest.updated_at && liveOverlay.latest_status ? liveOverlay.latest_status : {}),
    }

    // Mapeia cada pedido pendente para seu código de busca no San Diego (pedido_site / pedido_gemco)
    const queryToGemco = new Map<string, string>()
    const pendingQueries: string[] = []
    const seen = new Set<string>()
    for (let i = 0; i < filteredRows.length; i++) {
      const r = filteredRows[i]
      if (getRowBucket(r, true) === 'finalizado') continue
      const site = getPedidoSiteForRow(r)
      const gemco = getPedidoGemcoForRow(r)
      const q = site || gemco
      if (q && !seen.has(q)) {
        seen.add(q)
        pendingQueries.push(q)
        if (gemco) queryToGemco.set(q, gemco)
      }
    }

    if (pendingQueries.length === 0) {
      setLiveError(null)
      setLiveProgress({ done: 0, total: 0, found: 0, msg: 'Todos os pedidos filtrados já constam como finalizados!' })
      setTimeout(() => setLiveProgress(null), 3500)
      return
    }

    cancelLiveRef.current = false
    setCheckingLive(true)
    setLiveError(null)
    setApplyLiveOverlay(true)

    const batchSize = 20
    const batches: string[][] = []
    for (let i = 0; i < pendingQueries.length; i += batchSize) {
      batches.push(pendingQueries.slice(i, i + batchSize))
    }

    let checkedCount = 0
    let newlyDelivered = 0
    let updatedStatuses = 0
    let firstErr: string | null = null
    setLiveProgress({
      done: 0,
      total: pendingQueries.length,
      found: 0,
      msg: `Consultando ${pendingQueries.length} pendentes no San Diego (lotes de ${batchSize})...`,
    })

    const concurrency = 2
    for (let bi = 0; bi < batches.length; bi += concurrency) {
      if (cancelLiveRef.current) break
      const sliceBatches = batches.slice(bi, bi + concurrency)
      const results = await Promise.all(
        sliceBatches.map(async b => {
          const res = await querySanBatchStatus(b)
          return { batch: b, res }
        })
      )

      for (const { batch, res } of results) {
        checkedCount += batch.length
        if (!res.success) {
          if (!firstErr) firstErr = res.error || 'Erro ao consultar San Diego em massa.'
          continue
        }
        for (const st of res.statuses || []) {
          const keys = Array.from(
            new Set([st.query, st.suborder_id, st.order_id, queryToGemco.get(st.query) || ''].filter(Boolean))
          )
          if (st.delivered) {
            const primaryKey = queryToGemco.get(st.query) || st.query || st.suborder_id
            if (primaryKey && !existingDelivered[primaryKey]) newlyDelivered++
            const item: NsEclusaLiveDeliveredItem = {
              status_nome: st.last_event || 'Seu produto foi entregue!',
              data_status: st.delivered_at || st.last_event_date || '',
              source: 'sandiego',
            }
            for (const k of keys) existingDelivered[k] = item
          } else if (st.last_event) {
            updatedStatuses++
            const statusItem: NsEclusaLiveStatusItem = {
              status_nome: st.last_event,
              data_status: st.last_event_date || '',
              bucket_override: inferSanBucketOverride(st.last_event),
              source: 'sandiego',
            }
            for (const k of keys) existingStatuses[k] = statusItem
          }
        }
      }

      const partialOverlay: NsEclusaLiveOverlay = {
        manifest_version: manifest.updated_at,
        checked_at: new Date().toISOString(),
        total_checked: checkedCount,
        delivered: { ...existingDelivered },
        latest_status: { ...existingStatuses },
      }
      setLiveOverlay(partialOverlay)
      setLiveProgress({
        done: checkedCount,
        total: pendingQueries.length,
        found: newlyDelivered,
        msg: `San Diego: verificados ${checkedCount} de ${pendingQueries.length} · +${newlyDelivered} entregues · ${updatedStatuses} status atualizados`,
      })
    }

    const finalOverlay: NsEclusaLiveOverlay = {
      manifest_version: manifest.updated_at,
      checked_at: new Date().toISOString(),
      total_checked: checkedCount,
      delivered: existingDelivered,
      latest_status: existingStatuses,
    }
    setLiveOverlay(finalOverlay)
    await saveNsEclusaLiveOverlay(finalOverlay)

    setCheckingLive(false)
    if (firstErr && newlyDelivered === 0 && updatedStatuses === 0) {
      setLiveError(firstErr)
    }
    setTimeout(() => setLiveProgress(null), 4500)
  }

  const handleSort = (col: keyof AggRow) => {
    if (sortCol === col) {
      setSortAsc(prev => !prev)
    } else {
      setSortCol(col)
      setSortAsc(col === 'key')
    }
  }

  const getPedidoGemco = (r: string[]) =>
    getCell(r, 'pedido_gemco') || getCell(r, 'pedido_site') || getCell(r, 'pedido_pacote')

  const drilldownRows = useMemo(() => {
    if (!drilldown) return []
    const useLive = applyLiveOverlay && Boolean(liveOverlay)
    const list = filteredRows.filter(r => {
      if (drilldown.carrier && getCell(r, 'transportador (grupo)') !== drilldown.carrier) return false
      if (drilldown.bucket && drilldown.bucket !== 'todos') {
        const b = getRowBucket(r, useLive)
        if (drilldown.bucket === 'pendentes') return b !== 'finalizado'
        return b === drilldown.bucket
      }
      return true
    })
    return [...list].sort((a, b) => {
      const ca = getCell(a, 'cidade_cliente').replace(/^[(\s]+/, '')
      const cb = getCell(b, 'cidade_cliente').replace(/^[(\s]+/, '')
      const cmp = ca.localeCompare(cb, 'pt-BR')
      if (cmp !== 0) return cmp
      return getPedidoGemco(a).localeCompare(getPedidoGemco(b), 'pt-BR', { numeric: true })
    })
  }, [drilldown, filteredRows, colIndex, applyLiveOverlay, liveOverlay])

  const handleCopyDrilldownOrders = () => {
    const ids = Array.from(new Set(drilldownRows.map(getPedidoGemco).filter(Boolean)))
    if (ids.length === 0) return
    navigator.clipboard?.writeText(ids.join(',')).then(() => {
      setCopiedOrders(true)
      setTimeout(() => setCopiedOrders(false), 1800)
    })
  }

  const handleCopyWhatsappTable = () => {
    if (!drilldown || drilldownRows.length === 0) return
    const pad = (str: string, len: number) => {
      const s = (str || '—').trim()
      return s.length > len ? s.slice(0, len - 1) + '…' : s.padEnd(len, ' ')
    }

    const colPedido = 14
    const colCidade = 22
    const colPrev = 10

    const header = `${pad('PEDIDO', colPedido)} | ${pad('CIDADE', colCidade)} | ${pad('PREV.', colPrev)}`
    const sep = `${'-'.repeat(colPedido)}-+-${'-'.repeat(colCidade)}-+-${'-'.repeat(colPrev)}`

    const lines = drilldownRows.map(r => {
      const ped = getPedidoGemco(r) || '—'
      const cid = getCell(r, 'cidade_cliente') || '—'
      const uf = getCell(r, 'uf_cliente')
      const cidFull = uf ? `${cid}-${uf}` : cid
      const prev = getCell(r, 'data_entrega_prevista_cliente') || '—'
      return `${pad(ped, colPedido)} | ${pad(cidFull, colCidade)} | ${pad(prev, colPrev)}`
    })

    const todayStr = new Date().toLocaleDateString('pt-BR')
    const msg = [
      `*COBRANÇA DE ENTREGAS — ${drilldown.title}*`,
      `*Total:* ${drilldownRows.length} pedido(s) | *Data:* ${todayStr}`,
      '',
      '```',
      header,
      sep,
      ...lines,
      '```',
      '',
      'Favor retornar com posicionamento / previsão de entrega. Obrigado!',
    ].join('\n')

    navigator.clipboard?.writeText(msg).then(() => {
      setCopiedWhatsapp(true)
      setTimeout(() => setCopiedWhatsapp(false), 1800)
    })
  }

  const handleExportExcel = () => {
    const exportRows = microData.list.map(r => ({
      'Transportador (grupo)': r.key,
      'Qtd Finalizado': r.finalizado,
      'C/ transp - Em rota': r.emRota,
      'C/ transp - Insucesso': r.insucesso,
      'C/ transp - Não em Rota': r.naoRota,
      'Ag. Saida Origem': r.agSaida,
      'Qtd Pedido': r.qtdPedido,
      '% NS': Number(r.pctNs.toFixed(2)),
      '% Finalizado': Number(r.pctFinalizado.toFixed(2)),
      '% Impct Em rota': Number(r.pctImpctEmRota.toFixed(2)),
      '% Impct Insucesso': Number(r.pctImpctInsucesso.toFixed(2)),
      '% Impct Não Rota': Number(r.pctImpctNaoRota.toFixed(2)),
      '% Impct Ag Saida': Number(r.pctImpctAgSaida.toFixed(2)),
      '% Impct TT': Number(r.pctImpctTT.toFixed(2)),
    }))
    const ws = XLSX.utils.json_to_sheet(exportRows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Preventivo Eclusa')
    XLSX.writeFile(wb, `Preventivo_Eclusa_${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  const renderSortIcon = (col: keyof AggRow) => (
    <span className="ml-0.5 text-[8px] opacity-80">
      {sortCol === col ? (sortAsc ? '▲' : '▼') : '↕'}
    </span>
  )

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-12 flex flex-col items-center justify-center gap-3 text-slate-500">
        <Loader2 size={28} className="animate-spin text-blue-600" />
        <div className="text-sm font-bold text-slate-700">Carregando Preventivo Eclusa...</div>
      </div>
    )
  }

  if (!manifest || rows.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 flex flex-col items-center justify-center text-center gap-3">
        <Database size={32} className="text-slate-400" />
        <div className="text-base font-bold text-slate-800">Nenhuma base NS Eclusa importada ainda</div>
        <p className="text-xs text-slate-500 max-w-md">
          Vá até a subpágina <strong>NS Eclusa Base</strong> e importe o arquivo CSV para visualizar o painel <strong>Preventivo Eclusa</strong>.
        </p>
        {onGoToBase && (
          <button
            type="button"
            onClick={onGoToBase}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
          >
            Ir para NS Eclusa Base
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* CABEÇALHO FIEL AO PAINEL TABLEAU */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-linear-to-br from-sky-500 via-indigo-500 to-emerald-500 text-white flex items-center justify-center font-black text-sm shadow-xs">
              NS
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-[#4b8ea5]">
                CLIENTES - % FINALIZADOS <span className="text-[#2c6b82]">MICRO</span>
              </h2>
              <p className="text-[11px] text-slate-500">
                Preventivo Eclusa · {filteredRows.length.toLocaleString('pt-BR')} de {rows.length.toLocaleString('pt-BR')} pedidos
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {manifest.updated_at && (
              <div className="text-right text-[11px] text-slate-500 mr-1">
                <div className="font-semibold text-slate-400 text-[10px]">Atualização:</div>
                <div className="font-bold text-slate-700">
                  {new Date(manifest.updated_at).toLocaleString('pt-BR')}
                </div>
              </div>
            )}
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={() => setFilters({})}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 cursor-pointer"
              >
                <X size={12} />
                Limpar filtros ({activeFilterCount})
              </button>
            )}
            <button
              type="button"
              onClick={handleCheckDeliveredLive}
              disabled={checkingLive}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white shadow-xs cursor-pointer"
              title="Consultar todos os pedidos pendentes em massa na API do Mobile Entregas e baixar os entregues para Finalizado"
            >
              {checkingLive ? <Loader2 size={13} className="animate-spin" /> : <Radio size={13} />}
              {checkingLive
                ? `Verificando (${liveProgress?.done || 0}/${liveProgress?.total || 0})...`
                : `Mobile Entregas (${liveStats.pendingNow})`}
            </button>
            <button
              type="button"
              onClick={handleCheckSanDiegoLive}
              disabled={checkingLive}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#0086ff] hover:bg-blue-700 disabled:opacity-60 text-white shadow-xs cursor-pointer"
              title="Cruzar todos os pedidos pendentes em massa no San Diego para baixar entregues e atualizar o último status"
            >
              {checkingLive ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
              {checkingLive
                ? 'Consultando...'
                : `Verificar San Diego (${liveStats.pendingNow})`}
            </button>
            <button
              type="button"
              onClick={loadData}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 cursor-pointer"
            >
              <RefreshCw size={12} />
              Atualizar
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs cursor-pointer"
            >
              <Download size={12} />
              Excel
            </button>
          </div>
        </div>

        {/* BARRA DEGRADÊ IDENTIDADE MAGALU */}
        <div className="h-1.5 w-full bg-linear-to-r from-yellow-400 via-pink-500 via-50% to-emerald-400" />

        {/* GRADE DOS 12 FILTROS */}
        <div className="p-3 bg-slate-50/70 border-b border-slate-200">
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">
            <Filter size={11} />
            Filtros do Painel ({FILTER_FIELDS.length})
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-12 gap-2">
            {FILTER_FIELDS.map(f => (
              <MultiSelectDropdown
                key={f.key}
                label={f.label}
                options={filterOptions[f.key] || []}
                selected={filters[f.key] || []}
                onChange={vals => setFilters(prev => ({ ...prev, [f.key]: vals }))}
              />
            ))}
          </div>
        </div>

        {/* TABELA 1: CD RESP */}
        <div className="p-3.5 space-y-4">
          {/* PROGRESSO DA VERIFICAÇÃO EM MASSA */}
          {liveProgress && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-indigo-900">
                <span className="flex items-center gap-1.5">
                  {checkingLive && <Loader2 size={13} className="animate-spin text-indigo-600" />}
                  {liveProgress.msg}
                </span>
                {checkingLive && (
                  <button
                    type="button"
                    onClick={() => {
                      cancelLiveRef.current = true
                    }}
                    className="px-2 py-0.5 rounded bg-white border border-indigo-300 text-[11px] text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                  >
                    Parar
                  </button>
                )}
              </div>
              {liveProgress.total > 0 && (
                <div className="h-2 bg-indigo-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.round((liveProgress.done / liveProgress.total) * 100))}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {liveError && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 text-xs text-amber-900 flex items-center justify-between gap-2">
              <span><strong>Aviso verificação ao vivo:</strong> {liveError}</span>
              <button type="button" onClick={() => setLiveError(null)} className="text-amber-700 hover:text-amber-900 cursor-pointer">
                <X size={13} />
              </button>
            </div>
          )}

          {/* FAIXA DE EVOLUÇÃO AO VIVO (BASE ORIGINAL -> ATUALIZADO POR MOBILE ENTREGAS + SAN DIEGO) */}
          {liveOverlay && (Object.keys(liveOverlay.delivered || {}).length > 0 || Object.keys(liveOverlay.latest_status || {}).length > 0) && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 flex-wrap text-emerald-950">
                <TrendingUp size={15} className="text-emerald-600 shrink-0" />
                <span className="font-extrabold">Evolução Ao Vivo (Mobile + San Diego):</span>
                {liveStats.deltaFin > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[11px]">
                    +{liveStats.deltaFin} entregue(s) baixado(s)
                  </span>
                )}
                {applyLiveOverlay && liveStats.deltaFin > 0 && (
                  <span className="font-semibold text-emerald-800">
                    % Finalizado: <strong>{fmtPct(liveStats.basePct)}</strong> →{' '}
                    <strong className="text-emerald-700">{fmtPct(liveStats.livePct)}</strong>{' '}
                    <span className="text-[11px] font-bold">(+{liveStats.deltaPct.toFixed(2).replace('.', ',')} pp)</span>
                  </span>
                )}
                {liveOverlay.checked_at && (
                  <span className="text-[11px] text-emerald-700/80">
                    · Verificado em {new Date(liveOverlay.checked_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setApplyLiveOverlay(prev => !prev)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                  applyLiveOverlay
                    ? 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                    : 'bg-slate-800 text-white border-slate-800 hover:bg-slate-700'
                }`}
              >
                {applyLiveOverlay ? 'Ver Base CSV Original' : 'Aplicar Baixas Ao Vivo'}
              </button>
            </div>
          )}

          <div>
            <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600 mb-1.5">
              CD RESP
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-[11px] whitespace-nowrap">
                <thead>
                  <tr className="bg-[#5b99ae] text-white text-[10px] font-bold leading-tight">
                    <th className="py-2 px-2.5 text-left border-r border-white/20">CD_Resp</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">Qtd<br />Finalizado</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">C/ transp -<br />Em rota</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">C/ transp -<br />Insucesso</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">C/ transp -<br />Não em Rota</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">Ag. Saida<br />Origem</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">Qtd Pedido</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">% NS</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">% Finalizado</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">% Impct Em<br />rota</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">% Impct<br />Insucesso</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">% Impct Não<br />Rota</th>
                    <th className="py-2 px-2 text-center border-r border-white/20">% Impct Ag<br />Saida</th>
                    <th className="py-2 px-2 text-center">% Impct TT</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {cdRespData.list.map(r => (
                    <tr key={r.key} className="bg-white hover:bg-slate-50">
                      <td className="py-1.5 px-2.5 font-extrabold text-slate-900 border-r border-slate-200">{r.key}</td>
                      <td className="py-1.5 px-2 text-center font-bold text-[#9c4c63]">{fmtInt(r.finalizado)}</td>
                      <td className="py-1.5 px-2 text-center font-bold text-[#9c4c63]">{fmtInt(r.emRota)}</td>
                      <td className="py-1.5 px-2 text-center font-bold text-[#9c4c63]">{fmtInt(r.insucesso)}</td>
                      <td className="py-1.5 px-2 text-center font-bold text-[#9c4c63]">{fmtInt(r.naoRota)}</td>
                      <td className="py-1.5 px-2 text-center font-bold text-[#9c4c63]">{fmtInt(r.agSaida)}</td>
                      <td className="py-1.5 px-2 text-center font-extrabold text-[#9c4c63]">{fmtInt(r.qtdPedido)}</td>
                      <td className="py-1.5 px-2 text-center font-bold text-[#9c4c63]">{fmtPct(r.pctNs)}</td>
                      <td className="py-1.5 px-2 text-center font-extrabold text-[#9c4c63]">{fmtPct(r.pctFinalizado)}</td>
                      <td className="py-1.5 px-2 text-center font-semibold text-[#9c4c63]">{fmtPct(r.pctImpctEmRota)}</td>
                      <td className="py-1.5 px-2 text-center font-semibold text-[#9c4c63]">{fmtPct(r.pctImpctInsucesso)}</td>
                      <td className="py-1.5 px-2 text-center font-semibold text-[#9c4c63]">{fmtPct(r.pctImpctNaoRota)}</td>
                      <td className="py-1.5 px-2 text-center font-semibold text-[#9c4c63]">{fmtPct(r.pctImpctAgSaida)}</td>
                      <td className="py-1.5 px-2 text-center font-extrabold text-[#9c4c63]">{fmtPct(r.pctImpctTT)}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-black">
                    <td className="py-1.5 px-2.5 text-slate-800 border-r border-slate-200">Total geral</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtInt(cdRespData.total.finalizado)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtInt(cdRespData.total.emRota)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtInt(cdRespData.total.insucesso)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtInt(cdRespData.total.naoRota)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtInt(cdRespData.total.agSaida)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtInt(cdRespData.total.qtdPedido)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtPct(cdRespData.total.pctNs)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtPct(cdRespData.total.pctFinalizado)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtPct(cdRespData.total.pctImpctEmRota)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtPct(cdRespData.total.pctImpctInsucesso)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtPct(cdRespData.total.pctImpctNaoRota)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtPct(cdRespData.total.pctImpctAgSaida)}</td>
                    <td className="py-1.5 px-2 text-center text-[#9c4c63]">{fmtPct(cdRespData.total.pctImpctTT)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* TABELA 2: MICRO POR TRANSPORTADOR (GRUPO) */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                MICRO ({microData.list.length} transportadores)
              </div>
              <span className="text-[10.5px] text-slate-400">
                Clique em qualquer transportador ou pendência para ver e copiar os pedidos
              </span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-[11px] whitespace-nowrap">
                <thead>
                  <tr className="bg-[#5b99ae] text-white text-[10px] font-bold leading-tight select-none">
                    <th onClick={() => handleSort('key')} className="py-2 px-2.5 text-left border-r border-white/20 cursor-pointer hover:bg-white/10">
                      transportador (grupo){renderSortIcon('key')}
                    </th>
                    <th onClick={() => handleSort('finalizado')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      Qtd<br />Finalizado{renderSortIcon('finalizado')}
                    </th>
                    <th onClick={() => handleSort('emRota')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      C/ transp -<br />Em rota{renderSortIcon('emRota')}
                    </th>
                    <th onClick={() => handleSort('insucesso')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      C/ transp -<br />Insucesso{renderSortIcon('insucesso')}
                    </th>
                    <th onClick={() => handleSort('naoRota')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      C/ transp -<br />Não em Rota{renderSortIcon('naoRota')}
                    </th>
                    <th onClick={() => handleSort('agSaida')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      Ag. Saida<br />Origem{renderSortIcon('agSaida')}
                    </th>
                    <th onClick={() => handleSort('qtdPedido')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      Qtd Pedido{renderSortIcon('qtdPedido')}
                    </th>
                    <th onClick={() => handleSort('pctNs')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      % NS{renderSortIcon('pctNs')}
                    </th>
                    <th onClick={() => handleSort('pctFinalizado')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      %<br />Finalizado{renderSortIcon('pctFinalizado')}
                    </th>
                    <th onClick={() => handleSort('pctImpctEmRota')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      % Impct Em<br />rota{renderSortIcon('pctImpctEmRota')}
                    </th>
                    <th onClick={() => handleSort('pctImpctInsucesso')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      % Impct<br />Insucesso{renderSortIcon('pctImpctInsucesso')}
                    </th>
                    <th onClick={() => handleSort('pctImpctNaoRota')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      % Impct<br />Não Rota{renderSortIcon('pctImpctNaoRota')}
                    </th>
                    <th onClick={() => handleSort('pctImpctAgSaida')} className="py-2 px-2 text-center border-r border-white/20 cursor-pointer hover:bg-white/10">
                      % Impct Ag<br />Saida{renderSortIcon('pctImpctAgSaida')}
                    </th>
                    <th onClick={() => handleSort('pctImpctTT')} className="py-2 px-2 text-center cursor-pointer hover:bg-white/10">
                      % Impct TT{renderSortIcon('pctImpctTT')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {microData.list.map((r, idx) => {
                    const colorCls = getRowColorClass(r.pctFinalizado)
                    return (
                      <tr
                        key={r.key}
                        className={`${idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'} hover:bg-blue-50/70 transition-colors`}
                      >
                        <td
                          onClick={() => setDrilldown({ title: `${r.key} — Pendentes`, carrier: r.key, bucket: 'pendentes' })}
                          className="py-1.5 px-2.5 font-extrabold text-slate-900 border-r border-slate-200 cursor-pointer hover:text-blue-700 max-w-[220px] truncate"
                          title={`Clique para ver pedidos pendentes de ${r.key}`}
                        >
                          {r.key}
                        </td>
                        <td
                          onClick={() => r.finalizado > 0 && setDrilldown({ title: `${r.key} — Finalizados`, carrier: r.key, bucket: 'finalizado' })}
                          className={`py-1.5 px-2 text-center ${colorCls} ${r.finalizado > 0 ? 'cursor-pointer hover:underline' : ''}`}
                        >
                          {fmtInt(r.finalizado)}
                        </td>
                        <td
                          onClick={() => r.emRota > 0 && setDrilldown({ title: `${r.key} — Em Rota`, carrier: r.key, bucket: 'em_rota' })}
                          className={`py-1.5 px-2 text-center ${colorCls} ${r.emRota > 0 ? 'cursor-pointer hover:underline' : ''}`}
                        >
                          {fmtInt(r.emRota)}
                        </td>
                        <td
                          onClick={() => r.insucesso > 0 && setDrilldown({ title: `${r.key} — Insucesso`, carrier: r.key, bucket: 'insucesso' })}
                          className={`py-1.5 px-2 text-center ${colorCls} ${r.insucesso > 0 ? 'cursor-pointer hover:underline' : ''}`}
                        >
                          {fmtInt(r.insucesso)}
                        </td>
                        <td
                          onClick={() => r.naoRota > 0 && setDrilldown({ title: `${r.key} — Não em Rota`, carrier: r.key, bucket: 'nao_rota' })}
                          className={`py-1.5 px-2 text-center ${colorCls} ${r.naoRota > 0 ? 'cursor-pointer hover:underline' : ''}`}
                        >
                          {fmtInt(r.naoRota)}
                        </td>
                        <td
                          onClick={() => r.agSaida > 0 && setDrilldown({ title: `${r.key} — Ag. Saída Origem`, carrier: r.key, bucket: 'ag_saida' })}
                          className={`py-1.5 px-2 text-center ${colorCls} ${r.agSaida > 0 ? 'cursor-pointer hover:underline' : ''}`}
                        >
                          {fmtInt(r.agSaida)}
                        </td>
                        <td
                          onClick={() => setDrilldown({ title: `${r.key} — Todos os Pedidos`, carrier: r.key, bucket: 'todos' })}
                          className={`py-1.5 px-2 text-center font-extrabold ${colorCls} cursor-pointer hover:underline`}
                        >
                          {fmtInt(r.qtdPedido)}
                        </td>
                        <td className={`py-1.5 px-2 text-center ${colorCls}`}>{fmtPct(r.pctNs)}</td>
                        <td className={`py-1.5 px-2 text-center font-extrabold ${colorCls}`}>{fmtPct(r.pctFinalizado)}</td>
                        <td className={`py-1.5 px-2 text-center ${colorCls}`}>{fmtPct(r.pctImpctEmRota)}</td>
                        <td className={`py-1.5 px-2 text-center ${colorCls}`}>{fmtPct(r.pctImpctInsucesso)}</td>
                        <td className={`py-1.5 px-2 text-center ${colorCls}`}>{fmtPct(r.pctImpctNaoRota)}</td>
                        <td className={`py-1.5 px-2 text-center ${colorCls}`}>{fmtPct(r.pctImpctAgSaida)}</td>
                        <td className={`py-1.5 px-2 text-center font-extrabold ${colorCls}`}>{fmtPct(r.pctImpctTT)}</td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-200/80 font-black border-t-2 border-slate-300">
                    <td className="py-2 px-2.5 text-slate-900 border-r border-slate-300">Total geral</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtInt(microData.total.finalizado)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtInt(microData.total.emRota)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtInt(microData.total.insucesso)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtInt(microData.total.naoRota)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtInt(microData.total.agSaida)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtInt(microData.total.qtdPedido)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtPct(microData.total.pctNs)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtPct(microData.total.pctFinalizado)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtPct(microData.total.pctImpctEmRota)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtPct(microData.total.pctImpctInsucesso)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtPct(microData.total.pctImpctNaoRota)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtPct(microData.total.pctImpctAgSaida)}</td>
                    <td className="py-2 px-2 text-center text-[#9c4c63]">{fmtPct(microData.total.pctImpctTT)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL DE DETALHAMENTO DE PEDIDOS (PRONTO PARA COPIAR E JOGAR NO SAN) */}
      {drilldown && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          onClick={() => setDrilldown(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-[96vw] xl:max-w-7xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-[#0e3b66] text-white flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black">{drilldown.title}</h3>
                <p className="text-[11px] text-sky-200">
                  {drilldownRows.length.toLocaleString('pt-BR')} pedido(s) encontrado(s)
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleCopyWhatsappTable}
                  disabled={drilldownRows.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-500 hover:bg-sky-400 text-white cursor-pointer"
                  title="Copiar tabela alinhada pronta para colar no WhatsApp do transportador"
                >
                  {copiedWhatsapp ? <Check size={13} /> : <Copy size={13} />}
                  {copiedWhatsapp ? 'Tabela copiada!' : 'Copiar Tabela (WhatsApp)'}
                </button>
                <button
                  type="button"
                  onClick={handleCopyDrilldownOrders}
                  disabled={drilldownRows.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-white cursor-pointer"
                  title="Copiar lista de pedido_gemco separados por vírgula (sem espaço)"
                >
                  {copiedOrders ? <Check size={13} /> : <Copy size={13} />}
                  {copiedOrders ? 'Pedidos copiados!' : `Copiar Pedidos (${drilldownRows.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setDrilldown(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            <div className="overflow-auto flex-1">
              <table className="w-full text-left border-collapse text-xs whitespace-nowrap">
                <thead className="sticky top-0 bg-slate-100 text-slate-600 text-[10px] font-bold uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Pedido Gemco</th>
                    <th className="py-2 px-3">Cliente</th>
                    <th className="py-2 px-3">Cidade / UF</th>
                    <th className="py-2 px-3">Status Etapa</th>
                    <th className="py-2 px-3">Dt. Status</th>
                    <th className="py-2 px-3">Prev. Entrega</th>
                    <th className="py-2 px-3">ID Carga</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {drilldownRows.slice(0, 500).map((r, idx) => {
                    const gemco = getPedidoGemco(r)
                    const liveHit = applyLiveOverlay ? getRowLiveDelivered(r) : undefined
                    const liveSt = applyLiveOverlay && !liveHit ? getRowLiveStatus(r) : undefined
                    return (
                    <tr key={idx} className="hover:bg-blue-50/50">
                      <td className="py-1.5 px-3 font-mono font-bold text-slate-900">
                        {gemco || '—'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-700 max-w-[200px] truncate">
                        {getCell(r, 'nome_cliente') || '—'}
                      </td>
                      <td className="py-1.5 px-3 text-slate-700">
                        {getCell(r, 'cidade_cliente')} {getCell(r, 'uf_cliente') ? `- ${getCell(r, 'uf_cliente')}` : ''}
                      </td>
                      <td className="py-1.5 px-3 font-semibold text-blue-700">
                        {liveHit ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                            ✓ {liveHit.status_nome} ({liveHit.source === 'sandiego' ? 'San Diego' : 'Mobile'})
                          </span>
                        ) : liveSt ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 border border-sky-200">
                            {liveSt.status_nome} (San Diego)
                          </span>
                        ) : (
                          getCell(r, 'Status Etapa') || '—'
                        )}
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-600">
                        {(liveHit && liveHit.data_status) || (liveSt && liveSt.data_status) || getCell(r, 'dt_status_etapa') || '—'}
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-600">
                        {getCell(r, 'data_entrega_prevista_cliente') || '—'}
                      </td>
                      <td className="py-1.5 px-3 font-mono text-slate-600">
                        {getCell(r, 'idcarga') || '—'}
                      </td>
                    </tr>
                    )
                  })}
                </tbody>
              </table>
              {drilldownRows.length > 500 && (
                <div className="p-2 text-center text-[11px] text-slate-500 bg-slate-50 border-t border-slate-200">
                  Exibindo os primeiros 500 pedidos (o botão Copiar Pedidos copia todos os {drilldownRows.length}).
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

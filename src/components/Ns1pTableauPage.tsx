import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import * as XLSX from 'xlsx'
import {
  RefreshCw,
  Download,
  Maximize2,
  Minimize2,
  Search,
  BarChart3,
  Clock,
  AlertCircle,
  Loader2,
  X,
  Truck,
  Building2,
  Filter,
  DatabaseZap,
  CheckCircle2,
} from 'lucide-react'
import {
  fetchNs1pTableauDataset,
  isStatusNoPrazo,
  type Ns1pTableauDataset,
} from '../lib/ns1pTableauService'
import { supabase } from '../lib/supabase'

const SYNC_CMD_KEY = 'tableau_ns1p_sync_command'

interface TableauSyncStatus {
  status?: 'idle' | 'requested' | 'running' | 'success' | 'error'
  step?: string
  progress?: number
  message?: string
  updated_at?: string
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('pt-BR')
}

function fmtPct(num: number, den: number, dec = 2): string {
  if (!den || den <= 0) return '0,00%'
  return `${((num / den) * 100).toLocaleString('pt-BR', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  })}%`
}

function formatUpdatedAt(iso?: string): string {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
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

function dateBrToKey(br: string): number {
  const m = String(br || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (!m) return 0
  return Number(`${m[3]}${m[2]}${m[1]}`)
}

function isoToKey(iso: string): number {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return 0
  return Number(`${m[1]}${m[2]}${m[3]}`)
}

interface AggRow {
  key: string
  total: number
  ok: number
  atrasoCd: number
  atrasoTransp: number
  dvgPrazo: number
  outros: number
}

function addToAgg(map: Map<string, AggRow>, key: string, status: string, qtd: number) {
  let acc = map.get(key)
  if (!acc) {
    acc = { key, total: 0, ok: 0, atrasoCd: 0, atrasoTransp: 0, dvgPrazo: 0, outros: 0 }
    map.set(key, acc)
  }
  acc.total += qtd
  const up = status.toUpperCase()
  if (isStatusNoPrazo(status)) acc.ok += qtd
  else if (up.includes('ATRASO CD')) acc.atrasoCd += qtd
  else if (up.includes('ATRASO TRANSP')) acc.atrasoTransp += qtd
  else if (up.includes('DVG')) acc.dvgPrazo += qtd
  else acc.outros += qtd
}

function prazoOrder(p: string): number {
  const up = p.toUpperCase()
  if (up === 'D0') return 0
  if (up === 'D1') return 1
  if (up === 'D2') return 2
  if (up === 'D3') return 3
  if (up === 'D4') return 4
  if (up === 'D5') return 5
  if (up.includes('MAIOR')) return 6
  return 99
}

function getCurrentMonthRange(): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear()
  const m = now.getMonth()
  const lastDay = new Date(y, m + 1, 0).getDate()
  const mm = String(m + 1).padStart(2, '0')
  return {
    from: `${y}-${mm}-01`,
    to: `${y}-${mm}-${String(lastDay).padStart(2, '0')}`,
  }
}

export const Ns1pTableauPage: React.FC = () => {
  const defaultMonthRange = useMemo(() => getCurrentMonthRange(), [])
  const [dataset, setDataset] = useState<Ns1pTableauDataset | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncInfo, setSyncInfo] = useState<TableauSyncStatus>({ status: 'idle' })
  const pollRef = useRef<number | null>(null)

  // Filtros — CD padrão = 994
  const [selectedCd, setSelectedCd] = useState<string>('994')
  const [selectedModal, setSelectedModal] = useState<string>('ALL')
  const [selectedPrazo, setSelectedPrazo] = useState<string>('ALL')
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL')
  const [selectedTransp, setSelectedTransp] = useState<string>('ALL')
  const [selectedLinha, setSelectedLinha] = useState<string>('ALL')
  const [dateFrom, setDateFrom] = useState<string>(defaultMonthRange.from)
  const [dateTo, setDateTo] = useState<string>(defaultMonthRange.to)
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [activeTab, setActiveTab] = useState<'geral' | 'cds' | 'transp' | 'base'>('geral')
  const [basePage, setBasePage] = useState(1)
  const BASE_PAGE_SIZE = 100

  const loadData = useCallback(async (force = false) => {
    if (force) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const ds = await fetchNs1pTableauDataset(force)
      if (!ds) {
        setError('Nenhum snapshot do NS 1P Tableau encontrado ainda no R2. Execute scripts/sync_tableau_ns1p.py.')
        setDataset(null)
      } else {
        setDataset(ds)
      }
    } catch (err: any) {
      setError(err?.message || 'Erro ao carregar dados do NS 1P Tableau.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadData(false)
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current)
    }
  }, [loadData])

  const handleTriggerTableauSync = async () => {
    if (syncing) return
    setSyncing(true)
    const nowIso = new Date().toISOString()
    setSyncInfo({ status: 'requested', step: 'Solicitando atualização ao Tableau...', progress: 5 })

    try {
      await supabase
        .from('performance_metrics')
        .upsert(
          {
            cell_key: SYNC_CMD_KEY,
            value: JSON.stringify({
              status: 'requested',
              requested_at: nowIso,
              updated_at: nowIso,
              step: 'Aguardando script sync_tableau_ns1p.py...',
              progress: 5,
            }),
            updated_at: nowIso,
          },
          { onConflict: 'cell_key' }
        )

      let ticks = 0
      if (pollRef.current) window.clearInterval(pollRef.current)
      pollRef.current = window.setInterval(async () => {
        ticks++
        try {
          const { data } = await supabase
            .from('performance_metrics')
            .select('value')
            .eq('cell_key', SYNC_CMD_KEY)
            .maybeSingle()
          if (!data?.value) return
          const parsed = (typeof data.value === 'string' ? JSON.parse(data.value) : data.value) as TableauSyncStatus
          setSyncInfo(parsed)

          if (parsed.status === 'success') {
            if (pollRef.current) window.clearInterval(pollRef.current)
            pollRef.current = null
            setSyncing(false)
            await loadData(true)
          } else if (parsed.status === 'error') {
            if (pollRef.current) window.clearInterval(pollRef.current)
            pollRef.current = null
            setSyncing(false)
          } else if (parsed.status === 'requested' && ticks >= 8) {
            setSyncInfo({
              ...parsed,
              step: 'Aguardando script sync_tableau_ns1p.py rodando no servidor...',
            })
          }
        } catch {}
      }, 2500)
    } catch (e: any) {
      setSyncing(false)
      setSyncInfo({ status: 'error', message: e?.message || 'Erro ao solicitar atualização.' })
    }
  }

  const manifest = dataset?.manifest
  const allRows = dataset?.rows || []

  const filteredRows = useMemo(() => {
    const dfKey = dateFrom ? isoToKey(dateFrom) : 0
    const dtKey = dateTo ? isoToKey(dateTo) : 0
    const q = searchTerm.trim().toLowerCase()

    return allRows.filter(r => {
      if (selectedCd !== 'ALL' && r.cd !== selectedCd) return false
      if (selectedModal !== 'ALL' && r.modal !== selectedModal) return false
      if (selectedPrazo !== 'ALL' && r.prazo !== selectedPrazo) return false
      if (selectedStatus !== 'ALL' && r.status !== selectedStatus) return false
      if (selectedTransp !== 'ALL' && r.transportador !== selectedTransp) return false
      if (selectedLinha !== 'ALL' && r.linha !== selectedLinha) return false
      if (dfKey > 0 || dtKey > 0) {
        const rk = dateBrToKey(r.dataPrevista)
        if (dfKey > 0 && rk < dfKey) return false
        if (dtKey > 0 && rk > dtKey) return false
      }
      if (q) {
        const hay = `${r.cd} ${r.transportador} ${r.modal} ${r.status} ${r.prazo} ${r.linha} ${r.dataPrevista}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [allRows, selectedCd, selectedModal, selectedPrazo, selectedStatus, selectedTransp, selectedLinha, dateFrom, dateTo, searchTerm])

  useEffect(() => {
    setBasePage(1)
  }, [filteredRows.length, activeTab])

  const kpis = useMemo(() => {
    const acc: AggRow = { key: 'TOTAL', total: 0, ok: 0, atrasoCd: 0, atrasoTransp: 0, dvgPrazo: 0, outros: 0 }
    for (const r of filteredRows) {
      acc.total += r.qtd
      const up = r.status.toUpperCase()
      if (isStatusNoPrazo(r.status)) acc.ok += r.qtd
      else if (up.includes('ATRASO CD')) acc.atrasoCd += r.qtd
      else if (up.includes('ATRASO TRANSP')) acc.atrasoTransp += r.qtd
      else if (up.includes('DVG')) acc.dvgPrazo += r.qtd
      else acc.outros += r.qtd
    }
    return acc
  }, [filteredRows])

  const byModal = useMemo(() => {
    const m = new Map<string, AggRow>()
    for (const r of filteredRows) addToAgg(m, r.modal || '-', r.status, r.qtd)
    return Array.from(m.values()).sort((a, b) => b.total - a.total)
  }, [filteredRows])

  const byPrazo = useMemo(() => {
    const m = new Map<string, AggRow>()
    for (const r of filteredRows) addToAgg(m, r.prazo || '-', r.status, r.qtd)
    return Array.from(m.values()).sort((a, b) => prazoOrder(a.key) - prazoOrder(b.key))
  }, [filteredRows])

  const byOfensor = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of filteredRows) {
      if (isStatusNoPrazo(r.status)) continue
      const k = r.status || 'OUTROS'
      m.set(k, (m.get(k) || 0) + r.qtd)
    }
    return Array.from(m.entries())
      .map(([status, qtd]) => ({ status, qtd }))
      .sort((a, b) => b.qtd - a.qtd)
  }, [filteredRows])

  // Tabela por CD sempre usa todos os CDs (respeitando demais filtros) para comparação rápida
  const byCd = useMemo(() => {
    const dfKey = dateFrom ? isoToKey(dateFrom) : 0
    const dtKey = dateTo ? isoToKey(dateTo) : 0
    const m = new Map<string, AggRow>()
    for (const r of allRows) {
      if (selectedModal !== 'ALL' && r.modal !== selectedModal) continue
      if (selectedPrazo !== 'ALL' && r.prazo !== selectedPrazo) continue
      if (selectedStatus !== 'ALL' && r.status !== selectedStatus) continue
      if (selectedTransp !== 'ALL' && r.transportador !== selectedTransp) continue
      if (selectedLinha !== 'ALL' && r.linha !== selectedLinha) continue
      if (dfKey > 0 || dtKey > 0) {
        const rk = dateBrToKey(r.dataPrevista)
        if (dfKey > 0 && rk < dfKey) continue
        if (dtKey > 0 && rk > dtKey) continue
      }
      addToAgg(m, r.cd, r.status, r.qtd)
    }
    return Array.from(m.values()).sort((a, b) => {
      const na = Number(a.key)
      const nb = Number(b.key)
      if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
      return a.key.localeCompare(b.key)
    })
  }, [allRows, selectedModal, selectedPrazo, selectedStatus, selectedTransp, selectedLinha, dateFrom, dateTo])

  const grandTotalAllCds = useMemo(() => byCd.reduce((s, r) => s + r.total, 0), [byCd])

  const byTransp = useMemo(() => {
    const m = new Map<string, AggRow>()
    for (const r of filteredRows) addToAgg(m, r.transportador || '-', r.status, r.qtd)
    return Array.from(m.values()).sort((a, b) => b.total - a.total)
  }, [filteredRows])

  const nsPctNum = kpis.total > 0 ? (kpis.ok / kpis.total) * 100 : 0
  const nsBadgeColor =
    nsPctNum >= 95
      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
      : nsPctNum >= 90
        ? 'text-amber-700 bg-amber-50 border-amber-200'
        : 'text-rose-700 bg-rose-50 border-rose-200'

  const handleExportExcel = () => {
    if (filteredRows.length === 0) return
    const data = filteredRows.map(r => ({
      'CD Responsável': r.cd,
      'Data Prevista Cliente': r.dataPrevista,
      'Modal Transp': r.modal,
      'Prazo Cliente': r.prazo,
      STATUS: r.status,
      Transportador: r.transportador,
      Linha: r.linha,
      'Qtd Ped': r.qtd,
    }))
    const ws = XLSX.utils.json_to_sheet(data)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, `NS1P_${selectedCd}`)
    XLSX.writeFile(wb, `NS_1P_Tableau_CD${selectedCd}_${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  const clearFilters = () => {
    setSelectedCd('994')
    setSelectedModal('ALL')
    setSelectedPrazo('ALL')
    setSelectedStatus('ALL')
    setSelectedTransp('ALL')
    setSelectedLinha('ALL')
    setDateFrom(defaultMonthRange.from)
    setDateTo(defaultMonthRange.to)
    setSearchTerm('')
  }

  const totalBasePages = Math.max(1, Math.ceil(filteredRows.length / BASE_PAGE_SIZE))
  const paginatedRows = filteredRows.slice((basePage - 1) * BASE_PAGE_SIZE, basePage * BASE_PAGE_SIZE)

  const wrapperClass = isFullscreen
    ? 'fixed inset-0 z-50 bg-slate-100 p-4 overflow-auto space-y-3'
    : 'space-y-3'

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 flex flex-col items-center justify-center gap-3 text-slate-600">
        <Loader2 size={28} className="animate-spin text-sky-600" />
        <span className="text-sm font-bold">Carregando dados do NS 1P Tableau...</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="bg-white border border-rose-200 rounded-2xl p-10 flex flex-col items-center justify-center gap-3 text-center">
        <AlertCircle size={30} className="text-rose-500" />
        <h3 className="text-base font-black text-slate-900">NS 1P Tableau indisponível</h3>
        <p className="text-xs text-slate-600 max-w-md">{error}</p>
        <button
          type="button"
          onClick={() => loadData(true)}
          className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw size={13} /> Tentar novamente
        </button>
      </div>
    )
  }

  return (
    <div className={wrapperClass}>
      {/* CABEÇALHO + FILTROS */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        <div className="h-1.5 bg-gradient-to-r from-amber-400 via-rose-500 via-50% to-sky-500" />
        <div className="p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#0e3b66] text-white flex items-center justify-center shadow-2xs">
                <BarChart3 size={18} />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
                  NS 1P Tableau — Saída CD Entrega a Domicílio
                </h2>
                <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1 font-semibold text-sky-700">
                    <Clock size={11} />
                    Tableau: {manifest?.source_updated_at || '-'}
                  </span>
                  <span>•</span>
                  <span>Sync R2: {formatUpdatedAt(manifest?.updated_at)}</span>
                  <span>•</span>
                  <span className="font-bold text-slate-700">
                    {manifest?.cds?.length || 0} CDs ({fmtInt(manifest?.total_pedidos || 0)} pedidos)
                  </span>
                  {syncInfo.status === 'running' || syncInfo.status === 'requested' ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800">
                      <Loader2 size={10} className="animate-spin" />
                      {syncInfo.step || 'Atualizando...'}
                    </span>
                  ) : syncInfo.status === 'success' && syncInfo.message ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800">
                      <CheckCircle2 size={10} />
                      {syncInfo.message}
                    </span>
                  ) : syncInfo.status === 'error' ? (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-[10px] font-bold text-rose-700"
                      title={syncInfo.message}
                    >
                      <AlertCircle size={10} />
                      {syncInfo.message || 'Erro ao atualizar'}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                {(
                  [
                    { id: 'geral', label: 'Visão Geral' },
                    { id: 'cds', label: 'Por CD' },
                    { id: 'transp', label: 'Por Transportador' },
                    { id: 'base', label: 'Base Detalhada' },
                  ] as const
                ).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      activeTab === tab.id
                        ? 'bg-[#0e3b66] text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleTriggerTableauSync}
                disabled={syncing}
                className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                title="Dispara a atualização imediata direto do Tableau (bi.luizalabs.com) via sync_tableau_ns1p.py"
              >
                {syncing ? <Loader2 size={12} className="animate-spin" /> : <DatabaseZap size={12} />}
                {syncing ? 'Atualizando...' : 'Atualizar Tableau'}
              </button>
              <button
                type="button"
                onClick={() => loadData(true)}
                disabled={refreshing}
                className="px-2.5 py-1.5 rounded-xl bg-[#0e3b66] hover:bg-[#092a49] disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
                Recarregar
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={filteredRows.length === 0}
                className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download size={12} /> Excel
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen(v => !v)}
                className="p-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
            </div>
          </div>

          {/* Barra de Filtros */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-[11px]">
            <div>
              <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5 flex items-center gap-1">
                <Building2 size={10} /> CD Resp.
              </label>
              <select
                value={selectedCd}
                onChange={e => setSelectedCd(e.target.value)}
                className="w-full px-2 py-1 rounded-lg border border-sky-300 bg-white font-black text-sky-900"
              >
                <option value="ALL">Todos os CDs ({manifest?.cds?.length || 0})</option>
                {(manifest?.cds || []).map(cd => (
                  <option key={cd} value={cd}>CD {cd}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5">Modal</label>
              <select
                value={selectedModal}
                onChange={e => setSelectedModal(e.target.value)}
                className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todos</option>
                {(manifest?.dicts?.modais || []).filter(Boolean).sort().map(m => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5">Prazo Cliente</label>
              <select
                value={selectedPrazo}
                onChange={e => setSelectedPrazo(e.target.value)}
                className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todos</option>
                {(manifest?.dicts?.prazos || []).filter(Boolean).sort((a, b) => prazoOrder(a) - prazoOrder(b)).map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5">Status</label>
              <select
                value={selectedStatus}
                onChange={e => setSelectedStatus(e.target.value)}
                className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todos</option>
                {(manifest?.dicts?.statuses || []).filter(Boolean).sort().map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5 flex items-center gap-1">
                <Truck size={10} /> Transp.
              </label>
              <select
                value={selectedTransp}
                onChange={e => setSelectedTransp(e.target.value)}
                className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todos</option>
                {(manifest?.dicts?.transps || []).filter(Boolean).sort().map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5">Linha</label>
              <select
                value={selectedLinha}
                onChange={e => setSelectedLinha(e.target.value)}
                className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
              >
                <option value="ALL">Todas</option>
                {(manifest?.dicts?.linhas || []).filter(Boolean).sort().map(l => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5">Prevista De</label>
              <input
                type="date"
                value={dateFrom}
                onChange={e => setDateFrom(e.target.value)}
                className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
              />
            </div>
            <div>
              <label className="block text-[9.5px] font-black uppercase text-slate-500 mb-0.5">Prevista Até</label>
              <input
                type="date"
                value={dateTo}
                onChange={e => setDateTo(e.target.value)}
                className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800"
              />
            </div>
            <div className="flex flex-col justify-end">
              <div className="flex items-center gap-1">
                <div className="relative flex-1 min-w-0">
                  <Search size={11} className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    placeholder="Buscar..."
                    className="w-full pl-6 pr-2 py-1 rounded-lg border border-slate-300 bg-white text-slate-800"
                  />
                </div>
                <button
                  type="button"
                  onClick={clearFilters}
                  title="Limpar filtros (volta para CD 994)"
                  className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer shrink-0"
                >
                  <X size={12} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        <div className={`rounded-2xl border p-3 shadow-2xs ${nsBadgeColor}`}>
          <div className="text-[10px] font-black uppercase tracking-wider opacity-80">
            % NS {selectedCd === 'ALL' ? 'Geral' : `CD ${selectedCd}`}
          </div>
          <div className="text-2xl font-black tabular-nums leading-tight mt-0.5">
            {fmtPct(kpis.ok, kpis.total)}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">Total Pedidos</div>
          <div className="text-2xl font-black text-slate-900 tabular-nums leading-tight mt-0.5">{fmtInt(kpis.total)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-emerald-200 p-3 shadow-2xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-emerald-700">No Prazo</div>
          <div className="text-2xl font-black text-emerald-700 tabular-nums leading-tight mt-0.5">{fmtInt(kpis.ok)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-rose-200 p-3 shadow-2xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-rose-700">Atraso Transp.</div>
          <div className="text-xl font-black text-rose-700 tabular-nums leading-tight mt-0.5">{fmtPct(kpis.atrasoTransp, kpis.total)}</div>
          <div className="text-[10px] text-rose-600 font-bold">{fmtInt(kpis.atrasoTransp)} ped</div>
        </div>
        <div className="bg-white rounded-2xl border border-orange-200 p-3 shadow-2xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-orange-700">Atraso CD</div>
          <div className="text-xl font-black text-orange-700 tabular-nums leading-tight mt-0.5">{fmtPct(kpis.atrasoCd, kpis.total)}</div>
          <div className="text-[10px] text-orange-600 font-bold">{fmtInt(kpis.atrasoCd)} ped</div>
        </div>
        <div className="bg-white rounded-2xl border border-amber-200 p-3 shadow-2xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-amber-700">Dvg Prazo</div>
          <div className="text-xl font-black text-amber-700 tabular-nums leading-tight mt-0.5">{fmtPct(kpis.dvgPrazo, kpis.total)}</div>
          <div className="text-[10px] text-amber-600 font-bold">{fmtInt(kpis.dvgPrazo)} ped</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-600">Outros Ofensores</div>
          <div className="text-xl font-black text-slate-800 tabular-nums leading-tight mt-0.5">{fmtPct(kpis.outros, kpis.total)}</div>
          <div className="text-[10px] text-slate-500 font-bold">{fmtInt(kpis.outros)} ped</div>
        </div>
      </div>

      {/* CONTEÚDO POR ABA */}
      {activeTab === 'geral' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {/* Modal Transportador */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-[#0e3b66] flex items-center gap-1.5">
              <Filter size={13} /> Modal Transportador
            </h3>
            <div className="space-y-2">
              {byModal.map(m => {
                const pct = m.total > 0 ? (m.ok / m.total) * 100 : 0
                return (
                  <div
                    key={m.key}
                    onClick={() => setSelectedModal(prev => (prev === m.key ? 'ALL' : m.key))}
                    className={`p-2 rounded-xl border cursor-pointer transition-all ${
                      selectedModal === m.key ? 'border-sky-500 bg-sky-50' : 'border-slate-100 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                      <span className="text-slate-800">{m.key}</span>
                      <span className="font-mono text-[#0e3b66]">
                        {fmtPct(m.ok, m.total)} • <span className="text-slate-500">{fmtInt(m.total)}</span>
                      </span>
                    </div>
                    <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-blue-700 rounded-full transition-all" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Faixa Ofertado Cliente */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-[#0e3b66]">Faixa Ofertado Cliente</h3>
            <div className="space-y-2">
              {byPrazo.map(p => {
                const pct = p.total > 0 ? (p.ok / p.total) * 100 : 0
                return (
                  <div
                    key={p.key}
                    onClick={() => setSelectedPrazo(prev => (prev === p.key ? 'ALL' : p.key))}
                    className={`p-1.5 rounded-xl border cursor-pointer transition-all ${
                      selectedPrazo === p.key ? 'border-sky-500 bg-sky-50' : 'border-slate-100 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                      <span className="text-slate-800">{p.key}</span>
                      <span className="font-mono text-[#0e3b66]">
                        {fmtPct(p.ok, p.total)} • <span className="text-slate-500">{fmtInt(p.total)}</span>
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className="h-full bg-indigo-600 rounded-full transition-all" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Ofensores */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs space-y-2.5">
            <h3 className="text-xs font-black uppercase tracking-wider text-rose-700">Ofensores</h3>
            <div className="space-y-2">
              {byOfensor.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-4 text-center">Nenhum ofensor no filtro atual.</p>
              ) : (
                byOfensor.map(o => {
                  const maxQ = byOfensor[0]?.qtd || 1
                  return (
                    <div
                      key={o.status}
                      onClick={() => setSelectedStatus(prev => (prev === o.status ? 'ALL' : o.status))}
                      className={`p-1.5 rounded-xl border cursor-pointer transition-all ${
                        selectedStatus === o.status ? 'border-rose-500 bg-rose-50' : 'border-slate-100 hover:bg-rose-50/40'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10.5px] font-bold mb-1 gap-2">
                        <span className="text-slate-800 truncate">{o.status}</span>
                        <span className="font-mono text-rose-700 shrink-0">
                          {fmtInt(o.qtd)} ({fmtPct(o.qtd, kpis.total, 1)})
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-rose-600 rounded-full" style={{ width: `${(o.qtd / maxQ) * 100}%` }} />
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'cds' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-[11.5px] border-collapse">
              <thead className="bg-[#0e3b66] text-white text-[10px] uppercase font-black">
                <tr>
                  <th className="py-2 px-3 text-left">CD Responsável</th>
                  <th className="py-2 px-3 text-right">Qtd Ped</th>
                  <th className="py-2 px-3 text-right">% NS</th>
                  <th className="py-2 px-3 text-right">% Atraso CD</th>
                  <th className="py-2 px-3 text-right">% Dvg Prazo</th>
                  <th className="py-2 px-3 text-right">% Atraso Transp.</th>
                  <th className="py-2 px-3 text-right">% Impacto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byCd.map(r => {
                  const isSel = selectedCd === r.key
                  const impact = grandTotalAllCds > 0 ? ((r.total - r.ok) / grandTotalAllCds) * 100 : 0
                  return (
                    <tr
                      key={r.key}
                      onClick={() => {
                        setSelectedCd(r.key)
                        setActiveTab('geral')
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-sky-100/80 font-black' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-1.5 px-3 font-black text-[#0e3b66]">CD {r.key}</td>
                      <td className="py-1.5 px-3 text-right font-mono font-bold">{fmtInt(r.total)}</td>
                      <td className="py-1.5 px-3 text-right font-mono font-black">{fmtPct(r.ok, r.total)}</td>
                      <td className="py-1.5 px-3 text-right font-mono text-orange-700">{fmtPct(r.atrasoCd, r.total)}</td>
                      <td className="py-1.5 px-3 text-right font-mono text-amber-700">{fmtPct(r.dvgPrazo, r.total)}</td>
                      <td className="py-1.5 px-3 text-right font-mono text-rose-700">{fmtPct(r.atrasoTransp, r.total)}</td>
                      <td className="py-1.5 px-3 text-right font-mono text-slate-600">{impact.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'transp' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto max-h-[62vh]">
            <table className="w-full text-[11.5px] border-collapse">
              <thead className="bg-[#0e3b66] text-white text-[10px] uppercase font-black sticky top-0">
                <tr>
                  <th className="py-2 px-3 text-left">Transportador</th>
                  <th className="py-2 px-3 text-right">Qtd Ped</th>
                  <th className="py-2 px-3 text-right">% NS</th>
                  <th className="py-2 px-3 text-right">No Prazo</th>
                  <th className="py-2 px-3 text-right">Atraso Transp.</th>
                  <th className="py-2 px-3 text-right">Atraso CD</th>
                  <th className="py-2 px-3 text-right">Dvg Prazo</th>
                  <th className="py-2 px-3 text-right">Outros</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byTransp.map(r => (
                  <tr
                    key={r.key}
                    onClick={() => {
                      setSelectedTransp(prev => (prev === r.key ? 'ALL' : r.key))
                      setActiveTab('geral')
                    }}
                    className="hover:bg-sky-50/60 cursor-pointer"
                  >
                    <td className="py-1.5 px-3 font-bold text-slate-800">{r.key}</td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold">{fmtInt(r.total)}</td>
                    <td className="py-1.5 px-3 text-right font-mono font-black text-[#0e3b66]">{fmtPct(r.ok, r.total)}</td>
                    <td className="py-1.5 px-3 text-right font-mono text-emerald-700">{fmtInt(r.ok)}</td>
                    <td className="py-1.5 px-3 text-right font-mono text-rose-700">{fmtInt(r.atrasoTransp)}</td>
                    <td className="py-1.5 px-3 text-right font-mono text-orange-700">{fmtInt(r.atrasoCd)}</td>
                    <td className="py-1.5 px-3 text-right font-mono text-amber-700">{fmtInt(r.dvgPrazo)}</td>
                    <td className="py-1.5 px-3 text-right font-mono text-slate-600">{fmtInt(r.outros)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'base' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto max-h-[58vh]">
            <table className="w-full text-[11px] border-collapse">
              <thead className="bg-[#0e3b66] text-white text-[10px] uppercase font-black sticky top-0">
                <tr>
                  <th className="py-2 px-2.5 text-center">CD</th>
                  <th className="py-2 px-2.5 text-center">Data Prevista</th>
                  <th className="py-2 px-2.5 text-center">Modal</th>
                  <th className="py-2 px-2.5 text-center">Prazo</th>
                  <th className="py-2 px-2.5 text-left">Status</th>
                  <th className="py-2 px-2.5 text-left">Transportador</th>
                  <th className="py-2 px-2.5 text-center">Linha</th>
                  <th className="py-2 px-2.5 text-right">Qtd Ped</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedRows.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="py-1 px-2.5 text-center font-mono font-bold text-[#0e3b66]">{r.cd}</td>
                    <td className="py-1 px-2.5 text-center font-mono">{r.dataPrevista}</td>
                    <td className="py-1 px-2.5 text-center font-semibold">{r.modal}</td>
                    <td className="py-1 px-2.5 text-center font-mono font-bold">{r.prazo}</td>
                    <td className="py-1 px-2.5 text-left font-bold">{r.status}</td>
                    <td className="py-1 px-2.5 text-left text-slate-700">{r.transportador}</td>
                    <td className="py-1 px-2.5 text-center font-mono">{r.linha}</td>
                    <td className="py-1 px-2.5 text-right font-mono font-black">{fmtInt(r.qtd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs">
            <span className="text-slate-600 font-semibold">
              Página {basePage} de {totalBasePages} ({fmtInt(filteredRows.length)} linhas)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={basePage <= 1}
                onClick={() => setBasePage(p => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg border border-slate-300 bg-white disabled:opacity-40 font-bold cursor-pointer"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={basePage >= totalBasePages}
                onClick={() => setBasePage(p => Math.min(totalBasePages, p + 1))}
                className="px-3 py-1 rounded-lg border border-slate-300 bg-white disabled:opacity-40 font-bold cursor-pointer"
              >
                Próxima
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

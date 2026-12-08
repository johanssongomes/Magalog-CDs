import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import * as XLSX from 'xlsx'
import {
  Warehouse,
  RefreshCw,
  Download,
  FileSpreadsheet,
  Search,
  Filter,
  X,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Columns3,
  Package,
  Boxes,
  Clock,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Layers,
  Truck,
} from 'lucide-react'
import {
  fetchRppEstoqueSnapshot,
  getEstoqueSyncStatus,
  triggerEstoqueSync,
  type RppEstoqueCell,
  type RppEstoqueManifest,
  type RppEstoqueSyncStatus,
} from '../lib/rppEstoqueService'

const NUMERIC_COLUMNS = new Set([
  'QNTS',
  'RESERVA',
  'TRANSITO',
  'CUBAGEM',
  'CUB_TOTAL',
  'CD_LINHA',
  'CD_FAMILIA',
  'QT_CAPAC_PALETES',
  'QT_PRODUTOS_DISTINTOS',
  'VL_ALTURA',
  'VL_LARGURA',
  'VL_PROFUNDIDADE',
  'VL_PESO_MAXIMO',
  'PS_LIQUIDO',
  'PS_BRUTO',
  'CUB_ESTRUTURA',
  'MULTIPLO_CODIGO',
  'QT_DIAS_BLOQUEIO_VALIDADE',
  'DIAS_ARMAZENAGEM',
  'DIAS_SEPARACAO',
])

const ESSENTIAL_COLUMNS = new Set([
  'END1',
  'END2',
  'END3',
  'PARIDADE',
  'CODIGO',
  'COD_GEMCO',
  'DS_ITEM',
  'QNTS',
  'RESERVA',
  'TRANSITO',
  'CUB_TOTAL',
  'DS_LINHA',
  'TIPO_DE_END',
  'SITUACAO',
  'DS_AREA_ERP',
  'NIVEL',
  'DATA_ARMAZENAGEM',
  'DATA_SEPARACAO',
  'PERIODO_MOVIMENTACAO',
])

function toNum(v: RppEstoqueCell): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  if (v === null || v === undefined || v === '') return 0
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

function formatDateTimePt(iso?: string): string {
  if (!iso) return '-'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatCellValue(col: string, val: RppEstoqueCell): string {
  if (val === null || val === undefined || val === '') return ''
  if (typeof val === 'number') {
    if (col === 'CUBAGEM' || col === 'CUB_TOTAL' || col === 'PS_LIQUIDO' || col === 'PS_BRUTO') {
      return val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 3 })
    }
    if (col === 'CD_LINHA' || col === 'CD_FAMILIA') {
      return String(val)
    }
    return val.toLocaleString('pt-BR')
  }
  return String(val)
}

export const RppEstoqueSubpage: React.FC = () => {
  const [manifest, setManifest] = useState<RppEstoqueManifest | null>(null)
  const [columns, setColumns] = useState<string[]>([])
  const [rows, setRows] = useState<RppEstoqueCell[][]>([])
  const [loading, setLoading] = useState(true)
  const [syncStatus, setSyncStatus] = useState<RppEstoqueSyncStatus | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [bannerError, setBannerError] = useState<string | null>(null)

  // Filtros
  const [search, setSearch] = useState('')
  const [saldoFilter, setSaldoFilter] = useState<'all' | 'com_saldo' | 'vazios'>('all')
  const [end1Filter, setEnd1Filter] = useState('')
  const [areaErpFilter, setAreaErpFilter] = useState('')
  const [situacaoFilter, setSituacaoFilter] = useState('')
  const [tipoEndFilter, setTipoEndFilter] = useState('')
  const [periodoFilter, setPeriodoFilter] = useState('')

  // Ordenação e paginação
  const [sortColIdx, setSortColIdx] = useState<number | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(100)

  // Seletor de colunas (todas visíveis por padrão)
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(() => new Set())
  const [showColMenu, setShowColMenu] = useState(false)
  const [colSearch, setColSearch] = useState('')
  const colMenuRef = useRef<HTMLDivElement>(null)

  const loadSnapshot = useCallback(async () => {
    setLoading(true)
    setBannerError(null)
    try {
      const res = await fetchRppEstoqueSnapshot()
      setManifest(res.manifest)
      setColumns(res.columns)
      setRows(res.rows)
    } catch (e: any) {
      setBannerError(e?.message || 'Erro ao carregar snapshot do Estoque WIS50.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadSnapshot()
    getEstoqueSyncStatus().then(st => {
      if (st) {
        setSyncStatus(st)
        if (st.status === 'running' || st.status === 'requested') {
          setSyncing(true)
        }
      }
    })
  }, [loadSnapshot])

  // Polling enquanto sincronização WIS50 está ativa
  useEffect(() => {
    if (!syncing) return
    const timer = setInterval(async () => {
      const st = await getEstoqueSyncStatus()
      if (!st) return
      setSyncStatus(st)
      if (st.status === 'success') {
        setSyncing(false)
        loadSnapshot()
      } else if (st.status === 'error') {
        setSyncing(false)
        setBannerError(st.message || 'Erro durante a atualização do Estoque WIS50.')
      }
    }, 3000)
    return () => clearInterval(timer)
  }, [syncing, loadSnapshot])

  // Fecha popover de colunas ao clicar fora
  useEffect(() => {
    if (!showColMenu) return
    const handler = (e: MouseEvent) => {
      if (colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) {
        setShowColMenu(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showColMenu])

  const handleTriggerSync = async () => {
    setBannerError(null)
    setSyncing(true)
    const res = await triggerEstoqueSync()
    if (!res.ok) {
      setSyncing(false)
      setBannerError(res.error || 'Falha ao enviar comando de sincronização.')
    } else {
      setSyncStatus({
        status: 'requested',
        message: 'Comando enviado ao sincronizador_servidor.py (Oracle WIS50)...',
        progress: 5,
      })
    }
  }

  // Mapa rápido nome_coluna -> índice
  const colIdx = useMemo(() => {
    const map: Record<string, number> = {}
    columns.forEach((c, i) => {
      map[c.toUpperCase()] = i
    })
    return map
  }, [columns])

  const iEnd1 = colIdx['END1'] ?? -1
  const iEnd3 = colIdx['END3'] ?? -1
  const iCodigo = colIdx['CODIGO'] ?? -1
  const iCodGemco = colIdx['COD_GEMCO'] ?? -1
  const iDsItem = colIdx['DS_ITEM'] ?? -1
  const iDsLinha = colIdx['DS_LINHA'] ?? -1
  const iDsFamilia = colIdx['DS_FAMILIA'] ?? -1
  const iQnts = colIdx['QNTS'] ?? -1
  const iReserva = colIdx['RESERVA'] ?? -1
  const iTransito = colIdx['TRANSITO'] ?? -1
  const iCubTotal = colIdx['CUB_TOTAL'] ?? -1
  const iAreaErp = colIdx['DS_AREA_ERP'] ?? -1
  const iSituacao = colIdx['SITUACAO'] ?? -1
  const iTipoEnd = colIdx['TIPO_DE_END'] ?? -1
  const iPeriodo = colIdx['PERIODO_MOVIMENTACAO'] ?? -1

  // Opções únicas para os selects de filtro
  const filterOptions = useMemo(() => {
    const end1s = new Set<string>()
    const areas = new Set<string>()
    const sits = new Set<string>()
    const tipos = new Set<string>()
    const periodos = new Set<string>()

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]
      if (iEnd1 >= 0 && row[iEnd1]) end1s.add(String(row[iEnd1]))
      if (iAreaErp >= 0 && row[iAreaErp]) areas.add(String(row[iAreaErp]))
      if (iSituacao >= 0 && row[iSituacao]) sits.add(String(row[iSituacao]))
      if (iTipoEnd >= 0 && row[iTipoEnd]) tipos.add(String(row[iTipoEnd]))
      if (iPeriodo >= 0 && row[iPeriodo]) periodos.add(String(row[iPeriodo]))
    }

    const sortPt = (s: Set<string>) => Array.from(s).sort((a, b) => a.localeCompare(b, 'pt-BR'))
    return {
      end1s: sortPt(end1s),
      areas: sortPt(areas),
      sits: sortPt(sits),
      tipos: sortPt(tipos),
      periodos: sortPt(periodos),
    }
  }, [rows, iEnd1, iAreaErp, iSituacao, iTipoEnd, iPeriodo])

  // Filtragem rápida sobre arrays colunares
  const filteredRows = useMemo(() => {
    const q = search.trim().toUpperCase()
    const out: RppEstoqueCell[][] = []

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]

      if (saldoFilter !== 'all' && iQnts >= 0) {
        const qVal = toNum(row[iQnts])
        if (saldoFilter === 'com_saldo' && qVal <= 0) continue
        if (saldoFilter === 'vazios' && qVal > 0) continue
      }

      if (end1Filter && iEnd1 >= 0 && String(row[iEnd1] ?? '') !== end1Filter) continue
      if (areaErpFilter && iAreaErp >= 0 && String(row[iAreaErp] ?? '') !== areaErpFilter) continue
      if (situacaoFilter && iSituacao >= 0 && String(row[iSituacao] ?? '') !== situacaoFilter) continue
      if (tipoEndFilter && iTipoEnd >= 0 && String(row[iTipoEnd] ?? '') !== tipoEndFilter) continue
      if (periodoFilter && iPeriodo >= 0 && String(row[iPeriodo] ?? '') !== periodoFilter) continue

      if (q) {
        const hit =
          (iEnd3 >= 0 && String(row[iEnd3] ?? '').toUpperCase().includes(q)) ||
          (iCodigo >= 0 && String(row[iCodigo] ?? '').toUpperCase().includes(q)) ||
          (iCodGemco >= 0 && String(row[iCodGemco] ?? '').toUpperCase().includes(q)) ||
          (iDsItem >= 0 && String(row[iDsItem] ?? '').toUpperCase().includes(q)) ||
          (iDsLinha >= 0 && String(row[iDsLinha] ?? '').toUpperCase().includes(q)) ||
          (iDsFamilia >= 0 && String(row[iDsFamilia] ?? '').toUpperCase().includes(q))
        if (!hit) continue
      }

      out.push(row)
    }
    return out
  }, [
    rows,
    search,
    saldoFilter,
    end1Filter,
    areaErpFilter,
    situacaoFilter,
    tipoEndFilter,
    periodoFilter,
    iQnts,
    iEnd1,
    iAreaErp,
    iSituacao,
    iTipoEnd,
    iPeriodo,
    iEnd3,
    iCodigo,
    iCodGemco,
    iDsItem,
    iDsLinha,
    iDsFamilia,
  ])

  // KPIs
  const kpis = useMemo(() => {
    let comSaldo = 0
    let totalPecas = 0
    let totalReserva = 0
    let totalTransito = 0
    let totalCubagem = 0

    for (let r = 0; r < filteredRows.length; r++) {
      const row = filteredRows[r]
      const q = iQnts >= 0 ? toNum(row[iQnts]) : 0
      if (q > 0) comSaldo++
      totalPecas += q
      if (iReserva >= 0) totalReserva += toNum(row[iReserva])
      if (iTransito >= 0) totalTransito += toNum(row[iTransito])
      if (iCubTotal >= 0) totalCubagem += toNum(row[iCubTotal])
    }

    return {
      totalLinhas: filteredRows.length,
      comSaldo,
      totalPecas,
      totalReserva,
      totalTransito,
      totalCubagem,
    }
  }, [filteredRows, iQnts, iReserva, iTransito, iCubTotal])

  // Ordenação
  const sortedRows = useMemo(() => {
    if (sortColIdx === null) return filteredRows
    const colName = (columns[sortColIdx] || '').toUpperCase()
    const isNum = NUMERIC_COLUMNS.has(colName)
    const dir = sortDir === 'asc' ? 1 : -1

    return [...filteredRows].sort((a, b) => {
      const va = a[sortColIdx]
      const vb = b[sortColIdx]
      if (isNum) {
        return (toNum(va) - toNum(vb)) * dir
      }
      return String(va ?? '').localeCompare(String(vb ?? ''), 'pt-BR') * dir
    })
  }, [filteredRows, sortColIdx, sortDir, columns])

  // Reset página quando filtros mudam
  useEffect(() => {
    setPage(1)
  }, [search, saldoFilter, end1Filter, areaErpFilter, situacaoFilter, tipoEndFilter, periodoFilter, pageSize])

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return sortedRows.slice(start, start + pageSize)
  }, [sortedRows, safePage, pageSize])

  // Colunas visíveis
  const visibleColumnIndices = useMemo(() => {
    const list: number[] = []
    columns.forEach((col, idx) => {
      if (!hiddenCols.has(col)) list.push(idx)
    })
    return list
  }, [columns, hiddenCols])

  const handleSort = (idx: number) => {
    if (sortColIdx === idx) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortColIdx(idx)
      setSortDir('desc')
    }
  }

  const toggleColumn = (col: string) => {
    setHiddenCols(prev => {
      const next = new Set(prev)
      if (next.has(col)) next.delete(col)
      else next.add(col)
      return next
    })
  }

  const hasFilters = !!(
    search ||
    saldoFilter !== 'all' ||
    end1Filter ||
    areaErpFilter ||
    situacaoFilter ||
    tipoEndFilter ||
    periodoFilter
  )

  const clearFilters = () => {
    setSearch('')
    setSaldoFilter('all')
    setEnd1Filter('')
    setAreaErpFilter('')
    setSituacaoFilter('')
    setTipoEndFilter('')
    setPeriodoFilter('')
  }

  const handleExportExcel = () => {
    if (sortedRows.length === 0) return
    const visCols = visibleColumnIndices.map(i => columns[i])
    const aoa: any[][] = [visCols]
    for (let r = 0; r < sortedRows.length; r++) {
      const row = sortedRows[r]
      aoa.push(visibleColumnIndices.map(i => row[i] ?? ''))
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'EstoqueCD')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    XLSX.writeFile(wb, `RPP_Estoque_CD1994_${stamp}.xlsx`)
  }

  const handleExportCsv = () => {
    if (sortedRows.length === 0) return
    const escapeCsv = (v: any) => {
      const s = String(v ?? '')
      if (s.includes(';') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`
      }
      return s
    }
    const visCols = visibleColumnIndices.map(i => columns[i])
    const lines = [visCols.map(escapeCsv).join(';')]
    for (let r = 0; r < sortedRows.length; r++) {
      const row = sortedRows[r]
      lines.push(visibleColumnIndices.map(i => escapeCsv(row[i])).join(';'))
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    a.href = url
    a.download = `RPP_Estoque_CD1994_${stamp}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const filteredColMenuList = useMemo(() => {
    const q = colSearch.trim().toUpperCase()
    if (!q) return columns
    return columns.filter(c => c.toUpperCase().includes(q))
  }, [columns, colSearch])

  return (
    <div className="space-y-4">
      {/* CABEÇALHO */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white flex items-center justify-center shadow-sm">
            <Warehouse size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-black text-slate-900 tracking-tight">
                R.P.P — Estoque CD 1994 (WIS50)
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                EstoqueCD.sql • {columns.length || 57} colunas
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
              <Clock size={11} className="text-slate-400" />
              <span>Última atualização: <strong className="text-slate-700">{formatDateTimePt(manifest?.updated_at)}</strong></span>
              {manifest && (
                <>
                  <span>•</span>
                  <span>Base total: <strong className="text-slate-700">{manifest.total_rows.toLocaleString('pt-BR')}</strong> linhas</span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleTriggerSync}
            disabled={syncing}
            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
            {syncing ? 'Atualizando WIS50...' : 'Atualizar Estoque (WIS50)'}
          </button>

          <button
            type="button"
            onClick={loadSnapshot}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            Recarregar
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={sortedRows.length === 0}
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet size={13} />
            Excel
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={sortedRows.length === 0}
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Download size={13} />
            CSV
          </button>
        </div>
      </div>

      {/* BARRA DE PROGRESSO DA SINCRONIZAÇÃO */}
      {syncing && syncStatus && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-bold text-blue-900">
            <span className="flex items-center gap-2">
              <RefreshCw size={13} className="animate-spin text-blue-600" />
              {syncStatus.message || 'Sincronizando Estoque WIS50...'}
            </span>
            <span>{syncStatus.progress ?? 0}%</span>
          </div>
          <div className="w-full h-1.5 bg-blue-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-300"
              style={{ width: `${Math.max(5, Math.min(100, syncStatus.progress ?? 10))}%` }}
            />
          </div>
        </div>
      )}

      {/* BANNER DE ERRO */}
      {bannerError && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5 text-xs text-rose-700 font-medium flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            {bannerError}
          </span>
          <button type="button" onClick={() => setBannerError(null)} className="text-rose-500 hover:text-rose-700 cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <Layers size={11} className="text-slate-400" /> Endereços / Linhas
          </div>
          <div className="text-lg font-black text-slate-900 mt-1">{kpis.totalLinhas.toLocaleString('pt-BR')}</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <CheckCircle2 size={11} className="text-emerald-600" /> Com Saldo (&gt; 0)
          </div>
          <div className="text-lg font-black text-emerald-700 mt-1">{kpis.comSaldo.toLocaleString('pt-BR')}</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <Package size={11} className="text-blue-600" /> Total Peças (QNTS)
          </div>
          <div className="text-lg font-black text-blue-700 mt-1">{kpis.totalPecas.toLocaleString('pt-BR')}</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <Boxes size={11} className="text-amber-600" /> Reserva Saída
          </div>
          <div className="text-lg font-black text-amber-700 mt-1">{kpis.totalReserva.toLocaleString('pt-BR')}</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <Truck size={11} className="text-indigo-600" /> Trânsito Entrada
          </div>
          <div className="text-lg font-black text-indigo-700 mt-1">{kpis.totalTransito.toLocaleString('pt-BR')}</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <Warehouse size={11} className="text-teal-600" /> Cubagem Total (m³)
          </div>
          <div className="text-lg font-black text-teal-700 mt-1">
            {kpis.totalCubagem.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      {/* BARRA DE FILTROS + SELETOR DE COLUNAS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5">
            <Filter size={13} className="text-emerald-600" /> Filtros do Estoque
          </span>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Botões rápidos de Saldo */}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold">
              {(
                [
                  ['all', 'Todos'],
                  ['com_saldo', 'Com Saldo > 0'],
                  ['vazios', 'Vazios (0)'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSaldoFilter(id)}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    saldoFilter === id ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Seletor de Colunas */}
            <div className="relative" ref={colMenuRef}>
              <button
                type="button"
                onClick={() => setShowColMenu(v => !v)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Columns3 size={13} className="text-emerald-600" />
                Colunas ({visibleColumnIndices.length}/{columns.length})
              </button>

              {showColMenu && (
                <div className="absolute right-0 mt-1.5 w-72 bg-white rounded-xl border border-slate-200 shadow-xl z-30 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-slate-700 uppercase">Exibir Colunas</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setHiddenCols(new Set())}
                        className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        Todas
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() =>
                          setHiddenCols(new Set(columns.filter(c => !ESSENTIAL_COLUMNS.has(c.toUpperCase()))))
                        }
                        className="text-[10px] font-bold text-emerald-600 hover:underline cursor-pointer"
                      >
                        Essenciais
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={colSearch}
                    onChange={e => setColSearch(e.target.value)}
                    placeholder="Buscar coluna..."
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                  />
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {filteredColMenuList.map(col => {
                      const checked = !hiddenCols.has(col)
                      return (
                        <label
                          key={col}
                          className="flex items-center gap-2 py-1.5 px-1 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleColumn(col)}
                            className="rounded border-slate-300 text-emerald-600"
                          />
                          <span className="font-mono text-[11px] truncate">{col}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <X size={12} /> Limpar
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="lg:col-span-2">
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
              Busca Rápida (Endereço, Código, Gemco, Item, Linha)
            </label>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Ex: P05043005001A, 8030788..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">END1 (Setor)</label>
            <select
              value={end1Filter}
              onChange={e => setEnd1Filter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todos ({filterOptions.end1s.length})</option>
              {filterOptions.end1s.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Área ERP</label>
            <select
              value={areaErpFilter}
              onChange={e => setAreaErpFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todas ({filterOptions.areas.length})</option>
              {filterOptions.areas.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Situação</label>
            <select
              value={situacaoFilter}
              onChange={e => setSituacaoFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todas ({filterOptions.sits.length})</option>
              {filterOptions.sits.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Período Mov.</label>
            <select
              value={periodoFilter}
              onChange={e => setPeriodoFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todos</option>
              {filterOptions.periodos.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>
        </div>

        {filterOptions.tipos.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-slate-100">
            <span className="text-[10px] font-bold text-slate-500 uppercase">Tipo de Endereço:</span>
            <select
              value={tipoEndFilter}
              onChange={e => setTipoEndFilter(e.target.value)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs bg-white text-slate-800 max-w-xs"
            >
              <option value="">Todos ({filterOptions.tipos.length})</option>
              {filterOptions.tipos.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* TABELA COMPLETA COM TODAS AS COLUNAS DO ESTOQUECD.SQL */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 flex-wrap text-xs">
          <div className="font-bold text-slate-700">
            {sortedRows.length.toLocaleString('pt-BR')} registro(s) encontrado(s)
            <span className="text-slate-400 font-normal ml-1.5">
              • Exibindo {visibleColumnIndices.length} de {columns.length} colunas
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500">Linhas/página:</span>
            <select
              value={pageSize}
              onChange={e => setPageSize(Number(e.target.value))}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700"
            >
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={250}>250</option>
              <option value={500}>500</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-2">
            <RefreshCw size={24} className="animate-spin text-emerald-600" />
            <span className="text-xs font-medium">Carregando base completa do Estoque CD 1994...</span>
          </div>
        ) : columns.length === 0 || rows.length === 0 ? (
          <div className="py-16 px-6 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center">
              <Warehouse size={26} />
            </div>
            <div className="max-w-md space-y-1">
              <h3 className="text-sm font-black text-slate-800">Snapshot do Estoque WIS50 ainda não publicado</h3>
              <p className="text-xs text-slate-500">
                Clique em <strong>Atualizar Estoque (WIS50)</strong> acima com o <code>sincronizador_servidor.py</code> rodando para executar o <code>EstoqueCD.sql</code> e carregar todas as colunas aqui.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-900 text-white text-[10px] uppercase">
                  <tr>
                    {visibleColumnIndices.map(idx => {
                      const col = columns[idx]
                      const isSorted = sortColIdx === idx
                      const isNum = NUMERIC_COLUMNS.has(col.toUpperCase())
                      return (
                        <th
                          key={col}
                          onClick={() => handleSort(idx)}
                          className={`px-2.5 py-2 font-bold whitespace-nowrap cursor-pointer select-none hover:bg-slate-800 border-r border-slate-800/60 ${
                            isNum ? 'text-right' : 'text-left'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1">
                            {col}
                            {isSorted ? (
                              sortDir === 'asc' ? (
                                <ArrowUp size={11} className="text-emerald-400" />
                              ) : (
                                <ArrowDown size={11} className="text-emerald-400" />
                              )
                            ) : (
                              <ArrowUpDown size={10} className="opacity-35" />
                            )}
                          </span>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageRows.map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-emerald-50/40">
                      {visibleColumnIndices.map(idx => {
                        const col = columns[idx]
                        const colUp = col.toUpperCase()
                        const val = row[idx]
                        const isNum = NUMERIC_COLUMNS.has(colUp)
                        const formatted = formatCellValue(colUp, val)

                        if (colUp === 'DS_AREA_ERP' && formatted) {
                          const isBom = formatted.toUpperCase() === 'BOM'
                          const isBloq = formatted.toUpperCase().includes('BLOQ')
                          return (
                            <td key={col} className="px-2.5 py-1.5 whitespace-nowrap">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  isBom
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : isBloq
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                              >
                                {formatted}
                              </span>
                            </td>
                          )
                        }

                        if (colUp === 'DIAS_PARA_VENCIMENTO' && formatted === 'VENCIDO') {
                          return (
                            <td key={col} className="px-2.5 py-1.5 whitespace-nowrap">
                              <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                VENCIDO
                              </span>
                            </td>
                          )
                        }

                        return (
                          <td
                            key={col}
                            className={`px-2.5 py-1.5 whitespace-nowrap ${
                              isNum
                                ? 'text-right font-mono text-slate-800'
                                : colUp === 'END3' || colUp === 'CODIGO' || colUp === 'COD_GEMCO'
                                ? 'font-mono font-bold text-slate-900'
                                : 'text-slate-700'
                            }`}
                          >
                            {formatted || '-'}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* PAGINAÇÃO */}
            <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 flex-wrap text-xs">
              <span className="text-slate-500">
                Página <strong className="text-slate-800">{safePage}</strong> de{' '}
                <strong className="text-slate-800">{totalPages.toLocaleString('pt-BR')}</strong>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft size={13} /> Anterior
                </button>
                <button
                  type="button"
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  Próxima <ChevronRight size={13} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import * as XLSX from 'xlsx'
import {
  Database,
  RefreshCw,
  Search,
  Download,
  Calendar,
  Columns,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  ArrowUpDown,
} from 'lucide-react'
import {
  CHECKIN_EXPEDICAO_COLUMNS,
  fetchCheckInExpedicaoDataset,
  triggerCheckInExpedicaoSync,
  getCheckInExpedicaoSyncStatus,
  getDefaultDateRange,
  type CheckInExpedicaoDataset,
  type CheckInExpedicaoSyncStatus,
  type CheckInExpedicaoRow,
} from '../lib/checkInExpedicaoService'

function formatCellValue(val: string | number | undefined, type?: 'str' | 'num' | 'date'): string {
  if (val === null || val === undefined || val === '') return '-'
  if (type === 'date') {
    const s = String(val).trim()
    // YYYY-MM-DD HH:MM:SS -> DD/MM/YYYY HH:MM:SS
    const mDateTime = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2}:\d{2})/)
    if (mDateTime) return `${mDateTime[3]}/${mDateTime[2]}/${mDateTime[1]} ${mDateTime[4]}`
    const mDate = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (mDate) return `${mDate[3]}/${mDate[2]}/${mDate[1]}`
    return s
  }
  if (type === 'num') {
    const n = typeof val === 'number' ? val : Number(String(val).replace(',', '.'))
    if (Number.isFinite(n)) {
      return Number.isInteger(n)
        ? n.toLocaleString('pt-BR')
        : n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
    }
  }
  return String(val)
}

function formatUpdatedAt(iso?: string): string {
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

export const CheckInExpedicaoBaseSubpage: React.FC = () => {
  const defaultRange = useMemo(() => getDefaultDateRange(), [])
  const [dateStart, setDateStart] = useState<string>(defaultRange.start)
  const [dateEnd, setDateEnd] = useState<string>(defaultRange.end)

  const [dataset, setDataset] = useState<CheckInExpedicaoDataset | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [syncing, setSyncing] = useState<boolean>(false)
  const [syncStatus, setSyncStatus] = useState<CheckInExpedicaoSyncStatus | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [searchTerm, setSearchTerm] = useState<string>('')
  const [filterSituacao, setFilterSituacao] = useState<string>('ALL')
  const [filterModal, setFilterModal] = useState<string>('ALL')
  const [filterPosto, setFilterPosto] = useState<string>('ALL')
  const [pageSize, setPageSize] = useState<number>(100)
  const [page, setPage] = useState<number>(1)
  const [sortCol, setSortCol] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const [visibleCols, setVisibleCols] = useState<Set<string>>(
    () => new Set(CHECKIN_EXPEDICAO_COLUMNS.map(c => c.key))
  )
  const [showColPicker, setShowColPicker] = useState<boolean>(false)
  const colPickerRef = useRef<HTMLDivElement>(null)
  const pollTimerRef = useRef<number | null>(null)

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (colPickerRef.current && !colPickerRef.current.contains(e.target as Node)) {
        setShowColPicker(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  const loadDataset = useCallback(async (forceRefresh = false) => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const data = await fetchCheckInExpedicaoDataset(forceRefresh)
      setDataset(data)
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao carregar dados do Check in Expedição.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadDataset(false)
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current)
    }
  }, [loadDataset])

  const handleSyncWis = async () => {
    if (!dateStart || !dateEnd) {
      setErrorMsg('Selecione a Data Início e a Data Fim.')
      return
    }
    if (dateStart > dateEnd) {
      setErrorMsg('A Data Início não pode ser maior que a Data Fim.')
      return
    }

    setErrorMsg(null)
    setSyncing(true)
    setSyncStatus({
      status: 'requested',
      message: `Enviando solicitação ao servidor WIS50 (${dateStart} até ${dateEnd})...`,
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
          setSyncStatus(st)

          const stTime = st.updated_at ? new Date(st.updated_at).getTime() : 0
          const isFresh = stTime >= reqStartMs - 5000

          if (isFresh && st.status === 'success') {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current)
              pollTimerRef.current = null
            }
            setSyncing(false)
            await loadDataset(true)
          } else if (isFresh && st.status === 'error') {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current)
              pollTimerRef.current = null
            }
            setSyncing(false)
            setErrorMsg(st.message || 'Erro na sincronização WIS50.')
          } else if (Date.now() - reqStartMs > 240000) {
            if (pollTimerRef.current) {
              window.clearInterval(pollTimerRef.current)
              pollTimerRef.current = null
            }
            setSyncing(false)
            setErrorMsg('Tempo limite aguardando o sentinela do servidor. Verifique se sincronizador_servidor.py está atualizado e rodando.')
          }
        } catch {}
      }, 2500)
    } catch (err: any) {
      setSyncing(false)
      setErrorMsg(err?.message || 'Erro ao disparar sincronização no Supabase.')
    }
  }

  const allRows = dataset?.rows || []

  const filterOptions = useMemo(() => {
    const situacoes = new Set<string>()
    const modais = new Set<string>()
    const postos = new Set<string>()
    for (const r of allRows) {
      const s = String(r.DS_SITUACAO || '').trim()
      const m = String(r.DS_MODAL_FRETE || '').trim()
      const p = String(r.DS_POSTO || '').trim()
      if (s) situacoes.add(s)
      if (m) modais.add(m)
      if (p) postos.add(p)
    }
    return {
      situacoes: Array.from(situacoes).sort(),
      modais: Array.from(modais).sort(),
      postos: Array.from(postos).sort(),
    }
  }, [allRows])

  const filteredRows = useMemo(() => {
    const trimmed = searchTerm.trim().toLowerCase()
    const terms: string[] = !trimmed
      ? []
      : /[,;\n\r\t|]/.test(trimmed)
        ? trimmed.split(/[,;\n\r\t|]+/).map(s => s.trim()).filter(Boolean)
        : (() => {
            const parts = trimmed.split(/\s+/).filter(Boolean)
            return parts.length > 1 && parts.every(p => /^\d{3,}$/.test(p)) ? parts : [trimmed]
          })()
    const out = allRows.filter(r => {
      if (filterSituacao !== 'ALL' && String(r.DS_SITUACAO || '').trim() !== filterSituacao) return false
      if (filterModal !== 'ALL' && String(r.DS_MODAL_FRETE || '').trim() !== filterModal) return false
      if (filterPosto !== 'ALL' && String(r.DS_POSTO || '').trim() !== filterPosto) return false
      if (terms.length === 0) return true
      const hay = `${r.NU_PEDIDO_ORIGEM || ''} ${r.ID_CARGA_PCP || ''} ${r.CD_CARGA || ''} ${r.CD_PRODUTO || ''} ${r.DS_PRODUTO || ''} ${r.CD_ENDERECO || ''} ${r.NM_FUNCIONARIO || ''} ${r.NU_CONTENEDOR || ''} ${r.NU_NOTA || ''} ${r.NU_TAREFA || ''} ${r.DS_POSTO || ''} ${r.CD_BARRAS_ORIGINAL || ''}`.toLowerCase()
      return terms.some(t => hay.includes(t))
    })

    if (sortCol) {
      const colMeta = CHECKIN_EXPEDICAO_COLUMNS.find(c => c.key === sortCol)
      const mult = sortDir === 'asc' ? 1 : -1
      out.sort((a, b) => {
        const va = a[sortCol] ?? ''
        const vb = b[sortCol] ?? ''
        if (colMeta?.type === 'num') {
          return (Number(va || 0) - Number(vb || 0)) * mult
        }
        return String(va).localeCompare(String(vb), 'pt-BR', { numeric: true }) * mult
      })
    }
    return out
  }, [allRows, searchTerm, filterSituacao, filterModal, filterPosto, sortCol, sortDir])

  useEffect(() => {
    setPage(1)
  }, [searchTerm, filterSituacao, filterModal, filterPosto, pageSize])

  const kpis = useMemo(() => {
    const cargas = new Set<string>()
    const pedidos = new Set<string>()
    let qtProd = 0
    let qtSep = 0
    let qtConf = 0
    let cubagem = 0

    for (const r of filteredRows) {
      const c = String(r.ID_CARGA_PCP || r.CD_CARGA || '').trim()
      if (c) cargas.add(c)
      const p = String(r.NU_PEDIDO_ORIGEM || '').trim()
      if (p) pedidos.add(p)
      qtProd += Number(r.QT_PRODUTO || 0) || 0
      qtSep += Number(r.QT_SEPARADO || 0) || 0
      qtConf += Number(r.QT_CONFERIDO || 0) || 0
      cubagem += Number(r.CUBAGEM || 0) || 0
    }

    return {
      linhas: filteredRows.length,
      cargas: cargas.size,
      pedidos: pedidos.size,
      qtProd,
      qtSep,
      qtConf,
      cubagem,
    }
  }, [filteredRows])

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filteredRows.slice(start, start + pageSize)
  }, [filteredRows, safePage, pageSize])

  const activeColumns = useMemo(
    () => CHECKIN_EXPEDICAO_COLUMNS.filter(c => visibleCols.has(c.key)),
    [visibleCols]
  )

  const toggleSort = (key: string) => {
    if (sortCol === key) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortCol(key)
      setSortDir('asc')
    }
  }

  const handleExportExcel = () => {
    if (filteredRows.length === 0) return
    const exportData = filteredRows.map((row: CheckInExpedicaoRow) => {
      const obj: Record<string, string | number> = {}
      for (const col of activeColumns) {
        obj[col.label] = row[col.key] ?? ''
      }
      return obj
    })
    const ws = XLSX.utils.json_to_sheet(exportData)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'CheckIn_Expedicao')
    const stamp = new Date().toISOString().slice(0, 10)
    XLSX.writeFile(wb, `CheckIn_Expedicao_${stamp}.xlsx`)
  }

  const toggleColumn = (key: string) => {
    setVisibleCols(prev => {
      const next = new Set(prev)
      if (next.has(key)) {
        if (next.size > 1) next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  return (
    <div className="space-y-3">
      {/* CABEÇALHO + SELETOR DE DATAS + AÇÕES */}
      <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-sm shrink-0">
            <Database size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-black text-slate-900">
                Base Check in Expedição (WIS50 • 45 Colunas)
              </h2>
              {dataset?.manifest?.date_start_br && dataset?.manifest?.date_end_br && (
                <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800">
                  Período base: {dataset.manifest.date_start_br} até {dataset.manifest.date_end_br}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              {dataset?.manifest?.updated_at
                ? `Última atualização: ${formatUpdatedAt(dataset.manifest.updated_at)} • ${dataset.manifest.total_rows.toLocaleString('pt-BR')} registros`
                : 'Nenhuma carga realizada ainda. Escolha o período e clique em Atualizar do WIS.'}
            </p>
          </div>
        </div>

        {/* SELETOR DE FAIXA DE DATAS + BOTÕES */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
            <Calendar size={13} className="text-slate-400 shrink-0" />
            <span className="text-[11px] font-bold text-slate-500">De:</span>
            <input
              type="date"
              value={dateStart}
              onChange={e => setDateStart(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 outline-none cursor-pointer"
            />
            <span className="text-[11px] font-bold text-slate-400 px-0.5">até</span>
            <input
              type="date"
              value={dateEnd}
              onChange={e => setDateEnd(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 outline-none cursor-pointer"
            />
          </div>

          <button
            type="button"
            onClick={handleSyncWis}
            disabled={syncing}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
          >
            {syncing ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            {syncing ? 'Atualizando WIS...' : 'Atualizar do WIS'}
          </button>

          <button
            type="button"
            onClick={() => loadDataset(true)}
            disabled={loading || syncing}
            className="px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
            title="Recarregar do Cloudflare R2"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            Recarregar
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredRows.length === 0}
            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
          >
            <Download size={13} />
            Excel
          </button>
        </div>
      </div>

      {/* BARRA DE PROGRESSO DE SYNC */}
      {syncing && syncStatus && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-xs font-semibold text-blue-800">
            <Loader2 size={15} className="animate-spin text-blue-600 shrink-0" />
            <span>{syncStatus.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-32 h-2 bg-blue-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(5, syncStatus.progress || 10))}%` }}
              />
            </div>
            <span className="text-[11px] font-black text-blue-700 w-9 text-right">
              {syncStatus.progress || 0}%
            </span>
          </div>
        </div>
      )}

      {!syncing && syncStatus?.status === 'success' && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 flex items-center justify-between text-xs font-semibold text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
            <span>{syncStatus.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setSyncStatus(null)}
            className="text-emerald-600 hover:text-emerald-800 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle size={15} className="text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-rose-600 hover:text-rose-800 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* CARDS KPI */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-2xs">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Linhas</div>
          <div className="text-lg font-black text-slate-900">{kpis.linhas.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-2xs">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Cargas PCP</div>
          <div className="text-lg font-black text-blue-700">{kpis.cargas.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-2xs">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Pedidos</div>
          <div className="text-lg font-black text-indigo-700">{kpis.pedidos.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-2xs">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Qt. Produto</div>
          <div className="text-lg font-black text-slate-800">{kpis.qtProd.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-2xs">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Separado / Conf.</div>
          <div className="text-lg font-black text-emerald-700">
            {kpis.qtSep.toLocaleString('pt-BR')}{' '}
            <span className="text-xs font-bold text-slate-400">/ {kpis.qtConf.toLocaleString('pt-BR')}</span>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-2xs">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Cubagem Total</div>
          <div className="text-lg font-black text-amber-700">
            {kpis.cubagem.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m³
          </div>
        </div>
      </div>

      {/* FILTROS + SELETOR DE COLUNAS */}
      <div className="bg-white rounded-2xl border border-slate-200 px-3.5 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap flex-1 min-w-[260px]">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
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
              placeholder="Buscar 1 ou vários pedidos, cargas, produtos (vírgula, espaço ou colar Excel)..."
              className="w-full pl-8 pr-7 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <select
            value={filterSituacao}
            onChange={e => setFilterSituacao(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none cursor-pointer"
          >
            <option value="ALL">Situação: Todas ({filterOptions.situacoes.length})</option>
            {filterOptions.situacoes.map(s => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <select
            value={filterModal}
            onChange={e => setFilterModal(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none cursor-pointer"
          >
            <option value="ALL">Modal Frete: Todos ({filterOptions.modais.length})</option>
            {filterOptions.modais.map(m => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>

          <select
            value={filterPosto}
            onChange={e => setFilterPosto(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none cursor-pointer"
          >
            <option value="ALL">Posto: Todos ({filterOptions.postos.length})</option>
            {filterOptions.postos.map(p => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {/* SELETOR DE COLUNAS */}
          <div className="relative" ref={colPickerRef}>
            <button
              type="button"
              onClick={() => setShowColPicker(v => !v)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Columns size={13} />
              Colunas ({activeColumns.length}/{CHECKIN_EXPEDICAO_COLUMNS.length})
            </button>

            {showColPicker && (
              <div className="absolute right-0 mt-1.5 w-72 max-h-96 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl p-3 z-40 space-y-2">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                  <span className="text-[11px] font-black text-slate-700 uppercase">Colunas Visíveis</span>
                  <button
                    type="button"
                    onClick={() => setVisibleCols(new Set(CHECKIN_EXPEDICAO_COLUMNS.map(c => c.key)))}
                    className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    Marcar todas
                  </button>
                </div>
                <div className="space-y-1">
                  {CHECKIN_EXPEDICAO_COLUMNS.map(col => (
                    <label
                      key={col.key}
                      className="flex items-center gap-2 text-xs text-slate-700 hover:bg-slate-50 px-1.5 py-1 rounded-lg cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={visibleCols.has(col.key)}
                        onChange={() => toggleColumn(col.key)}
                        className="rounded border-slate-300 text-blue-600"
                      />
                      <span className="truncate font-mono text-[11px]">{col.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <select
            value={pageSize}
            onChange={e => setPageSize(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-white outline-none cursor-pointer"
          >
            <option value={50}>50 / pág</option>
            <option value={100}>100 / pág</option>
            <option value={250}>250 / pág</option>
            <option value={500}>500 / pág</option>
          </select>
        </div>
      </div>

      {/* TABELA COM TODAS AS 45 COLUNAS */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-16 flex flex-col items-center justify-center gap-3 text-slate-500">
            <Loader2 size={28} className="animate-spin text-blue-600" />
            <span className="text-xs font-semibold">Carregando base Check in Expedição...</span>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-16 flex flex-col items-center justify-center gap-2 text-center">
            <Database size={32} className="text-slate-300" />
            <p className="text-sm font-bold text-slate-700">
              {allRows.length === 0
                ? 'Nenhum dado carregado ainda'
                : 'Nenhum registro encontrado para os filtros aplicados'}
            </p>
            <p className="text-xs text-slate-400 max-w-md">
              {allRows.length === 0
                ? 'Selecione a faixa de datas acima (padrão: hoje até amanhã) e clique em "Atualizar do WIS" para consultar o banco WIS50.'
                : 'Tente limpar a busca ou alterar os filtros de Situação, Modal Frete ou Posto.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto max-h-[66vh] overflow-y-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-900 text-white">
                  <tr>
                    <th className="px-2.5 py-2 text-center font-bold text-[10px] border-r border-slate-700/70 whitespace-nowrap">
                      #
                    </th>
                    {activeColumns.map(col => (
                      <th
                        key={col.key}
                        onClick={() => toggleSort(col.key)}
                        className={`px-2.5 py-2 font-bold text-[10px] border-r border-slate-700/70 whitespace-nowrap cursor-pointer hover:bg-slate-800 select-none ${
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
                            size={10}
                            className={sortCol === col.key ? 'text-amber-400' : 'text-slate-500'}
                          />
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedRows.map((row, idx) => {
                    const rowIndex = (safePage - 1) * pageSize + idx + 1
                    return (
                      <tr
                        key={rowIndex}
                        className="hover:bg-blue-50/50 transition-colors odd:bg-white even:bg-slate-50/40"
                      >
                        <td className="px-2.5 py-1.5 text-center text-[10px] font-mono text-slate-400 border-r border-slate-100 whitespace-nowrap">
                          {rowIndex}
                        </td>
                        {activeColumns.map(col => (
                          <td
                            key={col.key}
                            className={`px-2.5 py-1.5 border-r border-slate-100 whitespace-nowrap text-slate-700 ${
                              col.align === 'right'
                                ? 'text-right font-mono'
                                : col.align === 'center'
                                  ? 'text-center'
                                  : 'text-left max-w-[260px] truncate'
                            }`}
                            title={String(row[col.key] ?? '')}
                          >
                            {formatCellValue(row[col.key], col.type)}
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* PAGINAÇÃO */}
            <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 flex-wrap text-xs">
              <span className="text-slate-500 font-medium">
                Mostrando{' '}
                <strong className="text-slate-800">
                  {((safePage - 1) * pageSize + 1).toLocaleString('pt-BR')}
                </strong>{' '}
                a{' '}
                <strong className="text-slate-800">
                  {Math.min(safePage * pageSize, filteredRows.length).toLocaleString('pt-BR')}
                </strong>{' '}
                de <strong className="text-slate-800">{filteredRows.length.toLocaleString('pt-BR')}</strong>{' '}
                registros
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft size={13} />
                  Anterior
                </button>
                <span className="px-2.5 py-1 font-bold text-slate-700">
                  Página {safePage} de {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 font-bold flex items-center gap-1 cursor-pointer"
                >
                  Próxima
                  <ChevronRight size={13} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

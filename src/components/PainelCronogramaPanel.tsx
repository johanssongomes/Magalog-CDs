import React, { useState, useEffect, useMemo, useCallback } from 'react'
import {
  RefreshCw,
  Search,
  Maximize2,
  Minimize2,
  ExternalLink,
  AlertCircle,
  Loader2,
  CalendarDays,
  Download,
  X,
  ClipboardList,
} from 'lucide-react'
import * as XLSX from 'xlsx'
import {
  fetchGradeCronograma,
  getGradeCronogramaCache,
  type GradeCronogramaData,
  type GradeCronogramaRow,
} from '../lib/pcpCargaService'

function getStatusBadgeStyle(statusRaw: string): string {
  const s = (statusRaw || '').trim().toUpperCase()
  if (!s) return 'bg-slate-100 text-slate-600'
  if (s.includes('PENDENTE') || s.startsWith('1.')) return 'bg-red-600 text-white'
  if (s.includes('SEPARAÇÃO') || s.includes('SEPARACAO') || s.startsWith('2.')) return 'bg-[#1a73e8] text-white'
  if (s.includes('SEPARADO') || s.startsWith('3.')) return 'bg-amber-500 text-white'
  if (s.includes('LIB. TRANSP') || s.startsWith('5.')) return 'bg-yellow-400 text-slate-950'
  if (s.includes('VAL.') || s.includes('MAGALU') || s.startsWith('4.') || s.startsWith('6.')) return 'bg-purple-700 text-white'
  if (s.includes('CONFER')) return 'bg-cyan-600 text-white'
  if (s.includes('CARREG') || s.startsWith('7.') || s.startsWith('8.')) return 'bg-indigo-600 text-white'
  if (s.includes('LIBERADO') || s.includes('EXPEDIDO') || s.includes('FINALIZADO') || s.startsWith('11.')) {
    return 'bg-emerald-600 text-white'
  }
  return 'bg-slate-700 text-white'
}

function isRowDocado(docado: string): boolean {
  const s = (docado || '').trim().toUpperCase()
  if (!s) return false
  if (s.includes('NÃO') || s.includes('NAO')) return false
  return s.includes('DOCADO')
}

function isThirdShiftLateDeparture(turno: string, hsSaida: string): boolean {
  if (!String(turno || '').trim().startsWith('3')) return false
  const m = String(hsSaida || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  if (!m) return false
  const hh = Number(m[1])
  const mm = Number(m[2])
  const ss = Number(m[3] || 0)
  return hh * 3600 + mm * 60 + ss > 10 * 3600
}

function formatNumber(n: number, dec = 0): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })
}

function formatCurrency(n: number): string {
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function pickDefaultDate(dates: string[]): string {
  if (!dates || dates.length === 0) return 'ALL'
  const now = new Date()
  const todayStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`
  if (dates.includes(todayStr)) return todayStr
  const tomorrow = new Date(now.getTime() + 86400000)
  const tomorrowStr = `${String(tomorrow.getDate()).padStart(2, '0')}/${String(tomorrow.getMonth() + 1).padStart(2, '0')}/${tomorrow.getFullYear()}`
  if (dates.includes(tomorrowStr)) return tomorrowStr
  return dates[dates.length - 1]
}

export const PainelCronogramaPanel: React.FC = () => {
  const [data, setData] = useState<GradeCronogramaData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)

  // Filtros
  const [selectedDate, setSelectedDate] = useState<string>('ALL')
  const [selectedTurno, setSelectedTurno] = useState<string>('ALL')
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL')
  const [selectedTransportador, setSelectedTransportador] = useState<string>('ALL')
  const [selectedDocado, setSelectedDocado] = useState<'ALL' | 'DOCADO' | 'NAO_DOCADO'>('ALL')
  const [searchTerm, setSearchTerm] = useState('')
  const [sortCol, setSortCol] = useState<keyof GradeCronogramaRow>('faixaCarreg')
  const [sortAsc, setSortAsc] = useState(true)

  const loadFromServer = useCallback(async (silentIfCached = false) => {
    setLoading(true)
    if (!silentIfCached) setError(null)
    let res = await fetchGradeCronograma()
    // Retry automático único se o Google Sheets oscilar pontualmente
    if (!res.success && !silentIfCached) {
      await new Promise(r => setTimeout(r, 1200))
      res = await fetchGradeCronograma()
    }
    setLoading(false)
    if (res.success && res.data) {
      setData(res.data)
      setError(null)
      setSelectedDate(prev => {
        if (prev !== 'ALL' && res.data!.dates.includes(prev)) return prev
        return pickDefaultDate(res.data!.dates)
      })
    } else if (res.error && !silentIfCached) {
      setError(res.error)
    }
  }, [])

  useEffect(() => {
    let active = true
    ;(async () => {
      const cached = await getGradeCronogramaCache()
      if (!active) return
      if (cached && cached.rows.length > 0) {
        setData(cached)
        setSelectedDate(pickDefaultDate(cached.dates))
        // Atualiza em segundo plano para trazer os dados mais recentes da planilha
        loadFromServer(true)
      } else {
        loadFromServer(false)
      }
    })()
    return () => {
      active = false
    }
  }, [loadFromServer])

  const rowsForDate = useMemo(() => {
    const all = data?.rows || []
    if (selectedDate === 'ALL') return all
    return all.filter(r => r.data === selectedDate)
  }, [data, selectedDate])

  const uniqueTurnos = useMemo(
    () => Array.from(new Set(rowsForDate.map(r => r.turno).filter(Boolean))).sort(),
    [rowsForDate]
  )

  const uniqueTransportadores = useMemo(
    () => Array.from(new Set(rowsForDate.map(r => r.transportador).filter(Boolean))).sort(),
    [rowsForDate]
  )

  const statusCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of rowsForDate) {
      const st = r.status || 'SEM STATUS'
      map.set(st, (map.get(st) || 0) + 1)
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], 'pt-BR', { numeric: true }))
  }, [rowsForDate])

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    const list = rowsForDate.filter(r => {
      if (selectedTurno !== 'ALL' && r.turno !== selectedTurno) return false
      if (selectedStatus !== 'ALL' && (r.status || 'SEM STATUS') !== selectedStatus) return false
      if (selectedTransportador !== 'ALL' && r.transportador !== selectedTransportador) return false
      if (selectedDocado === 'DOCADO' && !isRowDocado(r.docado)) return false
      if (selectedDocado === 'NAO_DOCADO' && isRowDocado(r.docado)) return false
      if (q) {
        const hay = `${r.idCarga} ${r.rota} ${r.transportador} ${r.motorista} ${r.placa} ${r.docado} ${r.status}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    return [...list].sort((a, b) => {
      const va = a[sortCol]
      const vb = b[sortCol]
      let cmp = 0
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = va - vb
      } else {
        cmp = String(va || '').localeCompare(String(vb || ''), 'pt-BR', { numeric: true })
      }
      return sortAsc ? cmp : -cmp
    })
  }, [rowsForDate, selectedTurno, selectedStatus, selectedTransportador, selectedDocado, searchTerm, sortCol, sortAsc])

  const totals = useMemo(() => {
    let pedidos = 0
    let pecas = 0
    let cubTotal = 0
    let peso = 0
    let valorTotal = 0
    let pecasNDocado = 0
    let docadas = 0
    for (const r of filteredRows) {
      pedidos += r.pedidos
      pecas += r.pecas
      cubTotal += r.cubTotal
      peso += r.peso
      valorTotal += r.valorTotal
      pecasNDocado += r.pecasNDocado
      if (isRowDocado(r.docado)) docadas++
    }
    return {
      cargas: filteredRows.length,
      pedidos,
      pecas,
      cubTotal,
      peso,
      valorTotal,
      pecasNDocado,
      docadas,
      naoDocadas: filteredRows.length - docadas,
    }
  }, [filteredRows])

  const handleSort = (col: keyof GradeCronogramaRow) => {
    if (sortCol === col) {
      setSortAsc(prev => !prev)
    } else {
      setSortCol(col)
      setSortAsc(true)
    }
  }

  const handleExportExcel = () => {
    if (filteredRows.length === 0) return
    const exportRows = filteredRows.map(r => ({
      DATA: r.data,
      IDCARGA: r.idCarga,
      TURNO: r.turno,
      'FAIXA DE CARREG.': r.faixaCarreg,
      ROTA: r.rota,
      'TOTAL DE PEDIDOS': r.pedidos,
      'TOTAL DE PEÇAS': r.pecas,
      'CUB. TOTAL': Number(r.cubTotal.toFixed(2)),
      PESO: Number(r.peso.toFixed(2)),
      'VALOR TOTAL': Number(r.valorTotal.toFixed(2)),
      'OCUPAÇÃO (%)': Number(r.ocupacao.toFixed(2)),
      'CUB. CARRO': r.cubCarro || '',
      PLACA: r.placa,
      TIPO: r.tipo,
      MOTORISTA: r.motorista,
      TRANSPORTADOR: r.transportador,
      DOCADO: r.docado,
      'PEÇAS N DOCADO': r.pecasNDocado,
      STATUS: r.status,
      'DATA SAÍDA': r.dataSaida,
      'HS SAÍDA': r.hsSaida,
    }))
    const ws = XLSX.utils.json_to_sheet(exportRows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Cronograma')
    const dateTag = selectedDate === 'ALL' ? 'todas_datas' : selectedDate.replace(/\//g, '-')
    XLSX.writeFile(wb, `Painel_Cronograma_${dateTag}.xlsx`)
  }

  const renderSortIcon = (col: keyof GradeCronogramaRow) => (
    <span className="ml-0.5 text-[8px] opacity-75">
      {sortCol === col ? (sortAsc ? '▲' : '▼') : '↕'}
    </span>
  )

  const content = (
    <div className={`bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden flex flex-col ${isFullscreen ? 'h-full' : ''}`}>
      {/* CABEÇALHO PRINCIPAL */}
      <div className="px-3.5 py-2.5 bg-[#0e3b66] text-white flex items-center justify-between gap-2 flex-wrap border-b border-[#0a2c4d]">
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="flex items-center gap-1.5">
            <ClipboardList size={15} className="text-sky-300 shrink-0" />
            <span className="text-[11px] font-black tracking-wide uppercase">
              Painel do Cronograma — Grade de Produção
            </span>
          </div>

          {/* Seletor de Data em destaque amarelo (igual célula A1 da planilha) */}
          <div className="flex items-center gap-1 bg-yellow-300 text-slate-950 px-2 py-0.5 rounded-md font-black text-xs shadow-xs">
            <CalendarDays size={12} />
            <select
              value={selectedDate}
              onChange={e => setSelectedDate(e.target.value)}
              className="bg-transparent font-black text-xs text-slate-950 focus:outline-none cursor-pointer"
              title="Selecionar data do cronograma"
            >
              <option value="ALL">Todas as datas ({data?.dates.length || 0})</option>
              {(data?.dates || []).map(d => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          {data?.updated_at && (
            <span className="text-[10px] text-sky-200/80 font-medium">
              Atualizado: {data.updated_at}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(data?.sheetUrls && data.sheetUrls.length > 1
            ? data.sheetUrls
            : data?.sheetUrl
              ? [data.sheetUrl]
              : []
          ).map((url, idx, arr) => (
            <a
              key={`${url}-${idx}`}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-sky-100 text-[10.5px] font-bold transition-colors"
              title={`Abrir planilha da Grade ${idx + 1} no Google Sheets`}
            >
              <ExternalLink size={11} />
              {arr.length > 1 ? `Planilha ${idx + 1}` : 'Planilha'}
            </a>
          ))}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredRows.length === 0}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-[10.5px] font-bold transition-colors cursor-pointer"
            title="Exportar cronograma filtrado para Excel"
          >
            <Download size={11} />
            Excel
          </button>
          <button
            type="button"
            onClick={() => loadFromServer(false)}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-white text-[10.5px] font-bold transition-colors cursor-pointer"
          >
            {loading ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
            {loading ? 'Atualizando...' : 'Atualizar'}
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen(prev => !prev)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[10.5px] font-bold transition-colors cursor-pointer"
            title={isFullscreen ? 'Sair da tela cheia' : 'Expandir em tela cheia'}
          >
            {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            {isFullscreen ? 'Fechar' : 'Tela Cheia'}
          </button>
        </div>
      </div>

      {/* BARRA DE KPIs + STATUS PILLS */}
      <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2">
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          <div className="bg-white rounded-lg border border-slate-200 px-2.5 py-1.5">
            <div className="text-[9px] font-bold uppercase text-slate-400">Cargas</div>
            <div className="text-sm font-black text-slate-900">{formatNumber(totals.cargas)}</div>
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2.5 py-1.5">
            <div className="text-[9px] font-bold uppercase text-slate-400">Pedidos</div>
            <div className="text-sm font-black text-slate-900">{formatNumber(totals.pedidos)}</div>
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2.5 py-1.5">
            <div className="text-[9px] font-bold uppercase text-slate-400">Peças</div>
            <div className="text-sm font-black text-slate-900">{formatNumber(totals.pecas)}</div>
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2.5 py-1.5">
            <div className="text-[9px] font-bold uppercase text-slate-400">Cub. Total</div>
            <div className="text-sm font-black text-blue-700">{formatNumber(totals.cubTotal, 1)} m³</div>
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2.5 py-1.5">
            <div className="text-[9px] font-bold uppercase text-slate-400">Peso Total</div>
            <div className="text-sm font-black text-slate-800">{formatNumber(totals.peso, 0)} kg</div>
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2.5 py-1.5">
            <div className="text-[9px] font-bold uppercase text-slate-400">Valor Total</div>
            <div className="text-sm font-black text-emerald-700">{formatCurrency(totals.valorTotal)}</div>
          </div>
          <div className="bg-white rounded-lg border border-slate-200 px-2.5 py-1.5">
            <div className="text-[9px] font-bold uppercase text-slate-400">Docagem</div>
            <div className="text-xs font-black flex items-center gap-1.5 mt-0.5">
              <span className="text-emerald-700">{totals.docadas} OK</span>
              <span className="text-slate-300">/</span>
              <span className={totals.naoDocadas > 0 ? 'text-red-600' : 'text-slate-400'}>
                {totals.naoDocadas} Pend.
              </span>
            </div>
          </div>
        </div>

        {/* Filtros + Pills de Status */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Buscar carga, rota, placa, motorista..."
              className="w-full pl-8 pr-7 py-1 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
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

          <select
            value={selectedTurno}
            onChange={e => setSelectedTurno(e.target.value)}
            className="px-2 py-1 text-xs font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
          >
            <option value="ALL">Turno: Todos</option>
            {uniqueTurnos.map(t => (
              <option key={t} value={t}>
                Turno {t}
              </option>
            ))}
          </select>

          <select
            value={selectedTransportador}
            onChange={e => setSelectedTransportador(e.target.value)}
            className="px-2 py-1 text-xs font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500 max-w-[190px]"
          >
            <option value="ALL">Transportador: Todos</option>
            {uniqueTransportadores.map(t => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={selectedDocado}
            onChange={e => setSelectedDocado(e.target.value as any)}
            className="px-2 py-1 text-xs font-semibold bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
          >
            <option value="ALL">Docagem: Todos</option>
            <option value="DOCADO">Somente Docado</option>
            <option value="NAO_DOCADO">Somente Não Docado</option>
          </select>

          {/* Pills clicáveis de Status */}
          <div className="flex items-center gap-1 flex-wrap ml-auto">
            <button
              type="button"
              onClick={() => setSelectedStatus('ALL')}
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-all cursor-pointer ${
                selectedStatus === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
              }`}
            >
              Todos ({rowsForDate.length})
            </button>
            {statusCounts.map(([st, cnt]) => {
              const active = selectedStatus === st
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setSelectedStatus(prev => (prev === st ? 'ALL' : st))}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                    active
                      ? `${getStatusBadgeStyle(st)} ring-2 ring-offset-1 ring-slate-900`
                      : `${getStatusBadgeStyle(st)} opacity-85 hover:opacity-100`
                  }`}
                >
                  {st} ({cnt})
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* ERRO */}
      {error && (
        <div className="m-3 p-3 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-800">
          <AlertCircle size={15} className="text-red-600 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Não foi possível atualizar o Cronograma da Grade</div>
            <div className="text-red-700 mt-0.5">{error}</div>
          </div>
        </div>
      )}

      {/* TABELA DO CRONOGRAMA (COMPACTA SEM BARRA DE ROLAGEM INTERNA) */}
      <div className={isFullscreen ? 'flex-1 overflow-auto' : 'w-full overflow-x-auto'}>
        {loading && (!data || data.rows.length === 0) ? (
          <div className="p-10 flex flex-col items-center justify-center gap-2 text-slate-500">
            <Loader2 size={24} className="animate-spin text-blue-600" />
            <span className="text-xs font-bold">Carregando Painel do Cronograma da planilha da Grade...</span>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            Nenhuma carga encontrada para os filtros selecionados.
          </div>
        ) : (
          <table className="w-full table-auto border-collapse text-[10px]">
            <thead className="sticky top-0 z-20 shadow-xs">
              {/* LINHA 1: GRUPOS (PCP | TRANSPORTE | MESÁRIO | INFORMAÇÕES) */}
              <tr className="text-[9.5px] font-black uppercase tracking-wider text-center">
                {selectedDate === 'ALL' && (
                  <th className="bg-yellow-300 text-slate-950 py-1 px-1 border-r border-slate-300">
                    DATA
                  </th>
                )}
                <th colSpan={9} className="bg-[#cfe2f3] text-[#0e3b66] py-1 px-1 border-r border-slate-300">
                  PCP
                </th>
                <th colSpan={6} className="bg-[#d9d2e9] text-[#351c75] py-1 px-1 border-r border-slate-300">
                  TRANSPORTE
                </th>
                <th colSpan={1} className="bg-[#d9ead3] text-[#274e13] py-1 px-1 border-r border-slate-300">
                  MESÁRIO
                </th>
                <th colSpan={4} className="bg-[#0e3b66] text-white py-1 px-1">
                  INFORMAÇÕES
                </th>
              </tr>

              {/* LINHA 2: COLUNAS COMPACTAS */}
              <tr className="bg-[#0f3460] text-white text-[8.5px] font-extrabold uppercase tracking-tight leading-tight select-none">
                {selectedDate === 'ALL' && (
                  <th onClick={() => handleSort('data')} className="py-1.5 px-1 text-center border-r border-white/15 cursor-pointer hover:bg-white/10">
                    DATA{renderSortIcon('data')}
                  </th>
                )}
                <th onClick={() => handleSort('idCarga')} className="py-1.5 px-1 text-center border-r border-white/15 cursor-pointer hover:bg-white/10">
                  IDCARGA{renderSortIcon('idCarga')}
                </th>
                <th onClick={() => handleSort('turno')} className="py-1.5 px-1 text-center border-r border-white/15 cursor-pointer hover:bg-white/10">
                  TURNO{renderSortIcon('turno')}
                </th>
                <th onClick={() => handleSort('faixaCarreg')} className="py-1.5 px-1 text-center border-r border-white/15 cursor-pointer hover:bg-white/10">
                  FAIXA<br />CARREG.{renderSortIcon('faixaCarreg')}
                </th>
                <th onClick={() => handleSort('rota')} className="py-1.5 px-1.5 text-left border-r border-white/15 cursor-pointer hover:bg-white/10">
                  ROTA{renderSortIcon('rota')}
                </th>
                <th onClick={() => handleSort('pedidos')} className="py-1.5 px-1 text-center border-r border-white/15 cursor-pointer hover:bg-white/10">
                  PED.{renderSortIcon('pedidos')}
                </th>
                <th onClick={() => handleSort('pecas')} className="py-1.5 px-1 text-center border-r border-white/15 cursor-pointer hover:bg-white/10">
                  PÇS{renderSortIcon('pecas')}
                </th>
                <th onClick={() => handleSort('cubTotal')} className="py-1.5 px-1 text-right border-r border-white/15 cursor-pointer hover:bg-white/10">
                  CUB.<br />TOTAL{renderSortIcon('cubTotal')}
                </th>
                <th onClick={() => handleSort('peso')} className="py-1.5 px-1 text-right border-r border-white/15 cursor-pointer hover:bg-white/10">
                  PESO{renderSortIcon('peso')}
                </th>
                <th onClick={() => handleSort('valorTotal')} className="py-1.5 px-1 text-right border-r border-white/25 cursor-pointer hover:bg-white/10">
                  VALOR<br />TOTAL{renderSortIcon('valorTotal')}
                </th>

                <th onClick={() => handleSort('ocupacao')} className="py-1.5 px-1 text-right border-r border-white/15 cursor-pointer hover:bg-white/10">
                  OCUP.<br />%{renderSortIcon('ocupacao')}
                </th>
                <th onClick={() => handleSort('cubCarro')} className="py-1.5 px-1 text-right border-r border-white/15 cursor-pointer hover:bg-white/10">
                  CUB.<br />CARRO{renderSortIcon('cubCarro')}
                </th>
                <th onClick={() => handleSort('placa')} className="py-1.5 px-1 text-center border-r border-white/15 cursor-pointer hover:bg-white/10">
                  PLACA{renderSortIcon('placa')}
                </th>
                <th onClick={() => handleSort('tipo')} className="py-1.5 px-1 text-center border-r border-white/15 cursor-pointer hover:bg-white/10">
                  TIPO{renderSortIcon('tipo')}
                </th>
                <th onClick={() => handleSort('motorista')} className="py-1.5 px-1 text-left border-r border-white/15 cursor-pointer hover:bg-white/10">
                  MOTORISTA{renderSortIcon('motorista')}
                </th>
                <th onClick={() => handleSort('transportador')} className="py-1.5 px-1 text-left border-r border-white/25 cursor-pointer hover:bg-white/10">
                  TRANSP.{renderSortIcon('transportador')}
                </th>

                <th onClick={() => handleSort('docado')} className="py-1.5 px-1 text-center bg-[#38761d] border-r border-white/25 cursor-pointer hover:brightness-110">
                  DOCADO{renderSortIcon('docado')}
                </th>

                <th onClick={() => handleSort('pecasNDocado')} className="py-1.5 px-1 text-center bg-[#38761d] border-r border-white/15 cursor-pointer hover:brightness-110">
                  PÇS N<br />DOC.{renderSortIcon('pecasNDocado')}
                </th>
                <th onClick={() => handleSort('status')} className="py-1.5 px-1.5 text-center bg-[#595959] border-r border-white/15 cursor-pointer hover:brightness-110">
                  STATUS{renderSortIcon('status')}
                </th>
                <th onClick={() => handleSort('dataSaida')} className="py-1.5 px-1 text-center bg-[#595959] border-r border-white/15 cursor-pointer hover:bg-white/10">
                  DATA<br />SAÍDA{renderSortIcon('dataSaida')}
                </th>
                <th onClick={() => handleSort('hsSaida')} className="py-1.5 px-1 text-center bg-[#595959] cursor-pointer hover:bg-white/10">
                  HS<br />SAÍDA{renderSortIcon('hsSaida')}
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200/80 whitespace-nowrap">
              {filteredRows.map((r, idx) => {
                const docOk = isRowDocado(r.docado)
                return (
                  <tr
                    key={`${r.data}_${r.idCarga}_${r.rota}_${idx}`}
                    className="hover:bg-blue-50/60 transition-colors"
                  >
                    {selectedDate === 'ALL' && (
                      <td className="py-1 px-1 text-center font-mono text-[9.5px] font-bold text-slate-700 border-r border-slate-200 bg-yellow-50/40">
                        {r.data.slice(0, 5)}
                      </td>
                    )}
                    <td className="py-1 px-1 text-center font-mono font-bold text-slate-900 border-r border-slate-100">
                      {r.idCarga || '—'}
                    </td>
                    <td className="py-1 px-1 text-center font-bold text-slate-700 border-r border-slate-100">
                      {r.turno || '—'}
                    </td>
                    <td className="py-1 px-1 text-center font-mono font-semibold text-slate-700 border-r border-slate-100">
                      {r.faixaCarreg ? r.faixaCarreg.slice(0, 5) : '—'}
                    </td>
                    <td className="py-1 px-1.5 font-bold text-slate-900 border-r border-slate-100 max-w-[155px] truncate" title={r.rota}>
                      {r.rota || '—'}
                    </td>
                    <td className="py-1 px-1 text-center font-bold text-slate-800 border-r border-slate-100">
                      {formatNumber(r.pedidos)}
                    </td>
                    <td className="py-1 px-1 text-center font-bold text-slate-800 border-r border-slate-100">
                      {formatNumber(r.pecas)}
                    </td>
                    <td className="py-1 px-1 text-right font-mono font-bold text-slate-800 border-r border-slate-100">
                      {formatNumber(r.cubTotal, 1)}
                    </td>
                    <td className="py-1 px-1 text-right font-mono text-slate-700 border-r border-slate-100">
                      {formatNumber(r.peso, 0)}
                    </td>
                    <td className="py-1 px-1 text-right font-mono font-semibold text-slate-800 border-r border-slate-200">
                      {formatCurrency(r.valorTotal)}
                    </td>

                    <td className="py-1 px-1 text-right font-mono text-slate-500 border-r border-slate-100">
                      {formatNumber(r.ocupacao, 1)}%
                    </td>
                    <td className="py-1 px-1 text-right font-mono text-slate-600 border-r border-slate-100">
                      {r.cubCarro > 0 ? formatNumber(r.cubCarro, 1) : ''}
                    </td>
                    <td className="py-1 px-1 text-center font-mono font-bold text-slate-800 border-r border-slate-100">
                      {r.placa}
                    </td>
                    <td className="py-1 px-1 text-center text-slate-700 border-r border-slate-100 max-w-[65px] truncate" title={r.tipo}>
                      {r.tipo}
                    </td>
                    <td className="py-1 px-1 font-semibold text-slate-800 border-r border-slate-100 max-w-[95px] truncate" title={r.motorista}>
                      {r.motorista}
                    </td>
                    <td className="py-1 px-1 font-bold text-slate-900 border-r border-slate-200 max-w-[110px] truncate" title={r.transportador}>
                      {r.transportador}
                    </td>

                    <td
                      className={`py-1 px-1 text-center font-bold border-r border-slate-200 ${
                        docOk
                          ? 'bg-[#d9ead3] text-[#1e4620]'
                          : 'bg-[#f4cccc] text-[#990000]'
                      }`}
                    >
                      {r.docado || '—'}
                    </td>

                    <td
                      className={`py-1 px-1 text-center font-mono font-black border-r border-slate-200 ${
                        r.pecasNDocado > 0
                          ? 'bg-red-100 text-red-700'
                          : 'bg-slate-100/70 text-slate-600'
                      }`}
                    >
                      {formatNumber(r.pecasNDocado)}
                    </td>
                    <td className="py-0.5 px-1 text-center border-r border-slate-200">
                      <span
                        className={`inline-block w-full px-1.5 py-0.5 rounded font-black text-[9px] tracking-tight ${getStatusBadgeStyle(r.status)}`}
                      >
                        {r.status || '—'}
                      </span>
                    </td>
                    <td className="py-1 px-1 text-center font-mono text-slate-700 border-r border-slate-100 bg-slate-50/80">
                      {r.dataSaida}
                    </td>
                    <td
                      className={`py-1 px-1 text-center font-mono ${
                        isThirdShiftLateDeparture(r.turno, r.hsSaida)
                          ? 'bg-red-600 text-white font-black'
                          : 'text-slate-700 bg-slate-50/80'
                      }`}
                      title={
                        isThirdShiftLateDeparture(r.turno, r.hsSaida)
                          ? 'Saída do 3º turno após 10:00'
                          : undefined
                      }
                    >
                      {r.hsSaida}
                    </td>
                  </tr>
                )
              })}
            </tbody>

            <tfoot>
              <tr className="bg-[#0e3b66] text-white font-black text-[10px]">
                <td colSpan={selectedDate === 'ALL' ? 5 : 4} className="py-1.5 px-2 text-left uppercase tracking-wide border-r border-white/15">
                  Total Geral ({totals.cargas} cargas)
                </td>
                <td className="py-1.5 px-1 text-center border-r border-white/15">{formatNumber(totals.pedidos)}</td>
                <td className="py-1.5 px-1 text-center border-r border-white/15">{formatNumber(totals.pecas)}</td>
                <td className="py-1.5 px-1 text-right font-mono border-r border-white/15">{formatNumber(totals.cubTotal, 1)}</td>
                <td className="py-1.5 px-1 text-right font-mono border-r border-white/15">{formatNumber(totals.peso, 0)}</td>
                <td className="py-1.5 px-1 text-right font-mono border-r border-white/25">{formatCurrency(totals.valorTotal)}</td>
                <td colSpan={7} className="py-1.5 px-1.5 text-center text-sky-200 text-[9.5px] border-r border-white/25">
                  Docadas: {totals.docadas} · Não Docadas: {totals.naoDocadas}
                </td>
                <td className="py-1.5 px-1 text-center font-mono border-r border-white/15">{formatNumber(totals.pecasNDocado)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </div>
  )

  if (isFullscreen) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs p-3 sm:p-5 flex flex-col">
        {content}
      </div>
    )
  }

  return content
}

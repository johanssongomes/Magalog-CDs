import React, { useState, useEffect, useMemo, useCallback } from 'react'
import * as XLSX from 'xlsx'
import {
  Users,
  RefreshCw,
  Download,
  Maximize2,
  Minimize2,
  Search,
  Loader2,
  Database,
  X,
  Trophy,
  ArrowUpDown,
  Box,
  Layers,
  Clock,
  Sun,
  Moon,
} from 'lucide-react'
import {
  fetchCheckInExpedicaoDataset,
  type CheckInExpedicaoDataset,
} from '../lib/checkInExpedicaoService'

type MetricView = 'ambos' | 'cubagem' | 'pecas'
type RankBy = 'cubagem' | 'pecas'

interface DayMetric {
  cubagem: number
  pecas: number
}

interface FuncionarioRow {
  key: string
  codigo: string
  nome: string
  postos: string[]
  byDay: Record<string, DayMetric>
  activeDays: number
  totalCubagem: number
  totalPecas: number
  mediaCubagem: number
  mediaPecas: number
  shareCubagem: number
  sharePecas: number
  rank: number
}

interface CheckInExpedicaoSeparacaoSubpageProps {
  darkMode?: boolean
  onToggleDarkMode?: () => void
}

function extractIsoDay(raw: unknown): string {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  const mIso = s.match(/^(\d{4}-\d{2}-\d{2})/)
  if (mIso) return mIso[1]
  const mBr = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  if (mBr) return `${mBr[3]}-${mBr[2]}-${mBr[1]}`
  return ''
}

function formatDayShort(isoDay: string): string {
  const m = isoDay.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return isoDay
  return `${m[3]}/${m[2]}`
}

function formatUpdatedAtBR(iso?: string): string {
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

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('pt-BR')
}

function fmtDec(n: number, dec = 1): string {
  return n.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })
}

export const CheckInExpedicaoSeparacaoSubpage: React.FC<CheckInExpedicaoSeparacaoSubpageProps> = ({
  darkMode = false,
  onToggleDarkMode,
}) => {
  const isDark = Boolean(darkMode)
  const [dataset, setDataset] = useState<CheckInExpedicaoDataset | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [refreshing, setRefreshing] = useState<boolean>(false)
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false)

  // Controles de visão e filtros
  const [metricView, setMetricView] = useState<MetricView>('ambos')
  const [rankBy, setRankBy] = useState<RankBy>('cubagem')
  const [selectedDay, setSelectedDay] = useState<string>('ALL')
  const [selectedPosto, setSelectedPosto] = useState<string>('ALL')
  const [searchTerm, setSearchTerm] = useState<string>('')
  const [sortCol, setSortCol] = useState<string>('rank')
  const [sortAsc, setSortAsc] = useState<boolean>(true)

  const loadData = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true)
    else setLoading(true)
    try {
      const data = await fetchCheckInExpedicaoDataset(forceRefresh)
      setDataset(data)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadData(false)
  }, [loadData])

  // Extrai todas as datas e postos disponíveis com separação realizada
  const { allDays, allPostos } = useMemo(() => {
    const rawRows = dataset?.rows || []
    const daysSet = new Set<string>()
    const postosSet = new Set<string>()
    for (const r of rawRows) {
      const qtSep = Number(r.QT_SEPARADO || 0) || 0
      if (qtSep <= 0) continue
      const day = extractIsoDay(r.DT_SEPARACAO)
      if (day) daysSet.add(day)
      const posto = String(r.DS_POSTO ?? '').trim()
      if (posto) postosSet.add(posto)
    }
    return {
      allDays: Array.from(daysSet).sort(),
      allPostos: Array.from(postosSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    }
  }, [dataset])

  const visibleDays = useMemo(
    () => (selectedDay === 'ALL' ? allDays : allDays.filter(d => d === selectedDay)),
    [allDays, selectedDay]
  )

  // Consolidação por funcionário × dia
  const { rankedRows, grandTotals } = useMemo(() => {
    const rawRows = dataset?.rows || []
    const funcMap = new Map<
      string,
      {
        codigo: string
        nome: string
        postos: Set<string>
        byDay: Record<string, DayMetric>
      }
    >()

    for (const r of rawRows) {
      const qtSep = Number(r.QT_SEPARADO || 0) || 0
      if (qtSep <= 0) continue

      const day = extractIsoDay(r.DT_SEPARACAO)
      if (!day) continue
      if (selectedDay !== 'ALL' && day !== selectedDay) continue

      const posto = String(r.DS_POSTO ?? '').trim()
      if (selectedPosto !== 'ALL' && posto !== selectedPosto) continue

      const cod = String(r.CD_FUNCIONARIO_2 || r.CD_FUNCIONARIO || '').trim().replace(/\.0+$/, '')
      const nomeRaw = String(r.NM_FUNCIONARIO ?? '').trim()
      const nome = nomeRaw || (cod ? `FUNCIONÁRIO ${cod}` : 'NÃO IDENTIFICADO')
      const key = cod ? `${cod}|${nome}` : nome

      let entry = funcMap.get(key)
      if (!entry) {
        entry = {
          codigo: cod || '-',
          nome,
          postos: new Set<string>(),
          byDay: {},
        }
        funcMap.set(key, entry)
      }
      if (posto) entry.postos.add(posto)

      const cub = Number(r.CUBAGEM || 0) || 0
      if (!entry.byDay[day]) entry.byDay[day] = { cubagem: 0, pecas: 0 }
      entry.byDay[day].cubagem += cub
      entry.byDay[day].pecas += qtSep
    }

    let totalCubAll = 0
    let totalPcsAll = 0
    const rows: FuncionarioRow[] = []

    for (const [key, entry] of funcMap.entries()) {
      let totalCubagem = 0
      let totalPecas = 0
      let activeDays = 0
      for (const d of visibleDays) {
        const m = entry.byDay[d]
        if (m && (m.pecas > 0 || m.cubagem > 0)) {
          activeDays++
          totalCubagem += m.cubagem
          totalPecas += m.pecas
        }
      }
      if (totalPecas <= 0 && totalCubagem <= 0) continue
      totalCubAll += totalCubagem
      totalPcsAll += totalPecas
      rows.push({
        key,
        codigo: entry.codigo,
        nome: entry.nome,
        postos: Array.from(entry.postos).sort(),
        byDay: entry.byDay,
        activeDays,
        totalCubagem,
        totalPecas,
        mediaCubagem: activeDays > 0 ? totalCubagem / activeDays : 0,
        mediaPecas: activeDays > 0 ? totalPecas / activeDays : 0,
        shareCubagem: 0,
        sharePecas: 0,
        rank: 0,
      })
    }

    for (const r of rows) {
      r.shareCubagem = totalCubAll > 0 ? (r.totalCubagem / totalCubAll) * 100 : 0
      r.sharePecas = totalPcsAll > 0 ? (r.totalPecas / totalPcsAll) * 100 : 0
    }

    // Atribui Rank oficial conforme métrica escolhida (Cubagem ou Peças)
    rows.sort((a, b) =>
      rankBy === 'cubagem'
        ? b.totalCubagem - a.totalCubagem || b.totalPecas - a.totalPecas
        : b.totalPecas - a.totalPecas || b.totalCubagem - a.totalCubagem
    )
    rows.forEach((r, idx) => {
      r.rank = idx + 1
    })

    // Filtro de busca (mantém o rank real do funcionário no CD!)
    const q = searchTerm.trim().toLowerCase()
    const filtered = q
      ? rows.filter(
          r =>
            r.nome.toLowerCase().includes(q) ||
            r.codigo.toLowerCase().includes(q) ||
            r.postos.some(p => p.toLowerCase().includes(q))
        )
      : [...rows]

    // Ordenação por coluna clicada
    const mult = sortAsc ? 1 : -1
    filtered.sort((a, b) => {
      if (sortCol === 'rank') return (a.rank - b.rank) * mult
      if (sortCol === 'nome') return a.nome.localeCompare(b.nome, 'pt-BR') * mult
      if (sortCol === 'activeDays') return (a.activeDays - b.activeDays) * mult
      if (sortCol === 'totalCubagem') return (a.totalCubagem - b.totalCubagem) * mult
      if (sortCol === 'mediaCubagem') return (a.mediaCubagem - b.mediaCubagem) * mult
      if (sortCol === 'totalPecas') return (a.totalPecas - b.totalPecas) * mult
      if (sortCol === 'mediaPecas') return (a.mediaPecas - b.mediaPecas) * mult
      if (sortCol === 'share') {
        const sa = rankBy === 'cubagem' ? a.shareCubagem : a.sharePecas
        const sb = rankBy === 'cubagem' ? b.shareCubagem : b.sharePecas
        return (sa - sb) * mult
      }
      if (sortCol.startsWith('day:')) {
        const d = sortCol.slice(4)
        const ma = a.byDay[d] || { cubagem: 0, pecas: 0 }
        const mb = b.byDay[d] || { cubagem: 0, pecas: 0 }
        const va = metricView === 'pecas' ? ma.pecas : ma.cubagem
        const vb = metricView === 'pecas' ? mb.pecas : mb.cubagem
        return (va - vb) * mult
      }
      return (a.rank - b.rank) * mult
    })

    // Totais dinâmicos das linhas visíveis (para KPIs e rodapé)
    const byDayTotals: Record<string, DayMetric> = {}
    let sumCub = 0
    let sumPcs = 0
    let sumFuncDays = 0
    for (const d of visibleDays) byDayTotals[d] = { cubagem: 0, pecas: 0 }
    for (const r of filtered) {
      sumCub += r.totalCubagem
      sumPcs += r.totalPecas
      sumFuncDays += r.activeDays
      for (const d of visibleDays) {
        const m = r.byDay[d]
        if (m) {
          byDayTotals[d].cubagem += m.cubagem
          byDayTotals[d].pecas += m.pecas
        }
      }
    }

    return {
      rankedRows: filtered,
      grandTotals: {
        funcionarios: filtered.length,
        totalCubagem: sumCub,
        totalPecas: sumPcs,
        mediaCubPorFuncDia: sumFuncDays > 0 ? sumCub / sumFuncDays : 0,
        mediaPcsPorFuncDia: sumFuncDays > 0 ? sumPcs / sumFuncDays : 0,
        byDay: byDayTotals,
        top1: rows[0] || null,
      },
    }
  }, [dataset, visibleDays, selectedDay, selectedPosto, rankBy, searchTerm, sortCol, sortAsc, metricView])

  const handleSort = (col: string) => {
    if (sortCol === col) setSortAsc(prev => !prev)
    else {
      setSortCol(col)
      setSortAsc(col === 'rank' || col === 'nome')
    }
  }

  const handleExportExcel = () => {
    if (rankedRows.length === 0) return
    const exportData = rankedRows.map(r => {
      const obj: Record<string, string | number> = {
        Rank: `${r.rank}º`,
        Código: r.codigo,
        Funcionário: r.nome,
        'Dias Ativos': r.activeDays,
      }
      for (const d of visibleDays) {
        const label = formatDayShort(d)
        const m = r.byDay[d] || { cubagem: 0, pecas: 0 }
        if (metricView === 'cubagem' || metricView === 'ambos') {
          obj[`${label} (m³)`] = Number(m.cubagem.toFixed(2))
        }
        if (metricView === 'pecas' || metricView === 'ambos') {
          obj[`${label} (Pçs)`] = Math.round(m.pecas)
        }
      }
      obj['Média/Dia (m³)'] = Number(r.mediaCubagem.toFixed(2))
      obj['Total (m³)'] = Number(r.totalCubagem.toFixed(2))
      obj['Média/Dia (Pçs)'] = Number(r.mediaPecas.toFixed(1))
      obj['Total (Pçs)'] = Math.round(r.totalPecas)
      obj['Share %'] = `${fmtDec(rankBy === 'cubagem' ? r.shareCubagem : r.sharePecas, 1)}%`
      return obj
    })
    const ws = XLSX.utils.json_to_sheet(exportData)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Separacao_Funcionarios')
    XLSX.writeFile(wb, `Separacao_Funcionarios_${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  const wrapperClass = isFullscreen
    ? `fixed inset-0 z-50 p-3 overflow-auto flex flex-col gap-3 ${isDark ? 'bg-[#070d18] text-slate-100' : 'bg-slate-100'}`
    : 'space-y-3'

  const cardBg = isDark ? 'bg-[#0f172a] border-slate-700/80' : 'bg-white border-slate-200'
  const cellBorder = isDark ? 'border-slate-700/75' : 'border-slate-200'

  const renderRankBadge = (rank: number) => {
    if (rank === 1) {
      return (
        <span className="inline-flex items-center justify-center gap-0.5 min-w-[34px] px-1.5 py-0.5 rounded-md bg-amber-400 text-slate-950 font-black text-[11px] shadow-2xs">
          <Trophy size={10} />
          1º
        </span>
      )
    }
    if (rank === 2) {
      return (
        <span className="inline-flex items-center justify-center min-w-[34px] px-1.5 py-0.5 rounded-md bg-slate-300 text-slate-900 font-black text-[11px]">
          2º
        </span>
      )
    }
    if (rank === 3) {
      return (
        <span className="inline-flex items-center justify-center min-w-[34px] px-1.5 py-0.5 rounded-md bg-orange-400/90 text-slate-950 font-black text-[11px]">
          3º
        </span>
      )
    }
    return (
      <span className={`font-mono font-bold text-[11px] ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
        {rank}º
      </span>
    )
  }

  return (
    <div className={wrapperClass}>
      {/* CABEÇALHO + CONTROLES */}
      <div className={`rounded-2xl border shadow-2xs overflow-hidden transition-colors ${cardBg}`}>
        <div className="h-1.5 bg-gradient-to-r from-indigo-500 via-sky-500 to-emerald-500" />
        <div className="p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white flex items-center justify-center shadow-sm shrink-0">
                <Users size={18} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className={`text-base font-black tracking-tight ${isDark ? 'text-white' : 'text-slate-900'}`}>
                    Mapeamento Diarizado — Separação por Funcionário
                  </h2>
                  {dataset?.manifest?.updated_at && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                        isDark
                          ? 'bg-sky-950/80 border-sky-700/70 text-sky-200'
                          : 'bg-sky-50 border-sky-200 text-sky-800'
                      }`}
                    >
                      <Clock size={10} />
                      Atualizado: {formatUpdatedAtBR(dataset.manifest.updated_at)}
                    </span>
                  )}
                </div>
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Produtividade diária em <strong>Cubagem (m³)</strong> e <strong>Peças</strong>, com média por dia trabalhado e ranking oficial
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {/* Alternância de Visão das Colunas Diárias */}
              <div
                className={`inline-flex rounded-xl p-0.5 border ${
                  isDark ? 'bg-[#0b1220] border-slate-700' : 'bg-slate-100 border-slate-200'
                }`}
              >
                {(
                  [
                    { id: 'ambos', label: 'm³ + Pçs' },
                    { id: 'cubagem', label: 'Só m³' },
                    { id: 'pecas', label: 'Só Peças' },
                  ] as Array<{ id: MetricView; label: string }>
                ).map(v => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setMetricView(v.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      metricView === v.id
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : isDark
                          ? 'text-slate-300 hover:text-white'
                          : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>

              {/* Alternância do Critério de Rank */}
              <div
                className={`inline-flex items-center rounded-xl p-0.5 border ${
                  isDark ? 'bg-[#0b1220] border-slate-700' : 'bg-slate-100 border-slate-200'
                }`}
              >
                <span className={`px-2 text-[10px] font-bold uppercase ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Rank:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRankBy('cubagem')
                    setSortCol('rank')
                    setSortAsc(true)
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    rankBy === 'cubagem'
                      ? 'bg-amber-500 text-slate-950'
                      : isDark
                        ? 'text-slate-300 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  m³
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRankBy('pecas')
                    setSortCol('rank')
                    setSortAsc(true)
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                    rankBy === 'pecas'
                      ? 'bg-amber-500 text-slate-950'
                      : isDark
                        ? 'text-slate-300 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Peças
                </button>
              </div>

              <button
                type="button"
                onClick={() => loadData(true)}
                disabled={refreshing}
                className="px-2.5 py-1.5 rounded-xl bg-[#1e4e79] hover:bg-[#163a5c] disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
                Recarregar
              </button>

              <button
                type="button"
                onClick={handleExportExcel}
                disabled={rankedRows.length === 0}
                className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Download size={12} />
                Excel
              </button>

              {isFullscreen && onToggleDarkMode && (
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className={`px-2 py-1.5 rounded-xl border text-[11px] font-bold flex items-center cursor-pointer ${
                    isDark
                      ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
                      : 'bg-slate-900 border-slate-800 text-white'
                  }`}
                >
                  {isDark ? <Sun size={12} /> : <Moon size={12} />}
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsFullscreen(v => !v)}
                className={`px-2 py-1.5 rounded-xl border text-[11px] font-bold flex items-center cursor-pointer ${
                  isDark
                    ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
                    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                }`}
                title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
              >
                {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
              </button>
            </div>
          </div>

          {/* CARDS KPI */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className={`rounded-xl border px-3 py-2 ${isDark ? 'bg-[#111c30] border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Separadores</div>
              <div className={`text-xl font-black tabular-nums ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {fmtInt(grandTotals.funcionarios)}
              </div>
            </div>
            <div className={`rounded-xl border px-3 py-2 ${isDark ? 'bg-[#111c30] border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Box size={10} /> Total Cubagem
              </div>
              <div className={`text-xl font-black tabular-nums ${isDark ? 'text-sky-300' : 'text-blue-700'}`}>
                {fmtDec(grandTotals.totalCubagem, 1)} <span className="text-xs font-bold">m³</span>
              </div>
            </div>
            <div className={`rounded-xl border px-3 py-2 ${isDark ? 'bg-[#111c30] border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Layers size={10} /> Total Peças
              </div>
              <div className={`text-xl font-black tabular-nums ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                {fmtInt(grandTotals.totalPecas)}
              </div>
            </div>
            <div className={`rounded-xl border px-3 py-2 ${isDark ? 'bg-[#111c30] border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Média m³ / Func / Dia</div>
              <div className={`text-xl font-black tabular-nums ${isDark ? 'text-indigo-300' : 'text-indigo-700'}`}>
                {fmtDec(grandTotals.mediaCubPorFuncDia, 1)} <span className="text-xs font-bold">m³</span>
              </div>
            </div>
            <div className={`rounded-xl border px-3 py-2 ${isDark ? 'bg-[#111c30] border-slate-700' : 'bg-slate-50 border-slate-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Média Pçs / Func / Dia</div>
              <div className={`text-xl font-black tabular-nums ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>
                {fmtDec(grandTotals.mediaPcsPorFuncDia, 0)} <span className="text-xs font-bold">pçs</span>
              </div>
            </div>
            <div className={`rounded-xl border px-3 py-2 ${isDark ? 'bg-amber-950/35 border-amber-700/60' : 'bg-amber-50 border-amber-200'}`}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-500 flex items-center gap-1">
                <Trophy size={10} /> Top 1 ({rankBy === 'cubagem' ? 'm³' : 'Peças'})
              </div>
              <div className={`text-xs font-black truncate mt-0.5 ${isDark ? 'text-amber-200' : 'text-amber-900'}`} title={grandTotals.top1?.nome || '-'}>
                {grandTotals.top1 ? grandTotals.top1.nome : '-'}
              </div>
              {grandTotals.top1 && (
                <div className={`text-[11px] font-mono font-bold ${isDark ? 'text-amber-300' : 'text-amber-700'}`}>
                  {fmtDec(grandTotals.top1.totalCubagem, 1)} m³ • {fmtInt(grandTotals.top1.totalPecas)} pçs
                </div>
              )}
            </div>
          </div>

          {/* FILTROS: DIAS + POSTO + BUSCA */}
          <div className="flex items-center justify-between gap-2.5 flex-wrap">
            <div className="flex items-center gap-1 flex-wrap">
              <span className={`text-[10px] font-bold uppercase mr-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Dias:
              </span>
              <button
                type="button"
                onClick={() => setSelectedDay('ALL')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  selectedDay === 'ALL'
                    ? isDark
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-[#1e4e79] text-white'
                    : isDark
                      ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Todos ({allDays.length})
              </button>
              {allDays.map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setSelectedDay(prev => (prev === d ? 'ALL' : d))}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold font-mono transition-all cursor-pointer ${
                    selectedDay === d
                      ? isDark
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-[#1e4e79] text-white'
                      : isDark
                        ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {formatDayShort(d)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={selectedPosto}
                onChange={e => setSelectedPosto(e.target.value)}
                className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold outline-none cursor-pointer ${
                  isDark
                    ? 'bg-[#0b1220] border-slate-600 text-slate-100 [color-scheme:dark]'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}
              >
                <option value="ALL">Posto: Todos ({allPostos.length})</option>
                {allPostos.map(p => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>

              <div className="relative w-60">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder="Buscar funcionário ou código..."
                  className={`w-full pl-8 pr-7 py-1.5 rounded-xl border text-xs outline-none focus:border-sky-500 ${
                    isDark
                      ? 'bg-[#0b1220] border-slate-600 text-slate-100 placeholder:text-slate-500'
                      : 'bg-white border-slate-200 text-slate-800 placeholder:text-slate-400'
                  }`}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* TABELA DIARIZADA POR FUNCIONÁRIO */}
      <div className={`rounded-2xl border shadow-2xs overflow-hidden transition-colors ${cardBg}`}>
        {loading ? (
          <div className={`p-16 flex flex-col items-center justify-center gap-3 ${isDark ? 'text-slate-300' : 'text-slate-500'}`}>
            <Loader2 size={28} className="animate-spin text-indigo-500" />
            <span className="text-xs font-semibold">Calculando produtividade diarizada dos separadores...</span>
          </div>
        ) : rankedRows.length === 0 ? (
          <div className="p-16 flex flex-col items-center justify-center gap-2 text-center">
            <Database size={32} className={isDark ? 'text-slate-600' : 'text-slate-300'} />
            <p className={`text-sm font-bold ${isDark ? 'text-slate-200' : 'text-slate-700'}`}>
              Nenhuma separação encontrada para os filtros selecionados
            </p>
            <p className="text-xs text-slate-400 max-w-md">
              Atualize a base WIS50 na Subpágina 1 ou 4 para carregar os registros de separação por funcionário.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[68vh] overflow-y-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead className="sticky top-0 z-10">
                <tr className={isDark ? 'bg-[#0c1a33] text-white' : 'bg-[#1f3864] text-white'}>
                  <th
                    onClick={() => handleSort('rank')}
                    className="px-2.5 py-2 text-center font-bold text-[10px] border border-slate-600/70 whitespace-nowrap cursor-pointer hover:bg-[#16294a]"
                  >
                    <span className="inline-flex items-center gap-1">
                      Rank <ArrowUpDown size={9} />
                    </span>
                  </th>
                  <th
                    onClick={() => handleSort('nome')}
                    className="px-3 py-2 text-left font-bold text-[10px] border border-slate-600/70 whitespace-nowrap cursor-pointer hover:bg-[#16294a]"
                  >
                    <span className="inline-flex items-center gap-1">
                      Funcionário <ArrowUpDown size={9} />
                    </span>
                  </th>
                  <th
                    onClick={() => handleSort('activeDays')}
                    className="px-2 py-2 text-center font-bold text-[10px] border border-slate-600/70 whitespace-nowrap cursor-pointer hover:bg-[#16294a]"
                    title="Quantidade de dias em que o funcionário realizou separação"
                  >
                    <span className="inline-flex items-center gap-1">
                      Dias <ArrowUpDown size={9} />
                    </span>
                  </th>

                  {visibleDays.map(d => (
                    <th
                      key={d}
                      onClick={() => handleSort(`day:${d}`)}
                      className="px-2.5 py-2 text-center font-bold font-mono text-[10px] border border-slate-600/70 whitespace-nowrap cursor-pointer hover:bg-[#16294a]"
                    >
                      <span className="inline-flex items-center gap-1">
                        {formatDayShort(d)} <ArrowUpDown size={9} />
                      </span>
                    </th>
                  ))}

                  <th
                    onClick={() => handleSort('mediaCubagem')}
                    className="px-2.5 py-2 text-center font-bold text-[10px] bg-sky-900 border border-slate-600/70 whitespace-nowrap cursor-pointer hover:bg-sky-800"
                  >
                    <span className="inline-flex items-center gap-1">
                      Média/Dia m³ <ArrowUpDown size={9} />
                    </span>
                  </th>
                  <th
                    onClick={() => handleSort('totalCubagem')}
                    className="px-2.5 py-2 text-center font-bold text-[10px] bg-blue-900 border border-slate-600/70 whitespace-nowrap cursor-pointer hover:bg-blue-800"
                  >
                    <span className="inline-flex items-center gap-1">
                      Total m³ <ArrowUpDown size={9} />
                    </span>
                  </th>
                  <th
                    onClick={() => handleSort('mediaPecas')}
                    className="px-2.5 py-2 text-center font-bold text-[10px] bg-emerald-900 border border-slate-600/70 whitespace-nowrap cursor-pointer hover:bg-emerald-800"
                  >
                    <span className="inline-flex items-center gap-1">
                      Média/Dia Pçs <ArrowUpDown size={9} />
                    </span>
                  </th>
                  <th
                    onClick={() => handleSort('totalPecas')}
                    className="px-2.5 py-2 text-center font-bold text-[10px] bg-teal-900 border border-slate-600/70 whitespace-nowrap cursor-pointer hover:bg-teal-800"
                  >
                    <span className="inline-flex items-center gap-1">
                      Total Pçs <ArrowUpDown size={9} />
                    </span>
                  </th>
                  <th
                    onClick={() => handleSort('share')}
                    className="px-2.5 py-2 text-center font-bold text-[10px] bg-indigo-900 border border-slate-600/70 whitespace-nowrap cursor-pointer hover:bg-indigo-800"
                  >
                    <span className="inline-flex items-center gap-1">
                      Share % <ArrowUpDown size={9} />
                    </span>
                  </th>
                </tr>
              </thead>

              <tbody>
                {rankedRows.map(r => {
                  const rowBg = isDark
                    ? 'odd:bg-[#111c30] even:bg-[#0b1323] hover:bg-sky-950/70'
                    : 'odd:bg-slate-50/70 even:bg-white hover:bg-blue-50/60'
                  const shareVal = rankBy === 'cubagem' ? r.shareCubagem : r.sharePecas
                  return (
                    <tr key={r.key} className={`${rowBg} transition-colors`}>
                      <td className={`px-2 py-1.5 text-center border ${cellBorder} whitespace-nowrap`}>
                        {renderRankBadge(r.rank)}
                      </td>
                      <td className={`px-3 py-1.5 text-left border ${cellBorder} whitespace-nowrap`}>
                        <div className="flex items-center gap-2">
                          <span className={`font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                            {r.nome}
                          </span>
                          {r.codigo !== '-' && (
                            <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${isDark ? 'bg-slate-800 text-slate-400' : 'bg-slate-100 text-slate-500'}`}>
                              {r.codigo}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className={`px-2 py-1.5 text-center font-mono font-bold border ${cellBorder} whitespace-nowrap ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        {r.activeDays}d
                      </td>

                      {visibleDays.map(d => {
                        const m = r.byDay[d]
                        const hasData = m && (m.pecas > 0 || m.cubagem > 0)
                        return (
                          <td
                            key={d}
                            className={`px-2 py-1 text-center font-mono border ${cellBorder} whitespace-nowrap tabular-nums`}
                          >
                            {!hasData ? (
                              <span className={isDark ? 'text-slate-600' : 'text-slate-300'}>-</span>
                            ) : metricView === 'cubagem' ? (
                              <span className={`font-bold ${isDark ? 'text-sky-300' : 'text-blue-700'}`}>
                                {fmtDec(m.cubagem, 1)}
                              </span>
                            ) : metricView === 'pecas' ? (
                              <span className={`font-bold ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
                                {fmtInt(m.pecas)}
                              </span>
                            ) : (
                              <div className="leading-tight">
                                <div className={`font-bold ${isDark ? 'text-sky-300' : 'text-blue-700'}`}>
                                  {fmtDec(m.cubagem, 1)} m³
                                </div>
                                <div className={`text-[10px] font-semibold ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                                  {fmtInt(m.pecas)} pçs
                                </div>
                              </div>
                            )}
                          </td>
                        )
                      })}

                      <td className={`px-2.5 py-1.5 text-center font-mono font-bold border ${cellBorder} whitespace-nowrap tabular-nums ${isDark ? 'text-sky-300 bg-sky-950/30' : 'text-sky-800 bg-sky-50/70'}`}>
                        {fmtDec(r.mediaCubagem, 1)}
                      </td>
                      <td className={`px-2.5 py-1.5 text-center font-mono font-black border ${cellBorder} whitespace-nowrap tabular-nums ${isDark ? 'text-white bg-blue-950/35' : 'text-blue-900 bg-blue-50/70'}`}>
                        {fmtDec(r.totalCubagem, 1)}
                      </td>
                      <td className={`px-2.5 py-1.5 text-center font-mono font-bold border ${cellBorder} whitespace-nowrap tabular-nums ${isDark ? 'text-emerald-300 bg-emerald-950/30' : 'text-emerald-800 bg-emerald-50/70'}`}>
                        {fmtDec(r.mediaPecas, 0)}
                      </td>
                      <td className={`px-2.5 py-1.5 text-center font-mono font-black border ${cellBorder} whitespace-nowrap tabular-nums ${isDark ? 'text-white bg-teal-950/35' : 'text-teal-900 bg-teal-50/70'}`}>
                        {fmtInt(r.totalPecas)}
                      </td>
                      <td className={`px-2.5 py-1.5 text-center font-mono font-bold border ${cellBorder} whitespace-nowrap tabular-nums ${isDark ? 'text-indigo-300' : 'text-indigo-700'}`}>
                        {fmtDec(shareVal, 1)}%
                      </td>
                    </tr>
                  )
                })}
              </tbody>

              {/* RODAPÉ TOTAL GERAL */}
              <tfoot className="sticky bottom-0 z-10">
                <tr className={`${isDark ? 'bg-[#0c1a33]' : 'bg-[#1f3864]'} text-white font-black text-[11px]`}>
                  <td colSpan={3} className="px-3 py-2 text-left uppercase tracking-wider border border-slate-600/70">
                    Total Geral ({grandTotals.funcionarios} separadores)
                  </td>
                  {visibleDays.map(d => {
                    const m = grandTotals.byDay[d] || { cubagem: 0, pecas: 0 }
                    return (
                      <td key={d} className="px-2 py-1.5 text-center font-mono border border-slate-600/70 whitespace-nowrap tabular-nums">
                        {metricView === 'cubagem' ? (
                          <span>{fmtDec(m.cubagem, 1)}</span>
                        ) : metricView === 'pecas' ? (
                          <span>{fmtInt(m.pecas)}</span>
                        ) : (
                          <div className="leading-tight">
                            <div className="text-sky-300">{fmtDec(m.cubagem, 1)} m³</div>
                            <div className="text-[10px] text-slate-300">{fmtInt(m.pecas)} pçs</div>
                          </div>
                        )}
                      </td>
                    )
                  })}
                  <td className="px-2.5 py-2 text-center font-mono text-sky-300 border border-slate-600/70 tabular-nums">
                    {fmtDec(grandTotals.mediaCubPorFuncDia, 1)}
                  </td>
                  <td className="px-2.5 py-2 text-center font-mono border border-slate-600/70 tabular-nums">
                    {fmtDec(grandTotals.totalCubagem, 1)}
                  </td>
                  <td className="px-2.5 py-2 text-center font-mono text-emerald-300 border border-slate-600/70 tabular-nums">
                    {fmtDec(grandTotals.mediaPcsPorFuncDia, 0)}
                  </td>
                  <td className="px-2.5 py-2 text-center font-mono border border-slate-600/70 tabular-nums">
                    {fmtInt(grandTotals.totalPecas)}
                  </td>
                  <td className="px-2.5 py-2 text-center font-mono text-indigo-300 border border-slate-600/70 tabular-nums">
                    100,0%
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

import React, { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Clock, CheckCircle2, PackageCheck, Timer, Receipt, Users } from 'lucide-react'

export function parseWisTimestampMs(raw: unknown): number | null {
  const s = String(raw ?? '').trim()
  if (!s || s === '-' || s === 'null' || s === 'undefined') return null

  // DD/MM/YYYY HH:mm:ss or DD/MM/YY HH:mm:ss or DD/MM/YYYY HH:mm
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{2,4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (br) {
    const yyyy = br[3].length === 2 ? 2000 + Number(br[3]) : Number(br[3])
    const dt = new Date(
      yyyy,
      Number(br[2]) - 1,
      Number(br[1]),
      Number(br[4] || 0),
      Number(br[5] || 0),
      Number(br[6] || 0)
    )
    const ms = dt.getTime()
    return Number.isFinite(ms) ? ms : null
  }

  // YYYY-MM-DD HH:mm:ss or YYYY-MM-DDTHH:mm:ss
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (iso) {
    const dt = new Date(
      Number(iso[1]),
      Number(iso[2]) - 1,
      Number(iso[3]),
      Number(iso[4] || 0),
      Number(iso[5] || 0),
      Number(iso[6] || 0)
    )
    const ms = dt.getTime()
    return Number.isFinite(ms) ? ms : null
  }

  const parsed = Date.parse(s)
  return Number.isFinite(parsed) ? parsed : null
}

export function formatDurationCompact(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '-'
  const totalSec = Math.floor(ms / 1000)
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    const remH = hours % 24
    return `${days}d ${String(remH).padStart(2, '0')}h`
  }
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`
  }
  const secs = totalSec % 60
  if (mins > 0) {
    return `${mins}m`
  }
  return `${secs}s`
}

export function formatDurationFull(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '-'
  const totalSec = Math.floor(ms / 1000)
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  if (hours >= 24) {
    const days = Math.floor(hours / 24)
    const remH = hours % 24
    return `${days}d ${String(remH).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`
  }
  return `${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`
}

export function formatDateTimeBr(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '-'
  const d = new Date(ms)
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}:${ss}`
}

export function formatTimeShort(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '-'
  const d = new Date(ms)
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mi}:${ss}`
}

export interface OperatorPerformanceRow {
  key: string
  activity: 'Separação' | 'Validação'
  code: string
  name: string
  startMs: number | null
  endMs: number | null
  durationMs: number | null
  pieces: number
  cubagem: number
  items: number
}

export interface RoutePerformanceDetail {
  idCargaPcp: string
  destino: string
  transportador: string
  dataCheckin: string
  turno: string
  embarque: string
  sepStartMs: number | null
  sepEndMs: number | null
  sepDurationMs: number | null
  sepPieces: number
  sepCubagem: number
  sepStartSource: string
  valStartMs: number | null
  valEndMs: number | null
  valDurationMs: number | null
  valPieces: number
  valCubagem: number
  valStartSource: string
  endToEndDurationMs: number | null
  nfStartMs: number | null
  nfEndMs: number | null
  nfCount: number
  totalRows: number
  operators: OperatorPerformanceRow[]
}

interface CheckInPerformanceModalProps {
  isOpen: boolean
  onClose: () => void
  detail: RoutePerformanceDetail | null
  darkMode?: boolean
}

function fmtRate(amount: number, durationMs: number | null, dec = 0): string {
  if (!durationMs || durationMs <= 0 || amount <= 0) return '-'
  const hours = durationMs / 3600000
  if (hours <= 0.001) return '-'
  return (amount / hours).toLocaleString('pt-BR', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  })
}

function fmtInt(n: number): string {
  return Math.round(n || 0).toLocaleString('pt-BR')
}

function fmtDec(n: number, dec = 2): string {
  return (Number.isFinite(n) ? n : 0).toLocaleString('pt-BR', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  })
}

export const CheckInPerformanceModal: React.FC<CheckInPerformanceModalProps> = ({
  isOpen,
  onClose,
  detail,
  darkMode = false,
}) => {
  const isDark = Boolean(darkMode)
  const [activityFilter, setActivityFilter] = useState<'ALL' | 'Separação' | 'Validação'>('ALL')

  const filteredOperators = useMemo(() => {
    if (!detail) return []
    const list =
      activityFilter === 'ALL'
        ? detail.operators
        : detail.operators.filter(o => o.activity === activityFilter)
    return list
  }, [detail, activityFilter])

  if (!isOpen || !detail || typeof document === 'undefined') return null

  const cellBorder = isDark ? 'border-slate-700/80' : 'border-slate-200'
  const cardBg = isDark ? 'bg-slate-900/75 border-slate-700' : 'bg-slate-50 border-slate-200'
  const mutedTxt = isDark ? 'text-slate-400' : 'text-slate-500'

  const sepCount = detail.operators.filter(o => o.activity === 'Separação').length
  const valCount = detail.operators.filter(o => o.activity === 'Validação').length

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-[1080px] max-h-[90vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
          isDark
            ? 'bg-[#0f172a] border-slate-700 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-4 py-3 border-b flex items-center justify-between gap-3 ${
            isDark ? 'border-slate-700 bg-slate-900/70' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-500 shrink-0">
              <Timer size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black leading-tight truncate">
                Performance da Rota — Carga {detail.idCargaPcp}
              </h3>
              <p className={`text-[11px] truncate ${mutedTxt}`}>
                {detail.destino} • {detail.transportador} • {detail.dataCheckin} • Turno {detail.turno} • Pátio {detail.embarque}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`p-1.5 rounded-lg cursor-pointer shrink-0 ${
              isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-200 text-slate-500'
            }`}
            title="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto p-4 space-y-4">
          {/* Summary cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Separação */}
            <div className={`rounded-xl border p-3.5 space-y-2.5 ${cardBg}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-500">
                    <Clock size={14} />
                  </div>
                  <div>
                    <div className="text-xs font-black uppercase tracking-wide">Separação</div>
                    <div className={`text-[10px] ${mutedTxt}`}>
                      Início: {detail.sepStartSource || 'DT_CONVOCACAO'} → Fim: DT_CONCLUSAO
                    </div>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg text-xs font-mono font-black ${
                    detail.sepDurationMs !== null
                      ? isDark
                        ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                        : 'bg-blue-100 text-blue-800 border border-blue-200'
                      : isDark
                        ? 'bg-slate-800 text-slate-400'
                        : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {formatDurationFull(detail.sepDurationMs)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className={`rounded-lg border px-2.5 py-1.5 ${isDark ? 'bg-slate-950/50 border-slate-700/80' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[9px] font-bold uppercase ${mutedTxt}`}>Início (1ª tarefa)</div>
                  <div className="font-mono font-bold tabular-nums mt-0.5">
                    {formatDateTimeBr(detail.sepStartMs)}
                  </div>
                </div>
                <div className={`rounded-lg border px-2.5 py-1.5 ${isDark ? 'bg-slate-950/50 border-slate-700/80' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[9px] font-bold uppercase ${mutedTxt}`}>Fim (última)</div>
                  <div className="font-mono font-bold tabular-nums mt-0.5">
                    {formatDateTimeBr(detail.sepEndMs)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className={`rounded-lg border px-2 py-1 ${isDark ? 'bg-slate-950/40 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[9px] font-bold uppercase ${mutedTxt}`}>Peças</div>
                  <div className="text-xs font-mono font-black tabular-nums">{fmtInt(detail.sepPieces)}</div>
                </div>
                <div className={`rounded-lg border px-2 py-1 ${isDark ? 'bg-slate-950/40 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[9px] font-bold uppercase ${mutedTxt}`}>Pçs/h</div>
                  <div className="text-xs font-mono font-black tabular-nums text-blue-600 dark:text-sky-400">
                    {fmtRate(detail.sepPieces, detail.sepDurationMs, 0)}
                  </div>
                </div>
                <div className={`rounded-lg border px-2 py-1 ${isDark ? 'bg-slate-950/40 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[9px] font-bold uppercase ${mutedTxt}`}>m³/h</div>
                  <div className="text-xs font-mono font-black tabular-nums text-blue-600 dark:text-sky-400">
                    {fmtRate(detail.sepCubagem, detail.sepDurationMs, 1)}
                  </div>
                </div>
              </div>
            </div>

            {/* Validação / Conferência */}
            <div className={`rounded-xl border p-3.5 space-y-2.5 ${cardBg}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500">
                    <PackageCheck size={14} />
                  </div>
                  <div>
                    <div className="text-xs font-black uppercase tracking-wide">Validação / Conferência</div>
                    <div className={`text-[10px] ${mutedTxt}`}>
                      Início: {detail.valStartSource || 'DT_CONVOCACAO_2'} → Fim: DT_CONCLUSAO_2
                    </div>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-lg text-xs font-mono font-black ${
                    detail.valDurationMs !== null
                      ? isDark
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : isDark
                        ? 'bg-slate-800 text-slate-400'
                        : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {formatDurationFull(detail.valDurationMs)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className={`rounded-lg border px-2.5 py-1.5 ${isDark ? 'bg-slate-950/50 border-slate-700/80' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[9px] font-bold uppercase ${mutedTxt}`}>Início (1ª tarefa)</div>
                  <div className="font-mono font-bold tabular-nums mt-0.5">
                    {formatDateTimeBr(detail.valStartMs)}
                  </div>
                </div>
                <div className={`rounded-lg border px-2.5 py-1.5 ${isDark ? 'bg-slate-950/50 border-slate-700/80' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[9px] font-bold uppercase ${mutedTxt}`}>Fim (última)</div>
                  <div className="font-mono font-bold tabular-nums mt-0.5">
                    {formatDateTimeBr(detail.valEndMs)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className={`rounded-lg border px-2 py-1 ${isDark ? 'bg-slate-950/40 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[9px] font-bold uppercase ${mutedTxt}`}>Peças</div>
                  <div className="text-xs font-mono font-black tabular-nums">{fmtInt(detail.valPieces)}</div>
                </div>
                <div className={`rounded-lg border px-2 py-1 ${isDark ? 'bg-slate-950/40 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[9px] font-bold uppercase ${mutedTxt}`}>Pçs/h</div>
                  <div className="text-xs font-mono font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                    {fmtRate(detail.valPieces, detail.valDurationMs, 0)}
                  </div>
                </div>
                <div className={`rounded-lg border px-2 py-1 ${isDark ? 'bg-slate-950/40 border-slate-800' : 'bg-white border-slate-200'}`}>
                  <div className={`text-[9px] font-bold uppercase ${mutedTxt}`}>m³/h</div>
                  <div className="text-xs font-mono font-black tabular-nums text-emerald-600 dark:text-emerald-400">
                    {fmtRate(detail.valCubagem, detail.valDurationMs, 1)}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Visão Geral: Ponta a Ponta + Faturamento */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${cardBg}`}>
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-500 shrink-0">
                  <CheckCircle2 size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-black uppercase tracking-wide">Ponta a Ponta</div>
                  <div className={`text-[10px] truncate ${mutedTxt}`}>
                    1ª Separação → Última Validação
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-mono font-black tabular-nums text-violet-600 dark:text-violet-300">
                  {formatDurationFull(detail.endToEndDurationMs)}
                </div>
                <div className={`text-[10px] font-mono ${mutedTxt}`}>
                  {formatTimeShort(detail.sepStartMs)} → {formatTimeShort(detail.valEndMs || detail.sepEndMs)}
                </div>
              </div>
            </div>

            <div className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 ${cardBg}`}>
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-500 shrink-0">
                  <Receipt size={14} />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-black uppercase tracking-wide">
                    Faturamento (NF) {detail.nfCount > 0 ? `• ${fmtInt(detail.nfCount)}` : ''}
                  </div>
                  <div className={`text-[10px] truncate ${mutedTxt}`}>
                    1ª Nota / Última Nota (DT_NOTA_FISCAL)
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0 font-mono text-[10px] font-bold">
                {detail.nfStartMs !== null ? (
                  <>
                    <div>1ª: {formatDateTimeBr(detail.nfStartMs)}</div>
                    <div className={mutedTxt}>Últ: {formatDateTimeBr(detail.nfEndMs)}</div>
                  </>
                ) : (
                  <span className={mutedTxt}>Sem NF emitida</span>
                )}
              </div>
            </div>
          </div>

          {/* Por Funcionário */}
          <div className={`rounded-xl border overflow-hidden ${isDark ? 'border-slate-700' : 'border-slate-200'}`}>
            <div
              className={`px-3 py-2 border-b flex flex-wrap items-center justify-between gap-2 ${
                isDark ? 'bg-slate-900/70 border-slate-700' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-black">
                <Users size={14} className="text-sky-500" />
                <span>Produtividade por Funcionário ({filteredOperators.length})</span>
              </div>
              <div className="flex items-center gap-1">
                {(
                  [
                    { key: 'ALL', label: `Todos (${detail.operators.length})` },
                    { key: 'Separação', label: `Separação (${sepCount})` },
                    { key: 'Validação', label: `Validação (${valCount})` },
                  ] as const
                ).map(tab => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActivityFilter(tab.key)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer transition-colors ${
                      activityFilter === tab.key
                        ? isDark
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-[#1e4e79] text-white'
                        : isDark
                          ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredOperators.length === 0 ? (
              <div className={`py-8 text-center text-xs ${mutedTxt}`}>
                Nenhum registro de operador encontrado para esta carga.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[34vh] overflow-y-auto">
                <table className="w-full text-[11px] border-collapse">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-[#1e3a5f] text-white text-[10px] uppercase tracking-wider">
                      <th className="px-2.5 py-1.5 text-left border border-slate-500/40 whitespace-nowrap">Atividade</th>
                      <th className="px-2.5 py-1.5 text-left border border-slate-500/40 whitespace-nowrap">Funcionário</th>
                      <th className="px-2.5 py-1.5 text-center border border-slate-500/40 whitespace-nowrap">Início</th>
                      <th className="px-2.5 py-1.5 text-center border border-slate-500/40 whitespace-nowrap">Fim</th>
                      <th className="px-2.5 py-1.5 text-center border border-slate-500/40 whitespace-nowrap">Duração</th>
                      <th className="px-2.5 py-1.5 text-right border border-slate-500/40 whitespace-nowrap">Peças</th>
                      <th className="px-2.5 py-1.5 text-right border border-slate-500/40 whitespace-nowrap">m³</th>
                      <th className="px-2.5 py-1.5 text-right border border-slate-500/40 whitespace-nowrap">Pçs/h</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOperators.map(op => (
                      <tr
                        key={op.key}
                        className={`${
                          isDark
                            ? 'odd:bg-[#111c30] even:bg-[#0b1323] hover:bg-sky-950/60'
                            : 'odd:bg-slate-50 even:bg-white hover:bg-blue-50/70'
                        }`}
                      >
                        <td className={`px-2.5 py-1.5 border ${cellBorder} whitespace-nowrap`}>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              op.activity === 'Separação'
                                ? isDark
                                  ? 'bg-blue-500/20 text-blue-300'
                                  : 'bg-blue-100 text-blue-800'
                                : isDark
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {op.activity}
                          </span>
                        </td>
                        <td className={`px-2.5 py-1.5 border ${cellBorder} font-semibold whitespace-nowrap`}>
                          {op.name || op.code || 'Não identificado'}
                          {op.code && op.name && (
                            <span className={`ml-1.5 text-[10px] font-mono ${mutedTxt}`}>
                              ({op.code})
                            </span>
                          )}
                        </td>
                        <td className={`px-2.5 py-1.5 border ${cellBorder} text-center font-mono text-[10px] whitespace-nowrap`}>
                          {formatDateTimeBr(op.startMs)}
                        </td>
                        <td className={`px-2.5 py-1.5 border ${cellBorder} text-center font-mono text-[10px] whitespace-nowrap`}>
                          {formatDateTimeBr(op.endMs)}
                        </td>
                        <td className={`px-2.5 py-1.5 border ${cellBorder} text-center font-mono font-bold whitespace-nowrap`}>
                          {formatDurationCompact(op.durationMs)}
                        </td>
                        <td className={`px-2.5 py-1.5 border ${cellBorder} text-right font-mono font-bold tabular-nums`}>
                          {fmtInt(op.pieces)}
                        </td>
                        <td className={`px-2.5 py-1.5 border ${cellBorder} text-right font-mono tabular-nums`}>
                          {fmtDec(op.cubagem, 2)}
                        </td>
                        <td className={`px-2.5 py-1.5 border ${cellBorder} text-right font-mono font-bold tabular-nums text-blue-600 dark:text-sky-400`}>
                          {fmtRate(op.pieces, op.durationMs, 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

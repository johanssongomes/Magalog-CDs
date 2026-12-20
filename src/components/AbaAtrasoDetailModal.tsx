import React, { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, ShieldAlert, Copy, Check, FileSpreadsheet } from 'lucide-react'
import * as XLSX from 'xlsx'

export interface AbaAtrasoDetailRow {
  pedido: string
  colKey: string
  dtPedido: string
  codmodal: string
  descModal: string
  destino: string
  regiao: string
  regra: string
  motivo: string
  qtd: number
  cub: number
  frequencia: string[]
  statusOp: string
}

export interface AbaAtrasoDetailState {
  title: string
  subtitle?: string
  initialCol?: string | null
  agingCols: string[]
  totalsByCol: Record<string, number>
  atrasoByCol: Record<string, number>
  metric: 'pedidos' | 'pecas' | 'cubagem'
  rows: AbaAtrasoDetailRow[]
}

interface AbaAtrasoDetailModalProps {
  detail: AbaAtrasoDetailState | null
  onClose: () => void
}

function fmtMetric(val: number, metric: 'pedidos' | 'pecas' | 'cubagem'): string {
  if (!val || val <= 0) return '0'
  return metric === 'cubagem'
    ? val.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : Math.round(val).toLocaleString('pt-BR')
}

export const AbaAtrasoDetailModal: React.FC<AbaAtrasoDetailModalProps> = ({ detail, onClose }) => {
  const [selectedCol, setSelectedCol] = useState<string>('ALL')
  const [copied, setCopied] = useState(false)

  React.useEffect(() => {
    if (detail) {
      setSelectedCol(detail.initialCol || 'ALL')
      setCopied(false)
    }
  }, [detail])

  const filteredRows = useMemo(() => {
    if (!detail) return []
    const base =
      selectedCol === 'ALL'
        ? detail.rows
        : detail.rows.filter(r => r.colKey === selectedCol)
    return [...base].sort((a, b) => {
      const idxA = detail.agingCols.indexOf(a.colKey)
      const idxB = detail.agingCols.indexOf(b.colKey)
      if (idxB !== idxA) return idxB - idxA
      return b.qtd - a.qtd
    })
  }, [detail, selectedCol])

  const summaryByRule = useMemo(() => {
    const map = new Map<string, { label: string; codmodais: Set<string>; peds: Set<string>; qtd: number; cub: number }>()
    for (const r of filteredRows) {
      const k = r.regra || r.codmodal || 'ABA'
      if (!map.has(k)) {
        map.set(k, { label: k, codmodais: new Set(), peds: new Set(), qtd: 0, cub: 0 })
      }
      const acc = map.get(k)!
      if (r.codmodal) acc.codmodais.add(r.codmodal)
      if (r.pedido) acc.peds.add(r.pedido)
      acc.qtd += r.qtd
      acc.cub += r.cub
    }
    return Array.from(map.values()).sort((a, b) => b.qtd - a.qtd)
  }, [filteredRows])

  const uniquePedidos = useMemo(() => {
    const set = new Set<string>()
    for (const r of filteredRows) {
      if (r.pedido) set.add(r.pedido)
    }
    return Array.from(set)
  }, [filteredRows])

  if (!detail) return null

  const activeCols = detail.agingCols.filter(
    col => (detail.atrasoByCol[col] || 0) > 0 || (detail.totalsByCol[col] || 0) > 0
  )

  const handleCopyPedidos = () => {
    if (uniquePedidos.length === 0) return
    navigator.clipboard
      .writeText(uniquePedidos.join(','))
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      })
      .catch(() => {})
  }

  const handleExportExcel = () => {
    if (filteredRows.length === 0) return
    const data = filteredRows.map(r => ({
      Aging: r.colKey,
      Pedido: r.pedido,
      DTPEDIDO: r.dtPedido,
      Status: r.statusOp,
      Região: r.regiao,
      Destino: r.destino,
      Frequência: r.frequencia.join(', '),
      CODMODAL: r.codmodal,
      Modalidade: r.descModal,
      Regra: r.regra,
      Motivo: r.motivo,
      Peças: r.qtd,
      'Cubagem (m³)': Number(r.cub.toFixed(3)),
    }))
    const ws = XLSX.utils.json_to_sheet(data)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Atrasos ABA')
    XLSX.writeFile(wb, `Atrasos_ABA_${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#0e3b66] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-rose-500/25 border border-rose-300/40 flex items-center justify-center text-rose-200 shrink-0">
              <ShieldAlert size={16} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black tracking-tight truncate">
                Onde estão os atrasos — {detail.title}
              </h3>
              <p className="text-[11px] text-sky-200 truncate">
                {detail.subtitle || 'Distribuição por faixa de aging (D0..D+) e pedidos atrasados'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-sky-200 hover:text-white cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Corpo */}
        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          {/* Distribuição por coluna D0..D+ (clicável para filtrar) */}
          <div className="space-y-1.5">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
              Distribuição nas colunas de Aging (clique para filtrar)
            </div>
            <div className="flex items-stretch gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedCol('ALL')}
                className={`px-3 py-1.5 rounded-xl border text-center cursor-pointer transition-all ${
                  selectedCol === 'ALL'
                    ? 'bg-rose-600 border-rose-700 text-white shadow-sm'
                    : 'bg-rose-50 border-rose-200 text-rose-900 hover:bg-rose-100'
                }`}
              >
                <div className="text-[9.5px] font-bold uppercase opacity-80">Todos</div>
                <div className="text-sm font-black font-mono leading-tight">
                  {fmtMetric(
                    Object.values(detail.atrasoByCol).reduce((s, v) => s + v, 0),
                    detail.metric
                  )}
                </div>
              </button>

              {activeCols.map(col => {
                const tot = detail.totalsByCol[col] || 0
                const atr = detail.atrasoByCol[col] || 0
                const isSel = selectedCol === col
                const hasAtr = atr > 0
                const isFull = hasAtr && atr >= tot - 0.01
                return (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setSelectedCol(prev => (prev === col ? 'ALL' : col))}
                    disabled={!hasAtr}
                    className={`min-w-[66px] px-2.5 py-1.5 rounded-xl border text-center transition-all ${
                      isSel
                        ? 'bg-rose-600 border-rose-700 text-white shadow-sm cursor-pointer'
                        : hasAtr
                          ? isFull
                            ? 'bg-rose-100 border-rose-300 text-rose-950 hover:bg-rose-200 cursor-pointer'
                            : 'bg-amber-50 border-rose-200 text-rose-900 hover:bg-rose-50 cursor-pointer'
                          : 'bg-slate-50 border-slate-200 text-slate-400 cursor-default'
                    }`}
                    title={hasAtr ? `${atr} atrasado(s) de ${tot}` : `Sem atraso em ${col}`}
                  >
                    <div className="text-[10px] font-black font-mono">{col}</div>
                    <div className="text-xs font-black font-mono leading-tight">
                      {hasAtr ? fmtMetric(atr, detail.metric) : '-'}
                    </div>
                    <div className="text-[9px] font-semibold opacity-75 font-mono leading-none mt-0.5">
                      de {fmtMetric(tot, detail.metric)}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Resumo por Regra */}
          {summaryByRule.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                Regras acionadas:
              </span>
              {summaryByRule.map(sr => (
                <span
                  key={sr.label}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[10.5px] font-bold text-slate-800"
                >
                  <span>{sr.label}</span>
                  <span className="text-slate-500 font-mono">
                    ({Array.from(sr.codmodais).join(', ')})
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9.5px] font-black font-mono leading-none">
                    {sr.peds.size} ped • {Math.round(sr.qtd).toLocaleString('pt-BR')} pçs
                  </span>
                </span>
              ))}
            </div>
          )}

          {/* Tabela de pedidos atrasados */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-[42vh]">
              <table className="w-full text-[11px] border-collapse">
                <thead className="bg-slate-100 text-slate-600 uppercase text-[9.5px] font-black sticky top-0 z-10 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2 text-center w-14">Aging</th>
                    <th className="py-2 px-2 text-center">Pedido</th>
                    <th className="py-2 px-2 text-center">DTPEDIDO</th>
                    <th className="py-2 px-2 text-center">COD</th>
                    <th className="py-2 px-2 text-left">Destino</th>
                    <th className="py-2 px-2 text-center">Freq.</th>
                    <th className="py-2 px-2 text-left">Motivo do Atraso</th>
                    <th className="py-2 px-2 text-center">Pçs</th>
                    <th className="py-2 px-2 text-center">m³</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-6 text-center text-slate-400 italic">
                        Nenhum item atrasado encontrado para esta seleção.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.slice(0, 300).map((r, i) => (
                      <tr key={`${r.pedido}-${r.codmodal}-${i}`} className="hover:bg-rose-50/40">
                        <td className="py-1.5 px-2 text-center">
                          <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-mono font-black text-[10px]">
                            {r.colKey}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 text-center font-mono font-bold text-slate-800">
                          {r.pedido || '-'}
                        </td>
                        <td className="py-1.5 px-2 text-center font-mono text-slate-600">
                          {r.dtPedido || '-'}
                        </td>
                        <td className="py-1.5 px-2 text-center font-mono font-bold text-sky-900">
                          {r.codmodal || '-'}
                        </td>
                        <td className="py-1.5 px-2 text-left font-semibold text-slate-800 max-w-[190px] truncate" title={r.destino}>
                          {r.destino || '-'}
                        </td>
                        <td className="py-1.5 px-2 text-center font-mono text-[10px] text-slate-600">
                          {r.frequencia.length > 0 ? r.frequencia.join(',') : '-'}
                        </td>
                        <td className="py-1.5 px-2 text-left text-rose-800 font-semibold">
                          {r.motivo}
                        </td>
                        <td className="py-1.5 px-2 text-center font-mono font-black text-slate-900">
                          {Math.round(r.qtd).toLocaleString('pt-BR')}
                        </td>
                        <td className="py-1.5 px-2 text-center font-mono text-slate-700">
                          {r.cub.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {filteredRows.length > 300 && (
              <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 text-[10.5px] text-slate-500 text-center">
                Exibindo os primeiros 300 de {filteredRows.length.toLocaleString('pt-BR')} itens atrasados. Use <strong>Exportar Excel</strong> para baixar todos.
              </div>
            )}
          </div>
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11px] font-bold text-slate-600">
            {uniquePedidos.length.toLocaleString('pt-BR')} pedido(s) único(s) em atraso ({filteredRows.length.toLocaleString('pt-BR')} linha(s))
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyPedidos}
              disabled={uniquePedidos.length === 0}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
              {copied ? 'Copiado!' : `Copiar Pedidos (${uniquePedidos.length})`}
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filteredRows.length === 0}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet size={13} />
              Exportar Excel
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-[#0e3b66] hover:bg-[#092a49] text-white text-xs font-bold cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

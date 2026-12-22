import React, { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import * as XLSX from 'xlsx'
import { X, Search, Copy, Check, Download, Package } from 'lucide-react'

export interface PedidoDetailRow {
  source: 'WIS' | 'API_PCP'
  idCarga: string
  destino: string
  pedido: string
  modal: string
  prazo: string
  prazoBucket: string
  produtoCodigo: string
  produtoDesc: string
  qntProduto: number
  qntSeparado: number
  qntConferido: number
  nuNota: string
  cubagem: number
  cdPorta: string
  funcionario: string
  situacao: string
}

interface CheckInPedidosModalProps {
  isOpen: boolean
  onClose: () => void
  title: string
  subtitle?: string
  rows: PedidoDetailRow[]
  darkMode?: boolean
}

const fmtInt = (v: number) => Math.round(v || 0).toLocaleString('pt-BR')
const fmtDec = (v: number, digits = 2) =>
  (Number.isFinite(v) ? v : 0).toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })

function bucketBadgeClass(bucket: string, isDark: boolean): string {
  if (!bucket || bucket === '-') {
    return isDark ? 'bg-slate-800 text-slate-400' : 'bg-slate-100 text-slate-500'
  }
  if (bucket === 'Venc.' || bucket === 'Vencido') {
    return isDark
      ? 'bg-rose-500/20 border border-rose-500/50 text-rose-200'
      : 'bg-rose-100 border border-rose-300 text-rose-700'
  }
  if (bucket === 'D0') {
    return isDark
      ? 'bg-amber-500/20 border border-amber-500/50 text-amber-200'
      : 'bg-amber-100 border border-amber-300 text-amber-800'
  }
  return isDark
    ? 'bg-sky-500/20 border border-sky-500/40 text-sky-200'
    : 'bg-sky-50 border border-sky-200 text-sky-700'
}

export const CheckInPedidosModal: React.FC<CheckInPedidosModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  rows,
  darkMode = false,
}) => {
  const isDark = Boolean(darkMode)
  const [search, setSearch] = useState('')
  const [copied, setCopied] = useState(false)
  const [showAll, setShowAll] = useState(false)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rows
    const tokens = q.split(/[\s,;]+/).filter(Boolean)
    return rows.filter(r => {
      const hay = `${r.idCarga} ${r.destino} ${r.pedido} ${r.modal} ${r.prazo} ${r.prazoBucket} ${r.produtoCodigo} ${r.produtoDesc} ${r.nuNota} ${r.cdPorta} ${r.funcionario} ${r.situacao}`.toLowerCase()
      return tokens.some(t => hay.includes(t))
    })
  }, [rows, search])

  const summary = useMemo(() => {
    const pedSet = new Set<string>()
    let qntProduto = 0
    let qntSeparado = 0
    let qntConferido = 0
    let cubagem = 0
    for (const r of filtered) {
      if (r.pedido && r.pedido !== '-') pedSet.add(r.pedido)
      qntProduto += r.qntProduto || 0
      qntSeparado += r.qntSeparado || 0
      qntConferido += r.qntConferido || 0
      cubagem += r.cubagem || 0
    }
    return {
      uniquePedidos: pedSet.size,
      totalItems: filtered.length,
      qntProduto,
      qntSeparado,
      qntConferido,
      cubagem,
      uniquePedidoList: Array.from(pedSet),
    }
  }, [filtered])

  const visibleRows = useMemo(() => {
    if (showAll || filtered.length <= 500) return filtered
    return filtered.slice(0, 500)
  }, [filtered, showAll])

  const handleCopyPedidos = async () => {
    if (summary.uniquePedidoList.length === 0) return
    try {
      await navigator.clipboard.writeText(summary.uniquePedidoList.join('\n'))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {}
  }

  const handleExportExcel = () => {
    if (filtered.length === 0) return
    const exportRows = filtered.map(r => ({
      Origem: r.source === 'WIS' ? 'WIS' : 'API PCP',
      'ID Carga': r.idCarga,
      Destino: r.destino,
      'Nº Pedido': r.pedido,
      Modal: r.modal,
      'Prazo Entrega': r.prazo,
      Faixa: r.prazoBucket,
      'Cód. Produto': r.produtoCodigo,
      Produto: r.produtoDesc,
      'QNT Produto': r.qntProduto,
      'QNT Separado': r.qntSeparado,
      'QNT Conferido': r.qntConferido,
      'Nota Fiscal': r.nuNota,
      'Cubagem (m³)': Number((r.cubagem || 0).toFixed(4)),
      Porta: r.cdPorta,
      Separador: r.funcionario,
      Situação: r.situacao,
    }))
    const ws = XLSX.utils.json_to_sheet(exportRows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Pedidos')
    const safeTitle = title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40)
    XLSX.writeFile(wb, `detalhe_${safeTitle}.xlsx`)
  }

  if (!isOpen || typeof document === 'undefined') return null

  const cellBorder = isDark ? 'border-slate-700/80' : 'border-slate-200'

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-[1400px] max-h-[90vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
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
            <div className="w-9 h-9 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-500 shrink-0">
              <Package size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black leading-tight truncate">{title}</h3>
              {subtitle && (
                <p className={`text-[11px] truncate ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {subtitle}
                </p>
              )}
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

        {/* Summary KPIs + Toolbar */}
        <div
          className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2.5 ${
            isDark ? 'border-slate-800 bg-[#0b1220]/70' : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {[
              { label: 'Pedidos Únicos', value: fmtInt(summary.uniquePedidos), accent: 'text-blue-600 dark:text-sky-400' },
              { label: 'Itens/Linhas', value: fmtInt(summary.totalItems) },
              { label: 'QNT Produto', value: fmtInt(summary.qntProduto) },
              { label: 'Separado', value: fmtInt(summary.qntSeparado) },
              { label: 'Conferido', value: fmtInt(summary.qntConferido) },
              { label: 'Cubagem (m³)', value: fmtDec(summary.cubagem, 2) },
            ].map(card => (
              <div
                key={card.label}
                className={`px-2.5 py-1 rounded-lg border flex items-baseline gap-1.5 ${
                  isDark
                    ? 'bg-slate-900 border-slate-700'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <span className={`text-[10px] font-bold uppercase ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  {card.label}:
                </span>
                <span className={`text-xs font-mono font-black tabular-nums ${card.accent || ''}`}>
                  {card.value}
                </span>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={e => {
                  setSearch(e.target.value)
                  setShowAll(false)
                }}
                placeholder="Buscar pedido, produto, NF..."
                className={`pl-8 pr-7 py-1.5 rounded-lg border text-xs w-56 sm:w-64 outline-none ${
                  isDark
                    ? 'bg-slate-900 border-slate-700 text-slate-100 placeholder:text-slate-500 focus:border-sky-500'
                    : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-blue-500'
                }`}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleCopyPedidos}
              disabled={summary.uniquePedidoList.length === 0}
              className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                copied
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : isDark
                    ? 'bg-slate-800 border-slate-600 text-slate-100 hover:bg-slate-700'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
              {copied ? 'Copiado!' : `Copiar Pedidos (${fmtInt(summary.uniquePedidoList.length)})`}
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filtered.length === 0}
              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={13} />
              Excel
            </button>
          </div>
        </div>

        {/* Table */}
        <div className="flex-1 overflow-auto">
          {filtered.length === 0 ? (
            <div className={`py-14 text-center text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Nenhum pedido encontrado para o filtro atual.
            </div>
          ) : (
            <table className="w-full text-[11px] border-collapse">
              <thead className="sticky top-0 z-10">
                <tr className="bg-[#1e3a5f] text-white text-[10px] uppercase tracking-wider">
                  <th className="px-2 py-2 text-center border border-slate-500/40 whitespace-nowrap">ID Carga</th>
                  <th className="px-2 py-2 text-left border border-slate-500/40 whitespace-nowrap">Destino</th>
                  <th className="px-2 py-2 text-center border border-slate-500/40 whitespace-nowrap">Nº Pedido</th>
                  <th className="px-2 py-2 text-left border border-slate-500/40 whitespace-nowrap">Modal</th>
                  <th className="px-2 py-2 text-center border border-slate-500/40 whitespace-nowrap">Prazo</th>
                  <th className="px-2 py-2 text-left border border-slate-500/40 whitespace-nowrap">Produto</th>
                  <th className="px-2 py-2 text-center border border-slate-500/40 whitespace-nowrap">QNT</th>
                  <th className="px-2 py-2 text-center border border-slate-500/40 whitespace-nowrap">Separado</th>
                  <th className="px-2 py-2 text-center border border-slate-500/40 whitespace-nowrap">Conferido</th>
                  <th className="px-2 py-2 text-center border border-slate-500/40 whitespace-nowrap">NF</th>
                  <th className="px-2 py-2 text-center border border-slate-500/40 whitespace-nowrap">m³</th>
                  <th className="px-2 py-2 text-center border border-slate-500/40 whitespace-nowrap">Porta</th>
                  <th className="px-2 py-2 text-left border border-slate-500/40 whitespace-nowrap">Separador</th>
                  <th className="px-2 py-2 text-left border border-slate-500/40 whitespace-nowrap">Situação</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((r, idx) => (
                  <tr
                    key={`${r.source}_${r.idCarga}_${r.pedido}_${r.produtoCodigo}_${idx}`}
                    className={
                      isDark
                        ? idx % 2 === 0
                          ? 'bg-[#0f172a] hover:bg-slate-800/70'
                          : 'bg-[#111c33] hover:bg-slate-800/70'
                        : idx % 2 === 0
                          ? 'bg-white hover:bg-blue-50/60'
                          : 'bg-slate-50/70 hover:bg-blue-50/60'
                    }
                  >
                    <td className={`px-2 py-1 text-center font-mono font-semibold border ${cellBorder} whitespace-nowrap`}>
                      {r.idCarga}
                      {r.source === 'API_PCP' && (
                        <span className="ml-1 px-1 py-0.5 rounded bg-indigo-500/20 text-indigo-400 text-[9px] font-bold">
                          API
                        </span>
                      )}
                    </td>
                    <td className={`px-2 py-1 text-left border ${cellBorder} max-w-[180px] truncate`} title={r.destino}>
                      {r.destino}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono font-bold border ${cellBorder} whitespace-nowrap`}>
                      {r.pedido}
                    </td>
                    <td className={`px-2 py-1 text-left border ${cellBorder} whitespace-nowrap max-w-[150px] truncate`} title={r.modal}>
                      {r.modal}
                    </td>
                    <td className={`px-2 py-1 text-center border ${cellBorder} whitespace-nowrap`}>
                      <div className="inline-flex items-center gap-1">
                        <span className="font-mono text-[10px]">{r.prazo}</span>
                        {r.prazoBucket && r.prazoBucket !== '-' && (
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${bucketBadgeClass(r.prazoBucket, isDark)}`}>
                            {r.prazoBucket}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className={`px-2 py-1 text-left border ${cellBorder} max-w-[240px] truncate`} title={`${r.produtoCodigo} ${r.produtoDesc}`.trim()}>
                      {r.produtoCodigo ? (
                        <>
                          <span className="font-mono font-semibold">{r.produtoCodigo}</span>
                          {r.produtoDesc ? ` - ${r.produtoDesc}` : ''}
                        </>
                      ) : (
                        r.produtoDesc || '-'
                      )}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono font-bold border ${cellBorder} tabular-nums`}>
                      {fmtInt(r.qntProduto)}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono border ${cellBorder} tabular-nums`}>
                      {r.qntSeparado > 0 ? fmtInt(r.qntSeparado) : ''}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono border ${cellBorder} tabular-nums`}>
                      {r.qntConferido > 0 ? fmtInt(r.qntConferido) : ''}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono text-[10px] border ${cellBorder} whitespace-nowrap`}>
                      {r.nuNota || '-'}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono border ${cellBorder} tabular-nums`}>
                      {fmtDec(r.cubagem, 3)}
                    </td>
                    <td className={`px-2 py-1 text-center font-mono border ${cellBorder} whitespace-nowrap`}>
                      {r.cdPorta || '-'}
                    </td>
                    <td className={`px-2 py-1 text-left border ${cellBorder} max-w-[160px] truncate`} title={r.funcionario}>
                      {r.funcionario || '-'}
                    </td>
                    <td className={`px-2 py-1 text-left border ${cellBorder} max-w-[140px] truncate`} title={r.situacao}>
                      {r.situacao || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        {filtered.length > 500 && !showAll && (
          <div
            className={`px-4 py-2 border-t flex items-center justify-between text-[11px] ${
              isDark ? 'border-slate-700 bg-slate-900/70 text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
          >
            <span>
              Exibindo os primeiros <strong>500</strong> de <strong>{fmtInt(filtered.length)}</strong> itens. Use a busca ou exporte Excel para ver tudo.
            </span>
            <button
              type="button"
              onClick={() => setShowAll(true)}
              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
            >
              Mostrar todos ({fmtInt(filtered.length)})
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}

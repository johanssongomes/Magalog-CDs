import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  Database,
  UploadCloud,
  RefreshCw,
  Download,
  Search,
  Columns,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import * as XLSX from 'xlsx'
import {
  fetchNsEclusaSnapshot,
  uploadNsEclusaSnapshot,
  parseNsCsvText,
  type NsEclusaManifest,
} from '../lib/nsEclusaService'

const PRIORITY_COLUMNS = [
  'transportador (grupo)',
  'CD_Resp',
  'pedido_site',
  'nome_cliente',
  'cidade_cliente',
  'uf_cliente',
  'Vencimento Cliente',
  'Status Etapa',
  'Status Etapa (grupo)',
  'Status Prazo',
  'data_entrega_prevista_cliente',
  'dt_status_etapa',
  'dt_finalizado',
  'dt_saida_eclusa_max',
  'idcarga',
  'Faixa prazo',
  'Malha',
  'Modal',
  'Em Devolução?',
  'Houve Insucesso?',
]

export const NsEclusaBaseTab: React.FC = () => {
  const [manifest, setManifest] = useState<NsEclusaManifest | null>(null)
  const [columns, setColumns] = useState<string[]>([])
  const [rows, setRows] = useState<string[][]>([])
  const [loading, setLoading] = useState(true)

  const [uploading, setUploading] = useState(false)
  const [uploadPct, setUploadPct] = useState(0)
  const [uploadMsg, setUploadMsg] = useState('')
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState('ALL')
  const [filterTransp, setFilterTransp] = useState('ALL')
  const [filterVenc, setFilterVenc] = useState('ALL')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(100)
  const [visibleCols, setVisibleCols] = useState<string[]>([])
  const [showColPicker, setShowColPicker] = useState(false)

  const loadData = async () => {
    setLoading(true)
    const snap = await fetchNsEclusaSnapshot()
    setManifest(snap.manifest)
    setColumns(snap.columns)
    setRows(snap.rows)
    if (snap.columns.length > 0 && visibleCols.length === 0) {
      const defaults = PRIORITY_COLUMNS.filter(c => snap.columns.includes(c))
      setVisibleCols(defaults.length > 0 ? defaults : snap.columns.slice(0, 18))
    }
    setLoading(false)
  }

  useEffect(() => {
    loadData()
  }, [])

  const colIndex = useMemo(() => {
    const m: Record<string, number> = {}
    columns.forEach((c, i) => {
      m[c.trim()] = i
    })
    return m
  }, [columns])

  const uniqueValues = (colName: string) => {
    const idx = colIndex[colName]
    if (idx === undefined) return []
    const s = new Set<string>()
    for (let i = 0; i < rows.length; i++) {
      const v = (rows[i][idx] || '').trim()
      if (v) s.add(v)
    }
    return Array.from(s).sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }

  const statusOpts = useMemo(() => uniqueValues('Status Etapa'), [rows, colIndex])
  const transpOpts = useMemo(() => uniqueValues('transportador (grupo)'), [rows, colIndex])
  const vencOpts = useMemo(() => uniqueValues('Vencimento Cliente'), [rows, colIndex])

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    const stIdx = colIndex['Status Etapa']
    const trIdx = colIndex['transportador (grupo)']
    const vcIdx = colIndex['Vencimento Cliente']

    return rows.filter(r => {
      if (filterStatus !== 'ALL' && stIdx !== undefined && (r[stIdx] || '').trim() !== filterStatus) return false
      if (filterTransp !== 'ALL' && trIdx !== undefined && (r[trIdx] || '').trim() !== filterTransp) return false
      if (filterVenc !== 'ALL' && vcIdx !== undefined && (r[vcIdx] || '').trim() !== filterVenc) return false
      if (q) {
        const hay = r.join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [rows, search, filterStatus, filterTransp, filterVenc, colIndex])

  useEffect(() => {
    setPage(1)
  }, [search, filterStatus, filterTransp, filterVenc, pageSize])

  const kpis = useMemo(() => {
    const seIdx = colIndex['Status Etapa']
    const dfIdx = colIndex['dt_finalizado']
    let finalizados = 0
    let emRota = 0
    let naoRota = 0
    let insucesso = 0
    for (let i = 0; i < filteredRows.length; i++) {
      const se = seIdx !== undefined ? (filteredRows[i][seIdx] || '').toLowerCase() : ''
      const df = dfIdx !== undefined ? (filteredRows[i][dfIdx] || '').trim() : ''
      if (se === 'finalizado' || df) finalizados++
      else if (se.includes('insucesso')) insucesso++
      else if (se.includes('não em rota') || se.includes('nao em rota')) naoRota++
      else if (se.includes('em rota')) emRota++
    }
    const total = filteredRows.length
    const pendentes = total - finalizados
    const pctFin = total > 0 ? (finalizados / total) * 100 : 0
    return { total, finalizados, pendentes, pctFin, emRota, naoRota, insucesso }
  }, [filteredRows, colIndex])

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const pageRows = useMemo(
    () => filteredRows.slice((page - 1) * pageSize, page * pageSize),
    [filteredRows, page, pageSize]
  )

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setUploading(true)
    setUploadPct(10)
    setUploadMsg('Lendo arquivo CSV...')
    setStatusBanner(null)

    try {
      const text = await file.text()
      const parsed = parseNsCsvText(text)
      if (parsed.columns.length === 0 || parsed.rows.length === 0) {
        throw new Error('Arquivo CSV vazio ou formato inválido (esperado delimitador ";").')
      }

      const res = await uploadNsEclusaSnapshot(parsed.columns, parsed.rows, file.name, (pct, msg) => {
        setUploadPct(pct)
        setUploadMsg(msg)
      })

      if (!res.ok) throw new Error(res.error || 'Erro ao publicar NS Eclusa Base.')

      setManifest(res.manifest || null)
      setColumns(parsed.columns)
      setRows(parsed.rows)
      const defaults = PRIORITY_COLUMNS.filter(c => parsed.columns.includes(c))
      setVisibleCols(defaults.length > 0 ? defaults : parsed.columns.slice(0, 18))
      setStatusBanner({
        type: 'ok',
        text: `Importação concluída: ${parsed.rows.length.toLocaleString('pt-BR')} registros (${parsed.columns.length} colunas) publicados no Cloudflare R2!`,
      })
    } catch (err: any) {
      setStatusBanner({
        type: 'err',
        text: err?.message || 'Falha ao importar o CSV.',
      })
    } finally {
      setUploading(false)
    }
  }

  const handleExportExcel = () => {
    const activeCols = visibleCols.length > 0 ? visibleCols : columns
    const data = filteredRows.map(r => {
      const obj: Record<string, string> = {}
      activeCols.forEach(c => {
        const idx = colIndex[c]
        obj[c] = idx !== undefined ? r[idx] || '' : ''
      })
      return obj
    })
    const ws = XLSX.utils.json_to_sheet(data)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'NS Eclusa Base')
    XLSX.writeFile(wb, `NS_Eclusa_Base_${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  const activeCols = visibleCols.length > 0 ? visibleCols : columns.slice(0, 18)

  return (
    <div className="space-y-4">
      {/* CABEÇALHO */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
            <Database size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-extrabold text-slate-900">
                NS Eclusa Base — Dados Completos (CD 994)
              </h2>
              {columns.length > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  {columns.length} colunas
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              {manifest
                ? `Última importação: ${new Date(manifest.updated_at).toLocaleString('pt-BR')} · Arquivo: ${manifest.source_file || 'CSV'} · Total: ${rows.length.toLocaleString('pt-BR')} linhas`
                : 'Nenhuma base importada ainda. Clique em Importar CSV (NS Eclusa).'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white shadow-xs cursor-pointer"
          >
            {uploading ? <Loader2 size={14} className="animate-spin" /> : <UploadCloud size={14} />}
            {uploading ? `Importando (${uploadPct}%)...` : 'Importar CSV (NS Eclusa)'}
          </button>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 cursor-pointer"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            Recarregar
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredRows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white cursor-pointer"
          >
            <Download size={13} />
            Excel
          </button>
        </div>
      </div>

      {/* BARRA DE PROGRESSO */}
      {uploading && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-blue-800">
            <span>{uploadMsg}</span>
            <span>{uploadPct}%</span>
          </div>
          <div className="h-2 bg-blue-100 rounded-full overflow-hidden">
            <div className="h-full bg-blue-600 transition-all" style={{ width: `${uploadPct}%` }} />
          </div>
        </div>
      )}

      {/* BANNER STATUS */}
      {statusBanner && (
        <div
          className={`rounded-xl p-3 border flex items-center gap-2 text-xs font-semibold ${
            statusBanner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {statusBanner.type === 'ok' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-400">Total Pedidos</div>
          <div className="text-lg font-black text-slate-900">{kpis.total.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-400">Finalizados</div>
          <div className="text-lg font-black text-emerald-700">{kpis.finalizados.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-400">Pendentes</div>
          <div className="text-lg font-black text-red-600">{kpis.pendentes.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-400">% Finalizado</div>
          <div className="text-lg font-black text-blue-700">{kpis.pctFin.toFixed(2).replace('.', ',')}%</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-400">Em Rota</div>
          <div className="text-lg font-black text-indigo-700">{kpis.emRota.toLocaleString('pt-BR')}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <div className="text-[10px] font-bold uppercase text-slate-400">Não em Rota / Insuc.</div>
          <div className="text-lg font-black text-amber-700">
            {(kpis.naoRota + kpis.insucesso).toLocaleString('pt-BR')}
          </div>
        </div>
      </div>

      {/* FILTROS + SELETOR DE COLUNAS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar pedido, cliente, cidade, carga..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500"
            />
          </div>

          <select
            value={filterStatus}
            onChange={e => setFilterStatus(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg"
          >
            <option value="ALL">Status Etapa: Todos ({statusOpts.length})</option>
            {statusOpts.map(o => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>

          <select
            value={filterTransp}
            onChange={e => setFilterTransp(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg max-w-[200px]"
          >
            <option value="ALL">Transportador: Todos ({transpOpts.length})</option>
            {transpOpts.map(o => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>

          <select
            value={filterVenc}
            onChange={e => setFilterVenc(e.target.value)}
            className="px-2.5 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg"
          >
            <option value="ALL">Vencimento: Todos ({vencOpts.length})</option>
            {vencOpts.map(o => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColPicker(prev => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 cursor-pointer"
            >
              <Columns size={13} />
              Colunas ({activeCols.length}/{columns.length})
            </button>
            {showColPicker && (
              <div className="absolute right-0 top-full mt-1 z-40 w-64 bg-white rounded-xl border border-slate-200 shadow-xl p-2 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] px-1">
                  <button
                    type="button"
                    onClick={() => setVisibleCols(columns)}
                    className="text-blue-600 font-bold hover:underline cursor-pointer"
                  >
                    Todas
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleCols(PRIORITY_COLUMNS.filter(c => columns.includes(c)))}
                    className="text-slate-600 font-bold hover:underline cursor-pointer"
                  >
                    Padrão
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                  {columns.map(c => {
                    const checked = activeCols.includes(c)
                    return (
                      <label key={c} className="flex items-center gap-2 px-1.5 py-1 text-[11px] hover:bg-slate-50 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setVisibleCols(prev =>
                              prev.includes(c) ? prev.filter(x => x !== c) : [...prev, c]
                            )
                          }
                        />
                        <span className="truncate">{c}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* TABELA */}
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>
            <strong>{filteredRows.length.toLocaleString('pt-BR')}</strong> registro(s) encontrado(s)
          </span>
          <div className="flex items-center gap-2">
            <span>Linhas/página:</span>
            <select
              value={pageSize}
              onChange={e => setPageSize(Number(e.target.value))}
              className="px-2 py-1 text-xs font-bold border border-slate-300 rounded-lg"
            >
              {[50, 100, 250, 500].map(n => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-auto max-h-[540px] rounded-xl border border-slate-200">
          {loading ? (
            <div className="p-10 flex items-center justify-center gap-2 text-slate-500 text-xs">
              <Loader2 size={18} className="animate-spin text-blue-600" />
              Carregando NS Eclusa Base...
            </div>
          ) : pageRows.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              Nenhum registro encontrado.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-[11px] whitespace-nowrap">
              <thead className="sticky top-0 z-10 bg-[#0e2a47] text-white text-[10px] font-bold uppercase">
                <tr>
                  {activeCols.map(c => (
                    <th key={c} className="py-2 px-2.5 border-r border-white/10">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageRows.map((r, rIdx) => (
                  <tr key={rIdx} className="hover:bg-blue-50/50">
                    {activeCols.map(c => {
                      const idx = colIndex[c]
                      const val = idx !== undefined ? r[idx] || '' : ''
                      return (
                        <td key={c} className="py-1.5 px-2.5 text-slate-700 border-r border-slate-100 max-w-[240px] truncate" title={val}>
                          {val || '—'}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* PAGINAÇÃO */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
            <span>
              Página <strong>{page}</strong> de <strong>{totalPages}</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-300 disabled:opacity-40 hover:bg-slate-100 cursor-pointer"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-slate-300 disabled:opacity-40 hover:bg-slate-100 cursor-pointer"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

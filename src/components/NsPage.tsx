import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import * as XLSX from 'xlsx'
import {
  Upload,
  RefreshCw,
  FileSpreadsheet,
  Download,
  Search,
  Filter,
  X,
  Columns3,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  Package,
  Clock,
  Activity,
  Hammer,
  UserCheck,
  Database,
  AlertCircle,
} from 'lucide-react'
import {
  fetchNsBaseSnapshot,
  parseNsCsvText,
  uploadNsBaseSnapshot,
  type NsBaseManifest,
} from '../lib/nsBaseService'

export type NsSubPage = 'ns_cliente' | 'ns_base'

interface NsPageProps {
  activeSubPage: NsSubPage
}

const ESSENTIAL_NS_COLUMNS = new Set([
  'CD Responsavel',
  'pedido_gemco',
  'romaneio',
  'nome_cliente',
  'cidade cliente',
  'uf cliente',
  'transportador',
  'codmodal',
  'tipo_volume',
  'Origem Venda',
  'data entrega prevista cliente',
  'Data Finalização',
  'Status_Cliente',
  'Ofensor NS',
  'dias_atraso_uteis',
  'farol_ns',
  'NS',
  'ultimo_evento',
])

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

export const NsPage: React.FC<NsPageProps> = ({ activeSubPage }) => {
  const [manifest, setManifest] = useState<NsBaseManifest | null>(null)
  const [columns, setColumns] = useState<string[]>([])
  const [rows, setRows] = useState<string[][]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<{ pct: number; msg: string } | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Filtros
  const [search, setSearch] = useState('')
  const [statusClienteFilter, setStatusClienteFilter] = useState('')
  const [ofensorFilter, setOfensorFilter] = useState('')
  const [transportadorFilter, setTransportadorFilter] = useState('')
  const [codModalFilter, setCodModalFilter] = useState('')
  const [tipoVolumeFilter, setTipoVolumeFilter] = useState('')

  // Ordenação e paginação
  const [sortColIdx, setSortColIdx] = useState<number | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(100)

  // Seletor de colunas (todas visíveis por padrão)
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(() => new Set())
  const [showColMenu, setShowColMenu] = useState(false)
  const [colSearch, setColSearch] = useState('')
  const colMenuRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const loadSnapshot = useCallback(async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const snap = await fetchNsBaseSnapshot()
      setManifest(snap.manifest)
      setColumns(snap.columns)
      setRows(snap.rows)
    } catch (e: any) {
      setErrorMsg(e?.message || 'Erro ao carregar a NS Base.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadSnapshot()
  }, [loadSnapshot])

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

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setErrorMsg(null)
    setUploading(true)
    setUploadProgress({ pct: 5, msg: `Lendo ${file.name}...` })

    try {
      const text = await file.text()
      setUploadProgress({ pct: 18, msg: 'Processando colunas e linhas do CSV...' })
      const parsed = parseNsCsvText(text)
      if (parsed.columns.length === 0 || parsed.rows.length === 0) {
        throw new Error('Arquivo CSV vazio ou inválido. Verifique se o separador é ponto e vírgula (;).')
      }

      // Atualiza imediatamente na tela
      setColumns(parsed.columns)
      setRows(parsed.rows)
      setPage(1)

      // Publica no Supabase Storage (bucket ns-base)
      const up = await uploadNsBaseSnapshot(parsed.columns, parsed.rows, file.name, (pct, msg) => {
        setUploadProgress({ pct, msg })
      })

      if (up.ok && up.manifest) {
        setManifest(up.manifest)
      } else {
        setErrorMsg(
          `Dados carregados localmente na tela (${parsed.rows.length.toLocaleString('pt-BR')} linhas), mas houve aviso ao salvar na nuvem: ${up.error || 'erro desconhecido'}`
        )
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao importar arquivo CSV.')
    } finally {
      setUploading(false)
      setTimeout(() => setUploadProgress(null), 2000)
    }
  }

  // Índices de colunas principais (case-insensitive)
  const colIdx = useMemo(() => {
    const map: Record<string, number> = {}
    columns.forEach((c, i) => {
      map[c.trim().toLowerCase()] = i
    })
    return map
  }, [columns])

  const iPedido = colIdx['pedido_gemco'] ?? -1
  const iCliente = colIdx['nome_cliente'] ?? -1
  const iCidade = colIdx['cidade cliente'] ?? -1
  const iRomaneio = colIdx['romaneio'] ?? -1
  const iNf = colIdx['numero_nf'] ?? -1
  const iStatusCli = colIdx['status_cliente'] ?? -1
  const iOfensor = colIdx['ofensor ns'] ?? -1
  const iTransp = colIdx['transportador'] ?? -1
  const iCodModal = colIdx['codmodal'] ?? -1
  const iTipoVol = colIdx['tipo_volume'] ?? -1

  // Opções únicas para os filtros
  const filterOptions = useMemo(() => {
    const statuses = new Set<string>()
    const ofensores = new Set<string>()
    const transps = new Set<string>()
    const modals = new Set<string>()
    const vols = new Set<string>()

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]
      if (iStatusCli >= 0 && row[iStatusCli]) statuses.add(row[iStatusCli])
      if (iOfensor >= 0 && row[iOfensor]) ofensores.add(row[iOfensor])
      if (iTransp >= 0 && row[iTransp]) transps.add(row[iTransp])
      if (iCodModal >= 0 && row[iCodModal]) modals.add(row[iCodModal])
      if (iTipoVol >= 0 && row[iTipoVol]) vols.add(row[iTipoVol])
    }
    const sortPt = (s: Set<string>) => Array.from(s).sort((a, b) => a.localeCompare(b, 'pt-BR'))
    return {
      statuses: sortPt(statuses),
      ofensores: sortPt(ofensores),
      transps: sortPt(transps),
      modals: sortPt(modals),
      vols: sortPt(vols),
    }
  }, [rows, iStatusCli, iOfensor, iTransp, iCodModal, iTipoVol])

  // Filtragem
  const filteredRows = useMemo(() => {
    const q = search.trim().toUpperCase()
    const out: string[][] = []

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r]
      if (statusClienteFilter && iStatusCli >= 0 && row[iStatusCli] !== statusClienteFilter) continue
      if (ofensorFilter && iOfensor >= 0 && row[iOfensor] !== ofensorFilter) continue
      if (transportadorFilter && iTransp >= 0 && row[iTransp] !== transportadorFilter) continue
      if (codModalFilter && iCodModal >= 0 && row[iCodModal] !== codModalFilter) continue
      if (tipoVolumeFilter && iTipoVol >= 0 && row[iTipoVol] !== tipoVolumeFilter) continue

      if (q) {
        const hit =
          (iPedido >= 0 && (row[iPedido] || '').toUpperCase().includes(q)) ||
          (iCliente >= 0 && (row[iCliente] || '').toUpperCase().includes(q)) ||
          (iCidade >= 0 && (row[iCidade] || '').toUpperCase().includes(q)) ||
          (iRomaneio >= 0 && (row[iRomaneio] || '').toUpperCase().includes(q)) ||
          (iNf >= 0 && (row[iNf] || '').toUpperCase().includes(q)) ||
          (iTransp >= 0 && (row[iTransp] || '').toUpperCase().includes(q))
        if (!hit) continue
      }
      out.push(row)
    }
    return out
  }, [
    rows,
    search,
    statusClienteFilter,
    ofensorFilter,
    transportadorFilter,
    codModalFilter,
    tipoVolumeFilter,
    iStatusCli,
    iOfensor,
    iTransp,
    iCodModal,
    iTipoVol,
    iPedido,
    iCliente,
    iCidade,
    iRomaneio,
    iNf,
  ])

  // KPIs
  const kpis = useMemo(() => {
    let dentro = 0
    let fora = 0
    let comOfensor = 0
    for (let r = 0; r < filteredRows.length; r++) {
      const row = filteredRows[r]
      const st = (iStatusCli >= 0 ? row[iStatusCli] : '').toUpperCase()
      if (st.includes('DENTRO')) dentro++
      else if (st.includes('FORA')) fora++
      if (iOfensor >= 0 && row[iOfensor]) comOfensor++
    }
    const baseNs = dentro + fora
    const pctNs = baseNs > 0 ? (dentro / baseNs) * 100 : 0
    return { total: filteredRows.length, dentro, fora, pctNs, comOfensor }
  }, [filteredRows, iStatusCli, iOfensor])

  // Ordenação
  const sortedRows = useMemo(() => {
    if (sortColIdx === null) return filteredRows
    const dir = sortDir === 'asc' ? 1 : -1
    return [...filteredRows].sort((a, b) => {
      const va = a[sortColIdx] ?? ''
      const vb = b[sortColIdx] ?? ''
      return va.localeCompare(vb, 'pt-BR', { numeric: true }) * dir
    })
  }, [filteredRows, sortColIdx, sortDir])

  useEffect(() => {
    setPage(1)
  }, [search, statusClienteFilter, ofensorFilter, transportadorFilter, codModalFilter, tipoVolumeFilter, pageSize])

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return sortedRows.slice(start, start + pageSize)
  }, [sortedRows, safePage, pageSize])

  const visibleColumnIndices = useMemo(() => {
    const list: number[] = []
    columns.forEach((col, idx) => {
      if (!hiddenCols.has(col)) list.push(idx)
    })
    return list
  }, [columns, hiddenCols])

  const handleSort = (idx: number) => {
    if (sortColIdx === idx) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortColIdx(idx)
      setSortDir('asc')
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
    statusClienteFilter ||
    ofensorFilter ||
    transportadorFilter ||
    codModalFilter ||
    tipoVolumeFilter
  )

  const clearFilters = () => {
    setSearch('')
    setStatusClienteFilter('')
    setOfensorFilter('')
    setTransportadorFilter('')
    setCodModalFilter('')
    setTipoVolumeFilter('')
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
    XLSX.utils.book_append_sheet(wb, ws, 'NS_Base')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    XLSX.writeFile(wb, `NS_Base_CD994_${stamp}.xlsx`)
  }

  const handleExportCsv = () => {
    if (sortedRows.length === 0) return
    const esc = (v: any) => {
      const s = String(v ?? '')
      return s.includes(';') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s
    }
    const visCols = visibleColumnIndices.map(i => columns[i])
    const lines = [visCols.map(esc).join(';')]
    for (let r = 0; r < sortedRows.length; r++) {
      const row = sortedRows[r]
      lines.push(visibleColumnIndices.map(i => esc(row[i])).join(';'))
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    a.href = url
    a.download = `NS_Base_CD994_${stamp}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const filteredColMenuList = useMemo(() => {
    const q = colSearch.trim().toUpperCase()
    if (!q) return columns
    return columns.filter(c => c.toUpperCase().includes(q))
  }, [columns, colSearch])

  // SUBPÁGINA 1: NS CLIENTE (EM CONSTRUÇÃO)
  if (activeSubPage === 'ns_cliente') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 sm:p-14 shadow-xs flex flex-col items-center justify-center text-center space-y-5 min-h-[440px]">
        <div className="relative">
          <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-100 border border-blue-200 flex items-center justify-center text-blue-600 shadow-inner">
            <UserCheck size={36} />
          </div>
          <span className="absolute -bottom-2 -right-2 w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-md border-2 border-white">
            <Hammer size={15} />
          </span>
        </div>

        <div className="space-y-2 max-w-md">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold uppercase tracking-wide">
            <Clock size={12} /> Em Construção
          </div>
          <h2 className="text-xl font-black text-slate-900 tracking-tight">NS — NS Cliente</h2>
          <p className="text-sm text-slate-500 leading-relaxed">
            Painel executivo de Nível de Serviço ao Cliente (metas, farol, ofensores e curva por transportador/modal) conectado à <strong>NS Base</strong>.
          </p>
        </div>

        <div className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 max-w-md">
          Base carregada e pronta: <strong className="text-slate-800">{rows.length.toLocaleString('pt-BR')}</strong> registros disponíveis na <strong>NS Base</strong>.
        </div>
      </div>
    )
  }

  // SUBPÁGINA 2: NS BASE
  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={handleFileImport}
      />

      {/* CABEÇALHO NS BASE */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-sm">
            <Database size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-black text-slate-900 tracking-tight">
                NS Base — Dados Completos (CD 994)
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                {columns.length || 109} colunas
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
              <Clock size={11} className="text-slate-400" />
              <span>Última importação: <strong className="text-slate-700">{formatDateTimePt(manifest?.updated_at)}</strong></span>
              {manifest?.source_file && (
                <>
                  <span>•</span>
                  <span>Arquivo: <strong className="text-slate-700">{manifest.source_file}</strong></span>
                </>
              )}
              <span>•</span>
              <span>Total: <strong className="text-slate-700">{rows.length.toLocaleString('pt-BR')}</strong> linhas</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <Upload size={13} />
            {uploading ? 'Importando...' : 'Importar CSV (NS Base)'}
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

      {/* BARRA DE PROGRESSO DE IMPORTAÇÃO */}
      {uploadProgress && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs font-bold text-blue-900">
            <span className="flex items-center gap-2">
              <RefreshCw size={13} className="animate-spin text-blue-600" />
              {uploadProgress.msg}
            </span>
            <span>{uploadProgress.pct}%</span>
          </div>
          <div className="w-full h-1.5 bg-blue-100 rounded-full overflow-hidden">
            <div className="h-full bg-blue-600 transition-all duration-300" style={{ width: `${uploadProgress.pct}%` }} />
          </div>
        </div>
      )}

      {/* BANNER DE ERRO */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5 text-xs text-rose-700 font-medium flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-500 hover:text-rose-700 cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* KPIs NS BASE */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <Package size={11} className="text-slate-400" /> Total Pedidos
          </div>
          <div className="text-lg font-black text-slate-900 mt-1">{kpis.total.toLocaleString('pt-BR')}</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <CheckCircle2 size={11} className="text-emerald-600" /> Dentro do Prazo
          </div>
          <div className="text-lg font-black text-emerald-700 mt-1">{kpis.dentro.toLocaleString('pt-BR')}</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <AlertTriangle size={11} className="text-rose-600" /> Fora do Prazo
          </div>
          <div className="text-lg font-black text-rose-700 mt-1">{kpis.fora.toLocaleString('pt-BR')}</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <Activity size={11} className="text-blue-600" /> % NS (Prazo)
          </div>
          <div className="text-lg font-black text-blue-700 mt-1">
            {kpis.pctNs.toFixed(1).replace('.', ',')}%
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500 flex items-center gap-1">
            <AlertCircle size={11} className="text-amber-600" /> Com Ofensor NS
          </div>
          <div className="text-lg font-black text-amber-700 mt-1">{kpis.comOfensor.toLocaleString('pt-BR')}</div>
        </div>
      </div>

      {/* FILTROS + SELETOR DE COLUNAS */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5">
            <Filter size={13} className="text-blue-600" /> Filtros da NS Base
          </span>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative" ref={colMenuRef}>
              <button
                type="button"
                onClick={() => setShowColMenu(v => !v)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Columns3 size={13} className="text-blue-600" />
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
                          setHiddenCols(new Set(columns.filter(c => !ESSENTIAL_NS_COLUMNS.has(c))))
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
                            className="rounded border-slate-300 text-blue-600"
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
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Busca Rápida</label>
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Pedido, cliente, cidade..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Status Cliente</label>
            <select
              value={statusClienteFilter}
              onChange={e => setStatusClienteFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todos ({filterOptions.statuses.length})</option>
              {filterOptions.statuses.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Ofensor NS</label>
            <select
              value={ofensorFilter}
              onChange={e => setOfensorFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todos ({filterOptions.ofensores.length})</option>
              {filterOptions.ofensores.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Transportador</label>
            <select
              value={transportadorFilter}
              onChange={e => setTransportadorFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todos ({filterOptions.transps.length})</option>
              {filterOptions.transps.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Cod. Modal</label>
            <select
              value={codModalFilter}
              onChange={e => setCodModalFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todos ({filterOptions.modals.length})</option>
              {filterOptions.modals.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Tipo Volume</label>
            <select
              value={tipoVolumeFilter}
              onChange={e => setTipoVolumeFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todos ({filterOptions.vols.length})</option>
              {filterOptions.vols.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* TABELA NS BASE */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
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
            <RefreshCw size={24} className="animate-spin text-blue-600" />
            <span className="text-xs font-medium">Carregando NS Base...</span>
          </div>
        ) : columns.length === 0 || rows.length === 0 ? (
          <div className="py-16 px-6 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center">
              <Upload size={26} />
            </div>
            <div className="max-w-md space-y-1">
              <h3 className="text-sm font-black text-slate-800">Nenhuma planilha NS Base importada</h3>
              <p className="text-xs text-slate-500">
                Clique em <strong>Importar CSV (NS Base)</strong> acima e selecione o arquivo <code>CD_RESP_Dados completos_data.csv</code> da pasta <code>NS</code>.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead className="sticky top-0 z-10 bg-[#0b2545] text-white text-[10px] uppercase">
                  <tr>
                    {visibleColumnIndices.map(idx => {
                      const col = columns[idx]
                      const isSorted = sortColIdx === idx
                      return (
                        <th
                          key={col}
                          onClick={() => handleSort(idx)}
                          className="px-2.5 py-2 text-left font-bold whitespace-nowrap cursor-pointer select-none hover:bg-[#12335e] border-r border-white/10"
                        >
                          <span className="inline-flex items-center gap-1">
                            {col}
                            {isSorted ? (
                              sortDir === 'asc' ? (
                                <ArrowUp size={11} className="text-cyan-300" />
                              ) : (
                                <ArrowDown size={11} className="text-cyan-300" />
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
                    <tr key={rIdx} className="hover:bg-blue-50/40">
                      {visibleColumnIndices.map(idx => {
                        const col = columns[idx]
                        const colLow = col.trim().toLowerCase()
                        const val = row[idx] || ''

                        if (colLow === 'status_cliente' && val) {
                          const isDentro = val.toUpperCase().includes('DENTRO')
                          const isFora = val.toUpperCase().includes('FORA')
                          return (
                            <td key={col} className="px-2.5 py-1.5 whitespace-nowrap">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  isDentro
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : isFora
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                                }`}
                              >
                                {val}
                              </span>
                            </td>
                          )
                        }

                        if (colLow === 'ofensor ns' && val) {
                          return (
                            <td key={col} className="px-2.5 py-1.5 whitespace-nowrap">
                              <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                {val}
                              </span>
                            </td>
                          )
                        }

                        return (
                          <td
                            key={col}
                            className={`px-2.5 py-1.5 whitespace-nowrap ${
                              colLow === 'pedido_gemco' || colLow === 'romaneio'
                                ? 'font-mono font-bold text-slate-900'
                                : 'text-slate-700'
                            }`}
                          >
                            {val || '-'}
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

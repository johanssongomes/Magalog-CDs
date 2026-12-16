import React, { useState, useMemo, useRef, useEffect } from 'react'
import * as XLSX from 'xlsx'
import {
  Filter,
  X,
  FileSpreadsheet,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Calendar,
  Truck,
  BarChart3,
  AlertTriangle,
  RefreshCw,
  Clock,
  Maximize2,
  Minimize2,
  MapPin,
  Search,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import type { NsBaseManifest } from '../lib/nsBaseService'

interface NsClienteDashboardProps {
  columns: string[]
  rows: string[][]
  manifest: NsBaseManifest | null
  loading: boolean
}

interface AggStats {
  key: string
  dentro: number
  fora: number
  ped: number
  atrasoCd: number
  atrasoTransp: number
  prazoSum: number
  prazoCount: number
}

function createAgg(key: string): AggStats {
  return { key, dentro: 0, fora: 0, ped: 0, atrasoCd: 0, atrasoTransp: 0, prazoSum: 0, prazoCount: 0 }
}

function parseBrDateToIso(raw: string): { iso: string; label: string } | null {
  const s = (raw || '').trim()
  if (!s) return null
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  if (m) {
    return { iso: `${m[3]}-${m[2]}-${m[1]}`, label: `${m[1]}/${m[2]}` }
  }
  const m2 = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m2) {
    return { iso: `${m2[1]}-${m2[2]}-${m2[3]}`, label: `${m2[3]}/${m2[2]}` }
  }
  return null
}

function fmtPct(num: number, den: number): string {
  if (!den) return '0,00%'
  return `${((num / den) * 100).toFixed(2).replace('.', ',')}%`
}

function pctNum(num: number, den: number): number {
  return den > 0 ? (num / den) * 100 : 0
}

function getNsCellTone(pct: number): string {
  if (pct >= 96) return 'bg-emerald-50 text-emerald-800 border-emerald-200'
  return 'bg-rose-50 text-rose-700 border-rose-200'
}

const FAIXA_ORDER = ['D1', 'D2', 'D3', 'D4', 'D5', 'Maior D5']

type CarrierPorte = 'GG' | 'G' | 'M' | 'P'
const PORTE_LIST: CarrierPorte[] = ['GG', 'G', 'M', 'P']
const PORTE_RANK: Record<CarrierPorte, number> = { GG: 4, G: 3, M: 2, P: 1 }

function getCarrierPorte(sharePct: number): CarrierPorte {
  if (sharePct >= 10) return 'GG'
  if (sharePct >= 5) return 'G'
  if (sharePct >= 1) return 'M'
  return 'P'
}

function getPorteBadgeTone(porte: CarrierPorte): string {
  if (porte === 'GG') return 'bg-purple-600 text-white shadow-2xs'
  if (porte === 'G') return 'bg-blue-600 text-white shadow-2xs'
  if (porte === 'M') return 'bg-amber-100 text-amber-800 border border-amber-300'
  return 'bg-slate-100 text-slate-600 border border-slate-200'
}

type TranspSortKey = 'key' | 'dentro' | 'fora' | 'ped' | 'ns' | 'atrasoCd' | 'atrasoTransp' | 'impacto'

interface MultiSelectDropdownProps {
  label: string
  options: string[]
  selected: string[]
  onChange: (next: string[]) => void
  allLabel?: string
}

const MultiSelectDropdown: React.FC<MultiSelectDropdownProps> = ({
  label,
  options,
  selected,
  onChange,
  allLabel = 'Todos',
}) => {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  const filteredOpts = useMemo(() => {
    const term = q.trim().toUpperCase()
    if (!term) return options
    return options.filter(o => o.toUpperCase().includes(term))
  }, [options, q])

  const toggleVal = (v: string) => {
    onChange(selected.includes(v) ? selected.filter(x => x !== v) : [...selected, v])
  }

  const buttonText =
    selected.length === 0
      ? `${allLabel} (${options.length})`
      : selected.length === 1
      ? selected[0]
      : `${selected.length} selecionados`

  return (
    <div ref={wrapRef} className="relative">
      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">{label}</label>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className={`w-full px-2.5 py-1.5 rounded-lg border text-xs flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
          selected.length > 0
            ? 'border-blue-400 bg-blue-50/60 text-blue-900 font-bold'
            : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300'
        }`}
      >
        <span className="truncate text-left">{buttonText}</span>
        <span className="inline-flex items-center gap-1 shrink-0">
          {selected.length > 0 && (
            <span
              role="button"
              onClick={e => {
                e.stopPropagation()
                onChange([])
              }}
              title="Limpar seleção"
              className="p-0.5 rounded hover:bg-blue-200/70 text-blue-700"
            >
              <X size={11} />
            </span>
          )}
          <ChevronDown size={13} className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 mt-1 min-w-[220px] bg-white rounded-xl border border-slate-200 shadow-xl z-40 p-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-[10px] font-black text-slate-500 uppercase">
              {selected.length > 0 ? `${selected.length} marcado(s)` : 'Múltipla seleção'}
            </span>
            <div className="flex items-center gap-2 text-[10.5px] font-bold">
              <button
                type="button"
                onClick={() => onChange([...options])}
                className="text-blue-600 hover:underline cursor-pointer"
              >
                Marcar todos
              </button>
              <button
                type="button"
                onClick={() => onChange([])}
                className="text-rose-600 hover:underline cursor-pointer"
              >
                Limpar
              </button>
            </div>
          </div>

          {options.length > 6 && (
            <input
              type="text"
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder={`Buscar ${label.toLowerCase()}...`}
              className="w-full px-2 py-1 rounded-lg border border-slate-200 text-xs text-slate-800"
            />
          )}

          <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
            {filteredOpts.length === 0 ? (
              <div className="py-3 text-center text-[11px] text-slate-400">Nenhuma opção encontrada</div>
            ) : (
              filteredOpts.map(opt => {
                const checked = selected.includes(opt)
                return (
                  <label
                    key={opt}
                    className={`flex items-center gap-2 px-1.5 py-1.5 text-xs cursor-pointer rounded hover:bg-blue-50/60 ${
                      checked ? 'bg-blue-50/40 font-bold text-blue-900' : 'text-slate-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleVal(opt)}
                      className="rounded border-slate-300 text-blue-600 shrink-0"
                    />
                    <span className="truncate" title={opt}>
                      {opt}
                    </span>
                  </label>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

const NS_FILTERS_STORAGE_KEY = 'ns_cliente_dashboard_filters_v1'

interface SavedNsFilters {
  selectedSemanas?: string[]
  selectedModais?: string[]
  selectedTransps?: string[]
  selectedOfensores?: string[]
  selectedOrigens?: string[]
  showVolOnDaily?: boolean
  transpSortKey?: TranspSortKey
  transpSortDir?: 'asc' | 'desc'
  dailySortKey?: string
  dailySortDir?: 'asc' | 'desc'
  focusDaily?: boolean
  selectedDailyDates?: string[]
  dailyMetaFilter?: 'all' | 'dentro' | 'fora'
  selectedPortes?: CarrierPorte[]
  onlyRank96?: boolean
  cityViewMode?: 'diarizado' | 'acumulado'
  citySortKey?: string
  citySortDir?: 'asc' | 'desc'
  cityMetaFilter?: 'all' | 'dentro' | 'fora'
  citySearch?: string
  expandedLocs?: string[]
}

function loadSavedNsFilters(): SavedNsFilters {
  try {
    const raw = localStorage.getItem(NS_FILTERS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export const NsClienteDashboard: React.FC<NsClienteDashboardProps> = ({
  columns,
  rows,
  manifest,
  loading,
}) => {
  const initialSaved = useMemo(() => loadSavedNsFilters(), [])

  // Filtros interativos (todos com múltipla seleção, persistidos no localStorage)
  const [selectedSemanas, setSelectedSemanas] = useState<string[]>(() =>
    Array.isArray(initialSaved.selectedSemanas) ? initialSaved.selectedSemanas : []
  )
  const [selectedModais, setSelectedModais] = useState<string[]>(() =>
    Array.isArray(initialSaved.selectedModais) ? initialSaved.selectedModais : []
  )
  const [selectedTransps, setSelectedTransps] = useState<string[]>(() =>
    Array.isArray(initialSaved.selectedTransps) ? initialSaved.selectedTransps : []
  )
  const [selectedOfensores, setSelectedOfensores] = useState<string[]>(() =>
    Array.isArray(initialSaved.selectedOfensores) ? initialSaved.selectedOfensores : []
  )
  const [selectedOrigens, setSelectedOrigens] = useState<string[]>(() =>
    Array.isArray(initialSaved.selectedOrigens) ? initialSaved.selectedOrigens : []
  )

  const toggleArr = (setter: React.Dispatch<React.SetStateAction<string[]>>, val: string) => {
    setter(prev => (prev.includes(val) ? prev.filter(x => x !== val) : [...prev, val]))
  }
  const toggleModalFilter = (m: string) => toggleArr(setSelectedModais, m)

  // Controles do Diarizado e Tabela Transportador (sempre por Data Prevista Cliente)
  const [showVolOnDaily, setShowVolOnDaily] = useState<boolean>(() =>
    typeof initialSaved.showVolOnDaily === 'boolean' ? initialSaved.showVolOnDaily : true
  )
  const [transpSortKey, setTranspSortKey] = useState<TranspSortKey>(() => initialSaved.transpSortKey || 'ns')
  const [transpSortDir, setTranspSortDir] = useState<'asc' | 'desc'>(() =>
    initialSaved.transpSortDir === 'desc' ? 'desc' : 'asc'
  )
  const [dailySortKey, setDailySortKey] = useState<string>(() => initialSaved.dailySortKey || 'impacto')
  const [dailySortDir, setDailySortDir] = useState<'asc' | 'desc'>(() =>
    initialSaved.dailySortDir === 'asc' ? 'asc' : 'desc'
  )
  const [focusDaily, setFocusDaily] = useState<boolean>(() => Boolean(initialSaved.focusDaily))
  const [selectedDailyDates, setSelectedDailyDates] = useState<string[]>(() =>
    Array.isArray(initialSaved.selectedDailyDates) ? initialSaved.selectedDailyDates : []
  )
  const [dailyMetaFilter, setDailyMetaFilter] = useState<'all' | 'dentro' | 'fora'>(() =>
    initialSaved.dailyMetaFilter === 'dentro' || initialSaved.dailyMetaFilter === 'fora'
      ? initialSaved.dailyMetaFilter
      : 'all'
  )
  const [selectedPortes, setSelectedPortes] = useState<CarrierPorte[]>(() =>
    Array.isArray(initialSaved.selectedPortes)
      ? initialSaved.selectedPortes.filter((p): p is CarrierPorte => PORTE_LIST.includes(p))
      : []
  )
  const [onlyRank96, setOnlyRank96] = useState<boolean>(() => Boolean(initialSaved.onlyRank96))

  // Controles do Painel por Cidade Cliente (Diarizado / Acumulado)
  const [cityViewMode, setCityViewMode] = useState<'diarizado' | 'acumulado'>(() =>
    initialSaved.cityViewMode === 'acumulado' ? 'acumulado' : 'diarizado'
  )
  const [citySortKey, setCitySortKey] = useState<string>(() => initialSaved.citySortKey || 'ped')
  const [citySortDir, setCitySortDir] = useState<'asc' | 'desc'>(() =>
    initialSaved.citySortDir === 'asc' ? 'asc' : 'desc'
  )
  const [cityMetaFilter, setCityMetaFilter] = useState<'all' | 'dentro' | 'fora'>(() =>
    initialSaved.cityMetaFilter === 'dentro' || initialSaved.cityMetaFilter === 'fora'
      ? initialSaved.cityMetaFilter
      : 'all'
  )
  const [citySearch, setCitySearch] = useState<string>(() =>
    typeof initialSaved.citySearch === 'string' ? initialSaved.citySearch : ''
  )
  const [expandedLocs, setExpandedLocs] = useState<string[]>(() =>
    Array.isArray(initialSaved.expandedLocs) ? initialSaved.expandedLocs : []
  )

  // Persiste automaticamente todos os filtros e opções ao alterar
  useEffect(() => {
    try {
      const payload: SavedNsFilters = {
        selectedSemanas,
        selectedModais,
        selectedTransps,
        selectedOfensores,
        selectedOrigens,
        showVolOnDaily,
        transpSortKey,
        transpSortDir,
        dailySortKey,
        dailySortDir,
        focusDaily,
        selectedDailyDates,
        dailyMetaFilter,
        selectedPortes,
        onlyRank96,
        cityViewMode,
        citySortKey,
        citySortDir,
        cityMetaFilter,
        citySearch,
        expandedLocs,
      }
      localStorage.setItem(NS_FILTERS_STORAGE_KEY, JSON.stringify(payload))
    } catch {}
  }, [
    selectedSemanas,
    selectedModais,
    selectedTransps,
    selectedOfensores,
    selectedOrigens,
    showVolOnDaily,
    transpSortKey,
    transpSortDir,
    dailySortKey,
    dailySortDir,
    focusDaily,
    selectedDailyDates,
    dailyMetaFilter,
    selectedPortes,
    onlyRank96,
    cityViewMode,
    citySortKey,
    citySortDir,
    cityMetaFilter,
    citySearch,
    expandedLocs,
  ])

  // Mapa rápido de colunas
  const colIdx = useMemo(() => {
    const map: Record<string, number> = {}
    columns.forEach((c, i) => {
      map[c.trim().toLowerCase()] = i
    })
    return map
  }, [columns])

  const iTranspGrupo = colIdx['transportador (grupo)'] ?? colIdx['transportador'] ?? -1
  const iModalTransp = colIdx['modal transp'] ?? -1
  const iSemana = colIdx['semana prometida'] ?? -1
  const iFaixa = colIdx['prazo_cliente (grupo)'] ?? -1
  const iPrazo = colIdx['prazo_cliente'] ?? -1
  const iStatusCli = colIdx['status_cliente'] ?? -1
  const iQtdDentro = colIdx['qtd dentro'] ?? -1
  const iQtdFora = colIdx['qtd fora'] ?? -1
  const iNs = colIdx['ns'] ?? -1
  const iAtrasoCd = colIdx['% atraso cd'] ?? -1
  const iAtrasoTransp = colIdx['% atraso transporte'] ?? -1
  const iOfensor = colIdx['ofensor ns'] ?? -1
  const iOrigem = colIdx['origem venda'] ?? -1
  const iDtPrev = colIdx['data entrega prevista cliente'] ?? -1
  const iCidadeCli = colIdx['cidade cliente'] ?? -1
  const iLocCom = colIdx['localizacao_comercial'] ?? -1

  // Opções únicas para os filtros
  const filterOptions = useMemo(() => {
    const semanas = new Set<string>()
    const modais = new Set<string>()
    const transps = new Set<string>()
    const ofensores = new Set<string>()
    const origens = new Set<string>()

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      if (iSemana >= 0 && r[iSemana]) semanas.add(r[iSemana])
      if (iModalTransp >= 0 && r[iModalTransp]) modais.add(r[iModalTransp])
      if (iTranspGrupo >= 0 && r[iTranspGrupo]) transps.add(r[iTranspGrupo])
      if (iOfensor >= 0 && r[iOfensor]) ofensores.add(r[iOfensor])
      if (iOrigem >= 0 && r[iOrigem]) origens.add(r[iOrigem])
    }

    const sortPt = (s: Set<string>) => Array.from(s).sort((a, b) => a.localeCompare(b, 'pt-BR'))
    return {
      semanas: sortPt(semanas),
      modais: sortPt(modais),
      transps: sortPt(transps),
      ofensores: sortPt(ofensores),
      origens: sortPt(origens),
    }
  }, [rows, iSemana, iModalTransp, iTranspGrupo, iOfensor, iOrigem])

  // Linhas filtradas (todos os filtros com múltipla seleção)
  const filteredRows = useMemo(() => {
    if (
      selectedSemanas.length === 0 &&
      selectedModais.length === 0 &&
      selectedTransps.length === 0 &&
      selectedOfensores.length === 0 &&
      selectedOrigens.length === 0
    ) {
      return rows
    }
    const semSet = new Set(selectedSemanas)
    const modalSet = new Set(selectedModais)
    const transpSet = new Set(selectedTransps)
    const ofSet = new Set(selectedOfensores)
    const origSet = new Set(selectedOrigens)
    const out: string[][] = []
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      if (semSet.size > 0 && iSemana >= 0 && !semSet.has(r[iSemana])) continue
      if (modalSet.size > 0 && iModalTransp >= 0 && !modalSet.has(r[iModalTransp])) continue
      if (transpSet.size > 0 && iTranspGrupo >= 0 && !transpSet.has(r[iTranspGrupo])) continue
      if (ofSet.size > 0 && iOfensor >= 0 && !ofSet.has(r[iOfensor])) continue
      if (origSet.size > 0 && iOrigem >= 0 && !origSet.has(r[iOrigem])) continue
      out.push(r)
    }
    return out
  }, [
    rows,
    selectedSemanas,
    selectedModais,
    selectedTransps,
    selectedOfensores,
    selectedOrigens,
    iSemana,
    iModalTransp,
    iTranspGrupo,
    iOfensor,
    iOrigem,
  ])

  // Agregação completa em 1 única passada ultrarrápida
  const analytics = useMemo(() => {
    const total = createAgg('Total geral')
    const byTransp = new Map<string, AggStats>()
    const byLoc = new Map<string, AggStats>()
    const byLocCity = new Map<string, Map<string, AggStats>>()
    const byModal = new Map<string, AggStats>()
    const bySemana = new Map<string, AggStats>()
    const byFaixa = new Map<string, AggStats>()
    const byOfensor = new Map<string, number>()

    // Diarizado: transportador / localização / cidade -> isoDate -> { dentro, ped, atrasoCd, atrasoTransp }
    const dailyDatesMap = new Map<string, string>() // iso -> label dd/mm
    const dailyByTransp = new Map<string, Map<string, { dentro: number; ped: number; atrasoCd: number; atrasoTransp: number }>>()
    const dailyByLoc = new Map<string, Map<string, { dentro: number; ped: number; atrasoCd: number; atrasoTransp: number }>>()
    const dailyByLocCity = new Map<string, Map<string, Map<string, { dentro: number; ped: number; atrasoCd: number; atrasoTransp: number }>>>()
    const dailyTotals = new Map<string, { dentro: number; ped: number; atrasoCd: number; atrasoTransp: number }>()

    const addTo = (
      bucket: AggStats,
      isDentro: boolean,
      isFora: boolean,
      isAtrasoCd: boolean,
      isAtrasoTransp: boolean,
      prazoVal: number | null
    ) => {
      bucket.ped += 1
      if (isDentro) bucket.dentro += 1
      else if (isFora) bucket.fora += 1
      if (isAtrasoCd) bucket.atrasoCd += 1
      if (isAtrasoTransp) bucket.atrasoTransp += 1
      if (prazoVal !== null) {
        bucket.prazoSum += prazoVal
        bucket.prazoCount += 1
      }
    }

    for (let i = 0; i < filteredRows.length; i++) {
      const r = filteredRows[i]

      const stCli = (iStatusCli >= 0 ? r[iStatusCli] : '').toUpperCase()
      const qD = (iQtdDentro >= 0 ? r[iQtdDentro] : '').toUpperCase()
      const qF = (iQtdFora >= 0 ? r[iQtdFora] : '').toUpperCase()
      const nsVal = iNs >= 0 ? r[iNs] : ''

      const isDentro = qD === 'DENTRO' || stCli.includes('DENTRO') || nsVal === '1'
      const isFora = !isDentro && (qF === 'FORA' || stCli.includes('FORA') || nsVal === '0')
      const isAtrasoCd = iAtrasoCd >= 0 && (r[iAtrasoCd] === '1' || Number(r[iAtrasoCd]) === 1)
      const ofensorUpper = (iOfensor >= 0 ? (r[iOfensor] || '') : '').toUpperCase()
      const isOcorrenciaTransp =
        isFora &&
        !isAtrasoCd &&
        (ofensorUpper.includes('OCORRENCIA') ||
          ofensorUpper.includes('OCORRÊNCIA') ||
          ofensorUpper.includes('AVARIA') ||
          ofensorUpper.includes('EXTRAVIO'))
      const isAtrasoTransp =
        (iAtrasoTransp >= 0 && (r[iAtrasoTransp] === '1' || Number(r[iAtrasoTransp]) === 1)) ||
        isOcorrenciaTransp

      let prazoVal: number | null = null
      if (iPrazo >= 0 && r[iPrazo]) {
        const n = Number(r[iPrazo].replace(',', '.'))
        if (Number.isFinite(n)) prazoVal = n
      }

      addTo(total, isDentro, isFora, isAtrasoCd, isAtrasoTransp, prazoVal)

      // 1. Transportador
      const tKey = (iTranspGrupo >= 0 && r[iTranspGrupo]) || 'SEM TRANSPORTADOR'
      let tAgg = byTransp.get(tKey)
      if (!tAgg) {
        tAgg = createAgg(tKey)
        byTransp.set(tKey, tAgg)
      }
      addTo(tAgg, isDentro, isFora, isAtrasoCd, isAtrasoTransp, prazoVal)

      // 1b. Localização Comercial -> Cidade Cliente
      const locKey = (iLocCom >= 0 && (r[iLocCom] || '').trim()) || 'SEM LOCALIZAÇÃO'
      let locAgg = byLoc.get(locKey)
      if (!locAgg) {
        locAgg = createAgg(locKey)
        byLoc.set(locKey, locAgg)
      }
      addTo(locAgg, isDentro, isFora, isAtrasoCd, isAtrasoTransp, prazoVal)

      const cKey = (iCidadeCli >= 0 && (r[iCidadeCli] || '').trim()) || 'SEM CIDADE'
      let locCitiesMap = byLocCity.get(locKey)
      if (!locCitiesMap) {
        locCitiesMap = new Map()
        byLocCity.set(locKey, locCitiesMap)
      }
      let cAgg = locCitiesMap.get(cKey)
      if (!cAgg) {
        cAgg = createAgg(cKey)
        locCitiesMap.set(cKey, cAgg)
      }
      addTo(cAgg, isDentro, isFora, isAtrasoCd, isAtrasoTransp, prazoVal)

      // 2. Modal Transp
      const mKey = (iModalTransp >= 0 && r[iModalTransp]) || 'OUTROS'
      let mAgg = byModal.get(mKey)
      if (!mAgg) {
        mAgg = createAgg(mKey)
        byModal.set(mKey, mAgg)
      }
      addTo(mAgg, isDentro, isFora, isAtrasoCd, isAtrasoTransp, prazoVal)

      // 3. Semana Prometida
      const sKey = (iSemana >= 0 && r[iSemana]) || 'Sem Semana'
      let sAgg = bySemana.get(sKey)
      if (!sAgg) {
        sAgg = createAgg(sKey)
        bySemana.set(sKey, sAgg)
      }
      addTo(sAgg, isDentro, isFora, isAtrasoCd, isAtrasoTransp, prazoVal)

      // 4. Faixa Ofertado Cliente
      const fKey = (iFaixa >= 0 && r[iFaixa]) || 'Outros'
      let fAgg = byFaixa.get(fKey)
      if (!fAgg) {
        fAgg = createAgg(fKey)
        byFaixa.set(fKey, fAgg)
      }
      addTo(fAgg, isDentro, isFora, isAtrasoCd, isAtrasoTransp, prazoVal)

      // 5. Ofensores
      const ofKey = iOfensor >= 0 ? (r[iOfensor] || '').trim() : ''
      if (ofKey) {
        byOfensor.set(ofKey, (byOfensor.get(ofKey) || 0) + 1)
      }

      // 6. Diarizado por Transportador e Cidade (sempre Data Prevista Cliente)
      const rawDt = iDtPrev >= 0 ? r[iDtPrev] : ''
      const dtInfo = parseBrDateToIso(rawDt)
      if (dtInfo) {
        dailyDatesMap.set(dtInfo.iso, dtInfo.label)
        let tdMap = dailyByTransp.get(tKey)
        if (!tdMap) {
          tdMap = new Map()
          dailyByTransp.set(tKey, tdMap)
        }
        let cell = tdMap.get(dtInfo.iso)
        if (!cell) {
          cell = { dentro: 0, ped: 0, atrasoCd: 0, atrasoTransp: 0 }
          tdMap.set(dtInfo.iso, cell)
        }
        cell.ped += 1
        if (isDentro) cell.dentro += 1
        if (isAtrasoCd) cell.atrasoCd += 1
        if (isAtrasoTransp) cell.atrasoTransp += 1

        let ldMap = dailyByLoc.get(locKey)
        if (!ldMap) {
          ldMap = new Map()
          dailyByLoc.set(locKey, ldMap)
        }
        let lCell = ldMap.get(dtInfo.iso)
        if (!lCell) {
          lCell = { dentro: 0, ped: 0, atrasoCd: 0, atrasoTransp: 0 }
          ldMap.set(dtInfo.iso, lCell)
        }
        lCell.ped += 1
        if (isDentro) lCell.dentro += 1
        if (isAtrasoCd) lCell.atrasoCd += 1
        if (isAtrasoTransp) lCell.atrasoTransp += 1

        let locDailyCities = dailyByLocCity.get(locKey)
        if (!locDailyCities) {
          locDailyCities = new Map()
          dailyByLocCity.set(locKey, locDailyCities)
        }
        let cdMap = locDailyCities.get(cKey)
        if (!cdMap) {
          cdMap = new Map()
          locDailyCities.set(cKey, cdMap)
        }
        let cCell = cdMap.get(dtInfo.iso)
        if (!cCell) {
          cCell = { dentro: 0, ped: 0, atrasoCd: 0, atrasoTransp: 0 }
          cdMap.set(dtInfo.iso, cCell)
        }
        cCell.ped += 1
        if (isDentro) cCell.dentro += 1
        if (isAtrasoCd) cCell.atrasoCd += 1
        if (isAtrasoTransp) cCell.atrasoTransp += 1

        let totCell = dailyTotals.get(dtInfo.iso)
        if (!totCell) {
          totCell = { dentro: 0, ped: 0, atrasoCd: 0, atrasoTransp: 0 }
          dailyTotals.set(dtInfo.iso, totCell)
        }
        totCell.ped += 1
        if (isDentro) totCell.dentro += 1
        if (isAtrasoCd) totCell.atrasoCd += 1
        if (isAtrasoTransp) totCell.atrasoTransp += 1
      }
    }

    const modalList = Array.from(byModal.values()).sort((a, b) => a.key.localeCompare(b.key, 'pt-BR'))
    const modalHeroOrder = ['MICRO', 'COURIER', 'RODO']
    const modalHeroList = [...modalList].sort((a, b) => {
      const ia = modalHeroOrder.indexOf(a.key.toUpperCase())
      const ib = modalHeroOrder.indexOf(b.key.toUpperCase())
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
      return b.ped - a.ped
    })

    const semanaList = Array.from(bySemana.values()).sort((a, b) => a.key.localeCompare(b.key, 'pt-BR'))

    const faixaList = Array.from(byFaixa.values()).sort((a, b) => {
      const ia = FAIXA_ORDER.indexOf(a.key)
      const ib = FAIXA_ORDER.indexOf(b.key)
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
      return a.key.localeCompare(b.key, 'pt-BR')
    })

    const ofensorList = Array.from(byOfensor.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)

    const dailyDates = Array.from(dailyDatesMap.entries())
      .map(([iso, label]) => ({ iso, label }))
      .sort((a, b) => a.iso.localeCompare(b.iso))

    // Curva sparkline diária para o Hero Card
    const sparklinePoints = dailyDates.map(d => {
      const tot = dailyTotals.get(d.iso)
      return {
        label: d.label,
        pct: tot ? pctNum(tot.dentro, tot.ped) : 0,
      }
    })

    return {
      total,
      transpList: Array.from(byTransp.values()),
      locList: Array.from(byLoc.values()),
      byLocCity,
      modalList,
      modalHeroList,
      semanaList,
      faixaList,
      ofensorList,
      dailyDates,
      dailyByTransp,
      dailyByLoc,
      dailyByLocCity,
      dailyTotals,
      sparklinePoints,
    }
  }, [
    filteredRows,
    iStatusCli,
    iQtdDentro,
    iQtdFora,
    iNs,
    iAtrasoCd,
    iAtrasoTransp,
    iPrazo,
    iTranspGrupo,
    iCidadeCli,
    iLocCom,
    iModalTransp,
    iSemana,
    iFaixa,
    iOfensor,
    iDtPrev,
  ])

  // Ordenação da tabela Por Transportador
  const sortedTranspList = useMemo(() => {
    const dir = transpSortDir === 'asc' ? 1 : -1
    const totPed = analytics.total.ped || 1
    return [...analytics.transpList].sort((a, b) => {
      let cmp = 0
      if (transpSortKey === 'key') cmp = a.key.localeCompare(b.key, 'pt-BR') * dir
      else if (transpSortKey === 'dentro') cmp = (a.dentro - b.dentro) * dir
      else if (transpSortKey === 'fora') cmp = (a.fora - b.fora) * dir
      else if (transpSortKey === 'ped') cmp = (a.ped - b.ped) * dir
      else if (transpSortKey === 'ns') cmp = (pctNum(a.dentro, a.ped) - pctNum(b.dentro, b.ped)) * dir
      else if (transpSortKey === 'atrasoCd') cmp = (pctNum(a.atrasoCd, a.ped) - pctNum(b.atrasoCd, b.ped)) * dir
      else if (transpSortKey === 'atrasoTransp') cmp = (pctNum(a.atrasoTransp, a.ped) - pctNum(b.atrasoTransp, b.ped)) * dir
      else if (transpSortKey === 'impacto') cmp = ((a.fora / totPed) - (b.fora / totPed)) * dir

      if (cmp !== 0) return cmp
      return b.ped - a.ped
    })
  }, [analytics.transpList, analytics.total.ped, transpSortKey, transpSortDir])

  // Dias efetivamente visíveis no Diarizado (múltipla seleção)
  const visibleDailyDates = useMemo(() => {
    if (selectedDailyDates.length === 0) return analytics.dailyDates
    const selSet = new Set(selectedDailyDates)
    const matched = analytics.dailyDates.filter(d => selSet.has(d.iso))
    return matched.length > 0 ? matched : analytics.dailyDates
  }, [analytics.dailyDates, selectedDailyDates])

  // Classificação fixa de Porte pelo volume acumulado total do transportador ÷ TT Geral acumulado (ignora filtro de dias específicos e de transportador)
  const transpPorteMap = useMemo(() => {
    const map = new Map<string, { porte: CarrierPorte; sharePct: number; totalPed: number; allPed: number; avgPerDay: number }>()
    const numAllDays = Math.max(1, analytics.dailyDates.length)

    if (selectedTransps.length === 0) {
      const allPed = analytics.total.ped || 1
      for (const t of analytics.transpList) {
        const sharePct = (t.ped / allPed) * 100
        map.set(t.key, {
          porte: getCarrierPorte(sharePct),
          sharePct,
          totalPed: t.ped,
          allPed,
          avgPerDay: t.ped / numAllDays,
        })
      }
      return map
    }

    const semSet = new Set(selectedSemanas)
    const modalSet = new Set(selectedModais)
    const ofSet = new Set(selectedOfensores)
    const origSet = new Set(selectedOrigens)
    const counts = new Map<string, number>()
    let allPed = 0

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      if (semSet.size > 0 && iSemana >= 0 && !semSet.has(r[iSemana])) continue
      if (modalSet.size > 0 && iModalTransp >= 0 && !modalSet.has(r[iModalTransp])) continue
      if (ofSet.size > 0 && iOfensor >= 0 && !ofSet.has(r[iOfensor])) continue
      if (origSet.size > 0 && iOrigem >= 0 && !origSet.has(r[iOrigem])) continue
      const tKey = (iTranspGrupo >= 0 && r[iTranspGrupo]) || 'SEM TRANSPORTADOR'
      counts.set(tKey, (counts.get(tKey) || 0) + 1)
      allPed += 1
    }

    const denom = allPed || 1
    counts.forEach((ped, tKey) => {
      const sharePct = (ped / denom) * 100
      map.set(tKey, {
        porte: getCarrierPorte(sharePct),
        sharePct,
        totalPed: ped,
        allPed: denom,
        avgPerDay: ped / numAllDays,
      })
    })
    return map
  }, [
    rows,
    selectedTransps.length,
    selectedSemanas,
    selectedModais,
    selectedOfensores,
    selectedOrigens,
    analytics.transpList,
    analytics.total.ped,
    analytics.dailyDates.length,
    iSemana,
    iModalTransp,
    iOfensor,
    iOrigem,
    iTranspGrupo,
  ])

  // Totais por Transportador considerando apenas os dias selecionados no Diarizado
  const dailyTranspRows = useMemo(() => {
    const useSubset = selectedDailyDates.length > 0 && visibleDailyDates.length < analytics.dailyDates.length
    const enriched = analytics.transpList
      .map(t => {
        if (!useSubset) {
          return { ...t, dDentro: t.dentro, dPed: t.ped, dAtrasoCd: t.atrasoCd, dAtrasoTransp: t.atrasoTransp }
        }
        const tdMap = analytics.dailyByTransp.get(t.key)
        let dDentro = 0
        let dPed = 0
        let dAtrasoCd = 0
        let dAtrasoTransp = 0
        for (const d of visibleDailyDates) {
          const c = tdMap?.get(d.iso)
          if (c) {
            dDentro += c.dentro
            dPed += c.ped
            dAtrasoCd += c.atrasoCd
            dAtrasoTransp += c.atrasoTransp
          }
        }
        return { ...t, dDentro, dPed, dAtrasoCd, dAtrasoTransp }
      })
      .filter(t => t.dPed > 0)

    const dir = dailySortDir === 'asc' ? 1 : -1
    return enriched.sort((a, b) => {
      if (dailySortKey === 'ped') return (a.dPed - b.dPed) * dir
      if (dailySortKey === 'porte') {
        const infoA = transpPorteMap.get(a.key)
        const infoB = transpPorteMap.get(b.key)
        const pA = infoA ? PORTE_RANK[infoA.porte] : 0
        const pB = infoB ? PORTE_RANK[infoB.porte] : 0
        if (pA !== pB) return (pA - pB) * dir
        return (infoB?.totalPed || b.dPed) - (infoA?.totalPed || a.dPed)
      }
      if (dailySortKey === 'dentro') return (a.dDentro - b.dDentro) * dir
      if (dailySortKey === 'key') return a.key.localeCompare(b.key, 'pt-BR') * dir
      if (dailySortKey === 'total_ns') {
        const cmp = (pctNum(a.dDentro, a.dPed) - pctNum(b.dDentro, b.dPed)) * dir
        return cmp !== 0 ? cmp : b.dPed - a.dPed
      }
      if (dailySortKey === 'impacto' || dailySortKey === 'rank') {
        const foraA = Math.max(0, a.dPed - a.dDentro)
        const foraB = Math.max(0, b.dPed - b.dDentro)
        const effDir = dailySortKey === 'rank' ? -dir : dir
        if (foraA !== foraB) return (foraA - foraB) * effDir
        const nsA = pctNum(a.dDentro, a.dPed)
        const nsB = pctNum(b.dDentro, b.dPed)
        if (nsA !== nsB) return (nsB - nsA) * effDir
        return b.dPed - a.dPed
      }
      if (dailySortKey === 'imp_cd') {
        const pA = pctNum(a.dAtrasoCd, a.dPed)
        const pB = pctNum(b.dAtrasoCd, b.dPed)
        if (pA !== pB) return (pA - pB) * dir
        return b.dPed - a.dPed
      }
      if (dailySortKey === 'imp_transp') {
        const pA = pctNum(a.dAtrasoTransp, a.dPed)
        const pB = pctNum(b.dAtrasoTransp, b.dPed)
        if (pA !== pB) return (pA - pB) * dir
        return b.dPed - a.dPed
      }
      const cellA = analytics.dailyByTransp.get(a.key)?.get(dailySortKey)
      const cellB = analytics.dailyByTransp.get(b.key)?.get(dailySortKey)
      const hasA = !!(cellA && cellA.ped > 0)
      const hasB = !!(cellB && cellB.ped > 0)
      if (!hasA && !hasB) return b.dPed - a.dPed
      if (!hasA) return 1
      if (!hasB) return -1
      const pA = pctNum(cellA!.dentro, cellA!.ped)
      const pB = pctNum(cellB!.dentro, cellB!.ped)
      if (pA !== pB) return (pA - pB) * dir
      return cellB!.ped - cellA!.ped
    })
  }, [analytics.transpList, analytics.dailyByTransp, analytics.dailyDates.length, visibleDailyDates, selectedDailyDates.length, dailySortKey, dailySortDir, transpPorteMap])

  const dailyGrandTotal = useMemo(() => {
    let dentro = 0
    let ped = 0
    let atrasoCd = 0
    let atrasoTransp = 0
    for (const d of visibleDailyDates) {
      const c = analytics.dailyTotals.get(d.iso)
      if (c) {
        dentro += c.dentro
        ped += c.ped
        atrasoCd += c.atrasoCd
        atrasoTransp += c.atrasoTransp
      }
    }
    return { dentro, ped, atrasoCd, atrasoTransp }
  }, [visibleDailyDates, analytics.dailyTotals])

  // Totais da operação SEM o filtro de Transportador (para manter Rank 96%, Porte e Share % reais ao filtrar 1+ transportadores)
  const allTranspOps = useMemo(() => {
    if (selectedTransps.length === 0) {
      return {
        totalPed: dailyGrandTotal.ped,
        totalDentro: dailyGrandTotal.dentro,
        carriers: dailyTranspRows.map(t => ({ key: t.key, dentro: t.dDentro, ped: t.dPed })),
      }
    }
    const semSet = new Set(selectedSemanas)
    const modalSet = new Set(selectedModais)
    const ofSet = new Set(selectedOfensores)
    const origSet = new Set(selectedOrigens)
    const useDateSubset = selectedDailyDates.length > 0 && visibleDailyDates.length < analytics.dailyDates.length
    const allowedDates = useDateSubset ? new Set(visibleDailyDates.map(d => d.iso)) : null

    let totalPed = 0
    let totalDentro = 0
    const byT = new Map<string, { key: string; dentro: number; ped: number }>()
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      if (semSet.size > 0 && iSemana >= 0 && !semSet.has(r[iSemana])) continue
      if (modalSet.size > 0 && iModalTransp >= 0 && !modalSet.has(r[iModalTransp])) continue
      if (ofSet.size > 0 && iOfensor >= 0 && !ofSet.has(r[iOfensor])) continue
      if (origSet.size > 0 && iOrigem >= 0 && !origSet.has(r[iOrigem])) continue
      const rawDt = iDtPrev >= 0 ? r[iDtPrev] : ''
      const dtInfo = parseBrDateToIso(rawDt)
      if (!dtInfo) continue
      if (allowedDates && !allowedDates.has(dtInfo.iso)) continue

      const stCli = (iStatusCli >= 0 ? r[iStatusCli] : '').toUpperCase()
      const qD = (iQtdDentro >= 0 ? r[iQtdDentro] : '').toUpperCase()
      const nsVal = iNs >= 0 ? r[iNs] : ''
      const isDentro = qD === 'DENTRO' || stCli.includes('DENTRO') || nsVal === '1'

      totalPed += 1
      if (isDentro) totalDentro += 1

      const tKey = (iTranspGrupo >= 0 && r[iTranspGrupo]) || 'SEM TRANSPORTADOR'
      let entry = byT.get(tKey)
      if (!entry) {
        entry = { key: tKey, dentro: 0, ped: 0 }
        byT.set(tKey, entry)
      }
      entry.ped += 1
      if (isDentro) entry.dentro += 1
    }
    return {
      totalPed: totalPed > 0 ? totalPed : dailyGrandTotal.ped,
      totalDentro: totalPed > 0 ? totalDentro : dailyGrandTotal.dentro,
      carriers: Array.from(byT.values()),
    }
  }, [
    rows,
    selectedTransps.length,
    selectedSemanas,
    selectedModais,
    selectedOfensores,
    selectedOrigens,
    selectedDailyDates.length,
    visibleDailyDates,
    analytics.dailyDates.length,
    dailyGrandTotal.ped,
    dailyGrandTotal.dentro,
    dailyTranspRows,
    iSemana,
    iModalTransp,
    iOfensor,
    iOrigem,
    iDtPrev,
    iStatusCli,
    iQtdDentro,
    iNs,
    iTranspGrupo,
  ])

  const allTranspTotalPed = allTranspOps.totalPed

  // Ranking dos transportadores cujo % Impacto somado tira a operação da meta geral de 96,00%
  const transpImpactRankMap = useMemo(() => {
    const map = new Map<string, { rank: number; cumImpactPct: number; nsWithoutPct: number }>()
    const totPed = allTranspOps.totalPed
    const totDentro = allTranspOps.totalDentro
    if (totPed <= 0) return map

    const gapPedidos = Math.max(0, Math.ceil(0.96 * totPed) - totDentro)
    if (gapPedidos === 0) return map

    const ordered = [...allTranspOps.carriers]
      .filter(t => Math.max(0, t.ped - t.dentro) > 0)
      .sort((a, b) => {
        const foraA = Math.max(0, a.ped - a.dentro)
        const foraB = Math.max(0, b.ped - b.dentro)
        if (foraB !== foraA) return foraB - foraA
        const nsA = pctNum(a.dentro, a.ped)
        const nsB = pctNum(b.dentro, b.ped)
        if (nsA !== nsB) return nsA - nsB
        return b.ped - a.ped
      })

    let cumFora = 0
    for (let i = 0; i < ordered.length; i++) {
      const t = ordered[i]
      const fora = Math.max(0, t.ped - t.dentro)
      cumFora += fora
      map.set(t.key, {
        rank: i + 1,
        cumImpactPct: (cumFora / totPed) * 100,
        nsWithoutPct: ((totDentro + cumFora) / totPed) * 100,
      })
      if (cumFora >= gapPedidos) break
    }
    return map
  }, [allTranspOps])

  const porteCounts = useMemo(() => {
    const counts: Record<CarrierPorte, number> = { GG: 0, G: 0, M: 0, P: 0 }
    for (const t of dailyTranspRows) {
      const info = transpPorteMap.get(t.key)
      if (info) counts[info.porte] += 1
    }
    return counts
  }, [dailyTranspRows, transpPorteMap])

  const togglePorteFilter = (p: CarrierPorte) => {
    setSelectedPortes(prev => (prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]))
  }

  const dailyMetaCounts = useMemo(() => {
    let dentro = 0
    let fora = 0
    for (const t of dailyTranspRows) {
      if (pctNum(t.dDentro, t.dPed) >= 96) dentro++
      else fora++
    }
    return { dentro, fora }
  }, [dailyTranspRows])

  const visibleDailyTranspRows = useMemo(() => {
    return dailyTranspRows.filter(t => {
      if (dailyMetaFilter !== 'all') {
        const p = pctNum(t.dDentro, t.dPed)
        if (dailyMetaFilter === 'dentro' && p < 96) return false
        if (dailyMetaFilter === 'fora' && p >= 96) return false
      }
      if (selectedPortes.length > 0) {
        const info = transpPorteMap.get(t.key)
        if (!info || !selectedPortes.includes(info.porte)) return false
      }
      if (onlyRank96 && transpImpactRankMap.size > 0) {
        if (!transpImpactRankMap.has(t.key)) return false
      }
      return true
    })
  }, [dailyTranspRows, dailyMetaFilter, selectedPortes, transpPorteMap, onlyRank96, transpImpactRankMap])

  // Total Geral dinâmico da tabela diarizada (soma exatamente os transportadores visíveis no filtro atual)
  const visibleDailySummary = useMemo(() => {
    let dentro = 0
    let ped = 0
    let atrasoCd = 0
    let atrasoTransp = 0
    const byDate = new Map<string, { dentro: number; ped: number }>()
    for (const d of visibleDailyDates) {
      byDate.set(d.iso, { dentro: 0, ped: 0 })
    }
    for (const t of visibleDailyTranspRows) {
      dentro += t.dDentro
      ped += t.dPed
      atrasoCd += t.dAtrasoCd
      atrasoTransp += t.dAtrasoTransp
      const dayMap = analytics.dailyByTransp.get(t.key)
      if (dayMap) {
        for (const d of visibleDailyDates) {
          const c = dayMap.get(d.iso)
          if (c && c.ped > 0) {
            const acc = byDate.get(d.iso)!
            acc.dentro += c.dentro
            acc.ped += c.ped
          }
        }
      }
    }
    return { dentro, ped, atrasoCd, atrasoTransp, byDate }
  }, [visibleDailyTranspRows, visibleDailyDates, analytics.dailyByTransp])

  const toggleDailyDate = (iso: string) => {
    setSelectedDailyDates(prev => (prev.includes(iso) ? prev.filter(x => x !== iso) : [...prev, iso]))
  }

  // Totais agrupados por Localização Comercial -> Cidade Cliente (Diarizado / Acumulado)
  const dailyLocGroups = useMemo(() => {
    const useSubset = selectedDailyDates.length > 0 && visibleDailyDates.length < analytics.dailyDates.length
    const dir = citySortDir === 'asc' ? 1 : -1

    const sortEntries = <
      T extends { key: string; dDentro: number; dPed: number; dAtrasoCd: number; dAtrasoTransp: number }
    >(
      arr: T[],
      getDailyMap: (key: string) => Map<string, { dentro: number; ped: number; atrasoCd: number; atrasoTransp: number }> | undefined
    ) => {
      return arr.sort((a, b) => {
        if (citySortKey === 'ped') return (a.dPed - b.dPed) * dir
        if (citySortKey === 'dentro') return (a.dDentro - b.dDentro) * dir
        if (citySortKey === 'key') return a.key.localeCompare(b.key, 'pt-BR') * dir
        if (citySortKey === 'total_ns') {
          const cmp = (pctNum(a.dDentro, a.dPed) - pctNum(b.dDentro, b.dPed)) * dir
          return cmp !== 0 ? cmp : b.dPed - a.dPed
        }
        if (citySortKey === 'impacto') {
          const foraA = Math.max(0, a.dPed - a.dDentro)
          const foraB = Math.max(0, b.dPed - b.dDentro)
          if (foraA !== foraB) return (foraA - foraB) * dir
          return b.dPed - a.dPed
        }
        if (citySortKey === 'imp_cd') {
          if (a.dAtrasoCd !== b.dAtrasoCd) return (a.dAtrasoCd - b.dAtrasoCd) * dir
          return b.dPed - a.dPed
        }
        if (citySortKey === 'imp_transp') {
          if (a.dAtrasoTransp !== b.dAtrasoTransp) return (a.dAtrasoTransp - b.dAtrasoTransp) * dir
          return b.dPed - a.dPed
        }
        const cellA = getDailyMap(a.key)?.get(citySortKey)
        const cellB = getDailyMap(b.key)?.get(citySortKey)
        const hasA = !!(cellA && cellA.ped > 0)
        const hasB = !!(cellB && cellB.ped > 0)
        if (!hasA && !hasB) return b.dPed - a.dPed
        if (!hasA) return 1
        if (!hasB) return -1
        const pA = pctNum(cellA!.dentro, cellA!.ped)
        const pB = pctNum(cellB!.dentro, cellB!.ped)
        if (pA !== pB) return (pA - pB) * dir
        return cellB!.ped - cellA!.ped
      })
    }

    const groups = analytics.locList
      .map(loc => {
        const ldMap = analytics.dailyByLoc.get(loc.key)
        let dDentro = loc.dentro
        let dPed = loc.ped
        let dAtrasoCd = loc.atrasoCd
        let dAtrasoTransp = loc.atrasoTransp
        if (useSubset) {
          dDentro = 0
          dPed = 0
          dAtrasoCd = 0
          dAtrasoTransp = 0
          for (const d of visibleDailyDates) {
            const cell = ldMap?.get(d.iso)
            if (cell) {
              dDentro += cell.dentro
              dPed += cell.ped
              dAtrasoCd += cell.atrasoCd
              dAtrasoTransp += cell.atrasoTransp
            }
          }
        }

        const locCitiesMap = analytics.byLocCity.get(loc.key)
        const locDailyCities = analytics.dailyByLocCity.get(loc.key)
        const citiesRaw = locCitiesMap
          ? Array.from(locCitiesMap.values())
              .map(c => {
                if (!useSubset) {
                  return { ...c, dDentro: c.dentro, dPed: c.ped, dAtrasoCd: c.atrasoCd, dAtrasoTransp: c.atrasoTransp }
                }
                const cdMap = locDailyCities?.get(c.key)
                let cDentro = 0
                let cPed = 0
                let cCd = 0
                let cTr = 0
                for (const d of visibleDailyDates) {
                  const cell = cdMap?.get(d.iso)
                  if (cell) {
                    cDentro += cell.dentro
                    cPed += cell.ped
                    cCd += cell.atrasoCd
                    cTr += cell.atrasoTransp
                  }
                }
                return { ...c, dDentro: cDentro, dPed: cPed, dAtrasoCd: cCd, dAtrasoTransp: cTr }
              })
              .filter(c => c.dPed > 0)
          : []

        const cities = sortEntries(citiesRaw, cKey => locDailyCities?.get(cKey))
        return { ...loc, dDentro, dPed, dAtrasoCd, dAtrasoTransp, cities }
      })
      .filter(g => g.dPed > 0)

    return sortEntries(groups, lKey => analytics.dailyByLoc.get(lKey))
  }, [
    analytics.locList,
    analytics.byLocCity,
    analytics.dailyByLoc,
    analytics.dailyByLocCity,
    analytics.dailyDates.length,
    visibleDailyDates,
    selectedDailyDates.length,
    citySortKey,
    citySortDir,
  ])

  const locMetaCounts = useMemo(() => {
    let dentro = 0
    let fora = 0
    for (const g of dailyLocGroups) {
      if (pctNum(g.dDentro, g.dPed) >= 96) dentro++
      else fora++
    }
    return { dentro, fora }
  }, [dailyLocGroups])

  const visibleLocGroups = useMemo(() => {
    const q = citySearch.trim().toUpperCase()
    return dailyLocGroups
      .filter(g => {
        if (cityMetaFilter !== 'all') {
          const p = pctNum(g.dDentro, g.dPed)
          if (cityMetaFilter === 'dentro' && p < 96) return false
          if (cityMetaFilter === 'fora' && p >= 96) return false
        }
        if (!q) return true
        if (g.key.toUpperCase().includes(q)) return true
        return g.cities.some(c => c.key.toUpperCase().includes(q))
      })
      .map(g => {
        if (!q || g.key.toUpperCase().includes(q)) return { ...g, forceExpand: false }
        return {
          ...g,
          cities: g.cities.filter(c => c.key.toUpperCase().includes(q)),
          forceExpand: true,
        }
      })
  }, [dailyLocGroups, cityMetaFilter, citySearch])

  const totalVisibleCities = useMemo(
    () => visibleLocGroups.reduce((acc, g) => acc + g.cities.length, 0),
    [visibleLocGroups]
  )

  const expandedLocSet = useMemo(() => new Set(expandedLocs), [expandedLocs])
  const allVisibleLocsExpanded =
    visibleLocGroups.length > 0 && visibleLocGroups.every(g => expandedLocSet.has(g.key))

  const toggleLocExpand = (locKey: string) => {
    setExpandedLocs(prev => (prev.includes(locKey) ? prev.filter(x => x !== locKey) : [...prev, locKey]))
  }

  const toggleExpandAllLocs = () => {
    if (allVisibleLocsExpanded) {
      setExpandedLocs([])
    } else {
      setExpandedLocs(visibleLocGroups.map(g => g.key))
    }
  }

  const handleCitySort = (key: string) => {
    if (citySortKey === key) setCitySortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setCitySortKey(key)
      setCitySortDir(key === 'key' ? 'asc' : 'desc')
    }
  }

  const renderCitySortIcon = (key: string) => {
    if (citySortKey !== key) return <ArrowUpDown size={10} className="opacity-40" />
    return citySortDir === 'asc' ? <ArrowUp size={11} className="text-cyan-300" /> : <ArrowDown size={11} className="text-cyan-300" />
  }

  const handleDailySort = (key: string) => {
    if (dailySortKey === key) setDailySortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setDailySortKey(key)
      setDailySortDir(key === 'key' || key === 'rank' ? 'asc' : 'desc')
    }
  }

  const renderDailySortIcon = (key: string) => {
    if (dailySortKey !== key) return <ArrowUpDown size={10} className="opacity-40" />
    return dailySortDir === 'asc' ? <ArrowUp size={11} className="text-cyan-300" /> : <ArrowDown size={11} className="text-cyan-300" />
  }

  const handleTranspSort = (key: TranspSortKey) => {
    if (transpSortKey === key) setTranspSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setTranspSortKey(key)
      setTranspSortDir(key === 'ns' || key === 'key' ? 'asc' : 'desc')
    }
  }

  const renderSortIcon = (key: TranspSortKey) => {
    if (transpSortKey !== key) return <ArrowUpDown size={10} className="opacity-40" />
    return transpSortDir === 'asc' ? <ArrowUp size={11} className="text-cyan-300" /> : <ArrowDown size={11} className="text-cyan-300" />
  }

  const hasFilters = !!(
    selectedSemanas.length > 0 ||
    selectedModais.length > 0 ||
    selectedTransps.length > 0 ||
    selectedOfensores.length > 0 ||
    selectedOrigens.length > 0
  )
  const clearFilters = () => {
    setSelectedSemanas([])
    setSelectedModais([])
    setSelectedTransps([])
    setSelectedOfensores([])
    setSelectedOrigens([])
  }

  const handleExportExcel = () => {
    if (analytics.total.ped === 0) return
    const totPed = analytics.total.ped
    const wb = XLSX.utils.book_new()

    // Aba 1: Por Transportador
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        sortedTranspList.map(t => ({
          Transportador: t.key,
          'Qtd Dentro': t.dentro,
          'Qtd Fora': t.fora,
          'Qtd Ped': t.ped,
          '%NS': fmtPct(t.dentro, t.ped),
          '% Atraso CD': fmtPct(t.atrasoCd, t.ped),
          '% Atraso Transp.': fmtPct(t.atrasoTransp, t.ped),
          '% Impacto': fmtPct(t.fora, totPed),
        }))
      ),
      'Por Transportador'
    )

    // Aba 2: Por Modal
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        [...analytics.modalList, analytics.total].map(m => ({
          'Modal Transp': m.key,
          'Qtd Dentro': m.dentro,
          'Qtd Fora': m.fora,
          'Qtd Ped': m.ped,
          '%NS': fmtPct(m.dentro, m.ped),
          'Méd Prazo': m.prazoCount > 0 ? (m.prazoSum / m.prazoCount).toFixed(1).replace('.', ',') : '-',
          '% Atraso CD': fmtPct(m.atrasoCd, m.ped),
          '% Atraso Transp.': fmtPct(m.atrasoTransp, m.ped),
        }))
      ),
      'Por Modal'
    )

    // Aba 3: Por Semana
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        [...analytics.semanaList, analytics.total].map(s => ({
          'Semana Prometida': s.key,
          'Qtd Dentro': s.dentro,
          'Qtd Fora': s.fora,
          'Qtd Ped': s.ped,
          '%NS': fmtPct(s.dentro, s.ped),
          'Méd Prazo': s.prazoCount > 0 ? (s.prazoSum / s.prazoCount).toFixed(1).replace('.', ',') : '-',
          '% Atraso CD': fmtPct(s.atrasoCd, s.ped),
          '% Atraso Transp.': fmtPct(s.atrasoTransp, s.ped),
        }))
      ),
      'Por Semana'
    )

    // Aba 4: Diarizado por Transportador
    const dailySheet = visibleDailyTranspRows.map(t => {
      const rankInfo = transpImpactRankMap.get(t.key)
      const porteInfo = transpPorteMap.get(t.key)
      const rowObj: Record<string, any> = {
        Rank: rankInfo ? `${rankInfo.rank}º` : '-',
        Porte: porteInfo ? porteInfo.porte : '-',
        Transportador: t.key,
      }
      const tdMap = analytics.dailyByTransp.get(t.key)
      for (const d of visibleDailyDates) {
        const cell = tdMap?.get(d.iso)
        rowObj[d.label] = cell && cell.ped > 0 ? fmtPct(cell.dentro, cell.ped) : '-'
      }
      rowObj['Total %NS'] = fmtPct(t.dDentro, t.dPed)
      rowObj['% Imp. CD'] = fmtPct(t.dAtrasoCd, t.dPed)
      rowObj['% Imp. Transp.'] = fmtPct(t.dAtrasoTransp, t.dPed)
      rowObj['% Impacto'] = fmtPct(Math.max(0, t.dPed - t.dDentro), t.dPed)
      rowObj['Qtd Dentro'] = t.dDentro
      rowObj['Qtd Fora'] = Math.max(0, t.dPed - t.dDentro)
      rowObj['TT Geral'] = t.dPed
      rowObj['Share %'] = fmtPct(t.dPed, allTranspTotalPed)
      return rowObj
    })
    const totRow: Record<string, any> = { Rank: '', Porte: '', Transportador: 'Total Geral' }
    for (const d of visibleDailyDates) {
      const cell = visibleDailySummary.byDate.get(d.iso)
      totRow[d.label] = cell && cell.ped > 0 ? fmtPct(cell.dentro, cell.ped) : '-'
    }
    totRow['Total %NS'] = fmtPct(visibleDailySummary.dentro, visibleDailySummary.ped)
    totRow['% Imp. CD'] = fmtPct(visibleDailySummary.atrasoCd, visibleDailySummary.ped)
    totRow['% Imp. Transp.'] = fmtPct(visibleDailySummary.atrasoTransp, visibleDailySummary.ped)
    totRow['% Impacto'] = fmtPct(Math.max(0, visibleDailySummary.ped - visibleDailySummary.dentro), visibleDailySummary.ped)
    totRow['Qtd Dentro'] = visibleDailySummary.dentro
    totRow['Qtd Fora'] = Math.max(0, visibleDailySummary.ped - visibleDailySummary.dentro)
    totRow['TT Geral'] = visibleDailySummary.ped
    totRow['Share %'] = fmtPct(visibleDailySummary.ped, allTranspTotalPed)
    dailySheet.push(totRow)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dailySheet), 'Diarizado Transportador')

    // Aba 5: Por Localização / Cidade Cliente
    const citySheet: Record<string, any>[] = []
    for (const g of visibleLocGroups) {
      for (const c of g.cities) {
        const rowObj: Record<string, any> = {
          'Localização Comercial': g.key,
          'Cidade Cliente': c.key,
        }
        if (cityViewMode === 'diarizado') {
          const cdMap = analytics.dailyByLocCity.get(g.key)?.get(c.key)
          for (const d of visibleDailyDates) {
            const cell = cdMap?.get(d.iso)
            rowObj[d.label] = cell && cell.ped > 0 ? fmtPct(cell.dentro, cell.ped) : '-'
          }
        }
        rowObj['Total %NS'] = fmtPct(c.dDentro, c.dPed)
        rowObj['% Imp. CD'] = fmtPct(c.dAtrasoCd, dailyGrandTotal.ped)
        rowObj['% Imp. Transp.'] = fmtPct(c.dAtrasoTransp, dailyGrandTotal.ped)
        rowObj['% Impacto'] = fmtPct(Math.max(0, c.dPed - c.dDentro), dailyGrandTotal.ped)
        rowObj['Qtd Dentro'] = c.dDentro
        rowObj['Qtd Fora'] = Math.max(0, c.dPed - c.dDentro)
        rowObj['TT Geral'] = c.dPed
        rowObj['Share %'] = fmtPct(c.dPed, dailyGrandTotal.ped)
        citySheet.push(rowObj)
      }
    }
    const cityTotRow: Record<string, any> = {
      'Localização Comercial': 'Total Geral',
      'Cidade Cliente': '',
    }
    if (cityViewMode === 'diarizado') {
      for (const d of visibleDailyDates) {
        const cell = analytics.dailyTotals.get(d.iso)
        cityTotRow[d.label] = cell && cell.ped > 0 ? fmtPct(cell.dentro, cell.ped) : '-'
      }
    }
    cityTotRow['Total %NS'] = fmtPct(dailyGrandTotal.dentro, dailyGrandTotal.ped)
    cityTotRow['% Imp. CD'] = fmtPct(dailyGrandTotal.atrasoCd, dailyGrandTotal.ped)
    cityTotRow['% Imp. Transp.'] = fmtPct(dailyGrandTotal.atrasoTransp, dailyGrandTotal.ped)
    cityTotRow['% Impacto'] = fmtPct(Math.max(0, dailyGrandTotal.ped - dailyGrandTotal.dentro), dailyGrandTotal.ped)
    cityTotRow['Qtd Dentro'] = dailyGrandTotal.dentro
    cityTotRow['Qtd Fora'] = Math.max(0, dailyGrandTotal.ped - dailyGrandTotal.dentro)
    cityTotRow['TT Geral'] = dailyGrandTotal.ped
    cityTotRow['Share %'] = dailyGrandTotal.ped > 0 ? '100,00%' : '0,00%'
    citySheet.push(cityTotRow)
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(citySheet), 'Por Cidade Cliente')

    // Aba 6: Ofensores
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(analytics.ofensorList.map(o => ({ 'Ofensor NS': o.name, Quantidade: o.count }))),
      'Ofensores'
    )

    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    XLSX.writeFile(wb, `NS_Cliente_CD994_${stamp}.xlsx`)
  }

  // SVG Sparkline do Card Hero %NS
  const sparklinePath = useMemo(() => {
    const pts = analytics.sparklinePoints
    if (pts.length < 2) return ''
    const w = 240
    const h = 90
    const minP = Math.min(...pts.map(p => p.pct), 75)
    const maxP = 100
    const range = Math.max(1, maxP - minP)
    const coords = pts.map((p, idx) => {
      const x = (idx / (pts.length - 1)) * w
      const y = h - ((p.pct - minP) / range) * (h - 14) - 6
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    return `M0,${h} L${coords.join(' L')} L${w},${h} Z`
  }, [analytics.sparklinePoints])

  const maxOfensorCount = analytics.ofensorList[0]?.count || 1

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 py-20 flex flex-col items-center justify-center text-slate-400 gap-2">
        <RefreshCw size={24} className="animate-spin text-blue-600" />
        <span className="text-xs font-medium">Carregando indicadores do NS Cliente...</span>
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 py-16 px-6 text-center space-y-2">
        <h3 className="text-sm font-black text-slate-800">NS Base ainda não carregada</h3>
        <p className="text-xs text-slate-500">
          Importe a planilha na subpágina <strong>NS Base</strong> para alimentar automaticamente o painel <strong>NS Cliente</strong>.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* BARRA DE FILTROS INTERATIVOS + EXPORTAÇÃO */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5">
              <Filter size={13} className="text-blue-600" /> Painel NS Cliente — CD 994
            </span>
            {manifest?.updated_at && (
              <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                <Clock size={11} /> Base: {new Date(manifest.updated_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setFocusDaily(v => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border transition-colors ${
                focusDaily
                  ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                  : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
              }`}
            >
              {focusDaily ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              {focusDaily ? 'Mostrar Todos os Painéis' : 'Recolher Painéis (Focar Diarizado)'}
            </button>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <X size={12} /> Limpar Filtros
              </button>
            )}
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet size={13} /> Exportar Painel (.xlsx)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <MultiSelectDropdown
            label="Semana Prometida"
            options={filterOptions.semanas}
            selected={selectedSemanas}
            onChange={setSelectedSemanas}
            allLabel="Todas"
          />
          <MultiSelectDropdown
            label="Modal Transp"
            options={filterOptions.modais}
            selected={selectedModais}
            onChange={setSelectedModais}
            allLabel="Todos"
          />
          <MultiSelectDropdown
            label="Transportador"
            options={filterOptions.transps}
            selected={selectedTransps}
            onChange={setSelectedTransps}
            allLabel="Todos"
          />
          <MultiSelectDropdown
            label="Ofensor NS"
            options={filterOptions.ofensores}
            selected={selectedOfensores}
            onChange={setSelectedOfensores}
            allLabel="Todos"
          />
          <MultiSelectDropdown
            label="Origem Venda"
            options={filterOptions.origens}
            selected={selectedOrigens}
            onChange={setSelectedOrigens}
            allLabel="Todas"
          />
        </div>
      </div>

      {/* 1. FAIXA SUPERIOR EXECUTIVA: HERO %NS | MODAL TRANSPORTADOR | FAIXA OFERTADO CLIENTE | OFENSORES */}
      {!focusDaily && (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* CARD 1: HERO %NS GERAL */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs relative overflow-hidden flex flex-col justify-between min-h-[168px]">
          {sparklinePath && (
            <svg
              viewBox="0 0 240 90"
              preserveAspectRatio="none"
              className="absolute inset-x-0 bottom-0 w-full h-28 pointer-events-none opacity-65"
            >
              <defs>
                <linearGradient id="nsHeroGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#dbeafe" stopOpacity="0.15" />
                </linearGradient>
              </defs>
              <path d={sparklinePath} fill="url(#nsHeroGrad)" />
            </svg>
          )}
          <div className="relative z-10 flex items-center justify-between">
            <span className="text-[11px] font-black text-slate-600 uppercase tracking-wide">Nível de Serviço (%NS)</span>
            <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold">
              {analytics.total.ped.toLocaleString('pt-BR')} ped.
            </span>
          </div>
          <div className="relative z-10 my-2 text-center">
            <div className="text-4xl font-black tracking-tight text-slate-900">
              {fmtPct(analytics.total.dentro, analytics.total.ped)}
            </div>
          </div>
          <div className="relative z-10 flex items-center justify-between text-[11px] font-bold">
            <span className="text-emerald-700">Dentro: {analytics.total.dentro.toLocaleString('pt-BR')}</span>
            <span className="text-rose-700">Fora: {analytics.total.fora.toLocaleString('pt-BR')}</span>
          </div>
        </div>

        {/* CARD 2: MODAL TRANSPORTADOR */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-black text-slate-700 text-center uppercase tracking-wide mb-2">
            Modal Transportador
          </div>
          <div className="space-y-2.5 flex-1 flex flex-col justify-center">
            {analytics.modalHeroList.map(m => {
              const p = pctNum(m.dentro, m.ped)
              const dotSize = Math.max(10, Math.min(18, Math.round(10 + (m.ped / Math.max(1, analytics.total.ped)) * 10)))
              const isSelected = selectedModais.includes(m.key)
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => toggleModalFilter(m.key)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl transition-colors cursor-pointer ${
                    isSelected ? 'bg-blue-50 ring-1 ring-blue-300' : 'hover:bg-slate-50'
                  }`}
                >
                  <span className="text-xs font-bold text-slate-600 w-24 text-left">{m.key}</span>
                  <div className="flex items-center gap-2 flex-1">
                    <span
                      className="rounded-full bg-[#0018c7] inline-block shrink-0"
                      style={{ width: dotSize, height: dotSize }}
                    />
                    <span className="text-xs font-black text-slate-900 font-mono">
                      {p.toFixed(2).replace('.', ',')}%
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400">{m.ped.toLocaleString('pt-BR')}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* CARD 3: FAIXA OFERTADO CLIENTE */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-black text-slate-700 text-center uppercase tracking-wide mb-2">
            Faixa Ofertado Cliente
          </div>
          <div className="space-y-1.5 flex-1 flex flex-col justify-center">
            {analytics.faixaList.map(f => {
              const p = pctNum(f.dentro, f.ped)
              const barW = Math.max(8, Math.min(100, Math.round((f.ped / Math.max(1, analytics.total.ped)) * 180)))
              return (
                <div key={f.key} className="flex items-center gap-2 text-xs">
                  <span className="w-16 text-slate-500 font-bold text-[11px] truncate">{f.key}</span>
                  <div className="w-14 flex items-center">
                    <span
                      className="h-2 rounded-full bg-[#0018c7] inline-block"
                      style={{ width: `${Math.max(18, barW)}%` }}
                    />
                  </div>
                  <span className="font-mono font-black text-slate-900 text-[11.5px]">
                    {p.toFixed(2).replace('.', ',')}%
                  </span>
                  <span className="ml-auto text-[10px] font-mono text-slate-400">
                    {f.ped.toLocaleString('pt-BR')}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        {/* CARD 4: OFENSORES */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col justify-between">
          <div className="text-xs font-black text-slate-700 text-center uppercase tracking-wide mb-2 flex items-center justify-center gap-1.5">
            <AlertTriangle size={12} className="text-rose-600" /> Ofensores
          </div>
          <div className="space-y-2 flex-1 flex flex-col justify-center">
            {analytics.ofensorList.length === 0 ? (
              <div className="text-center text-xs text-slate-400">Sem ofensores na seleção</div>
            ) : (
              analytics.ofensorList.slice(0, 6).map((o, idx) => {
                const wPct = Math.max(4, Math.round((o.count / maxOfensorCount) * 100))
                const isSel = selectedOfensores.includes(o.name)
                return (
                  <button
                    key={o.name}
                    type="button"
                    onClick={() => toggleArr(setSelectedOfensores, o.name)}
                    className={`w-full flex items-center gap-2 text-left rounded-lg px-1 py-0.5 transition-colors cursor-pointer ${
                      isSel ? 'bg-rose-50 ring-1 ring-rose-300' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="w-28 text-[10px] font-bold text-slate-600 truncate" title={o.name}>
                      {o.name}
                    </span>
                    <div className="flex-1 h-4 bg-slate-100 rounded overflow-hidden">
                      <div
                        className={`h-full rounded transition-all ${idx === 0 ? 'bg-[#9b0f2c]' : 'bg-[#f48c72]'}`}
                        style={{ width: `${wPct}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-mono text-[11px] font-black text-slate-800">
                      {o.count.toLocaleString('pt-BR')}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </div>
      </div>
      )}

      {/* 2. TABELAS CONSOLIDADAS: TRANSPORTADOR (ESQUERDA) + MODAL & SEMANA (DIREITA) */}
      {!focusDaily && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* TABELA 1: POR TRANSPORTADOR */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
            <span className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5">
              <Truck size={13} className="text-blue-700" /> NS por Transportador ({sortedTranspList.length})
            </span>
            <span className="text-[10.5px] text-slate-400">Clique no transportador para filtrar</span>
          </div>
          <div className="overflow-x-auto max-h-[470px] overflow-y-auto">
            <table className="w-full text-[11px] border-collapse">
              <thead className="sticky top-0 z-10 bg-[#0000cc] text-white text-[10px]">
                <tr>
                  <th onClick={() => handleTranspSort('key')} className="px-2.5 py-2 text-left font-bold cursor-pointer whitespace-nowrap hover:bg-[#0000a8]">
                    <span className="inline-flex items-center gap-1">Transportador {renderSortIcon('key')}</span>
                  </th>
                  <th onClick={() => handleTranspSort('dentro')} className="px-2 py-2 text-right font-bold cursor-pointer whitespace-nowrap hover:bg-[#0000a8]">
                    <span className="inline-flex items-center gap-1">Qtd Dentro {renderSortIcon('dentro')}</span>
                  </th>
                  <th onClick={() => handleTranspSort('fora')} className="px-2 py-2 text-right font-bold cursor-pointer whitespace-nowrap hover:bg-[#0000a8]">
                    <span className="inline-flex items-center gap-1">Qtd Fora {renderSortIcon('fora')}</span>
                  </th>
                  <th onClick={() => handleTranspSort('ped')} className="px-2 py-2 text-right font-bold cursor-pointer whitespace-nowrap hover:bg-[#0000a8]">
                    <span className="inline-flex items-center gap-1">Qtd Ped {renderSortIcon('ped')}</span>
                  </th>
                  <th onClick={() => handleTranspSort('ns')} className="px-2 py-2 text-right font-bold cursor-pointer whitespace-nowrap hover:bg-[#0000a8]">
                    <span className="inline-flex items-center gap-1">%NS {renderSortIcon('ns')}</span>
                  </th>
                  <th onClick={() => handleTranspSort('atrasoCd')} className="px-2 py-2 text-right font-bold cursor-pointer whitespace-nowrap hover:bg-[#0000a8]">
                    <span className="inline-flex items-center gap-1">% Atraso CD {renderSortIcon('atrasoCd')}</span>
                  </th>
                  <th onClick={() => handleTranspSort('atrasoTransp')} className="px-2 py-2 text-right font-bold cursor-pointer whitespace-nowrap hover:bg-[#0000a8]">
                    <span className="inline-flex items-center gap-1">% Atraso Transp. {renderSortIcon('atrasoTransp')}</span>
                  </th>
                  <th onClick={() => handleTranspSort('impacto')} className="px-2 py-2 text-right font-bold cursor-pointer whitespace-nowrap hover:bg-[#0000a8]">
                    <span className="inline-flex items-center gap-1">% Impacto {renderSortIcon('impacto')}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedTranspList.map((t, idx) => {
                  const nsP = pctNum(t.dentro, t.ped)
                  const isSel = selectedTransps.includes(t.key)
                  return (
                    <tr
                      key={t.key}
                      onClick={() => toggleArr(setSelectedTransps, t.key)}
                      className={`cursor-pointer transition-colors ${
                        isSel ? 'bg-blue-100/70' : idx % 2 === 1 ? 'bg-slate-50/60 hover:bg-blue-50/50' : 'hover:bg-blue-50/50'
                      }`}
                    >
                      <td className="px-2.5 py-1.5 font-bold text-slate-800 whitespace-nowrap max-w-[170px] truncate" title={t.key}>
                        {t.key}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{t.dentro.toLocaleString('pt-BR')}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{t.fora.toLocaleString('pt-BR')}</td>
                      <td className="px-2 py-1.5 text-right font-mono font-bold text-slate-900">{t.ped.toLocaleString('pt-BR')}</td>
                      <td className={`px-2 py-1.5 text-right font-mono font-black ${nsP >= 96 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {fmtPct(t.dentro, t.ped)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{fmtPct(t.atrasoCd, t.ped)}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{fmtPct(t.atrasoTransp, t.ped)}</td>
                      <td className="px-2 py-1.5 text-right font-mono font-bold text-rose-700">
                        {fmtPct(t.fora, analytics.total.ped)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900">
                <tr>
                  <td className="px-2.5 py-2">Total geral</td>
                  <td className="px-2 py-2 text-right font-mono">{analytics.total.dentro.toLocaleString('pt-BR')}</td>
                  <td className="px-2 py-2 text-right font-mono">{analytics.total.fora.toLocaleString('pt-BR')}</td>
                  <td className="px-2 py-2 text-right font-mono">{analytics.total.ped.toLocaleString('pt-BR')}</td>
                  <td className="px-2 py-2 text-right font-mono text-blue-800">{fmtPct(analytics.total.dentro, analytics.total.ped)}</td>
                  <td className="px-2 py-2 text-right font-mono">{fmtPct(analytics.total.atrasoCd, analytics.total.ped)}</td>
                  <td className="px-2 py-2 text-right font-mono">{fmtPct(analytics.total.atrasoTransp, analytics.total.ped)}</td>
                  <td className="px-2 py-2 text-right font-mono text-rose-700">{fmtPct(analytics.total.fora, analytics.total.ped)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* COLUNA DIREITA: TABELA MODAL TRANSP + TABELA SEMANA PROMETIDA */}
        <div className="xl:col-span-5 space-y-4">
          {/* TABELA 2: MODAL TRANSP */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center gap-1.5">
              <BarChart3 size={13} className="text-blue-700" />
              <span className="text-xs font-black text-slate-800 uppercase">NS por Modal Transp</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead className="bg-[#0000cc] text-white text-[10px]">
                  <tr>
                    <th className="px-2.5 py-2 text-left font-bold whitespace-nowrap">Modal Transp</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">Qtd Dentro</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">Qtd Fora</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">Qtd Ped</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">%NS</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">Méd Prazo</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">% Atraso CD</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">% Atraso Transp.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.modalList.map((m, idx) => (
                    <tr
                      key={m.key}
                      onClick={() => toggleModalFilter(m.key)}
                      className={`cursor-pointer ${
                        selectedModais.includes(m.key) ? 'bg-blue-100/70' : idx % 2 === 1 ? 'bg-slate-50/60 hover:bg-blue-50/40' : 'hover:bg-blue-50/40'
                      }`}
                    >
                      <td className="px-2.5 py-1.5 font-bold text-slate-800 whitespace-nowrap">{m.key}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{m.dentro.toLocaleString('pt-BR')}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{m.fora.toLocaleString('pt-BR')}</td>
                      <td className="px-2 py-1.5 text-right font-mono font-bold text-slate-900">{m.ped.toLocaleString('pt-BR')}</td>
                      <td className="px-2 py-1.5 text-right font-mono font-black text-blue-800">{fmtPct(m.dentro, m.ped)}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">
                        {m.prazoCount > 0 ? (m.prazoSum / m.prazoCount).toFixed(1).replace('.', ',') : '-'}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{fmtPct(m.atrasoCd, m.ped)}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{fmtPct(m.atrasoTransp, m.ped)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900">
                  <tr>
                    <td className="px-2.5 py-2">Total geral</td>
                    <td className="px-2 py-2 text-right font-mono">{analytics.total.dentro.toLocaleString('pt-BR')}</td>
                    <td className="px-2 py-2 text-right font-mono">{analytics.total.fora.toLocaleString('pt-BR')}</td>
                    <td className="px-2 py-2 text-right font-mono">{analytics.total.ped.toLocaleString('pt-BR')}</td>
                    <td className="px-2 py-2 text-right font-mono text-blue-800">{fmtPct(analytics.total.dentro, analytics.total.ped)}</td>
                    <td className="px-2 py-2 text-right font-mono">
                      {analytics.total.prazoCount > 0 ? (analytics.total.prazoSum / analytics.total.prazoCount).toFixed(1).replace('.', ',') : '-'}
                    </td>
                    <td className="px-2 py-2 text-right font-mono">{fmtPct(analytics.total.atrasoCd, analytics.total.ped)}</td>
                    <td className="px-2 py-2 text-right font-mono">{fmtPct(analytics.total.atrasoTransp, analytics.total.ped)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* TABELA 3: SEMANA PROMETIDA */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center gap-1.5">
              <Calendar size={13} className="text-blue-700" />
              <span className="text-xs font-black text-slate-800 uppercase">NS por Semana Prometida</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead className="bg-[#0000cc] text-white text-[10px]">
                  <tr>
                    <th className="px-2.5 py-2 text-left font-bold whitespace-nowrap">Semana Prometida</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">Qtd Dentro</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">Qtd Fora</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">Qtd Ped</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">%NS</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">Méd Prazo</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">% Atraso CD</th>
                    <th className="px-2 py-2 text-right font-bold whitespace-nowrap">% Atraso Transp.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analytics.semanaList.map((s, idx) => (
                    <tr
                      key={s.key}
                      onClick={() => toggleArr(setSelectedSemanas, s.key)}
                      className={`cursor-pointer ${
                        selectedSemanas.includes(s.key) ? 'bg-blue-100/70' : idx % 2 === 1 ? 'bg-slate-50/60 hover:bg-blue-50/40' : 'hover:bg-blue-50/40'
                      }`}
                    >
                      <td className="px-2.5 py-1.5 font-bold text-slate-800 whitespace-nowrap">{s.key}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{s.dentro.toLocaleString('pt-BR')}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{s.fora.toLocaleString('pt-BR')}</td>
                      <td className="px-2 py-1.5 text-right font-mono font-bold text-slate-900">{s.ped.toLocaleString('pt-BR')}</td>
                      <td className="px-2 py-1.5 text-right font-mono font-black text-blue-800">{fmtPct(s.dentro, s.ped)}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">
                        {s.prazoCount > 0 ? (s.prazoSum / s.prazoCount).toFixed(1).replace('.', ',') : '-'}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{fmtPct(s.atrasoCd, s.ped)}</td>
                      <td className="px-2 py-1.5 text-right font-mono text-slate-700">{fmtPct(s.atrasoTransp, s.ped)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-black text-slate-900">
                  <tr>
                    <td className="px-2.5 py-2">Total geral</td>
                    <td className="px-2 py-2 text-right font-mono">{analytics.total.dentro.toLocaleString('pt-BR')}</td>
                    <td className="px-2 py-2 text-right font-mono">{analytics.total.fora.toLocaleString('pt-BR')}</td>
                    <td className="px-2 py-2 text-right font-mono">{analytics.total.ped.toLocaleString('pt-BR')}</td>
                    <td className="px-2 py-2 text-right font-mono text-blue-800">{fmtPct(analytics.total.dentro, analytics.total.ped)}</td>
                    <td className="px-2 py-2 text-right font-mono">
                      {analytics.total.prazoCount > 0 ? (analytics.total.prazoSum / analytics.total.prazoCount).toFixed(1).replace('.', ',') : '-'}
                    </td>
                    <td className="px-2 py-2 text-right font-mono">{fmtPct(analytics.total.atrasoCd, analytics.total.ped)}</td>
                    <td className="px-2 py-2 text-right font-mono">{fmtPct(analytics.total.atrasoTransp, analytics.total.ped)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* 3. MATRIZ DIARIZADA POR TRANSPORTADOR + PAINEL POR LOCALIZAÇÃO / CIDADE (100% LARGURA EMPILHADOS) */}
      <div className="flex flex-col gap-4 w-full">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden w-full flex flex-col">
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 space-y-2.5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h3 className="text-xs font-black text-slate-900 uppercase flex items-center gap-1.5">
                <Calendar size={14} className="text-blue-700" />
                Diarizado por Transportador — % Nível de Serviço ({visibleDailyDates.length}/{analytics.dailyDates.length} dias • {visibleDailyTranspRows.length} transp.)
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Meta: <span className="text-emerald-700 font-bold">≥ 96,00% Verde</span> •{' '}
                <span className="text-rose-700 font-bold">≤ 95,99% Vermelho</span>
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setFocusDaily(v => !v)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer border transition-colors ${
                  focusDaily
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white border-slate-200 hover:bg-slate-100 text-slate-700'
                }`}
              >
                {focusDaily ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                {focusDaily ? 'Expandir Painéis Acima' : 'Tela Cheia (Todos Transp.)'}
              </button>

              <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#0000cc] text-white text-[11px] font-bold">
                Data Prevista Cliente
              </span>

              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer select-none px-2 py-1 rounded-lg border border-slate-200 bg-white">
                <input
                  type="checkbox"
                  checked={showVolOnDaily}
                  onChange={e => setShowVolOnDaily(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Volume (Dentro/Ped)
              </label>
            </div>
          </div>

          {/* FILTRO DE DATAS + SEGMENTAÇÃO DE MODAL COM MÚLTIPLA SELEÇÃO */}
          {(analytics.dailyDates.length > 0 || filterOptions.modais.length > 0) && (
            <div className="flex items-center gap-3 flex-wrap pt-2 border-t border-slate-200/70">
              {analytics.dailyDates.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-black text-slate-500 uppercase mr-0.5">Dias:</span>
                  <button
                    type="button"
                    onClick={() => setSelectedDailyDates([])}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                      selectedDailyDates.length === 0
                        ? 'bg-[#0b2545] text-white border-[#0b2545]'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Todos ({analytics.dailyDates.length})
                  </button>
                  {analytics.dailyDates.map(d => {
                    const isSel = selectedDailyDates.includes(d.iso)
                    return (
                      <button
                        key={d.iso}
                        type="button"
                        onClick={() => toggleDailyDate(d.iso)}
                        className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold border transition-colors cursor-pointer ${
                          isSel
                            ? 'bg-[#0000cc] text-white border-[#0000cc] shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/50'
                        }`}
                      >
                        {d.label}
                      </button>
                    )
                  })}
                  {selectedDailyDates.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedDailyDates([])}
                      className="ml-0.5 text-[10.5px] font-bold text-rose-600 hover:text-rose-800 inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <X size={11} /> Limpar dias
                    </button>
                  )}
                </div>
              )}

              {filterOptions.modais.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap pl-3 border-l border-slate-200">
                  <span className="text-[10px] font-black text-slate-500 uppercase mr-0.5">Modal:</span>
                  <button
                    type="button"
                    onClick={() => setSelectedModais([])}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                      selectedModais.length === 0
                        ? 'bg-[#0b2545] text-white border-[#0b2545]'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    Todos
                  </button>
                  {filterOptions.modais.map(m => {
                    const isSel = selectedModais.includes(m)
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleModalFilter(m)}
                        className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                          isSel
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/50'
                        }`}
                      >
                        {m}
                      </button>
                    )
                  })}
                  {selectedModais.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedModais([])}
                      className="ml-0.5 text-[10.5px] font-bold text-rose-600 hover:text-rose-800 inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <X size={11} /> Limpar
                    </button>
                  )}
                </div>
              )}

              {/* FILTRO DE META: TODOS / DENTRO (>= 96%) / FORA (< 96%) */}
              <div className="flex items-center gap-1.5 flex-wrap pl-3 border-l border-slate-200">
                <span className="text-[10px] font-black text-slate-500 uppercase mr-0.5">Meta:</span>
                <button
                  type="button"
                  onClick={() => setDailyMetaFilter('all')}
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                    dailyMetaFilter === 'all'
                      ? 'bg-[#0b2545] text-white border-[#0b2545]'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Todos ({dailyTranspRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDailyMetaFilter(prev => (prev === 'dentro' ? 'all' : 'dentro'))}
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                    dailyMetaFilter === 'dentro'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                      : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                  }`}
                >
                  Dentro ({dailyMetaCounts.dentro})
                </button>
                <button
                  type="button"
                  onClick={() => setDailyMetaFilter(prev => (prev === 'fora' ? 'all' : 'fora'))}
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                    dailyMetaFilter === 'fora'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                      : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                  }`}
                >
                  Fora ({dailyMetaCounts.fora})
                </button>
              </div>

              {/* FILTRO DE PORTE (GG / G / M / P) COM MÚLTIPLA SELEÇÃO */}
              <div className="flex items-center gap-1.5 flex-wrap pl-3 border-l border-slate-200">
                <span className="text-[10px] font-black text-slate-500 uppercase mr-0.5">Porte:</span>
                <button
                  type="button"
                  onClick={() => setSelectedPortes([])}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                    selectedPortes.length === 0
                      ? 'bg-[#0b2545] text-white border-[#0b2545]'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Todos
                </button>
                {PORTE_LIST.map(p => {
                  const isSel = selectedPortes.includes(p)
                  const activeTone =
                    p === 'GG'
                      ? 'bg-purple-600 text-white border-purple-600'
                      : p === 'G'
                      ? 'bg-blue-600 text-white border-blue-600'
                      : p === 'M'
                      ? 'bg-amber-500 text-white border-amber-500'
                      : 'bg-slate-600 text-white border-slate-600'
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => togglePorteFilter(p)}
                      title={
                        p === 'GG'
                          ? 'GG: ≥ 10% do volume total'
                          : p === 'G'
                          ? 'G: 5% a 9,99% do volume total'
                          : p === 'M'
                          ? 'M: 1% a 4,99% do volume total'
                          : 'P: < 1% do volume total'
                      }
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                        isSel ? `${activeTone} shadow-2xs` : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {p} ({porteCounts[p]})
                    </button>
                  )
                })}
                {selectedPortes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedPortes([])}
                    className="ml-0.5 text-[10.5px] font-bold text-rose-600 hover:text-rose-800 inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <X size={11} /> Limpar
                  </button>
                )}
              </div>

              {/* FILTRO RÁPIDO RANK 96% (OFENSORES QUE TIRAM DA META GERAL DE 96%) */}
              {transpImpactRankMap.size > 0 && (
                <div className="flex items-center gap-1.5 pl-3 border-l border-slate-200">
                  <button
                    type="button"
                    onClick={() => setOnlyRank96(v => !v)}
                    title="Mostrar apenas os transportadores cujo % Impacto somado tira a operação da meta geral de 96,00%"
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-black border transition-colors cursor-pointer ${
                      onlyRank96
                        ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                        : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                    }`}
                  >
                    Rank 96% ({transpImpactRankMap.size})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className={`overflow-x-auto ${focusDaily ? '' : 'max-h-[540px] overflow-y-auto'}`}>
          <table className="w-fit table-fixed text-[11px] border-collapse">
            <colgroup>
              <col className="w-[46px]" />
              <col className="w-[48px]" />
              <col className="w-[170px]" />
              {visibleDailyDates.map(d => (
                <col key={d.iso} className="w-[78px]" />
              ))}
              <col className="w-[88px]" />
              <col className="w-[76px]" />
              <col className="w-[84px]" />
              <col className="w-[80px]" />
              <col className="w-[74px]" />
              <col className="w-[66px]" />
              <col className="w-[72px]" />
              <col className="w-[68px]" />
            </colgroup>
            <thead className="sticky top-0 z-20 bg-[#0b2545] text-white text-[10px]">
              <tr>
                <th
                  onClick={() => handleDailySort('rank')}
                  title="Rank dos transportadores cujo % Impacto somado tira o atingimento geral da meta de 96,00%"
                  className="sticky left-0 z-30 bg-[#0b2545] hover:bg-[#12335e] px-1.5 py-2 text-center font-bold whitespace-nowrap border-r border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    Rank {renderDailySortIcon('rank')}
                  </span>
                </th>
                <th
                  onClick={() => handleDailySort('porte')}
                  title="Porte por participação no volume total: GG (≥10%), G (5%–9,99%), M (1%–4,99%), P (<1%)"
                  className="sticky left-[46px] z-30 bg-[#0b2545] hover:bg-[#12335e] px-1 py-2 text-center font-bold whitespace-nowrap border-r border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    Porte {renderDailySortIcon('porte')}
                  </span>
                </th>
                <th
                  onClick={() => handleDailySort('key')}
                  className="sticky left-[94px] z-30 bg-[#0b2545] hover:bg-[#12335e] px-2.5 py-2 text-left font-bold whitespace-nowrap border-r border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center gap-1">
                    Transportador {renderDailySortIcon('key')}
                  </span>
                </th>
                {visibleDailyDates.map(d => (
                  <th
                    key={d.iso}
                    onClick={() => handleDailySort(d.iso)}
                    title={`Ordenar por %NS do dia ${d.label}`}
                    className="px-1.5 py-2 text-center font-bold whitespace-nowrap border-r border-white/10 cursor-pointer select-none hover:bg-[#12335e]"
                  >
                    <span className="inline-flex items-center justify-center gap-0.5">
                      {d.label} {renderDailySortIcon(d.iso)}
                    </span>
                  </th>
                ))}
                <th
                  onClick={() => handleDailySort('total_ns')}
                  title="Ordenar por Total %NS"
                  className="bg-[#0000cc] hover:bg-[#0000a8] px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    Total %NS {renderDailySortIcon('total_ns')}
                  </span>
                </th>
                <th
                  onClick={() => handleDailySort('imp_cd')}
                  title="Parcela do % de impacto causado por Atraso CD (Qtd Atraso CD / Total Geral de Pedidos)"
                  className="bg-amber-700 hover:bg-amber-800 px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    % Imp. CD {renderDailySortIcon('imp_cd')}
                  </span>
                </th>
                <th
                  onClick={() => handleDailySort('imp_transp')}
                  title="Parcela do % de impacto causado por Atraso Transporte (Qtd Atraso Transp. / Total Geral de Pedidos)"
                  className="bg-rose-900 hover:bg-rose-950 px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    % Imp. Transp. {renderDailySortIcon('imp_transp')}
                  </span>
                </th>
                <th
                  onClick={() => handleDailySort('impacto')}
                  title="% de impacto negativo total causado no %NS Geral (Qtd Fora / Total Geral de Pedidos)"
                  className="bg-[#9b0f2c] hover:bg-[#7f0b23] px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    % Impacto {renderDailySortIcon('impacto')}
                  </span>
                </th>
                <th
                  onClick={() => handleDailySort('dentro')}
                  title="Quantidade de pedidos entregues dentro do prazo nos dias selecionados"
                  className="bg-emerald-800 hover:bg-emerald-900 px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    Qtd Dentro {renderDailySortIcon('dentro')}
                  </span>
                </th>
                <th
                  onClick={() => handleDailySort('impacto')}
                  title="Quantidade total de pedidos fora do prazo nos dias selecionados"
                  className="bg-slate-800 hover:bg-slate-700 px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    Qtd Fora {renderDailySortIcon('impacto')}
                  </span>
                </th>
                <th
                  onClick={() => handleDailySort('ped')}
                  title="Total geral de pedidos do transportador nos dias selecionados"
                  className="bg-[#0b2545] hover:bg-[#12335e] px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    TT Geral {renderDailySortIcon('ped')}
                  </span>
                </th>
                <th
                  onClick={() => handleDailySort('ped')}
                  title="Participação percentual (%) do transportador no volume total de pedidos"
                  className="sticky right-0 z-30 bg-indigo-900 hover:bg-indigo-950 px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    Share % {renderDailySortIcon('ped')}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleDailyTranspRows.map(t => {
                const tdMap = analytics.dailyByTransp.get(t.key)
                const totP = pctNum(t.dDentro, t.dPed)
                const rankInfo = transpImpactRankMap.get(t.key)
                const porteInfo = transpPorteMap.get(t.key)
                return (
                  <tr key={t.key} className="hover:bg-blue-50/40">
                    <td
                      className="sticky left-0 z-10 bg-white px-1 py-1.5 text-center border-r border-slate-200 font-mono"
                      title={
                        rankInfo
                          ? `${rankInfo.rank}º ofensor que tira da meta 96% • Impacto acum.: -${rankInfo.cumImpactPct.toFixed(2).replace('.', ',')}% • NS sem estes: ${rankInfo.nsWithoutPct.toFixed(2).replace('.', ',')}%`
                          : 'Não entra no corte de impacto que tira o NS Geral da meta de 96,00%'
                      }
                    >
                      {rankInfo ? (
                        <span
                          className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-md text-[10px] font-black ${
                            rankInfo.rank === 1
                              ? 'bg-rose-600 text-white shadow-2xs'
                              : rankInfo.rank === 2
                              ? 'bg-rose-500 text-white shadow-2xs'
                              : 'bg-rose-100 text-rose-800 border border-rose-300'
                          }`}
                        >
                          {rankInfo.rank}º
                        </span>
                      ) : (
                        <span className="text-slate-300 font-bold">-</span>
                      )}
                    </td>
                    <td
                      className="sticky left-[46px] z-10 bg-white px-1 py-1.5 text-center border-r border-slate-200"
                      title={
                        porteInfo
                          ? `Porte ${porteInfo.porte} • ${porteInfo.sharePct.toFixed(1).replace('.', ',')}% do TT Geral acumulado (${porteInfo.totalPed.toLocaleString('pt-BR')} de ${porteInfo.allPed.toLocaleString('pt-BR')} ped.) • média ~${Math.round(porteInfo.avgPerDay).toLocaleString('pt-BR')} ped./dia`
                          : ''
                      }
                    >
                      {porteInfo ? (
                        <span
                          className={`inline-flex items-center justify-center min-w-[28px] px-1.5 py-0.5 rounded-md text-[10px] font-black tracking-wide ${getPorteBadgeTone(
                            porteInfo.porte
                          )}`}
                        >
                          {porteInfo.porte}
                        </span>
                      ) : (
                        <span className="text-slate-300">-</span>
                      )}
                    </td>
                    <td
                      onClick={() => toggleArr(setSelectedTransps, t.key)}
                      className="sticky left-[94px] z-10 px-2.5 py-1.5 font-bold whitespace-nowrap truncate border-r border-slate-200 cursor-pointer hover:text-blue-700 bg-white text-slate-800"
                      title={`${t.key} (${t.dPed.toLocaleString('pt-BR')} pedidos)`}
                    >
                      <span className="truncate">{t.key}</span>
                    </td>
                    {visibleDailyDates.map(d => {
                      const cell = tdMap?.get(d.iso)
                      if (!cell || cell.ped === 0) {
                        return (
                          <td key={d.iso} className="px-1 py-1 text-center text-slate-300 border-r border-slate-100 font-mono">
                            -
                          </td>
                        )
                      }
                      const p = pctNum(cell.dentro, cell.ped)
                      return (
                        <td
                          key={d.iso}
                          title={`${t.key} • ${d.label}: ${cell.dentro}/${cell.ped} (${p.toFixed(2).replace('.', ',')}%)`}
                          className="px-1 py-1 text-center border-r border-slate-100"
                        >
                          <div className={`px-1 py-0.5 rounded border font-mono ${getNsCellTone(p)}`}>
                            <div className="font-black text-[10.5px] leading-tight">
                              {p.toFixed(1).replace('.', ',')}%
                            </div>
                            {showVolOnDaily && (
                              <div className="text-[8.5px] opacity-75 leading-tight">
                                {cell.dentro}/{cell.ped}
                              </div>
                            )}
                          </div>
                        </td>
                      )
                    })}
                    <td className="bg-slate-50 px-1.5 py-1 text-center border-l border-slate-200">
                      <div className={`px-1 py-0.5 rounded border font-mono ${getNsCellTone(totP)}`}>
                        <div className="font-black text-[10.5px] leading-tight">
                          {totP.toFixed(2).replace('.', ',')}%
                        </div>
                        {showVolOnDaily && (
                          <div className="text-[8.5px] opacity-75 leading-tight">
                            {t.dDentro}/{t.dPed}
                          </div>
                        )}
                      </div>
                    </td>
                    <td
                      title={`Impacto CD: ${t.dAtrasoCd} ped. com Atraso CD de ${t.dPed} ped. do transportador`}
                      className="px-1.5 py-1 text-center border-l border-slate-200 font-mono"
                    >
                      {(() => {
                        const impCd = pctNum(t.dAtrasoCd, t.dPed)
                        return (
                          <div className={t.dAtrasoCd === 0 ? 'text-slate-300' : 'text-amber-700'}>
                            <div className="font-bold text-[10.5px] leading-tight">
                              {t.dAtrasoCd > 0 ? `-${impCd.toFixed(2).replace('.', ',')}%` : '0,00%'}
                            </div>
                            {showVolOnDaily && (
                              <div className="text-[8.5px] opacity-75 leading-tight">
                                {t.dAtrasoCd} cd
                              </div>
                            )}
                          </div>
                        )
                      })()}
                    </td>
                    <td
                      title={`Impacto Transporte: ${t.dAtrasoTransp} ped. com Atraso Transporte de ${t.dPed} ped. do transportador`}
                      className="px-1.5 py-1 text-center border-l border-slate-200 font-mono"
                    >
                      {(() => {
                        const impTr = pctNum(t.dAtrasoTransp, t.dPed)
                        return (
                          <div className={t.dAtrasoTransp === 0 ? 'text-slate-300' : 'text-rose-700'}>
                            <div className="font-bold text-[10.5px] leading-tight">
                              {t.dAtrasoTransp > 0 ? `-${impTr.toFixed(2).replace('.', ',')}%` : '0,00%'}
                            </div>
                            {showVolOnDaily && (
                              <div className="text-[8.5px] opacity-75 leading-tight">
                                {t.dAtrasoTransp} transp
                              </div>
                            )}
                          </div>
                        )
                      })()}
                    </td>
                    <td
                      title={(() => {
                        const dFora = Math.max(0, t.dPed - t.dDentro)
                        const outros = Math.max(0, dFora - t.dAtrasoCd - t.dAtrasoTransp)
                        return `Impacto no NS do transportador: ${dFora} ped. fora de ${t.dPed} ped. (${t.dAtrasoCd} CD + ${t.dAtrasoTransp} Transp/Ocorr.${outros > 0 ? ` + ${outros} Outros/DVG Prazo` : ''})`
                      })()}
                      className="px-1.5 py-1 text-center border-l border-slate-200 font-mono"
                    >
                      {(() => {
                        const dFora = Math.max(0, t.dPed - t.dDentro)
                        const impP = pctNum(dFora, t.dPed)
                        return (
                          <div className={dFora === 0 ? 'text-emerald-600' : 'text-rose-700'}>
                            <div className="font-black text-[10.5px] leading-tight">
                              {dFora > 0 ? `-${impP.toFixed(2).replace('.', ',')}%` : '0,00%'}
                            </div>
                            {showVolOnDaily && (
                              <div className="text-[8.5px] opacity-75 leading-tight">
                                {dFora} fora
                              </div>
                            )}
                          </div>
                        )
                      })()}
                    </td>
                    <td className="bg-emerald-50/30 px-1.5 py-1 text-center border-l border-slate-200 font-mono font-bold text-emerald-700 text-[11px]">
                      {t.dDentro.toLocaleString('pt-BR')}
                    </td>
                    <td className="bg-slate-50 px-1.5 py-1 text-center border-l border-slate-200 font-mono font-black">
                      {(() => {
                        const dFora = Math.max(0, t.dPed - t.dDentro)
                        return (
                          <span className={dFora > 0 ? 'text-rose-700 text-[11px]' : 'text-emerald-600 text-[11px]'}>
                            {dFora.toLocaleString('pt-BR')}
                          </span>
                        )
                      })()}
                    </td>
                    <td className="bg-slate-100 px-1.5 py-1 text-center border-l border-slate-200 font-mono font-black text-slate-900 text-[11px]">
                      {t.dPed.toLocaleString('pt-BR')}
                    </td>
                    <td
                      className="sticky right-0 z-10 bg-indigo-50/70 px-1.5 py-1 text-center border-l border-slate-200 font-mono font-black text-indigo-900 text-[10.5px]"
                      title={`${t.key}: ${pctNum(t.dPed, allTranspTotalPed).toFixed(2).replace('.', ',')}% do volume total (${t.dPed.toLocaleString('pt-BR')} de ${allTranspTotalPed.toLocaleString('pt-BR')})`}
                    >
                      {pctNum(t.dPed, allTranspTotalPed).toFixed(1).replace('.', ',')}%
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot className="sticky bottom-0 z-20 bg-[#0b2545] text-white font-black border-t-2 border-blue-400/50 shadow-[0_-2px_8px_rgba(11,37,69,0.22)]">
              <tr>
                <td
                  colSpan={3}
                  className="sticky left-0 z-30 bg-[#0b2545] px-3 py-2.5 text-xs font-black uppercase tracking-wide whitespace-nowrap border-r border-white/15"
                >
                  Total Geral
                </td>
                {visibleDailyDates.map(d => {
                  const cell = visibleDailySummary.byDate.get(d.iso)
                  if (!cell || cell.ped === 0) {
                    return (
                      <td key={d.iso} className="px-1.5 py-2 text-center text-slate-400 border-r border-white/10 font-mono text-xs">
                        -
                      </td>
                    )
                  }
                  const p = pctNum(cell.dentro, cell.ped)
                  return (
                    <td key={d.iso} className="px-1 py-1.5 text-center border-r border-white/10 font-mono">
                      <div
                        className={`px-1.5 py-1 rounded-md border ${
                          p >= 96
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                            : 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                        }`}
                      >
                        <div className="text-[11.5px] font-black leading-tight">
                          {p.toFixed(1).replace('.', ',')}%
                        </div>
                        {showVolOnDaily && (
                          <div className="text-[9.5px] font-semibold text-white/90 leading-tight mt-0.5">
                            {cell.dentro}/{cell.ped}
                          </div>
                        )}
                      </div>
                    </td>
                  )
                })}
                <td className="bg-[#0000cc] px-2 py-1.5 text-center border-l border-white/20 font-mono">
                  <div className="text-[12px] font-black text-white leading-tight">
                    {fmtPct(visibleDailySummary.dentro, visibleDailySummary.ped)}
                  </div>
                  {showVolOnDaily && (
                    <div className="text-[9.5px] font-semibold text-blue-100 leading-tight mt-0.5">
                      {visibleDailySummary.dentro}/{visibleDailySummary.ped}
                    </div>
                  )}
                </td>
                <td className="bg-[#0b2545] px-1 py-1.5 text-center border-l border-white/15 font-mono">
                  <div className="px-1.5 py-1 rounded-md border bg-amber-500/20 border-amber-400/50 text-amber-200">
                    <div className="text-[11.5px] font-black leading-tight">
                      -{fmtPct(visibleDailySummary.atrasoCd, visibleDailySummary.ped)}
                    </div>
                    {showVolOnDaily && (
                      <div className="text-[9.5px] font-semibold text-amber-100 leading-tight mt-0.5">
                        {visibleDailySummary.atrasoCd} cd
                      </div>
                    )}
                  </div>
                </td>
                <td className="bg-[#0b2545] px-1 py-1.5 text-center border-l border-white/15 font-mono">
                  <div className="px-1.5 py-1 rounded-md border bg-rose-500/20 border-rose-400/50 text-rose-200">
                    <div className="text-[11.5px] font-black leading-tight">
                      -{fmtPct(visibleDailySummary.atrasoTransp, visibleDailySummary.ped)}
                    </div>
                    {showVolOnDaily && (
                      <div className="text-[9.5px] font-semibold text-rose-100 leading-tight mt-0.5">
                        {visibleDailySummary.atrasoTransp} transp
                      </div>
                    )}
                  </div>
                </td>
                <td className="bg-[#0b2545] px-1 py-1.5 text-center border-l border-white/15 font-mono">
                  <div className="px-1.5 py-1 rounded-md border bg-rose-600/35 border-rose-400/60 text-white">
                    <div className="text-[11.5px] font-black leading-tight">
                      -{fmtPct(Math.max(0, visibleDailySummary.ped - visibleDailySummary.dentro), visibleDailySummary.ped)}
                    </div>
                    {showVolOnDaily && (
                      <div className="text-[9.5px] font-semibold text-rose-100 leading-tight mt-0.5">
                        {Math.max(0, visibleDailySummary.ped - visibleDailySummary.dentro)} fora
                      </div>
                    )}
                  </div>
                </td>
                <td className="bg-[#0b2545] px-2 py-2 text-center border-l border-white/15 font-mono text-[12px] font-black text-emerald-300">
                  {visibleDailySummary.dentro.toLocaleString('pt-BR')}
                </td>
                <td className="bg-[#0b2545] px-2 py-2 text-center border-l border-white/15 font-mono text-[12px] font-black text-rose-300">
                  {Math.max(0, visibleDailySummary.ped - visibleDailySummary.dentro).toLocaleString('pt-BR')}
                </td>
                <td className="bg-[#12335e] px-2.5 py-2 text-center border-l border-white/20 font-mono text-[12.5px] font-black text-white">
                  {visibleDailySummary.ped.toLocaleString('pt-BR')}
                </td>
                <td className="sticky right-0 z-30 bg-indigo-900 px-2 py-2 text-center border-l border-white/20 font-mono text-[11.5px] font-black text-indigo-100">
                  {pctNum(visibleDailySummary.ped, allTranspTotalPed).toFixed(1).replace('.', ',')}%
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* PAINEL INFERIOR: POR LOCALIZAÇÃO COMERCIAL / CIDADE CLIENTE (DIARIZADO / ACUMULADO) */}
      <div className="w-full bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
        {/* Cabeçalho do Painel por Localização / Cidade Cliente */}
        <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap bg-slate-50/70">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <MapPin size={15} className="text-blue-700" />
              <h3 className="text-xs font-black text-slate-900 uppercase tracking-wide">
                {cityViewMode === 'diarizado'
                  ? `Diarizado por Localização / Cidade (${visibleDailyDates.length}/${analytics.dailyDates.length} dias • ${visibleLocGroups.length} loc. • ${totalVisibleCities} cid.)`
                  : `Acumulado por Localização / Cidade (${visibleDailyDates.length}/${analytics.dailyDates.length} dias • ${visibleLocGroups.length} loc. • ${totalVisibleCities} cid.)`}
              </h3>
            </div>
            <p className="text-[10.5px] text-slate-500 mt-0.5">
              Agrupado por <span className="font-bold text-slate-700">Localização Comercial</span> • Clique na localização para abrir as cidades
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={toggleExpandAllLocs}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer transition-colors"
            >
              {allVisibleLocsExpanded ? 'Recolher Tudo' : 'Expandir Tudo'}
            </button>

            <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => setCityViewMode('diarizado')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                  cityViewMode === 'diarizado'
                    ? 'bg-[#0000cc] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Diarizado
              </button>
              <button
                type="button"
                onClick={() => setCityViewMode('acumulado')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                  cityViewMode === 'acumulado'
                    ? 'bg-[#0000cc] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Acumulado
              </button>
            </div>
          </div>
        </div>

        {/* Barra de Busca e Filtro Meta das Localizações */}
        <div className="px-4 py-2 border-b border-slate-100 bg-white flex items-center justify-between gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[160px] max-w-[270px]">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={citySearch}
              onChange={e => setCitySearch(e.target.value)}
              placeholder="Buscar localização ou cidade..."
              className="w-full pl-7 pr-6 py-1 text-[11px] rounded-lg border border-slate-200 bg-slate-50/70 text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-blue-400 focus:bg-white"
            />
            {citySearch && (
              <button
                type="button"
                onClick={() => setCitySearch('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X size={11} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[10px] font-extrabold text-slate-400 uppercase mr-0.5">Meta:</span>
            <button
              type="button"
              onClick={() => setCityMetaFilter('all')}
              className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition-all cursor-pointer ${
                cityMetaFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Todos ({dailyLocGroups.length})
            </button>
            <button
              type="button"
              onClick={() => setCityMetaFilter(prev => (prev === 'dentro' ? 'all' : 'dentro'))}
              className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition-all cursor-pointer ${
                cityMetaFilter === 'dentro'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              Dentro ({locMetaCounts.dentro})
            </button>
            <button
              type="button"
              onClick={() => setCityMetaFilter(prev => (prev === 'fora' ? 'all' : 'fora'))}
              className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border transition-all cursor-pointer ${
                cityMetaFilter === 'fora'
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
              }`}
            >
              Fora ({locMetaCounts.fora})
            </button>
          </div>
        </div>

        {/* Tabela Agrupada por Localização Comercial -> Cidade Cliente */}
        <div className={`overflow-x-auto flex-1 ${focusDaily ? 'max-h-[calc(100vh-230px)] overflow-y-auto' : 'max-h-[640px] overflow-y-auto'}`}>
          <table className="w-full text-[11px] border-collapse">
            <thead className="sticky top-0 z-20">
              <tr className="bg-[#0b2545] text-white">
                <th
                  onClick={() => handleCitySort('key')}
                  title="Ordenar por Localização / Cidade"
                  className="sticky left-0 z-30 bg-[#0b2545] hover:bg-[#12335e] px-2.5 py-2 text-left font-bold whitespace-nowrap border-r border-white/15 w-[185px] max-w-[210px] cursor-pointer select-none"
                >
                  <span className="inline-flex items-center gap-1">
                    Localização / Cidade {renderCitySortIcon('key')}
                  </span>
                </th>
                {cityViewMode === 'diarizado' &&
                  visibleDailyDates.map(d => (
                    <th
                      key={d.iso}
                      onClick={() => handleCitySort(d.iso)}
                      title={`Ordenar pelo %NS de ${d.label}`}
                      className="px-1.5 py-2 text-center font-bold whitespace-nowrap border-r border-white/10 cursor-pointer select-none hover:bg-[#12335e]"
                    >
                      <span className="inline-flex items-center justify-center gap-0.5">
                        {d.label} {renderCitySortIcon(d.iso)}
                      </span>
                    </th>
                  ))}
                <th
                  onClick={() => handleCitySort('total_ns')}
                  title="Ordenar por Total %NS"
                  className="bg-[#0000cc] hover:bg-[#0000a8] px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    Total %NS {renderCitySortIcon('total_ns')}
                  </span>
                </th>
                <th
                  onClick={() => handleCitySort('imp_cd')}
                  title="Parcela do % de impacto causado por Atraso CD (Qtd Atraso CD / Total Geral de Pedidos)"
                  className="bg-amber-700 hover:bg-amber-800 px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    % Imp. CD {renderCitySortIcon('imp_cd')}
                  </span>
                </th>
                <th
                  onClick={() => handleCitySort('imp_transp')}
                  title="Parcela do % de impacto causado por Atraso Transporte (Qtd Atraso Transp. / Total Geral de Pedidos)"
                  className="bg-rose-900 hover:bg-rose-950 px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    % Imp. Transp. {renderCitySortIcon('imp_transp')}
                  </span>
                </th>
                <th
                  onClick={() => handleCitySort('impacto')}
                  title="% de impacto negativo total causado no %NS Geral (Qtd Fora / Total Geral de Pedidos)"
                  className="bg-[#9b0f2c] hover:bg-[#7f0b23] px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    % Impacto {renderCitySortIcon('impacto')}
                  </span>
                </th>
                <th
                  onClick={() => handleCitySort('dentro')}
                  title="Quantidade de pedidos entregues dentro do prazo nos dias selecionados"
                  className="bg-emerald-800 hover:bg-emerald-900 px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    Qtd Dentro {renderCitySortIcon('dentro')}
                  </span>
                </th>
                <th
                  onClick={() => handleCitySort('impacto')}
                  title="Quantidade total de pedidos fora do prazo nos dias selecionados"
                  className="bg-slate-800 hover:bg-slate-700 px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    Qtd Fora {renderCitySortIcon('impacto')}
                  </span>
                </th>
                <th
                  onClick={() => handleCitySort('ped')}
                  title="Total geral de pedidos da cidade nos dias selecionados"
                  className="bg-[#0b2545] hover:bg-[#12335e] px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    TT Geral {renderCitySortIcon('ped')}
                  </span>
                </th>
                <th
                  onClick={() => handleCitySort('ped')}
                  title="Participação percentual (%) no volume total de pedidos"
                  className="sticky right-0 z-30 bg-indigo-900 hover:bg-indigo-950 px-1.5 py-2 text-center font-bold whitespace-nowrap border-l border-white/15 cursor-pointer select-none"
                >
                  <span className="inline-flex items-center justify-center gap-0.5">
                    Share % {renderCitySortIcon('ped')}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleLocGroups.length === 0 ? (
                <tr>
                  <td
                    colSpan={(cityViewMode === 'diarizado' ? visibleDailyDates.length : 0) + 9}
                    className="py-10 text-center text-xs text-slate-400"
                  >
                    Nenhuma localização ou cidade encontrada para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                visibleLocGroups.map(g => {
                  const isExpanded = g.forceExpand || expandedLocSet.has(g.key)
                  const ldMap = analytics.dailyByLoc.get(g.key)
                  const renderMetricCells = (
                    label: string,
                    dDentro: number,
                    dPed: number,
                    dAtrasoCd: number,
                    dAtrasoTransp: number,
                    dayMap: Map<string, { dentro: number; ped: number; atrasoCd: number; atrasoTransp: number }> | undefined,
                    isGroupRow: boolean
                  ) => {
                    const totP = pctNum(dDentro, dPed)
                    const dFora = Math.max(0, dPed - dDentro)
                    const impCd = pctNum(dAtrasoCd, dailyGrandTotal.ped)
                    const impTr = pctNum(dAtrasoTransp, dailyGrandTotal.ped)
                    const impP = pctNum(dFora, dailyGrandTotal.ped)
                    return (
                      <>
                        {cityViewMode === 'diarizado' &&
                          visibleDailyDates.map(d => {
                            const cell = dayMap?.get(d.iso)
                            if (!cell || cell.ped === 0) {
                              return (
                                <td key={d.iso} className="px-1 py-1 text-center text-slate-300 border-r border-slate-100 font-mono">
                                  -
                                </td>
                              )
                            }
                            const p = pctNum(cell.dentro, cell.ped)
                            return (
                              <td
                                key={d.iso}
                                title={`${label} • ${d.label}: ${cell.dentro}/${cell.ped} (${p.toFixed(2).replace('.', ',')}%)`}
                                className="px-1 py-1 text-center border-r border-slate-100"
                              >
                                <div className={`px-1 py-0.5 rounded border font-mono ${getNsCellTone(p)}`}>
                                  <div className="font-black text-[10.5px] leading-tight">
                                    {p.toFixed(1).replace('.', ',')}%
                                  </div>
                                  {showVolOnDaily && (
                                    <div className="text-[8.5px] opacity-75 leading-tight">
                                      {cell.dentro}/{cell.ped}
                                    </div>
                                  )}
                                </div>
                              </td>
                            )
                          })}
                        <td className={`${isGroupRow ? 'bg-slate-100/80' : 'bg-slate-50'} px-1.5 py-1 text-center border-l border-slate-200`}>
                          <div className={`px-1 py-0.5 rounded border font-mono ${getNsCellTone(totP)}`}>
                            <div className="font-black text-[10.5px] leading-tight">
                              {totP.toFixed(2).replace('.', ',')}%
                            </div>
                            {showVolOnDaily && (
                              <div className="text-[8.5px] opacity-75 leading-tight">
                                {dDentro}/{dPed}
                              </div>
                            )}
                          </div>
                        </td>
                        <td
                          title={`Impacto CD: ${dAtrasoCd} ped. com Atraso CD de ${dailyGrandTotal.ped} totais`}
                          className="px-1.5 py-1 text-center border-l border-slate-200 font-mono"
                        >
                          <div className={dAtrasoCd === 0 ? 'text-slate-300' : 'text-amber-700'}>
                            <div className="font-bold text-[10.5px] leading-tight">
                              {dAtrasoCd > 0 ? `-${impCd.toFixed(2).replace('.', ',')}%` : '0,00%'}
                            </div>
                            {showVolOnDaily && (
                              <div className="text-[8.5px] opacity-75 leading-tight">
                                {dAtrasoCd} cd
                              </div>
                            )}
                          </div>
                        </td>
                        <td
                          title={`Impacto Transporte: ${dAtrasoTransp} ped. com Atraso Transporte de ${dailyGrandTotal.ped} totais`}
                          className="px-1.5 py-1 text-center border-l border-slate-200 font-mono"
                        >
                          <div className={dAtrasoTransp === 0 ? 'text-slate-300' : 'text-rose-700'}>
                            <div className="font-bold text-[10.5px] leading-tight">
                              {dAtrasoTransp > 0 ? `-${impTr.toFixed(2).replace('.', ',')}%` : '0,00%'}
                            </div>
                            {showVolOnDaily && (
                              <div className="text-[8.5px] opacity-75 leading-tight">
                                {dAtrasoTransp} transp
                              </div>
                            )}
                          </div>
                        </td>
                        <td
                          title={`Impacto total no NS Geral: ${dFora} ped. fora de ${dailyGrandTotal.ped} totais`}
                          className="px-1.5 py-1 text-center border-l border-slate-200 font-mono"
                        >
                          <div className={dFora === 0 ? 'text-emerald-600' : 'text-rose-700'}>
                            <div className="font-black text-[10.5px] leading-tight">
                              {dFora > 0 ? `-${impP.toFixed(2).replace('.', ',')}%` : '0,00%'}
                            </div>
                            {showVolOnDaily && (
                              <div className="text-[8.5px] opacity-75 leading-tight">
                                {dFora} fora
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="bg-emerald-50/30 px-1.5 py-1 text-center border-l border-slate-200 font-mono font-bold text-emerald-700 text-[11px]">
                          {dDentro.toLocaleString('pt-BR')}
                        </td>
                        <td className="bg-slate-50 px-1.5 py-1 text-center border-l border-slate-200 font-mono font-black">
                          <span className={dFora > 0 ? 'text-rose-700 text-[11px]' : 'text-emerald-600 text-[11px]'}>
                            {dFora.toLocaleString('pt-BR')}
                          </span>
                        </td>
                        <td className={`${isGroupRow ? 'bg-slate-200/80' : 'bg-slate-100'} px-1.5 py-1 text-center border-l border-slate-200 font-mono font-black text-slate-900 text-[11px]`}>
                          {dPed.toLocaleString('pt-BR')}
                        </td>
                        <td
                          className={`sticky right-0 z-10 ${isGroupRow ? 'bg-indigo-100/80' : 'bg-indigo-50/70'} px-1.5 py-1 text-center border-l border-slate-200 font-mono font-black text-indigo-900 text-[10.5px]`}
                          title={`${label}: ${pctNum(dPed, dailyGrandTotal.ped).toFixed(2).replace('.', ',')}% do volume total`}
                        >
                          {pctNum(dPed, dailyGrandTotal.ped).toFixed(1).replace('.', ',')}%
                        </td>
                      </>
                    )
                  }

                  return (
                    <React.Fragment key={g.key}>
                      <tr
                        onClick={() => toggleLocExpand(g.key)}
                        className="bg-slate-50/90 hover:bg-blue-50/60 cursor-pointer border-t border-slate-200/80"
                      >
                        <td
                          className="sticky left-0 z-10 bg-slate-50 hover:bg-blue-50/60 px-2 py-1.5 font-black text-slate-900 whitespace-nowrap max-w-[210px] border-r border-slate-200"
                          title={`${g.key} (${g.cities.length} cidades • ${g.dPed.toLocaleString('pt-BR')} pedidos)`}
                        >
                          <div className="flex items-center gap-1.5">
                            {isExpanded ? (
                              <ChevronDown size={13} className="text-blue-700 shrink-0" />
                            ) : (
                              <ChevronRight size={13} className="text-slate-400 shrink-0" />
                            )}
                            <span className="truncate">{g.key}</span>
                            <span className="ml-auto px-1.5 py-0.2 rounded-full bg-blue-100/80 text-blue-800 text-[9px] font-extrabold shrink-0">
                              {g.cities.length}
                            </span>
                          </div>
                        </td>
                        {renderMetricCells(g.key, g.dDentro, g.dPed, g.dAtrasoCd, g.dAtrasoTransp, ldMap, true)}
                      </tr>

                      {isExpanded &&
                        g.cities.map(c => {
                          const cdMap = analytics.dailyByLocCity.get(g.key)?.get(c.key)
                          return (
                            <tr key={`${g.key}__${c.key}`} className="bg-white hover:bg-blue-50/30">
                              <td
                                className="sticky left-0 z-10 bg-white pl-7 pr-2 py-1.5 font-semibold text-slate-700 whitespace-nowrap truncate max-w-[210px] border-r border-slate-200 border-l-2 border-l-blue-400"
                                title={`${g.key} → ${c.key} (${c.dPed.toLocaleString('pt-BR')} pedidos)`}
                              >
                                {c.key}
                              </td>
                              {renderMetricCells(
                                `${g.key} • ${c.key}`,
                                c.dDentro,
                                c.dPed,
                                c.dAtrasoCd,
                                c.dAtrasoTransp,
                                cdMap,
                                false
                              )}
                            </tr>
                          )
                        })}
                    </React.Fragment>
                  )
                })
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-20 bg-[#0b2545] text-white font-black border-t-2 border-blue-400/50 shadow-[0_-2px_8px_rgba(11,37,69,0.22)]">
              <tr>
                <td className="sticky left-0 z-30 bg-[#0b2545] px-3 py-2.5 text-xs font-black uppercase tracking-wide whitespace-nowrap border-r border-white/15">
                  Total Geral
                </td>
                {cityViewMode === 'diarizado' &&
                  visibleDailyDates.map(d => {
                    const cell = analytics.dailyTotals.get(d.iso)
                    if (!cell || cell.ped === 0) {
                      return (
                        <td key={d.iso} className="px-1.5 py-2 text-center text-slate-400 border-r border-white/10 font-mono text-xs">
                          -
                        </td>
                      )
                    }
                    const p = pctNum(cell.dentro, cell.ped)
                    return (
                      <td key={d.iso} className="px-1 py-1.5 text-center border-r border-white/10 font-mono">
                        <div
                          className={`px-1.5 py-1 rounded-md border ${
                            p >= 96
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                              : 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                          }`}
                        >
                          <div className="text-[11.5px] font-black leading-tight">
                            {p.toFixed(1).replace('.', ',')}%
                          </div>
                          {showVolOnDaily && (
                            <div className="text-[9.5px] font-semibold text-white/90 leading-tight mt-0.5">
                              {cell.dentro}/{cell.ped}
                            </div>
                          )}
                        </div>
                      </td>
                    )
                  })}
                <td className="bg-[#0000cc] px-2 py-1.5 text-center border-l border-white/20 font-mono">
                  <div className="text-[12px] font-black text-white leading-tight">
                    {fmtPct(dailyGrandTotal.dentro, dailyGrandTotal.ped)}
                  </div>
                  {showVolOnDaily && (
                    <div className="text-[9.5px] font-semibold text-blue-100 leading-tight mt-0.5">
                      {dailyGrandTotal.dentro}/{dailyGrandTotal.ped}
                    </div>
                  )}
                </td>
                <td className="bg-[#0b2545] px-1 py-1.5 text-center border-l border-white/15 font-mono">
                  <div className="px-1.5 py-1 rounded-md border bg-amber-500/20 border-amber-400/50 text-amber-200">
                    <div className="text-[11.5px] font-black leading-tight">
                      -{fmtPct(dailyGrandTotal.atrasoCd, dailyGrandTotal.ped)}
                    </div>
                    {showVolOnDaily && (
                      <div className="text-[9.5px] font-semibold text-amber-100 leading-tight mt-0.5">
                        {dailyGrandTotal.atrasoCd} cd
                      </div>
                    )}
                  </div>
                </td>
                <td className="bg-[#0b2545] px-1 py-1.5 text-center border-l border-white/15 font-mono">
                  <div className="px-1.5 py-1 rounded-md border bg-rose-500/20 border-rose-400/50 text-rose-200">
                    <div className="text-[11.5px] font-black leading-tight">
                      -{fmtPct(dailyGrandTotal.atrasoTransp, dailyGrandTotal.ped)}
                    </div>
                    {showVolOnDaily && (
                      <div className="text-[9.5px] font-semibold text-rose-100 leading-tight mt-0.5">
                        {dailyGrandTotal.atrasoTransp} transp
                      </div>
                    )}
                  </div>
                </td>
                <td className="bg-[#0b2545] px-1 py-1.5 text-center border-l border-white/15 font-mono">
                  <div className="px-1.5 py-1 rounded-md border bg-rose-600/35 border-rose-400/60 text-white">
                    <div className="text-[11.5px] font-black leading-tight">
                      -{fmtPct(Math.max(0, dailyGrandTotal.ped - dailyGrandTotal.dentro), dailyGrandTotal.ped)}
                    </div>
                    {showVolOnDaily && (
                      <div className="text-[9.5px] font-semibold text-rose-100 leading-tight mt-0.5">
                        {Math.max(0, dailyGrandTotal.ped - dailyGrandTotal.dentro)} fora
                      </div>
                    )}
                  </div>
                </td>
                <td className="bg-[#0b2545] px-2 py-2 text-center border-l border-white/15 font-mono text-[12px] font-black text-emerald-300">
                  {dailyGrandTotal.dentro.toLocaleString('pt-BR')}
                </td>
                <td className="bg-[#0b2545] px-2 py-2 text-center border-l border-white/15 font-mono text-[12px] font-black text-rose-300">
                  {Math.max(0, dailyGrandTotal.ped - dailyGrandTotal.dentro).toLocaleString('pt-BR')}
                </td>
                <td className="bg-[#12335e] px-2.5 py-2 text-center border-l border-white/20 font-mono text-[12.5px] font-black text-white">
                  {dailyGrandTotal.ped.toLocaleString('pt-BR')}
                </td>
                <td className="sticky right-0 z-30 bg-indigo-900 px-2 py-2 text-center border-l border-white/20 font-mono text-[11.5px] font-black text-indigo-100">
                  {dailyGrandTotal.ped > 0 ? '100,0%' : '0,0%'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      </div>
    </div>
  )
}

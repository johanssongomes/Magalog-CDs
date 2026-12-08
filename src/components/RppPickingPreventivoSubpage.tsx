import React, { useState, useEffect, useMemo } from 'react'
import * as XLSX from 'xlsx'
import {
  Filter,
  Info,
  Check,
  Zap,
  Ban,
  Trash2,
  ClipboardList,
  Briefcase,
  Settings,
  ShoppingCart,
  Fuel,
  Truck,
  Box,
  Landmark,
  Building,
  MapPin,
  Globe,
  Store,
  Users,
  Search,
  Copy,
  FileSpreadsheet,
  Download,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  Package,
  RefreshCw,
} from 'lucide-react'
import { getFaixaCalendarDate } from './PcpJsMartinsPage'
import { DIAS_SEMANA_SIGLAS } from '../data/pcp_filial_rotas_params'
import { fetchRppEstoqueSnapshot } from '../lib/rppEstoqueService'

export interface EnrichedCarteiraRow {
  calc_codmodal: string
  calc_regiao: string
  calc_destino: string
  calc_frequencia: string[]
  calc_canal: string
  calc_modalidade: string
  calc_tipo_modal: string
  calc_fllibfat: string
  calc_status_op: string
  calc_status_pedido: string
  calc_linha: string
  calc_prazo: string
  calc_ped: string
  calc_qtd: number
  calc_cub: number
  numlote?: string
  item?: string
  descricao?: string
  preventrega?: string
  dtpedido?: string
  data_entrega_prevista?: string
  prazo_entrega?: string
  [key: string]: any
}

interface RppPickingPreventivoSubpageProps {
  rows: EnrichedCarteiraRow[]
  opRefDate: Date
  loading?: boolean
}

const PRAZO_CARDS = ['Vencido', 'Bloqueado', 'Erro', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D+'] as const
const ABA_VENDAS_CODES = new Set(['LEN', 'RET', 'RLE'])
const ABA_PURE_CODES = new Set(['DIN', 'DIP', 'EAL', 'INA', 'PRF', 'PRM', 'REG', 'RPA', 'SOA', 'SPO', 'TEL', 'TEP'])
const EXCLUDED_ESTOQUE_END2 = new Set(['T99', 'B19', 'D00', 'Q00'])

function normalizeItemKey(raw?: string | number | null): string {
  const base = String(raw ?? '').trim().toUpperCase().split('/')[0].trim()
  if (!base) return ''
  return base.replace(/^0+/, '') || '0'
}

function formatDateBRShort(raw?: string | null): string {
  if (!raw) return '-'
  const s = String(raw).trim()
  if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) return s.slice(0, 10)
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[3]}/${m[2]}/${m[1]}`
  return s.slice(0, 10)
}

function getPrazoBadgeClass(prazo: string): string {
  if (prazo === 'Vencido') return 'bg-rose-50 text-rose-700 border-rose-200'
  if (prazo === 'Bloqueado') return 'bg-purple-50 text-purple-700 border-purple-200'
  if (prazo === 'Erro') return 'bg-amber-50 text-amber-700 border-amber-300'
  if (prazo === 'D0') return 'bg-sky-50 text-sky-700 border-sky-200'
  return 'bg-slate-50 text-slate-600 border-slate-200'
}

function getPrazoCardStyle(faixa: string, isSelected: boolean): { headerBg: string; headerText: string; border: string; labelColor: string } {
  if (faixa === 'Vencido') {
    return {
      headerBg: isSelected ? 'bg-rose-600' : 'bg-rose-50',
      headerText: isSelected ? 'text-white' : 'text-rose-700',
      border: isSelected ? 'border-rose-600 ring-2 ring-rose-300' : 'border-rose-200/80 hover:border-rose-300',
      labelColor: 'text-rose-600',
    }
  }
  if (faixa === 'Bloqueado') {
    return {
      headerBg: isSelected ? 'bg-purple-600' : 'bg-purple-50',
      headerText: isSelected ? 'text-white' : 'text-purple-700',
      border: isSelected ? 'border-purple-600 ring-2 ring-purple-300' : 'border-purple-200/80 hover:border-purple-300',
      labelColor: 'text-purple-600',
    }
  }
  if (faixa === 'Erro') {
    return {
      headerBg: isSelected ? 'bg-amber-500' : 'bg-amber-50',
      headerText: isSelected ? 'text-white' : 'text-amber-700',
      border: isSelected ? 'border-amber-500 ring-2 ring-amber-300' : 'border-amber-200/80 hover:border-amber-300',
      labelColor: 'text-amber-600',
    }
  }
  if (faixa === 'D+') {
    return {
      headerBg: isSelected ? 'bg-indigo-600' : 'bg-indigo-50',
      headerText: isSelected ? 'text-white' : 'text-indigo-700',
      border: isSelected ? 'border-indigo-600 ring-2 ring-indigo-300' : 'border-indigo-200/80 hover:border-indigo-300',
      labelColor: 'text-indigo-600',
    }
  }
  return {
    headerBg: isSelected ? 'bg-[#0066ff]' : 'bg-sky-50/90',
    headerText: isSelected ? 'text-white' : 'text-sky-800',
    border: isSelected ? 'border-[#0066ff] ring-2 ring-blue-300' : 'border-slate-200 hover:border-sky-300',
    labelColor: 'text-slate-600',
  }
}

type SortKey =
  | 'item'
  | 'modal'
  | 'linha'
  | 'descricao'
  | 'pedidosCount'
  | 'qtdCarteira'
  | 'estQnts'
  | 'enderecosCount'
  | 'nivel'
  | 'falta'

interface EstoqueBin {
  end3: string
  end2: string
  qnts: number
  areaErp: string
  nivel: string
  tipoEnd: string
}

interface AddressAllocation {
  ordem: number
  end3: string
  qntsAntes: number
  qntsSaida: number
  qntsSobra: number
  zeraEndereco: boolean
  areaErp: string
  nivel: string
  tipoEnd: string
}

interface GroupedItemRow {
  itemKey: string
  itemCode: string
  modals: string[]
  modalLabel: string
  linha: string
  descricao: string
  pedidosCount: number
  qtdCarteira: number
  estQnts: number
  allocations: AddressAllocation[]
  niveis: string[]
  nivelLabel: string
  falta: number
  orders: EnrichedCarteiraRow[]
}

function allocateAddressesSmallestFirst(
  demandQty: number,
  bins: EstoqueBin[]
): { allocations: AddressAllocation[]; falta: number } {
  const allocations: AddressAllocation[] = []
  let remaining = Math.max(0, demandQty)
  let ordem = 1

  for (const bin of bins) {
    if (remaining <= 0) break
    if (bin.qnts <= 0) continue
    const take = Math.min(bin.qnts, remaining)
    const sobra = bin.qnts - take
    allocations.push({
      ordem,
      end3: bin.end3,
      qntsAntes: bin.qnts,
      qntsSaida: take,
      qntsSobra: sobra,
      zeraEndereco: sobra === 0,
      areaErp: bin.areaErp,
      nivel: bin.nivel,
      tipoEnd: bin.tipoEnd,
    })
    remaining -= take
    ordem += 1
  }

  return { allocations, falta: Math.max(0, remaining) }
}

export const RppPickingPreventivoSubpage: React.FC<RppPickingPreventivoSubpageProps> = ({
  rows,
  opRefDate,
  loading,
}) => {
  // Filtros independentes da aba Planejamento
  const [filterFllibfat, setFilterFllibfat] = useState<string[]>([])
  const [filterStatusOp, setFilterStatusOp] = useState<string[]>([])
  const [filterTipoModal, setFilterTipoModal] = useState<string[]>([])
  const [filterRegioes, setFilterRegioes] = useState<string[]>([])
  const [filterModalidades, setFilterModalidades] = useState<string[]>([])
  const [filterCanal, setFilterCanal] = useState<string[]>([])
  const [filterFrequencias, setFilterFrequencias] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [filterDestino, setFilterDestino] = useState('')
  const [filterLinha, setFilterLinha] = useState('')
  const [filterStatusPedido, setFilterStatusPedido] = useState('')
  const [filterPrazo, setFilterPrazo] = useState<string[]>([])
  const [filterCodModal, setFilterCodModal] = useState<string[]>([])

  // Ordenação, paginação, expansão e feedback de cópia
  const [sortKey, setSortKey] = useState<SortKey>('qtdCarteira')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(100)
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({})
  const [copyToast, setCopyToast] = useState<string | null>(null)

  // Cruzamento com Estoque (soma de QNTS + endereços ordenados da menor para a maior QNTS, desconsiderando T99, B19, D00, Q00)
  const [estoqueQntsMap, setEstoqueQntsMap] = useState<Map<string, number>>(() => new Map())
  const [estoqueBinsMap, setEstoqueBinsMap] = useState<Map<string, EstoqueBin[]>>(() => new Map())
  const [loadingEstoque, setLoadingEstoque] = useState(true)
  const [estoqueLoaded, setEstoqueLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    const loadEstoque = async () => {
      setLoadingEstoque(true)
      try {
        const snap = await fetchRppEstoqueSnapshot()
        if (cancelled) return
        const colsUpper = snap.columns.map(c => c.toUpperCase())
        const iCodGemco = colsUpper.indexOf('COD_GEMCO')
        const iCodigo = colsUpper.indexOf('CODIGO')
        const iEnd2 = colsUpper.indexOf('END2')
        const iEnd3 = colsUpper.indexOf('END3')
        const iQnts = colsUpper.indexOf('QNTS')
        const iAreaErp = colsUpper.indexOf('DS_AREA_ERP')
        const iNivel = colsUpper.indexOf('NIVEL')
        const iTipoEnd = colsUpper.indexOf('TIPO_DE_END')

        const sumMap = new Map<string, number>()
        const itemEndMap = new Map<string, Map<string, EstoqueBin>>()

        if (iQnts >= 0 && (iCodGemco >= 0 || iCodigo >= 0)) {
          for (let i = 0; i < snap.rows.length; i++) {
            const r = snap.rows[i]
            const end3 = iEnd3 >= 0 ? String(r[iEnd3] ?? '').trim().toUpperCase() : ''
            const end2 = String((iEnd2 >= 0 ? r[iEnd2] : '') || end3.slice(0, 3))
              .trim()
              .toUpperCase()
            if (EXCLUDED_ESTOQUE_END2.has(end2)) continue

            const rawQ = r[iQnts]
            const q = typeof rawQ === 'number' ? rawQ : Number(String(rawQ ?? '').replace(',', '.')) || 0
            if (q <= 0) continue

            const key = normalizeItemKey(
              (iCodGemco >= 0 ? r[iCodGemco] : '') || (iCodigo >= 0 ? r[iCodigo] : '')
            )
            if (!key) continue

            sumMap.set(key, (sumMap.get(key) || 0) + q)

            if (end3) {
              let addrMap = itemEndMap.get(key)
              if (!addrMap) {
                addrMap = new Map()
                itemEndMap.set(key, addrMap)
              }
              const existing = addrMap.get(end3)
              if (existing) {
                existing.qnts += q
              } else {
                addrMap.set(end3, {
                  end3,
                  end2,
                  qnts: q,
                  areaErp: iAreaErp >= 0 ? String(r[iAreaErp] ?? '').trim() : '',
                  nivel: iNivel >= 0 ? String(r[iNivel] ?? '').trim() : '',
                  tipoEnd: iTipoEnd >= 0 ? String(r[iTipoEnd] ?? '').trim() : '',
                })
              }
            }
          }
        }

        const binsMap = new Map<string, EstoqueBin[]>()
        itemEndMap.forEach((addrMap, itemKey) => {
          const sortedBins = Array.from(addrMap.values()).sort((a, b) => {
            if (a.qnts !== b.qnts) return a.qnts - b.qnts
            return a.end3.localeCompare(b.end3)
          })
          binsMap.set(itemKey, sortedBins)
        })

        setEstoqueQntsMap(sumMap)
        setEstoqueBinsMap(binsMap)
        setEstoqueLoaded(snap.rows.length > 0)
      } catch {
        if (!cancelled) setEstoqueLoaded(false)
      } finally {
        if (!cancelled) setLoadingEstoque(false)
      }
    }
    loadEstoque()
    return () => {
      cancelled = true
    }
  }, [])

  const toggleItem = (setter: React.Dispatch<React.SetStateAction<string[]>>, val: string) => {
    setter(prev => (prev.includes(val) ? prev.filter(x => x !== val) : [...prev, val]))
  }

  // Opções únicas para filtros dinâmicos
  const options = useMemo(() => {
    const canonicalRegioes = ['CAPITAL', 'METROPOLITANA', 'INTERIOR']
    const regSet = new Set<string>()
    const modSet = new Set<string>()
    const destSet = new Set<string>()
    const linSet = new Set<string>()
    const stPedSet = new Set<string>()

    for (const r of rows) {
      if (r.calc_regiao) regSet.add(r.calc_regiao)
      if (r.calc_modalidade) modSet.add(r.calc_modalidade)
      if (r.calc_destino) destSet.add(r.calc_destino)
      if (r.calc_linha) linSet.add(r.calc_linha)
      if (r.calc_status_pedido) stPedSet.add(r.calc_status_pedido)
    }

    const extraRegs = Array.from(regSet).filter(x => !canonicalRegioes.includes(x)).sort()
    const regioes = [...canonicalRegioes.filter(x => regSet.has(x) || canonicalRegioes.includes(x)), ...extraRegs]

    return {
      regioes,
      modalidades: Array.from(modSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      destinos: Array.from(destSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      linhas: Array.from(linSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
      statusPedidos: Array.from(stPedSet).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    }
  }, [rows])

  // Base filtrada ANTES do filtro de Prazo (para calcular os totais dos cards D0..D+ corretamente)
  const prePrazoRows = useMemo(() => {
    const q = search.trim().toUpperCase()
    return rows.filter(r => {
      if (filterFllibfat.length > 0 && !filterFllibfat.includes(r.calc_fllibfat)) return false
      if (filterStatusOp.length > 0 && !filterStatusOp.includes(r.calc_status_op)) return false
      if (filterTipoModal.length > 0 && !filterTipoModal.includes(r.calc_tipo_modal)) return false
      if (filterRegioes.length > 0 && !filterRegioes.includes(r.calc_regiao)) return false
      if (filterModalidades.length > 0 && !filterModalidades.includes(r.calc_modalidade)) return false
      if (filterCanal.length > 0 && !filterCanal.includes(r.calc_canal)) return false
      if (filterFrequencias.length > 0 && !(r.calc_frequencia || []).some(f => filterFrequencias.includes(f))) return false
      if (filterDestino && r.calc_destino !== filterDestino) return false
      if (filterLinha && r.calc_linha !== filterLinha) return false
      if (filterStatusPedido && r.calc_status_pedido !== filterStatusPedido) return false
      if (filterCodModal.length > 0 && !filterCodModal.includes(r.calc_codmodal)) return false

      if (q) {
        const hit =
          (r.calc_destino || '').toUpperCase().includes(q) ||
          (r.calc_ped || '').toUpperCase().includes(q) ||
          String(r.numlote || '').toUpperCase().includes(q) ||
          String(r.item || '').toUpperCase().includes(q) ||
          String(r.descricao || '').toUpperCase().includes(q) ||
          (r.calc_linha || '').toUpperCase().includes(q)
        if (!hit) return false
      }
      return true
    })
  }, [
    rows,
    filterFllibfat,
    filterStatusOp,
    filterTipoModal,
    filterRegioes,
    filterModalidades,
    filterCanal,
    filterFrequencias,
    filterDestino,
    filterLinha,
    filterStatusPedido,
    filterCodModal,
    search,
  ])

  // Códigos de modalidade presentes na seleção atual (antes do filtro de codmodal para não sumirem ao clicar)
  const codModalGroups = useMemo(() => {
    const codes = new Set<string>()
    for (const r of rows) {
      if (filterFllibfat.length > 0 && !filterFllibfat.includes(r.calc_fllibfat)) continue
      if (filterStatusOp.length > 0 && !filterStatusOp.includes(r.calc_status_op)) continue
      if (filterTipoModal.length > 0 && !filterTipoModal.includes(r.calc_tipo_modal)) continue
      if (r.calc_codmodal) codes.add(r.calc_codmodal)
    }
    const abaVendas = Array.from(codes).filter(c => ABA_VENDAS_CODES.has(c)).sort()
    const abaPure = Array.from(codes).filter(c => ABA_PURE_CODES.has(c)).sort()
    const vendasOutros = Array.from(codes).filter(c => !ABA_VENDAS_CODES.has(c) && !ABA_PURE_CODES.has(c)).sort()
    return { abaVendas, abaPure, vendasOutros }
  }, [rows, filterFllibfat, filterStatusOp, filterTipoModal])

  // Estatísticas dos Cards de Prazo
  const prazoStats = useMemo(() => {
    const map: Record<string, { peds: Set<string>; pcs: number; cub: number }> = {}
    const totalPeds = new Set<string>()
    let totalPcs = 0
    let totalCub = 0

    for (const f of PRAZO_CARDS) {
      map[f] = { peds: new Set(), pcs: 0, cub: 0 }
    }

    for (const r of prePrazoRows) {
      const f = r.calc_prazo || 'D+'
      if (!map[f]) map[f] = { peds: new Set(), pcs: 0, cub: 0 }
      const pedKey = r.calc_ped || String(r.id || '')
      if (pedKey) {
        map[f].peds.add(pedKey)
        totalPeds.add(pedKey)
      }
      map[f].pcs += r.calc_qtd || 0
      map[f].cub += r.calc_cub || 0
      totalPcs += r.calc_qtd || 0
      totalCub += r.calc_cub || 0
    }

    return {
      total: { ped: totalPeds.size, pcs: totalPcs, cub: totalCub },
      byFaixa: map,
    }
  }, [prePrazoRows])

  // Linhas finais filtradas (incluindo Prazo)
  const filteredRows = useMemo(() => {
    if (filterPrazo.length === 0) return prePrazoRows
    return prePrazoRows.filter(r => filterPrazo.includes(r.calc_prazo || 'D+'))
  }, [prePrazoRows, filterPrazo])

  // Agrupamento por ITEM + Alocação sequencial de endereços (menor QNTS -> maior QNTS)
  const groupedItems = useMemo<GroupedItemRow[]>(() => {
    const map = new Map<
      string,
      {
        itemKey: string
        itemCode: string
        modalSet: Set<string>
        linha: string
        descricao: string
        pedSet: Set<string>
        qtdCarteira: number
        orders: EnrichedCarteiraRow[]
      }
    >()

    for (const r of filteredRows) {
      const rawItem = String(r.item || '').trim()
      const key = normalizeItemKey(rawItem) || rawItem || 'SEM_ITEM'
      let g = map.get(key)
      if (!g) {
        g = {
          itemKey: key,
          itemCode: rawItem || '-',
          modalSet: new Set(),
          linha: r.calc_linha || '-',
          descricao: r.descricao || '-',
          pedSet: new Set(),
          qtdCarteira: 0,
          orders: [],
        }
        map.set(key, g)
      }
      if (r.calc_modalidade) g.modalSet.add(r.calc_modalidade)
      if (r.calc_ped) g.pedSet.add(r.calc_ped)
      g.qtdCarteira += r.calc_qtd || 0
      g.orders.push(r)
    }

    const result: GroupedItemRow[] = []
    map.forEach(g => {
      const estQnts = estoqueQntsMap.get(g.itemKey) || 0
      const bins = estoqueBinsMap.get(g.itemKey) || []
      const { allocations, falta } = allocateAddressesSmallestFirst(g.qtdCarteira, bins)
      const modals = Array.from(g.modalSet).sort((a, b) => a.localeCompare(b, 'pt-BR'))
      const niveis = Array.from(new Set(allocations.map(a => a.nivel).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR'))
      result.push({
        itemKey: g.itemKey,
        itemCode: g.itemCode,
        modals,
        modalLabel: modals.join(', ') || '-',
        linha: g.linha,
        descricao: g.descricao,
        pedidosCount: g.pedSet.size,
        qtdCarteira: g.qtdCarteira,
        estQnts,
        allocations,
        niveis,
        nivelLabel: niveis.join(' / ') || '-',
        falta,
        orders: g.orders,
      })
    })
    return result
  }, [filteredRows, estoqueQntsMap, estoqueBinsMap])

  // Ordenação dos itens agrupados
  const sortedItems = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1
    return [...groupedItems].sort((a, b) => {
      if (sortKey === 'qtdCarteira') return (a.qtdCarteira - b.qtdCarteira) * dir
      if (sortKey === 'estQnts') return (a.estQnts - b.estQnts) * dir
      if (sortKey === 'pedidosCount') return (a.pedidosCount - b.pedidosCount) * dir
      if (sortKey === 'enderecosCount') return (a.allocations.length - b.allocations.length) * dir
      if (sortKey === 'nivel') return a.nivelLabel.localeCompare(b.nivelLabel, 'pt-BR') * dir
      if (sortKey === 'falta') return (a.falta - b.falta) * dir
      if (sortKey === 'item') return a.itemCode.localeCompare(b.itemCode, 'pt-BR') * dir
      if (sortKey === 'modal') return a.modalLabel.localeCompare(b.modalLabel, 'pt-BR') * dir
      if (sortKey === 'linha') return a.linha.localeCompare(b.linha, 'pt-BR') * dir
      return a.descricao.localeCompare(b.descricao, 'pt-BR') * dir
    })
  }, [groupedItems, sortKey, sortDir])

  useEffect(() => {
    setPage(1)
  }, [
    filterFllibfat,
    filterStatusOp,
    filterTipoModal,
    filterRegioes,
    filterModalidades,
    filterCanal,
    filterFrequencias,
    search,
    filterDestino,
    filterLinha,
    filterStatusPedido,
    filterPrazo,
    filterCodModal,
    pageSize,
  ])

  const totalPages = Math.max(1, Math.ceil(sortedItems.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return sortedItems.slice(start, start + pageSize)
  }, [sortedItems, safePage, pageSize])

  const toggleExpandItem = (itemKey: string) => {
    setExpandedItems(prev => ({ ...prev, [itemKey]: !prev[itemKey] }))
  }

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir(key === 'qtdCarteira' || key === 'estQnts' || key === 'falta' || key === 'pedidosCount' ? 'desc' : 'asc')
    }
  }

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown size={10} className="opacity-35" />
    return sortDir === 'asc' ? <ArrowUp size={11} className="text-cyan-300" /> : <ArrowDown size={11} className="text-cyan-300" />
  }

  const hasAnyFilter =
    filterFllibfat.length > 0 ||
    filterStatusOp.length > 0 ||
    filterTipoModal.length > 0 ||
    filterRegioes.length > 0 ||
    filterModalidades.length > 0 ||
    filterCanal.length > 0 ||
    filterFrequencias.length > 0 ||
    !!search ||
    !!filterDestino ||
    !!filterLinha ||
    !!filterStatusPedido ||
    filterPrazo.length > 0 ||
    filterCodModal.length > 0

  const clearAllFilters = () => {
    setFilterFllibfat([])
    setFilterStatusOp([])
    setFilterTipoModal([])
    setFilterRegioes([])
    setFilterModalidades([])
    setFilterCanal([])
    setFilterFrequencias([])
    setSearch('')
    setFilterDestino('')
    setFilterLinha('')
    setFilterStatusPedido('')
    setFilterPrazo([])
    setFilterCodModal([])
  }

  const copyText = (text: string, label: string) => {
    if (!text) return
    navigator.clipboard?.writeText(text).then(() => {
      setCopyToast(`${label} copiado!`)
      setTimeout(() => setCopyToast(null), 2200)
    })
  }

  const handleExportExcel = () => {
    if (sortedItems.length === 0) return
    const resumoSheet = sortedItems.map(g => ({
      ITEM: g.itemCode,
      MODAL: g.modalLabel,
      LINHA: g.linha,
      DESCRIÇÃO: g.descricao,
      PEDIDOS: g.pedidosCount,
      'QTD CARTEIRA': g.qtdCarteira,
      'EST. QNTS': g.estQnts,
      'QTD ENDEREÇOS': g.allocations.length,
      'ENDEREÇOS DE SAÍDA': g.allocations
        .map(a => `${a.end3} [${a.nivel || '-'}] (sai ${a.qntsSaida}/${a.qntsAntes}${a.zeraEndereco ? ' - ZERA' : ''})`)
        .join(' | '),
      'NÍVEL': g.nivelLabel,
      FALTA: g.falta,
    }))

    const detalheEnderecos: any[] = []
    for (const g of sortedItems) {
      if (g.allocations.length === 0) {
        detalheEnderecos.push({
          ITEM: g.itemCode,
          MODAL: g.modalLabel,
          LINHA: g.linha,
          DESCRIÇÃO: g.descricao,
          'QTD CARTEIRA': g.qtdCarteira,
          'EST. QNTS': g.estQnts,
          ORDEM: '-',
          'ENDEREÇO (END3)': 'SEM ESTOQUE VÁLIDO',
          'ÁREA ERP': '-',
          NÍVEL: '-',
          'SALDO ATUAL': 0,
          'QTD A SAIR': 0,
          'SALDO RESTANTE': 0,
          'STATUS ENDEREÇO': 'SEM SALDO',
          'FALTA ITEM': g.falta,
        })
      } else {
        for (const a of g.allocations) {
          detalheEnderecos.push({
            ITEM: g.itemCode,
            MODAL: g.modalLabel,
            LINHA: g.linha,
            DESCRIÇÃO: g.descricao,
            'QTD CARTEIRA': g.qtdCarteira,
            'EST. QNTS': g.estQnts,
            ORDEM: a.ordem,
            'ENDEREÇO (END3)': a.end3,
            'ÁREA ERP': a.areaErp || '-',
            NÍVEL: a.nivel || '-',
            'SALDO ATUAL': a.qntsAntes,
            'QTD A SAIR': a.qntsSaida,
            'SALDO RESTANTE': a.qntsSobra,
            'STATUS ENDEREÇO': a.zeraEndereco ? 'ZERA ENDEREÇO' : 'PARCIAL',
            'FALTA ITEM': g.falta,
          })
        }
      }
    }

    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumoSheet), 'Resumo por Item')
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detalheEnderecos), 'Saida por Endereco')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    XLSX.writeFile(wb, `RPP_Picking_Preventivo_${stamp}.xlsx`)
  }

  const handleExportCsv = () => {
    if (sortedItems.length === 0) return
    const header = [
      'ITEM',
      'MODAL',
      'LINHA',
      'DESCRIÇÃO',
      'QTD CARTEIRA',
      'EST. QNTS',
      'ORDEM',
      'ENDEREÇO (END3)',
      'ÁREA ERP',
      'NÍVEL',
      'SALDO ATUAL',
      'QTD A SAIR',
      'SALDO RESTANTE',
      'STATUS ENDEREÇO',
      'FALTA ITEM',
    ]
    const esc = (v: any) => {
      const s = String(v ?? '')
      return s.includes(';') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s
    }
    const lines = [header.join(';')]
    for (const g of sortedItems) {
      if (g.allocations.length === 0) {
        lines.push(
          [g.itemCode, g.modalLabel, g.linha, g.descricao, g.qtdCarteira, g.estQnts, '-', 'SEM ESTOQUE VÁLIDO', '-', '-', 0, 0, 0, 'SEM SALDO', g.falta]
            .map(esc)
            .join(';')
        )
      } else {
        for (const a of g.allocations) {
          lines.push(
            [
              g.itemCode,
              g.modalLabel,
              g.linha,
              g.descricao,
              g.qtdCarteira,
              g.estQnts,
              a.ordem,
              a.end3,
              a.areaErp || '-',
              a.nivel || '-',
              a.qntsAntes,
              a.qntsSaida,
              a.qntsSobra,
              a.zeraEndereco ? 'ZERA ENDEREÇO' : 'PARCIAL',
              g.falta,
            ]
              .map(esc)
              .join(';')
          )
        }
      }
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[^0-9]/g, '')
    a.href = url
    a.download = `RPP_Picking_Preventivo_${stamp}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-3.5 relative">
      {copyToast && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-lg flex items-center gap-1.5">
          <Check size={13} className="text-emerald-400" />
          {copyToast}
        </div>
      )}

      {/* 1. SLICERS EXECUTIVOS (STATUS DA VENDA, CATEGORIA, SEGMENTAÇÃO) */}
      <div className="flex flex-wrap items-stretch gap-3 w-full">
        {/* CARD 1: STATUS DA VENDA */}
        <div className="w-full sm:w-auto flex-initial bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col justify-between">
          <div className="bg-gradient-to-r from-[#081e4b] via-[#0d2763] to-[#143775] px-3.5 py-2 flex items-center justify-between gap-3 text-white border-b border-blue-900/40">
            <div className="flex items-center gap-2">
              <Filter size={13} className="text-cyan-400" />
              <span className="text-xs font-black tracking-wide">Status da Venda</span>
            </div>
            <span className="text-[10px] font-medium text-slate-200/90 bg-white/10 px-2 py-0.5 rounded-full border border-white/15 flex items-center gap-1">
              <span>Selecione os status desejados</span>
              <Info size={10} className="text-slate-300" />
            </span>
          </div>

          <div className="p-3 space-y-2 flex-1 flex flex-col justify-around">
            {/* Linha 1: FLLIBFAT */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setFilterFllibfat([])}
                className={`flex items-center gap-1 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                  filterFllibfat.length === 0
                    ? 'bg-[#0066ff] text-white shadow-sm border-transparent ring-2 ring-blue-300'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Check size={12} className={filterFllibfat.length === 0 ? 'text-white' : 'hidden'} />
                <span>Todos</span>
              </button>

              {[
                { id: 'S', label: 'Liberado', icon: Zap, active: 'bg-[#0066ff] text-white ring-2 ring-blue-300' },
                { id: 'N', label: 'Bloqueado', icon: Ban, active: 'bg-slate-800 text-white ring-2 ring-slate-400' },
              ].map(it => {
                const sel = filterFllibfat.includes(it.id)
                const Ic = it.icon
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => toggleItem(setFilterFllibfat, it.id)}
                    className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                      sel ? `${it.active} border-transparent shadow-sm` : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Ic size={12} className={sel ? 'text-white' : 'text-slate-600'} />
                    <span>{it.label}</span>
                  </button>
                )
              })}

              {filterFllibfat.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilterFllibfat([])}
                  className="inline-flex items-center gap-1 text-[10.5px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer ml-1"
                >
                  <Trash2 size={11} /> Limpar
                </button>
              )}
            </div>

            {/* Linha 2: Status Operação */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setFilterStatusOp([])}
                className={`flex items-center gap-1 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                  filterStatusOp.length === 0
                    ? 'bg-[#0066ff] text-white shadow-sm border-transparent ring-2 ring-blue-300'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <ClipboardList size={12} className={filterStatusOp.length === 0 ? 'text-white' : 'text-slate-500'} />
                <span>Todos</span>
              </button>

              {[
                { id: 'EM CARTEIRA', label: 'Em Carteira', icon: Briefcase, active: 'bg-[#0066ff] text-white ring-2 ring-blue-300' },
                { id: 'EM PROCESSO', label: 'Em Processo', icon: Settings, active: 'bg-amber-600 text-white ring-2 ring-amber-300' },
              ].map(it => {
                const sel = filterStatusOp.includes(it.id)
                const Ic = it.icon
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => toggleItem(setFilterStatusOp, it.id)}
                    className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                      sel ? `${it.active} border-transparent shadow-sm` : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Ic size={12} className={sel ? 'text-white' : 'text-slate-600'} />
                    <span>{it.label}</span>
                  </button>
                )
              })}

              {filterStatusOp.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilterStatusOp([])}
                  className="inline-flex items-center gap-1 text-[10.5px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer ml-1"
                >
                  <Trash2 size={11} /> Limpar
                </button>
              )}
            </div>

            {/* Linha 3: Tipo Modal */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setFilterTipoModal([])}
                className={`px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                  filterTipoModal.length === 0
                    ? 'bg-[#0066ff] text-white shadow-sm border-transparent ring-2 ring-blue-300'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Todos
              </button>

              {[
                { id: 'Venda', label: 'Venda', badge: 'RO/COU', icon: ShoppingCart, active: 'bg-[#0066ff] text-white ring-2 ring-blue-300' },
                { id: 'Abastecimento', label: 'Aba', badge: 'ABA', icon: Fuel, active: 'bg-emerald-600 text-white ring-2 ring-emerald-300' },
                { id: 'Tranfs', label: 'Tranfs', badge: 'TRF', icon: Truck, active: 'bg-purple-600 text-white ring-2 ring-purple-300' },
              ].map(it => {
                const sel = filterTipoModal.includes(it.id)
                const Ic = it.icon
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => toggleItem(setFilterTipoModal, it.id)}
                    className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                      sel ? `${it.active} border-transparent shadow-sm` : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Ic size={12} className={sel ? 'text-white' : 'text-slate-600'} />
                    <span>{it.label}</span>
                    <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-mono ${sel ? 'bg-white/25 text-white' : 'bg-slate-100 text-slate-500'}`}>
                      {it.badge}
                    </span>
                  </button>
                )
              })}

              {filterTipoModal.length > 0 && (
                <button
                  type="button"
                  onClick={() => setFilterTipoModal([])}
                  className="inline-flex items-center gap-1 text-[10.5px] text-rose-600 hover:text-rose-800 font-extrabold cursor-pointer ml-1"
                >
                  <Trash2 size={11} /> Limpar
                </button>
              )}
            </div>
          </div>
        </div>

        {/* CARD 2: CATEGORIA */}
        <div className="w-full sm:w-auto flex-initial bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col justify-between">
          <div className="bg-gradient-to-r from-[#081e4b] via-[#0d2763] to-[#143775] px-3.5 py-2 flex items-center justify-between gap-3 text-white border-b border-blue-900/40">
            <div className="flex items-center gap-2">
              <Box size={13} className="text-cyan-400" />
              <span className="text-xs font-black tracking-wide">Categoria</span>
            </div>
            <span className="text-[10px] font-medium text-slate-200/90 bg-white/10 px-2 py-0.5 rounded-full border border-white/15 flex items-center gap-1">
              <span>Filtre por categoria</span>
              <Info size={10} className="text-slate-300" />
            </span>
          </div>

          <div className="p-3 space-y-2 flex-1 flex flex-col justify-around">
            {/* Linha 1: Região */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setFilterRegioes([])}
                className={`px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                  filterRegioes.length === 0
                    ? 'bg-[#0066ff] text-white shadow-sm border-transparent ring-2 ring-blue-300'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Todos
              </button>
              {options.regioes.map(reg => {
                const sel = filterRegioes.includes(reg)
                const ru = reg.toUpperCase()
                const label = ru === 'METROPOLITANA' ? 'RMF' : reg
                const RegIcon = ru === 'CAPITAL' ? Landmark : ru === 'METROPOLITANA' ? Building : MapPin
                const active =
                  ru === 'CAPITAL'
                    ? 'bg-[#0066ff] text-white ring-2 ring-blue-300'
                    : ru === 'METROPOLITANA'
                    ? 'bg-indigo-600 text-white ring-2 ring-indigo-300'
                    : 'bg-teal-600 text-white ring-2 ring-teal-300'
                return (
                  <button
                    key={reg}
                    type="button"
                    onClick={() => toggleItem(setFilterRegioes, reg)}
                    className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                      sel ? `${active} border-transparent shadow-sm` : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <RegIcon size={12} className={sel ? 'text-white' : 'text-slate-600'} />
                    <span>{label}</span>
                  </button>
                )
              })}
            </div>

            {/* Linha 2: Modalidade */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setFilterModalidades([])}
                className={`px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                  filterModalidades.length === 0
                    ? 'bg-[#0066ff] text-white shadow-sm border-transparent ring-2 ring-blue-300'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Todos
              </button>
              {options.modalidades.map(mod => {
                const sel = filterModalidades.includes(mod)
                return (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => toggleItem(setFilterModalidades, mod)}
                    className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                      sel
                        ? 'bg-[#0066ff] text-white border-transparent shadow-sm ring-2 ring-blue-300'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Truck size={11} className={sel ? 'text-white' : 'text-slate-500'} />
                    <span>{mod}</span>
                  </button>
                )
              })}
            </div>

            {/* Linha 3: Canal (SITE / LOJA) */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setFilterCanal([])}
                className={`px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                  filterCanal.length === 0
                    ? 'bg-[#0066ff] text-white shadow-sm border-transparent ring-2 ring-blue-300'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Todos
              </button>
              {[
                { id: 'SITE', label: 'SITE', icon: Globe },
                { id: 'LOJA', label: 'LOJA', icon: Store },
              ].map(it => {
                const sel = filterCanal.includes(it.id)
                const Ic = it.icon
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => toggleItem(setFilterCanal, it.id)}
                    className={`flex items-center gap-1.5 px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                      sel
                        ? 'bg-[#0066ff] text-white border-transparent shadow-sm ring-2 ring-blue-300'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Ic size={12} className={sel ? 'text-white' : 'text-slate-600'} />
                    <span>{it.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* CARD 3: SEGMENTAÇÃO */}
        <div className="w-full sm:w-auto flex-initial bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden flex flex-col justify-between">
          <div className="bg-gradient-to-r from-[#081e4b] via-[#0d2763] to-[#143775] px-3.5 py-2 flex items-center justify-between gap-3 text-white border-b border-blue-900/40">
            <div className="flex items-center gap-2">
              <Users size={13} className="text-cyan-400" />
              <span className="text-xs font-black tracking-wide">Segmentação</span>
            </div>
            <span className="text-[10px] font-medium text-slate-200/90 bg-white/10 px-2 py-0.5 rounded-full border border-white/15">
              Selecione o segmento
            </span>
          </div>

          <div className="p-3 flex-1 flex items-center">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setFilterFrequencias([])}
                className={`px-3 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                  filterFrequencias.length === 0
                    ? 'bg-[#0066ff] text-white shadow-sm border-transparent ring-2 ring-blue-300'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Todos
              </button>
              {DIAS_SEMANA_SIGLAS.map(dia => {
                const sel = filterFrequencias.includes(dia)
                return (
                  <button
                    key={dia}
                    type="button"
                    onClick={() => toggleItem(setFilterFrequencias, dia)}
                    className={`px-2.5 py-1 text-xs font-bold rounded-full border transition-all cursor-pointer ${
                      sel
                        ? 'bg-[#0066ff] text-white border-transparent shadow-sm ring-2 ring-blue-300'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {dia}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 2. BUSCA RÁPIDA + DESTINO + LINHA + STATUS PEDIDO + AÇÕES */}
      <div className="flex flex-wrap items-end justify-between gap-2.5 bg-white rounded-2xl border border-slate-200 p-3 shadow-2xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 flex-1 max-w-[920px]">
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 flex items-center gap-1">
              <Search size={10} /> Busca Rápida
            </label>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Destino, pedidos, lote, item..."
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Destino</label>
            <select
              value={filterDestino}
              onChange={e => setFilterDestino(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todos os Destinos</option>
              {options.destinos.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Linha</label>
            <select
              value={filterLinha}
              onChange={e => setFilterLinha(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todas as Linhas</option>
              {options.linhas.map(l => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Status Pedido</label>
            <select
              value={filterStatusPedido}
              onChange={e => setFilterStatusPedido(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white text-slate-800"
            >
              <option value="">Todos os Status</option>
              {options.statusPedidos.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {hasAnyFilter && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <X size={12} /> Limpar Filtros
            </button>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={sortedItems.length === 0}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <FileSpreadsheet size={13} /> Excel
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={sortedItems.length === 0}
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Download size={13} /> CSV
          </button>
        </div>
      </div>

      {/* 3. FAIXA DE CARDS DE PRAZO EM 1 ÚNICA LINHA (TODOS, VENCIDO, BLOQUEADO, ERRO, D0..D7, D+) */}
      <div className="overflow-x-auto pb-1">
        <div className="grid grid-cols-[repeat(13,minmax(92px,104px))] gap-1.5 w-fit">
          {/* Card TODOS */}
          <button
            type="button"
            onClick={() => setFilterPrazo([])}
            className={`text-left rounded-xl border bg-white overflow-hidden transition-all cursor-pointer ${
              filterPrazo.length === 0
                ? 'border-[#081e4b] ring-2 ring-blue-300 shadow-sm'
                : 'border-slate-200 hover:border-slate-300'
            }`}
          >
            <div className="text-[9px] font-bold text-center text-slate-500 pt-1">Geral</div>
            <div className="mx-1 my-0.5 py-1 rounded-lg bg-[#081e4b] text-white text-center text-[11px] font-black tracking-wide">
              TODOS
            </div>
            <div className="px-2 py-1.5 space-y-0.5 text-[10px]">
              <div className="flex justify-between gap-1">
                <span className="text-slate-400 font-bold">PED</span>
                <span className="font-mono font-black text-slate-900">{prazoStats.total.ped.toLocaleString('pt-BR')}</span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="text-slate-400 font-bold">PÇS</span>
                <span className="font-mono font-black text-slate-900">{prazoStats.total.pcs.toLocaleString('pt-BR')}</span>
              </div>
              <div className="flex justify-between gap-1">
                <span className="text-slate-400 font-bold">M³</span>
                <span className="font-mono font-black text-slate-900">
                  {prazoStats.total.cub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                </span>
              </div>
            </div>
          </button>

          {PRAZO_CARDS.map(faixa => {
            const isSelected = filterPrazo.includes(faixa)
            const st = prazoStats.byFaixa[faixa]
            const ped = st?.peds.size || 0
            const pcs = st?.pcs || 0
            const cub = st?.cub || 0
            const cal = getFaixaCalendarDate(faixa, opRefDate)
            const style = getPrazoCardStyle(faixa, isSelected)

            return (
              <button
                key={faixa}
                type="button"
                onClick={() => toggleItem(setFilterPrazo, faixa)}
                className={`text-left rounded-xl border bg-white overflow-hidden transition-all cursor-pointer ${style.border}`}
              >
                <div className={`text-[9px] font-bold text-center pt-1 truncate px-1 ${style.labelColor}`}>
                  {cal.dateLabel}
                </div>
                <div className={`mx-1 my-0.5 py-1 rounded-lg text-center text-[11px] font-black ${style.headerBg} ${style.headerText}`}>
                  {faixa}
                </div>
                <div className="px-2 py-1.5 space-y-0.5 text-[10px]">
                  <div className="flex justify-between gap-1">
                    <span className="text-slate-400 font-bold">PED</span>
                    <span className="font-mono font-black text-slate-800">{ped > 0 ? ped.toLocaleString('pt-BR') : '-'}</span>
                  </div>
                  <div className="flex justify-between gap-1">
                    <span className="text-slate-400 font-bold">PÇS</span>
                    <span className="font-mono font-black text-slate-800">{pcs > 0 ? pcs.toLocaleString('pt-BR') : '-'}</span>
                  </div>
                  <div className="flex justify-between gap-1">
                    <span className="text-slate-400 font-bold">M³</span>
                    <span className="font-mono font-black text-slate-800">
                      {cub > 0 ? cub.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '-'}
                    </span>
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* 4. PÍLULAS DE CÓDIGOS DE MODALIDADE */}
      <div className="flex items-center gap-1.5 flex-wrap bg-white rounded-xl border border-slate-200 px-3 py-2 shadow-2xs">
        <button
          type="button"
          onClick={() => setFilterCodModal([])}
          className={`px-3 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
            filterCodModal.length === 0
              ? 'bg-[#081e4b] text-white shadow-2xs'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
          }`}
        >
          TODOS
        </button>

        {codModalGroups.vendasOutros.length > 0 && (
          <div className="flex items-center gap-1 flex-wrap pl-1">
            <span className="text-[10px] font-extrabold text-slate-400 uppercase mr-0.5">VENDAS:</span>
            {codModalGroups.vendasOutros.map(cod => {
              const sel = filterCodModal.includes(cod)
              return (
                <button
                  key={cod}
                  type="button"
                  onClick={() => toggleItem(setFilterCodModal, cod)}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-black transition-all cursor-pointer ${
                    sel
                      ? 'bg-[#0066ff] text-white ring-2 ring-blue-300'
                      : 'bg-blue-600/90 text-white hover:bg-blue-700'
                  }`}
                >
                  {cod}
                </button>
              )
            })}
          </div>
        )}

        {codModalGroups.abaVendas.length > 0 && (
          <div className="flex items-center gap-1 flex-wrap pl-1">
            <span className="text-[10px] font-extrabold text-slate-400 uppercase mr-0.5">ABA VENDAS:</span>
            {codModalGroups.abaVendas.map(cod => {
              const sel = filterCodModal.includes(cod)
              return (
                <button
                  key={cod}
                  type="button"
                  onClick={() => toggleItem(setFilterCodModal, cod)}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-black transition-all cursor-pointer ${
                    sel
                      ? 'bg-purple-800 text-white ring-2 ring-purple-300'
                      : 'bg-purple-700/90 text-white hover:bg-purple-800'
                  }`}
                >
                  {cod}
                </button>
              )
            })}
          </div>
        )}

        {codModalGroups.abaPure.length > 0 && (
          <div className="flex items-center gap-1 flex-wrap pl-1">
            <span className="text-[10px] font-extrabold text-slate-400 uppercase mr-0.5">ABA:</span>
            {codModalGroups.abaPure.map(cod => {
              const sel = filterCodModal.includes(cod)
              return (
                <button
                  key={cod}
                  type="button"
                  onClick={() => toggleItem(setFilterCodModal, cod)}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-black transition-all cursor-pointer ${
                    sel
                      ? 'bg-purple-800 text-white ring-2 ring-purple-300'
                      : 'bg-purple-700/90 text-white hover:bg-purple-800'
                  }`}
                >
                  {cod}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* 5. TABELA AGRUPADA POR ITEM + ALOCAÇÃO DE ENDEREÇOS (MENOR QTD -> MAIOR QTD) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden w-fit max-w-full">
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-4 flex-wrap text-xs">
          <div className="font-bold text-slate-700 flex items-center gap-2 flex-wrap">
            <Package size={14} className="text-blue-600" />
            <span>{sortedItems.length.toLocaleString('pt-BR')} item(ns) agrupados</span>
            <span className="text-slate-400 font-normal">
              • {filteredRows.length.toLocaleString('pt-BR')} linha(s) / {prazoStats.total.ped.toLocaleString('pt-BR')} pedidos
            </span>
            {loadingEstoque ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold">
                <RefreshCw size={10} className="animate-spin" /> Cruzando Estoque...
              </span>
            ) : estoqueLoaded ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                Estoque cruzado ({estoqueQntsMap.size.toLocaleString('pt-BR')} itens • menor QNTS primeiro • excl. T99/B19/D00/Q00)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                Estoque sem snapshot (atualize na aba Estoque)
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-400 hidden sm:inline">Clique no item para ver endereços e pedidos</span>
            <span className="text-slate-500">Itens/página:</span>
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

        {loading && rows.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-400">Carregando carteira PCP...</div>
        ) : sortedItems.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-500">
            Nenhum item encontrado com os filtros selecionados.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
              <table className="w-fit table-fixed text-[11px] border-collapse">
                <colgroup>
                  <col className="w-[106px]" />
                  <col className="w-[116px]" />
                  <col className="w-[180px]" />
                  <col className="w-[265px]" />
                  <col className="w-[74px]" />
                  <col className="w-[82px]" />
                  <col className="w-[86px]" />
                  <col className="w-[330px]" />
                  <col className="w-[104px]" />
                  <col className="w-[70px]" />
                </colgroup>
                <thead className="sticky top-0 z-10 bg-[#0b2545] text-white text-[10px] uppercase">
                  <tr>
                    <th onClick={() => handleSort('item')} className="px-2.5 py-2.5 text-left font-bold cursor-pointer select-none whitespace-nowrap hover:bg-[#12335e] border-r border-white/10">
                      <span className="inline-flex items-center gap-1">ITEM {renderSortIcon('item')}</span>
                    </th>
                    <th onClick={() => handleSort('modal')} className="px-2.5 py-2.5 text-center font-bold cursor-pointer select-none whitespace-nowrap hover:bg-[#12335e] border-r border-white/10">
                      <span className="inline-flex items-center gap-1">MODAL {renderSortIcon('modal')}</span>
                    </th>
                    <th onClick={() => handleSort('linha')} className="px-2.5 py-2.5 text-left font-bold cursor-pointer select-none whitespace-nowrap hover:bg-[#12335e] border-r border-white/10">
                      <span className="inline-flex items-center gap-1">LINHA {renderSortIcon('linha')}</span>
                    </th>
                    <th onClick={() => handleSort('descricao')} className="px-2.5 py-2.5 text-left font-bold cursor-pointer select-none whitespace-nowrap hover:bg-[#12335e] border-r border-white/10">
                      <span className="inline-flex items-center gap-1">DESCRIÇÃO {renderSortIcon('descricao')}</span>
                    </th>
                    <th onClick={() => handleSort('pedidosCount')} className="px-2 py-2.5 text-right font-bold cursor-pointer select-none whitespace-nowrap hover:bg-[#12335e] border-r border-white/10">
                      <span className="inline-flex items-center gap-1">PEDIDOS {renderSortIcon('pedidosCount')}</span>
                    </th>
                    <th onClick={() => handleSort('qtdCarteira')} className="px-2.5 py-2.5 text-right font-bold cursor-pointer select-none whitespace-nowrap hover:bg-[#12335e] border-r border-white/10">
                      <span className="inline-flex items-center gap-1">QTD CART. {renderSortIcon('qtdCarteira')}</span>
                    </th>
                    <th
                      onClick={() => handleSort('estQnts')}
                      title="Soma de QNTS no Estoque (desconsiderando T99, B19, D00 e Q00)"
                      className="px-2.5 py-2.5 text-right font-bold cursor-pointer select-none whitespace-nowrap hover:bg-[#12335e] border-r border-white/10 bg-[#0f3460]"
                    >
                      <span className="inline-flex items-center gap-1">EST. QNTS {renderSortIcon('estQnts')}</span>
                    </th>
                    <th
                      onClick={() => handleSort('enderecosCount')}
                      title="Endereços alocados da menor para a maior quantidade em estoque"
                      className="px-2.5 py-2.5 text-left font-bold cursor-pointer select-none whitespace-nowrap hover:bg-[#12335e] border-r border-white/10 bg-[#0f3460]"
                    >
                      <span className="inline-flex items-center gap-1">ENDEREÇO DE SAÍDA {renderSortIcon('enderecosCount')}</span>
                    </th>
                    <th
                      onClick={() => handleSort('nivel')}
                      title="Nível do endereço de saída no Estoque (BAIXO / ALTO)"
                      className="px-2.5 py-2.5 text-center font-bold cursor-pointer select-none whitespace-nowrap hover:bg-[#12335e] border-r border-white/10 bg-[#0f3460]"
                    >
                      <span className="inline-flex items-center gap-1">NÍVEL {renderSortIcon('nivel')}</span>
                    </th>
                    <th onClick={() => handleSort('falta')} className="px-2.5 py-2.5 text-right font-bold cursor-pointer select-none whitespace-nowrap hover:bg-[#12335e] bg-[#0f3460]">
                      <span className="inline-flex items-center gap-1">FALTA {renderSortIcon('falta')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageItems.map(g => {
                    const isExpanded = !!expandedItems[g.itemKey]
                    const estColorClass = !estoqueLoaded
                      ? 'text-slate-400'
                      : g.estQnts <= 0
                      ? 'text-rose-600'
                      : g.estQnts >= g.qtdCarteira
                      ? 'text-emerald-700'
                      : 'text-amber-700'

                    return (
                      <React.Fragment key={g.itemKey}>
                        <tr
                          onClick={() => toggleExpandItem(g.itemKey)}
                          className={`cursor-pointer transition-colors ${isExpanded ? 'bg-blue-50/70' : 'hover:bg-blue-50/40'}`}
                        >
                          <td className="px-2.5 py-2 font-mono font-bold text-blue-700 whitespace-nowrap border-r border-slate-100">
                            <div className="inline-flex items-center gap-1">
                              {isExpanded ? (
                                <ChevronDown size={13} className="text-blue-600 shrink-0" />
                              ) : (
                                <ChevronRight size={13} className="text-slate-400 shrink-0" />
                              )}
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation()
                                  copyText(g.itemCode, `Item ${g.itemCode}`)
                                }}
                                className="hover:underline cursor-pointer"
                                title="Clique para copiar código do item"
                              >
                                {g.itemCode}
                              </button>
                            </div>
                          </td>
                          <td className="px-2 py-2 text-center border-r border-slate-100">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              {g.modals.map(m => (
                                <span key={m} className="inline-block px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9.5px] font-bold">
                                  {m}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-2.5 py-2 text-slate-700 font-medium truncate border-r border-slate-100" title={g.linha}>
                            {g.linha}
                          </td>
                          <td className="px-2.5 py-2 text-slate-700 font-medium truncate border-r border-slate-100" title={g.descricao}>
                            {g.descricao}
                          </td>
                          <td className="px-2 py-2 text-right font-mono font-bold text-slate-700 whitespace-nowrap border-r border-slate-100">
                            {g.pedidosCount.toLocaleString('pt-BR')}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono font-black text-slate-900 whitespace-nowrap border-r border-slate-100">
                            {g.qtdCarteira.toLocaleString('pt-BR')}
                          </td>
                          <td className={`px-2.5 py-2 text-right font-mono font-black whitespace-nowrap border-r border-slate-100 bg-emerald-50/20 ${estColorClass}`}>
                            {estoqueLoaded ? g.estQnts.toLocaleString('pt-BR') : '-'}
                          </td>
                          <td className="px-2.5 py-1.5 border-r border-slate-100">
                            {!estoqueLoaded ? (
                              <span className="text-slate-400 text-[10px]">-</span>
                            ) : g.allocations.length === 0 ? (
                              <span className="inline-block px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold">
                                Sem saldo válido
                              </span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1">
                                {g.allocations.slice(0, 3).map(a => (
                                  <span
                                    key={a.end3}
                                    title={`Endereço ${a.end3} | Saldo: ${a.qntsAntes} | Sai: ${a.qntsSaida} | Sobra: ${a.qntsSobra}`}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-mono font-bold ${
                                      a.zeraEndereco
                                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                                        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    }`}
                                  >
                                    <span>{a.end3}</span>
                                    <span className="opacity-75">
                                      ({a.qntsSaida}/{a.qntsAntes})
                                    </span>
                                    {a.zeraEndereco && (
                                      <span className="px-1 rounded bg-amber-500 text-white text-[8.5px] font-black">ZERA</span>
                                    )}
                                  </span>
                                ))}
                                {g.allocations.length > 3 && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-bold">
                                    +{g.allocations.length - 3} end.
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2 text-center border-r border-slate-100 whitespace-nowrap">
                            {!estoqueLoaded || g.niveis.length === 0 ? (
                              <span className="text-slate-400 text-[10px]">-</span>
                            ) : (
                              <div className="inline-flex items-center gap-1 flex-wrap justify-center">
                                {g.niveis.map(nv => {
                                  const isAlto = nv.toUpperCase() === 'ALTO'
                                  return (
                                    <span
                                      key={nv}
                                      className={`inline-block px-2 py-0.5 rounded-full text-[9.5px] font-black border ${
                                        isAlto
                                          ? 'bg-purple-50 text-purple-700 border-purple-200'
                                          : 'bg-sky-50 text-sky-700 border-sky-200'
                                      }`}
                                    >
                                      {nv}
                                    </span>
                                  )
                                })}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono font-black whitespace-nowrap">
                            {!estoqueLoaded ? (
                              <span className="text-slate-400">-</span>
                            ) : g.falta > 0 ? (
                              <span className="text-rose-600">{g.falta.toLocaleString('pt-BR')}</span>
                            ) : (
                              <span className="text-emerald-600 text-[10px]">OK</span>
                            )}
                          </td>
                        </tr>

                        {/* DETALHAMENTO EXPANSÍVEL DO ITEM: ENDEREÇOS DE SAÍDA + PEDIDOS */}
                        {isExpanded && (
                          <tr className="bg-slate-50/90">
                            <td colSpan={10} className="px-4 py-3 border-b border-blue-200">
                              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                                {/* MINI-TABELA 1: ENDEREÇOS DE SAÍDA (MENOR QTD -> MAIOR) */}
                                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                                  <div className="px-3 py-2 bg-emerald-50/70 border-b border-emerald-100 flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-black text-emerald-900 uppercase">
                                      Plano de Saída por Endereço ({g.allocations.length})
                                    </span>
                                    {g.allocations.length > 0 && (
                                      <button
                                        type="button"
                                        onClick={e => {
                                          e.stopPropagation()
                                          copyText(
                                            g.allocations.map(a => `${a.end3}\t${a.qntsSaida}`).join('\n'),
                                            `${g.allocations.length} endereço(s)`
                                          )
                                        }}
                                        className="px-2 py-0.5 rounded bg-white border border-emerald-200 hover:bg-emerald-50 text-emerald-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <Copy size={10} /> Copiar endereços
                                      </button>
                                    )}
                                  </div>
                                  {g.allocations.length === 0 ? (
                                    <div className="p-4 text-center text-[11px] text-rose-600 font-bold">
                                      Nenhum endereço com saldo válido encontrado no estoque (excl. T99, B19, D00, Q00).
                                    </div>
                                  ) : (
                                    <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
                                      <table className="w-full text-[10.5px] border-collapse">
                                        <thead className="sticky top-0 bg-slate-100 text-slate-600 uppercase text-[9.5px]">
                                          <tr>
                                            <th className="px-2 py-1.5 text-center font-bold">#</th>
                                            <th className="px-2 py-1.5 text-left font-bold">Endereço (END3)</th>
                                            <th className="px-2 py-1.5 text-center font-bold">Área</th>
                                            <th className="px-2 py-1.5 text-center font-bold">Nível</th>
                                            <th className="px-2 py-1.5 text-right font-bold">Saldo</th>
                                            <th className="px-2 py-1.5 text-right font-bold">Sai</th>
                                            <th className="px-2 py-1.5 text-right font-bold">Sobra</th>
                                            <th className="px-2 py-1.5 text-center font-bold">Status</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {g.allocations.map(a => (
                                            <tr key={a.end3} className="hover:bg-emerald-50/30">
                                              <td className="px-2 py-1.5 text-center font-mono text-slate-500">{a.ordem}º</td>
                                              <td className="px-2 py-1.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                                                <button
                                                  type="button"
                                                  onClick={e => {
                                                    e.stopPropagation()
                                                    copyText(a.end3, `Endereço ${a.end3}`)
                                                  }}
                                                  className="hover:text-blue-600 cursor-pointer"
                                                >
                                                  {a.end3}
                                                </button>
                                              </td>
                                              <td className="px-2 py-1.5 text-center text-slate-600 whitespace-nowrap">{a.areaErp || '-'}</td>
                                              <td className="px-2 py-1.5 text-center text-slate-600 whitespace-nowrap">{a.nivel || '-'}</td>
                                              <td className="px-2 py-1.5 text-right font-mono text-slate-700">{a.qntsAntes.toLocaleString('pt-BR')}</td>
                                              <td className="px-2 py-1.5 text-right font-mono font-black text-blue-700">{a.qntsSaida.toLocaleString('pt-BR')}</td>
                                              <td className="px-2 py-1.5 text-right font-mono font-bold text-slate-700">{a.qntsSobra.toLocaleString('pt-BR')}</td>
                                              <td className="px-2 py-1.5 text-center whitespace-nowrap">
                                                <span
                                                  className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-black ${
                                                    a.zeraEndereco
                                                      ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                  }`}
                                                >
                                                  {a.zeraEndereco ? 'ZERA ENDEREÇO' : 'PARCIAL'}
                                                </span>
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>

                                {/* MINI-TABELA 2: PEDIDOS QUE COMPÕEM A RESERVA DESTE ITEM */}
                                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                                  <div className="px-3 py-2 bg-blue-50/70 border-b border-blue-100 flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-black text-blue-900 uppercase">
                                      Pedidos da Carteira ({g.orders.length})
                                    </span>
                                    <button
                                      type="button"
                                      onClick={e => {
                                        e.stopPropagation()
                                        const peds = Array.from(new Set(g.orders.map(x => x.calc_ped).filter(Boolean)))
                                        copyText(peds.join('\n'), `${peds.length} pedido(s)`)
                                      }}
                                      className="px-2 py-0.5 rounded bg-white border border-blue-200 hover:bg-blue-50 text-blue-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      <Copy size={10} /> Copiar pedidos
                                    </button>
                                  </div>
                                  <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
                                    <table className="w-full text-[10.5px] border-collapse">
                                      <thead className="sticky top-0 bg-slate-100 text-slate-600 uppercase text-[9.5px]">
                                        <tr>
                                          <th className="px-2 py-1.5 text-center font-bold">Status</th>
                                          <th className="px-2 py-1.5 text-center font-bold">Modal</th>
                                          <th className="px-2 py-1.5 text-center font-bold">Cod</th>
                                          <th className="px-2 py-1.5 text-center font-bold">Prev. Ent.</th>
                                          <th className="px-2 py-1.5 text-center font-bold">Lote</th>
                                          <th className="px-2 py-1.5 text-center font-bold">Pedido</th>
                                          <th className="px-2 py-1.5 text-right font-bold">Qtd</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {g.orders.map((ord, oIdx) => {
                                          const isProc = ord.calc_status_op === 'EM PROCESSO'
                                          const dtP = formatDateBRShort(ord.preventrega || ord.data_entrega_prevista || ord.prazo_entrega || ord.dtpedido)
                                          return (
                                            <tr key={`${ord.calc_ped}-${oIdx}`} className="hover:bg-blue-50/30">
                                              <td className="px-2 py-1.5 text-center whitespace-nowrap">
                                                <span
                                                  className={`inline-block px-1.5 py-0.5 rounded-full text-[9px] font-black border ${
                                                    isProc ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-blue-50 text-blue-700 border-blue-200'
                                                  }`}
                                                >
                                                  {ord.calc_status_op || '-'}
                                                </span>
                                              </td>
                                              <td className="px-2 py-1.5 text-center text-slate-700 whitespace-nowrap">{ord.calc_modalidade || '-'}</td>
                                              <td className="px-2 py-1.5 text-center font-mono font-bold text-slate-700 whitespace-nowrap">{ord.calc_codmodal || '-'}</td>
                                              <td className="px-2 py-1.5 text-center whitespace-nowrap">
                                                <span className="font-mono text-slate-600 mr-1">{dtP}</span>
                                                <span className={`inline-block px-1 py-0.2 rounded border text-[9px] font-bold ${getPrazoBadgeClass(ord.calc_prazo)}`}>
                                                  {ord.calc_prazo || '-'}
                                                </span>
                                              </td>
                                              <td className="px-2 py-1.5 text-center font-mono text-slate-600 whitespace-nowrap">
                                                {ord.numlote !== undefined && ord.numlote !== null && String(ord.numlote).trim() !== '' ? String(ord.numlote) : '-'}
                                              </td>
                                              <td className="px-2 py-1.5 text-center font-mono font-bold text-slate-900 whitespace-nowrap">
                                                <button
                                                  type="button"
                                                  onClick={e => {
                                                    e.stopPropagation()
                                                    copyText(ord.calc_ped, `Pedido ${ord.calc_ped}`)
                                                  }}
                                                  className="hover:text-blue-600 cursor-pointer"
                                                >
                                                  {ord.calc_ped || '-'}
                                                </button>
                                              </td>
                                              <td className="px-2 py-1.5 text-right font-mono font-black text-slate-900 whitespace-nowrap">
                                                {(ord.calc_qtd || 0).toLocaleString('pt-BR')}
                                              </td>
                                            </tr>
                                          )
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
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

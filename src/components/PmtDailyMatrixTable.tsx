import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  Table,
  Download,
  Filter,
  Search,
  Boxes,
  Package,
  Layers,
  ArrowUpDown,
  CheckCircle2,
  Calendar,
  CalendarDays,
  RotateCcw,
  X,
  Sparkles,
  InboxIcon,
  Upload,
  UploadCloud,
  Edit2,
  Check,
  TrendingUp,
  Percent,
  Activity,
  Zap,
  Save,
  ChevronUp,
  ChevronDown,
  Eye,
  EyeOff
} from 'lucide-react'
import { getPmtDailyMatrixFromSupabase } from '../lib/pmtService'
import {
  getAderenciaData,
  saveAderenciaData,
  parseAderenciaExcel,
  type AderenciaDataState,
  type AderenciaMetricData
} from '../lib/aderenciaService'
import initialAderenciaOct from '../data/initialAderencia202610.json'
import initialAderenciaNov from '../data/initialAderencia202611.json'

interface DayItem {
  day: number
  dayStr: string
  weekdayLetter: string
}

interface MatrixData {
  ano: number
  mes: number
  cd: string
  groupBy?: 'modal' | 'categoria_produtividade'
  days: DayItem[]
  modals: string[]
  data: {
    pedidos: Record<string, Record<string, number> & { total: number }>
    pecas: Record<string, Record<string, number> & { total: number }>
    cubagem: Record<string, Record<string, number> & { total: number }>
  }
  totals: {
    pedidos: Record<string, number> & { total: number }
    pecas: Record<string, number> & { total: number }
    cubagem: Record<string, number> & { total: number }
  }
}

interface Props {
  ano: number
  mes: number
  cd?: string
  pageTitle?: string
  cardsContent?: React.ReactNode
  onAderenciaChange?: (newData: AderenciaDataState) => void
  onOpenImportModal?: () => void
  onMonthChange?: (newMonth: number) => void
  onYearChange?: (newYear: number) => void
}

const MONTHS_OPTIONS = [
  { id: 1, name: '01 - Janeiro', short: 'Jan' },
  { id: 2, name: '02 - Fevereiro', short: 'Fev' },
  { id: 3, name: '03 - Março', short: 'Mar' },
  { id: 4, name: '04 - Abril', short: 'Abr' },
  { id: 5, name: '05 - Maio', short: 'Mai' },
  { id: 6, name: '06 - Junho', short: 'Jun' },
  { id: 7, name: '07 - Julho', short: 'Jul' },
  { id: 8, name: '08 - Agosto', short: 'Ago' },
  { id: 9, name: '09 - Setembro', short: 'Set' },
  { id: 10, name: '10 - Outubro', short: 'Out' },
  { id: 11, name: '11 - Novembro', short: 'Nov' },
  { id: 12, name: '12 - Dezembro', short: 'Dez' },
]

const YEARS_OPTIONS = [2024, 2025, 2026, 2027]

type SectionView = 'all' | 'pedidos' | 'pecas' | 'cubagem'
type GroupByView = 'modal' | 'categoria_produtividade'

export const PmtDailyMatrixTable: React.FC<Props> = ({
  ano,
  mes,
  cd = '994',
  pageTitle = 'PMT Expedição',
  cardsContent,
  onAderenciaChange,
  onOpenImportModal,
  onMonthChange,
  onYearChange
}) => {
  const [matrix, setMatrix] = useState<MatrixData | null>(null)
  const [selectedSection, setSelectedSection] = useState<SectionView>('all')
  const [groupBy, setGroupBy] = useState<GroupByView>('modal')
  const [searchModal, setSearchModal] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isContentMinimized, setIsContentMinimized] = useState(false)

  const getEmptyAderenciaState = (a: number, m: number, c: string): AderenciaDataState => ({
    ano: a,
    mes: m,
    cd: c,
    liberado: { totals: { pedidos: {}, pecas: {}, cubagem: {} }, byModal: { pedidos: {}, pecas: {}, cubagem: {} }, byCategoria: { pedidos: {}, pecas: {}, cubagem: {} } },
    faturado: { totals: { pedidos: {}, pecas: {}, cubagem: {} }, byModal: { pedidos: {}, pecas: {}, cubagem: {} }, byCategoria: { pedidos: {}, pecas: {}, cubagem: {} } },
    capacidade: { pedidos: {}, pecas: {}, cubagem: {} }
  })

  // Estado dos Dados de Aderência (Liberado, Faturado e Capacidade)
  const [aderencia, setAderencia] = useState<AderenciaDataState>(() => {
    if (ano === 2026 && mes === 11) {
      return initialAderenciaNov as unknown as AderenciaDataState
    }
    if (ano === 2026 && mes === 10) {
      return initialAderenciaOct as unknown as AderenciaDataState
    }
    return getEmptyAderenciaState(ano, mes, cd)
  })

  // Modal para importação de planilhas de Aderência
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false)
  const [uploadFeedback, setUploadFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null)
  const [isProcessingFile, setIsProcessingFile] = useState(false)

  // Edição rápida de Capacidade em célula
  const [editingCapacityCell, setEditingCapacityCell] = useState<{ metric: 'pedidos' | 'pecas' | 'cubagem'; dayStr: string } | null>(null)
  const [capacityInputVal, setCapacityInputVal] = useState('')

  // Edição rápida de Carteira Real em célula
  const [editingCarteiraCell, setEditingCarteiraCell] = useState<{ metric: 'pedidos' | 'pecas' | 'cubagem'; dayStr: string } | null>(null)
  const [carteiraInputVal, setCarteiraInputVal] = useState('')

  // Filtros de Calendário (Mês Todo, Dias Úteis, Quinzenas, Dias Específicos e Faixa de Datas)
  const [isDateDropdownOpen, setIsDateDropdownOpen] = useState(false)
  const [selectedDays, setSelectedDays] = useState<number[]>([])
  const [startDateFilter, setStartDateFilter] = useState<string>('')
  const [endDateFilter, setEndDateFilter] = useState<string>('')

  // Reseta filtros de calendário ao trocar de mês ou ano
  useEffect(() => {
    setSelectedDays([])
    setStartDateFilter('')
    setEndDateFilter('')
    setIsDateDropdownOpen(false)
  }, [ano, mes])

  const toggleDayFilter = (dayNum: number) => {
    if (selectedDays.includes(dayNum)) {
      setSelectedDays(selectedDays.filter(d => d !== dayNum))
    } else {
      setSelectedDays([...selectedDays, dayNum])
    }
  }

  // Carrega dados dinâmicos do Supabase (PMT Matriz)
  useEffect(() => {
    let isMounted = true
    setMatrix(null)
    const fetchMatrix = async () => {
      setIsLoading(true)
      try {
        const cloudData = await getPmtDailyMatrixFromSupabase(ano, mes, cd, groupBy)
        if (cloudData && cloudData.days && cloudData.days.length > 0 && isMounted) {
          setMatrix(cloudData)
          return
        }

        const isLocalhost =
          typeof window !== 'undefined' &&
          (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
        if (!isLocalhost) {
          if (isMounted) setMatrix(null)
          return
        }

        const res = await fetch(`http://localhost:3001/api/pmt/daily-matrix?ano=${ano}&mes=${mes}&cd=${cd}&groupBy=${groupBy}`)
        if (res.ok) {
          const json = await res.json()
          if (isMounted) {
            if (json && json.days && json.days.length > 0) {
              setMatrix(json)
            } else {
              setMatrix(null)
            }
          }
        }
      } catch {
        if (isMounted) setMatrix(null)
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    fetchMatrix()
    return () => { isMounted = false }
  }, [ano, mes, cd, groupBy])

  // Carregar dados de Aderência do Supabase ou Cache para o mês específico
  useEffect(() => {
    let isMounted = true

    // Inicializa o estado para o mês selecionado
    if (ano === 2026 && mes === 11) {
      setAderencia(initialAderenciaNov as unknown as AderenciaDataState)
    } else if (ano === 2026 && mes === 10) {
      setAderencia(initialAderenciaOct as unknown as AderenciaDataState)
    } else {
      setAderencia(getEmptyAderenciaState(ano, mes, cd))
    }

    const loadAderencia = async () => {
      const dbData = await getAderenciaData(ano, mes, cd)
      if (isMounted) {
        if (dbData) {
          setAderencia(dbData)
        } else if (ano === 2026 && mes === 11) {
          setAderencia(initialAderenciaNov as unknown as AderenciaDataState)
        } else if (ano === 2026 && mes === 10) {
          setAderencia(initialAderenciaOct as unknown as AderenciaDataState)
        } else {
          setAderencia(getEmptyAderenciaState(ano, mes, cd))
        }
      }
    }
    loadAderencia()

    const handleAderenciaUpdated = (e: Event) => {
      const customEvent = e as CustomEvent<AderenciaDataState>
      if (customEvent.detail && customEvent.detail.ano === ano && customEvent.detail.mes === mes) {
        setAderencia(customEvent.detail)
      }
    }
    window.addEventListener('aderenciaDataUpdated', handleAderenciaUpdated)

    return () => {
      isMounted = false
      window.removeEventListener('aderenciaDataUpdated', handleAderenciaUpdated)
    }
  }, [ano, mes, cd])

  // Função para remover a numeração inicial dos nomes dos modais
  const cleanModalName = (name: string) => {
    return name.replace(/^\d+\.\s*/, '').trim()
  }

  // Lista de modais filtrada por busca
  const filteredModals = useMemo(() => {
    if (!matrix) return []
    if (!searchModal.trim()) return matrix.modals
    const term = searchModal.toLowerCase()
    return matrix.modals.filter(m =>
      m.toLowerCase().includes(term) || cleanModalName(m).toLowerCase().includes(term)
    )
  }, [matrix, searchModal])

  // Dias ativos filtrados pelo Calendário
  const activeFilteredDays = useMemo(() => {
    if (!matrix || !matrix.days) return []
    if (selectedDays.length === 0 && !startDateFilter && !endDateFilter) {
      return matrix.days
    }

    let startDay = 1
    let endDay = matrix.days.length

    if (startDateFilter) {
      const p = startDateFilter.split('-')
      if (p.length === 3 && parseInt(p[0]) === ano && parseInt(p[1]) === mes) {
        startDay = parseInt(p[2])
      }
    }

    if (endDateFilter) {
      const p = endDateFilter.split('-')
      if (p.length === 3 && parseInt(p[0]) === ano && parseInt(p[1]) === mes) {
        endDay = parseInt(p[2])
      }
    }

    return matrix.days.filter(d => {
      if (selectedDays.length > 0 && !selectedDays.includes(d.day)) {
        return false
      }
      if (d.day < startDay || d.day > endDay) {
        return false
      }
      return true
    })
  }, [matrix, selectedDays, startDateFilter, endDateFilter, ano, mes])

  // Total acumulado dinâmico
  const getRowTotal = (rowData: Record<string, number> | undefined) => {
    if (!rowData) return 0
    return activeFilteredDays.reduce((acc, d) => acc + (rowData[d.dayStr] || 0), 0)
  }

  // Média diária dinâmica
  const getRowAverage = (rowData: Record<string, number> | undefined) => {
    if (!rowData) return 0
    const total = getRowTotal(rowData)
    if (total === 0) return 0
    // Considera apenas os dias que possuem valor > 0 ou o total de dias filtrados
    const daysWithValues = activeFilteredDays.filter(d => (rowData[d.dayStr] || 0) > 0).length
    const count = daysWithValues > 0 ? daysWithValues : activeFilteredDays.length
    return count > 0 ? total / count : 0
  }

  // Formatação de números padrão brasileiro
  const formatNum = (val: number | undefined | null) => {
    if (val === undefined || val === null || val === 0) return '0'
    return Math.round(val).toLocaleString('pt-BR')
  }

  // Formatação de percentual
  const formatPercent = (val: number | null | undefined) => {
    if (val === null || val === undefined || isNaN(val) || !isFinite(val) || val === 0) return '0.0%'
    return `${val.toFixed(1)}%`
  }

  // Salvar alteração de capacidade
  const handleSaveCapacity = async (metric: 'pedidos' | 'pecas' | 'cubagem', dayStr: string, value: number) => {
    const updated: AderenciaDataState = {
      ...aderencia,
      capacidade: {
        ...aderencia.capacidade,
        [metric]: {
          ...aderencia.capacidade[metric],
          [dayStr]: value
        }
      }
    }
    setAderencia(updated)
    if (onAderenciaChange) onAderenciaChange(updated)
    window.dispatchEvent(new CustomEvent('aderenciaDataUpdated', { detail: updated }))
    await saveAderenciaData(updated)
    setEditingCapacityCell(null)
  }

  // Salvar alteração de Carteira Real
  const handleSaveCarteiraReal = async (metric: 'pedidos' | 'pecas' | 'cubagem', dayStr: string, value: number) => {
    const curCarteira = aderencia.carteiraReal || {}
    const updated: AderenciaDataState = {
      ...aderencia,
      carteiraReal: {
        ...curCarteira,
        [metric]: {
          ...(curCarteira[metric] || {}),
          [dayStr]: value
        }
      }
    }
    setAderencia(updated)
    if (onAderenciaChange) onAderenciaChange(updated)
    window.dispatchEvent(new CustomEvent('aderenciaDataUpdated', { detail: updated }))
    await saveAderenciaData(updated)
    setEditingCarteiraCell(null)
  }

  // Upload e processamento de planilhas de Aderência
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'liberado' | 'faturado') => {
    const file = e.target.files?.[0]
    if (!file) return

    setIsProcessingFile(true)
    setUploadFeedback(null)

    try {
      const buffer = await file.arrayBuffer()
      const dateCol = type === 'liberado' ? 'Data Liberação' : 'Data Faturamento'
      // Identifica automaticamente mês e ano por linha da planilha
      const monthsMap = parseAderenciaExcel(buffer, dateCol, ano, mes, cd)
      const foundMonths = Object.keys(monthsMap)

      if (foundMonths.length === 0) {
        throw new Error('Nenhuma data ou linha válida encontrada na planilha importada.')
      }

      let activeMonthUpdated = false

      // Salva cada mês isoladamente na sua respectiva competência
      for (const mKey of foundMonths) {
        const parsedItem = monthsMap[mKey]
        const mYear = parsedItem.ano
        const mMonth = parsedItem.mes

        // Recupera dados já existentes: se for o mês atualmente na tela, usa o estado 'aderencia' atual para nunca sobrescrever com dados antigos
        let baseForMonth: AderenciaDataState
        if (mYear === ano && mMonth === mes && aderencia) {
          baseForMonth = aderencia
        } else {
          const existingData = await getAderenciaData(mYear, mMonth, cd)
          baseForMonth = existingData || getEmptyAderenciaState(mYear, mMonth, cd)
        }

        const updatedMonthState: AderenciaDataState = {
          ...baseForMonth,
          ano: mYear,
          mes: mMonth,
          cd,
          [type]: {
            totals: parsedItem.totals,
            byModal: parsedItem.byModal,
            byCategoria: parsedItem.byCategoria
          },
          updatedAt: new Date().toISOString()
        }

        await saveAderenciaData(updatedMonthState)

        // Se o mês importado for o mês atualmente selecionado na tela, atualiza o state imediatamente
        if (mYear === ano && mMonth === mes) {
          setAderencia(updatedMonthState)
          if (onAderenciaChange) onAderenciaChange(updatedMonthState)
          window.dispatchEvent(new CustomEvent('aderenciaDataUpdated', { detail: updatedMonthState }))
          activeMonthUpdated = true
        }
      }

      const monthsLabel = foundMonths.map(k => {
        const [y, m] = k.split('-')
        return `${m}/${y}`
      }).join(', ')

      setUploadFeedback({
        text: `Planilha de ${type === 'liberado' ? 'Liberação' : 'Faturamento'} importada com sucesso para o(s) mês(es): ${monthsLabel}!`,
        type: 'success'
      })
    } catch (err: any) {
      console.error(err)
      setUploadFeedback({
        text: `Erro ao processar arquivo: ${err.message || 'Formato inválido'}`,
        type: 'error'
      })
    } finally {
      setIsProcessingFile(false)
      e.target.value = ''
    }
  }

  // Exportar para CSV
  const handleExportCSV = () => {
    const colName = groupBy === 'categoria_produtividade' ? 'Categoria de Produtividade' : 'Modal'
    const headers = ['Indicador', colName, ...matrix.days.map(d => `${d.dayStr} (${d.weekdayLetter})`), 'Total Geral']
    const csvRows: string[] = [headers.join(';')]

    const addSectionRows = (sectionName: string, sectionData: Record<string, Record<string, number> & { total: number }>, sectionTotal: Record<string, number> & { total: number }) => {
      matrix.modals.forEach(m => {
        const row = [
          sectionName,
          `"${cleanModalName(m)}"`,
          ...matrix.days.map(d => sectionData[m]?.[d.dayStr] || 0),
          sectionData[m]?.total || 0
        ]
        csvRows.push(row.join(';'))
      })
      const totalRow = [
        sectionName,
        `"TOTAL ${sectionName.toUpperCase()} TT"`,
        ...matrix.days.map(d => sectionTotal[d.dayStr] || 0),
        sectionTotal.total || 0
      ]
      csvRows.push(totalRow.join(';'))
    }

    addSectionRows('Pedidos', matrix.data.pedidos, matrix.totals.pedidos)
    addSectionRows('Peças', matrix.data.pecas, matrix.totals.pecas)
    addSectionRows('Cubagem', matrix.data.cubagem, matrix.totals.cubagem)

    const blob = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `PMT_${cd}_${mes}_${ano}_${groupBy}_indicadores.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  // Renderizar o Bloco de Linhas de Aderência para uma Métrica (Pedidos, Peças ou Cubagem)
  const renderAderenciaRows = (metricKey: 'pedidos' | 'pecas' | 'cubagem', titleLabel: string) => {
    // 1. Dados Planejados (PMT Totais)
    const pmtTotals = matrix.totals[metricKey] || {}
    const pmtTotalSum = getRowTotal(pmtTotals)
    const pmtTotalAvg = getRowAverage(pmtTotals)

    // 2. Dados Liberados (Total Geral)
    const libTotals = aderencia.liberado?.totals?.[metricKey] || {}
    const libTotalSum = getRowTotal(libTotals)
    const libTotalAvg = getRowAverage(libTotals)

    // 3. Dados Faturados (Total Geral)
    const fatTotals = aderencia.faturado?.totals?.[metricKey] || {}
    const fatTotalSum = getRowTotal(fatTotals)
    const fatTotalAvg = getRowAverage(fatTotals)

    // 4. Capacidade Definida
    const capTotals = aderencia.capacidade?.[metricKey] || {}
    const capTotalSum = getRowTotal(capTotals)
    const capTotalAvg = getRowAverage(capTotals)

    // 5. Carteira Real (Digitada Manualmente)
    const carteiraRealTotals = aderencia.carteiraReal?.[metricKey] || {}
    const carteiraRealSum = getRowTotal(carteiraRealTotals)
    const carteiraRealAvg = getRowAverage(carteiraRealTotals)

    // 6. Carteira Diluição Calculada Dia a Dia
    // Fórmula: Começa com a Carteira Real do dia (se digitada) ou do dia anterior;
    // Nos dias seguintes: Carteira Anterior + Planejado - Capacidade
    const diluicaoMap: Record<string, number | null> = {}
    let runningCarteira: number | null = null

    activeFilteredDays.forEach((d) => {
      const realVal = carteiraRealTotals[d.dayStr]
      const pmtVal = pmtTotals[d.dayStr] || 0
      const capVal = capTotals[d.dayStr] || 0

      if (realVal !== undefined && realVal !== null && realVal > 0) {
        // Ponto de partida explicitado pelo usuário:
        // No próprio dia onde foi digitado, já calcula: Carteira Real + Planejado - Capacidade
        const calculatedVal = Math.max(0, realVal + pmtVal - capVal)
        runningCarteira = calculatedVal
        diluicaoMap[d.dayStr] = calculatedVal
      } else if (runningCarteira !== null) {
        // Diluição projetada nos dias seguintes: Diluição Anterior + Planejado - Capacidade
        const nextVal = Math.max(0, runningCarteira + pmtVal - capVal)
        runningCarteira = nextVal
        diluicaoMap[d.dayStr] = nextVal
      } else {
        diluicaoMap[d.dayStr] = null
      }
    })

    const validDiluicao = activeFilteredDays.map(d => diluicaoMap[d.dayStr]).filter((v): v is number => v !== null)
    const diluicaoAvg = validDiluicao.length > 0 ? validDiluicao.reduce((a, b) => a + b, 0) / validDiluicao.length : 0
    const diluicaoLast = validDiluicao.length > 0 ? validDiluicao[validDiluicao.length - 1] : 0

    return (
      <>
        {/* LINHA 1: LIBERADO */}
        <tr className="bg-emerald-50/70 border-b border-emerald-200/80 hover:bg-emerald-50 transition-colors">
          <td className="sticky left-0 z-20 bg-emerald-50 px-3 py-2 font-bold text-emerald-900 border-r border-emerald-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Liberado ({titleLabel})
            </span>
          </td>
          {activeFilteredDays.map((d) => {
            const val = libTotals[d.dayStr] || 0
            return (
              <td
                key={`lib-${metricKey}-${d.dayStr}`}
                className="px-1.5 py-2 text-center font-mono font-bold text-emerald-900 border-r border-emerald-200/80 text-[13px]"
              >
                {formatNum(val)}
              </td>
            )
          })}
          <td className="px-2 py-2 text-right font-mono font-bold text-emerald-800 border-r border-emerald-300 text-[13px] bg-emerald-50/90">
            {formatNum(libTotalAvg)}
          </td>
          <td className="sticky right-0 z-20 bg-emerald-50 px-3 py-2 text-right font-mono font-extrabold text-emerald-900 border-l border-emerald-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)]">
            {formatNum(libTotalSum)}
          </td>
        </tr>

        {/* LINHA 2: ADERÊNCIA LIBERAÇÃO (% Liberado / Planejado PMT) */}
        <tr className="bg-emerald-100/40 border-b-2 border-emerald-300 hover:bg-emerald-100/60 transition-colors">
          <td className="sticky left-0 z-20 bg-emerald-100/80 px-3 py-1.5 font-bold text-emerald-800 border-r border-emerald-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] pl-6 text-xs">
            % Aderência Liberação
          </td>
          {activeFilteredDays.map((d) => {
            const pmtVal = pmtTotals[d.dayStr] || 0
            const libVal = libTotals[d.dayStr] || 0
            const perc = pmtVal > 0 ? (libVal / pmtVal) * 100 : 0
            const isGood = perc >= 90
            return (
              <td
                key={`ader-lib-${metricKey}-${d.dayStr}`}
                className={`px-1.5 py-1.5 text-center font-mono font-bold text-[12.5px] border-r border-emerald-200 ${pmtVal === 0 ? 'text-slate-400' : isGood ? 'text-emerald-700 font-extrabold' : 'text-amber-700'
                  }`}
              >
                {pmtVal > 0 ? formatPercent(perc) : '-'}
              </td>
            )
          })}
          <td className="px-2 py-1.5 text-right font-mono font-bold text-emerald-800 border-r border-emerald-300 text-[12.5px] bg-emerald-100/60">
            {pmtTotalAvg > 0 ? formatPercent((libTotalAvg / pmtTotalAvg) * 100) : '-'}
          </td>
          <td className="sticky right-0 z-20 bg-emerald-100/80 px-3 py-1.5 text-right font-mono font-extrabold text-emerald-900 border-l border-emerald-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)]">
            {pmtTotalSum > 0 ? formatPercent((libTotalSum / pmtTotalSum) * 100) : '0.0%'}
          </td>
        </tr>

        {/* LINHA 3: FATURADO */}
        <tr className="bg-amber-50/70 border-b border-amber-200/80 hover:bg-amber-50 transition-colors">
          <td className="sticky left-0 z-20 bg-amber-50 px-3 py-2 font-bold text-amber-900 border-r border-amber-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Faturado ({titleLabel})
            </span>
          </td>
          {activeFilteredDays.map((d) => {
            const val = fatTotals[d.dayStr] || 0
            return (
              <td
                key={`fat-${metricKey}-${d.dayStr}`}
                className="px-1.5 py-2 text-center font-mono font-bold text-amber-900 border-r border-amber-200/80 text-[13px]"
              >
                {formatNum(val)}
              </td>
            )
          })}
          <td className="px-2 py-2 text-right font-mono font-bold text-amber-800 border-r border-amber-300 text-[13px] bg-amber-50/90">
            {formatNum(fatTotalAvg)}
          </td>
          <td className="sticky right-0 z-20 bg-amber-50 px-3 py-2 text-right font-mono font-bold text-amber-900 border-l border-amber-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)]">
            {formatNum(fatTotalSum)}
          </td>
        </tr>

        {/* LINHA: CARTEIRA DILUIÇÃO (Calculada: Carteira Anterior + Planejado - Capacidade) */}
        <tr className="bg-orange-50/70 border-b border-orange-200/80 hover:bg-orange-50 transition-colors">
          <td className="sticky left-0 z-20 bg-orange-50 px-3 py-2 font-bold text-orange-950 border-r border-orange-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-orange-500" />
              Carteira Diluição {metricKey === 'cubagem' ? 'm³' : `(${titleLabel})`}
            </span>
            <span className="text-[9px] text-orange-600 font-semibold ml-1">(Calculada)</span>
          </td>
          {activeFilteredDays.map((d) => {
            const val = diluicaoMap[d.dayStr]
            return (
              <td
                key={`diluicao-${metricKey}-${d.dayStr}`}
                className={`px-1.5 py-2 text-center font-mono font-extrabold text-[13px] border-r border-orange-200/80 ${val === null ? 'text-slate-300' : 'text-orange-950 bg-orange-100/30'
                  }`}
                title={val !== null ? `Carteira Diluição: ${formatNum(val)}` : 'Preencha Carteira Real para iniciar projeção'}
              >
                {val !== null ? formatNum(val) : '-'}
              </td>
            )
          })}
          <td className="px-2 py-2 text-right font-mono font-bold text-orange-900 border-r border-orange-300 text-[13px] bg-orange-50/90">
            {diluicaoAvg > 0 ? formatNum(diluicaoAvg) : '-'}
          </td>
          <td className="sticky right-0 z-20 bg-orange-50 px-3 py-2 text-right font-mono font-black text-orange-950 border-l border-orange-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)]">
            {diluicaoLast > 0 ? formatNum(diluicaoLast) : '-'}
          </td>
        </tr>

        {/* LINHA 4: CAPACIDADE (Editável dia a dia) */}
        <tr className="bg-indigo-50/70 border-b border-indigo-200/80 hover:bg-indigo-50 transition-colors">
          <td className="sticky left-0 z-20 bg-indigo-50 px-3 py-2 font-bold text-indigo-900 border-r border-indigo-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-indigo-500" />
              Capacidade ({titleLabel})
            </span>
            <span className="text-[9px] text-indigo-500 font-normal ml-1">(clique p/ editar)</span>
          </td>
          {activeFilteredDays.map((d) => {
            const isEditing = editingCapacityCell?.metric === metricKey && editingCapacityCell?.dayStr === d.dayStr
            const val = capTotals[d.dayStr] || 0
            return (
              <td
                key={`cap-${metricKey}-${d.dayStr}`}
                onClick={() => {
                  setEditingCapacityCell({ metric: metricKey, dayStr: d.dayStr })
                  setCapacityInputVal(val ? String(val) : '')
                }}
                className="px-1 py-1.5 text-center font-mono font-bold text-indigo-900 border-r border-indigo-200/80 text-[13px] cursor-pointer hover:bg-indigo-100/60 transition-colors"
                title="Clique para editar a capacidade deste dia"
              >
                {isEditing ? (
                  <input
                    type="number"
                    autoFocus
                    value={capacityInputVal}
                    onChange={(e) => setCapacityInputVal(e.target.value)}
                    onBlur={() => {
                      const num = parseFloat(capacityInputVal) || 0
                      handleSaveCapacity(metricKey, d.dayStr, num)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const num = parseFloat(capacityInputVal) || 0
                        handleSaveCapacity(metricKey, d.dayStr, num)
                      }
                      if (e.key === 'Escape') setEditingCapacityCell(null)
                    }}
                    className="w-full text-center bg-white border border-indigo-400 rounded px-1 py-0.5 text-[12px] font-mono focus:outline-none"
                  />
                ) : (
                  <span>{formatNum(val)}</span>
                )}
              </td>
            )
          })}
          <td className="px-2 py-2 text-right font-mono font-bold text-indigo-800 border-r border-indigo-300 text-[13px] bg-indigo-50/90">
            {formatNum(capTotalAvg)}
          </td>
          <td className="sticky right-0 z-20 bg-indigo-50 px-3 py-2 text-right font-mono font-bold text-indigo-900 border-l border-indigo-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)]">
            {formatNum(capTotalSum)}
          </td>
        </tr>

        {/* LINHA 5: ADERÊNCIA FATURADO X CAPACIDADE (% Faturado / Capacidade) */}
        <tr className="bg-indigo-100/40 border-b border-indigo-200/80 hover:bg-indigo-100/60 transition-colors">
          <td className="sticky left-0 z-20 bg-indigo-100/80 px-3 py-1.5 font-bold text-indigo-900 border-r border-indigo-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] pl-6 text-xs">
            % Aderência Fat. x Capacidade
          </td>
          {activeFilteredDays.map((d) => {
            const capVal = capTotals[d.dayStr] || 0
            const fatVal = fatTotals[d.dayStr] || 0
            const perc = capVal > 0 ? (fatVal / capVal) * 100 : 0
            const isGood = perc >= 90
            return (
              <td
                key={`ader-fat-${metricKey}-${d.dayStr}`}
                className={`px-1.5 py-1.5 text-center font-mono font-bold text-[12.5px] border-r border-indigo-200 ${capVal === 0 ? 'text-slate-400' : isGood ? 'text-indigo-800 font-extrabold' : 'text-rose-700'
                  }`}
              >
                {capVal > 0 ? formatPercent(perc) : '-'}
              </td>
            )
          })}
          <td className="px-2 py-1.5 text-right font-mono font-bold text-indigo-800 border-r border-indigo-300 text-[12.5px] bg-indigo-100/60">
            {capTotalAvg > 0 ? formatPercent((fatTotalAvg / capTotalAvg) * 100) : '-'}
          </td>
          <td className="sticky right-0 z-20 bg-indigo-100/80 px-3 py-1.5 text-right font-mono font-extrabold text-indigo-900 border-l border-indigo-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)]">
            {capTotalSum > 0 ? formatPercent((fatTotalSum / capTotalSum) * 100) : '0.0%'}
          </td>
        </tr>

        {/* LINHA 6: DIAS EM CARTEIRA (Carteira Diluição ou PMT Planejado / Capacidade) */}
        <tr className="bg-sky-50/50 border-b-2 border-sky-300 hover:bg-sky-50/80 transition-colors">
          <td className="sticky left-0 z-20 bg-sky-50/90 px-3 py-1.5 font-bold text-sky-950 border-r border-sky-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] flex items-center gap-1.5 text-xs">
            <span className="w-2 h-2 rounded-full bg-sky-600 shrink-0" />
            Dias Em Carteira
          </td>
          {activeFilteredDays.map((d) => {
            const pmtVal = pmtTotals[d.dayStr] || 0
            const capVal = capTotals[d.dayStr] || 0
            const dilVal = diluicaoMap[d.dayStr]
            // Se Carteira Diluição tiver valor, assume ele no lugar da PMT; se não, mantém o cálculo com a PMT
            const baseVal = (dilVal !== null && dilVal !== undefined) ? dilVal : pmtVal
            const dias = (capVal > 0 && baseVal > 0) ? (baseVal / capVal) : null
            const isHigh = dias !== null && dias > 1.5
            const valStr = dias !== null ? dias.toFixed(1).replace('.', ',') : '-'
            const isUsingDiluicao = dilVal !== null && dilVal !== undefined

            return (
              <td
                key={`dias-carteira-${metricKey}-${d.dayStr}`}
                className={`px-1.5 py-1.5 text-center font-mono font-bold text-[12.5px] border-r transition-colors ${isHigh
                  ? 'bg-rose-100/70 text-rose-700 border-rose-200'
                  : isUsingDiluicao
                    ? 'bg-orange-50/60 text-sky-950 border-sky-200'
                    : 'text-sky-950 border-sky-200'
                  }`}
                title={isUsingDiluicao
                  ? `Diluição: ${dilVal} / Capacidade: ${capVal} = ${valStr} (${isHigh ? 'Acima de 1,5 dias' : 'Dentro do limite'})`
                  : `PMT: ${pmtVal} / Capacidade: ${capVal} = ${valStr} (${isHigh ? 'Acima de 1,5 dias' : 'Dentro do limite'})`
                }
              >
                {valStr}
              </td>
            )
          })}
          {/* Média */}
          {(() => {
            const validDias = activeFilteredDays
              .map(d => {
                const pmtVal = pmtTotals[d.dayStr] || 0
                const capVal = capTotals[d.dayStr] || 0
                const dilVal = diluicaoMap[d.dayStr]
                const baseVal = (dilVal !== null && dilVal !== undefined) ? dilVal : pmtVal
                return (capVal > 0 && baseVal > 0) ? (baseVal / capVal) : null
              })
              .filter((v): v is number => v !== null && v > 0)

            const avgDias = validDias.length > 0 ? (validDias.reduce((a, b) => a + b, 0) / validDias.length) : null
            const isAvgHigh = avgDias !== null && avgDias > 1.5

            return (
              <td className={`px-2 py-1.5 text-right font-mono font-bold border-r border-sky-300 text-[12.5px] ${isAvgHigh ? 'bg-rose-100/70 text-rose-700' : 'bg-sky-50/80 text-sky-950'
                }`}>
                {avgDias !== null ? avgDias.toFixed(1).replace('.', ',') : '-'}
              </td>
            )
          })()}
          {/* Total Geral */}
          {(() => {
            const lastDil = validDiluicao.length > 0 ? validDiluicao[validDiluicao.length - 1] : null
            const baseSum = lastDil !== null ? lastDil : pmtTotalSum
            const totalDias = (capTotalAvg > 0 && baseSum > 0) ? (baseSum / capTotalAvg) : (capTotalSum > 0 && pmtTotalSum > 0 ? (pmtTotalSum / capTotalSum) : null)
            const isTotalHigh = totalDias !== null && totalDias > 1.5

            return (
              <td className={`sticky right-0 z-20 px-3 py-1.5 text-right font-mono font-extrabold border-l border-sky-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)] ${isTotalHigh ? 'bg-rose-100/90 text-rose-700' : 'bg-sky-100/90 text-sky-950'
                }`}>
                {totalDias !== null ? totalDias.toFixed(1).replace('.', ',') : '-'}
              </td>
            )
          })()}
        </tr>

        {/* LINHA: CARTEIRA REAL (Digitada Manualmente após Dias Em Carteira) */}
        <tr className="bg-emerald-50/50 border-b-2 border-emerald-300 hover:bg-emerald-50/80 transition-colors">
          <td className="sticky left-0 z-20 bg-emerald-50/90 px-3 py-2 font-bold text-emerald-950 border-r border-emerald-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-600" />
              Carteira {metricKey === 'cubagem' ? 'm³' : ''} Real
            </span>
            <span className="text-[9px] text-emerald-700 font-normal ml-1">(clique p/ digitar)</span>
          </td>
          {activeFilteredDays.map((d) => {
            const isEditing = editingCarteiraCell?.metric === metricKey && editingCarteiraCell?.dayStr === d.dayStr
            const val = carteiraRealTotals[d.dayStr] || 0
            return (
              <td
                key={`carteira-real-${metricKey}-${d.dayStr}`}
                onClick={() => {
                  setEditingCarteiraCell({ metric: metricKey, dayStr: d.dayStr })
                  setCarteiraInputVal(val ? String(val) : '')
                }}
                className="px-1 py-1.5 text-center font-mono font-bold text-emerald-950 border-r border-emerald-200 text-[13px] cursor-pointer hover:bg-emerald-100/70 transition-colors"
                title="Clique para digitar a carteira real deste dia"
              >
                {isEditing ? (
                  <input
                    type="number"
                    autoFocus
                    value={carteiraInputVal}
                    onChange={(e) => setCarteiraInputVal(e.target.value)}
                    onBlur={() => {
                      const num = parseFloat(carteiraInputVal) || 0
                      handleSaveCarteiraReal(metricKey, d.dayStr, num)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const num = parseFloat(carteiraInputVal) || 0
                        handleSaveCarteiraReal(metricKey, d.dayStr, num)
                      }
                      if (e.key === 'Escape') setEditingCarteiraCell(null)
                    }}
                    className="w-full text-center bg-white border border-emerald-500 rounded px-1 py-0.5 text-[12px] font-mono focus:outline-none"
                  />
                ) : (
                  <span className={val > 0 ? 'text-emerald-900 font-extrabold' : 'text-slate-300'}>
                    {val > 0 ? formatNum(val) : '-'}
                  </span>
                )}
              </td>
            )
          })}
          <td className="px-2 py-2 text-right font-mono font-bold text-emerald-900 border-r border-emerald-300 text-[13px] bg-emerald-50/90">
            {carteiraRealAvg > 0 ? formatNum(carteiraRealAvg) : '-'}
          </td>
          <td className="sticky right-0 z-20 bg-emerald-50/95 px-3 py-2 text-right font-mono font-black text-emerald-950 border-l border-emerald-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)]">
            {carteiraRealSum > 0 ? formatNum(carteiraRealSum) : '-'}
          </td>
        </tr>
      </>
    )
  }

  // Estado de carregamento
  if (isLoading) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-10 flex flex-col items-center justify-center gap-3 text-slate-400">
        <div className="w-8 h-8 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium">Carregando dados de {mes.toString().padStart(2, '0')}/{ano}…</p>
      </div>
    )
  }

  // Sem dados para o período selecionado
  if (!matrix) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs p-8 sm:p-12 flex flex-col items-center justify-center gap-4 text-slate-400">
        {(onMonthChange || onYearChange || onOpenImportModal) && (
          <div className="flex flex-wrap items-center justify-center gap-2.5 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2">
            <Calendar size={15} className="text-blue-600 shrink-0" />
            <span className="text-xs font-bold text-slate-600">CD {cd}</span>
            {onMonthChange && (
              <select
                value={mes}
                onChange={(e) => onMonthChange(Number(e.target.value))}
                className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-blue-700 outline-none cursor-pointer hover:border-blue-400"
                title="Alterar mês de visualização"
              >
                {MONTHS_OPTIONS.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
            {onYearChange && (
              <select
                value={ano}
                onChange={(e) => onYearChange(Number(e.target.value))}
                className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-700 outline-none cursor-pointer hover:border-blue-400"
                title="Alterar ano de visualização"
              >
                {YEARS_OPTIONS.map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            )}
            {onOpenImportModal && (
              <button
                type="button"
                onClick={onOpenImportModal}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                <Upload size={13} />
                Importar PMT
              </button>
            )}
          </div>
        )}
        <div className="w-16 h-16 rounded-full bg-slate-50 flex items-center justify-center">
          <InboxIcon size={32} className="text-slate-300" />
        </div>
        <div className="text-center">
          <p className="text-base font-semibold text-slate-600">Sem dados para este período</p>
          <p className="text-sm text-slate-400 mt-1">Nenhum registro encontrado para CD {cd} — {mes.toString().padStart(2, '0')}/{ano}.</p>
          <p className="text-xs text-slate-400 mt-1">Use o seletor acima para escolher outro mês/ano ou importe a planilha PMT.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* =========================================================================
          BARRA DE CONTROLES E FILTROS SUPERIORES
          ========================================================================= */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-white p-3.5 border border-slate-200 rounded-2xl shadow-xs">
        {/* Título e Subtítulo */}
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-100">
            <Table size={18} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-black tracking-wider uppercase text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">
                Indicador PMT Diário
              </span>
              <span className="text-xs text-slate-400">•</span>

              {/* Seletor ou Badge de Mês e Ano */}
              {onMonthChange ? (
                <div className="inline-flex items-center gap-1.5 bg-slate-100/90 border border-slate-200/90 px-2 py-0.5 rounded-lg shadow-2xs">
                  <span className="text-[11px] font-bold text-slate-600">CD {cd}</span>
                  <span className="text-slate-300">|</span>
                  <div className="flex items-center gap-1">
                    <select
                      value={mes}
                      onChange={(e) => onMonthChange(Number(e.target.value))}
                      className="bg-transparent text-xs font-bold text-blue-700 outline-none cursor-pointer hover:text-blue-900"
                      title="Alterar mês de visualização"
                    >
                      {MONTHS_OPTIONS.map(m => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                    {onYearChange && (
                      <>
                        <span className="text-slate-400">/</span>
                        <select
                          value={ano}
                          onChange={(e) => onYearChange(Number(e.target.value))}
                          className="bg-transparent text-xs font-bold text-slate-700 outline-none cursor-pointer hover:text-slate-900"
                          title="Alterar ano de visualização"
                        >
                          {YEARS_OPTIONS.map(y => (
                            <option key={y} value={y}>{y}</option>
                          ))}
                        </select>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <span className="text-xs font-semibold text-slate-600">CD {cd} • {mes.toString().padStart(2, '0')}/{ano}</span>
              )}

              <span className="text-xs text-slate-400">•</span>
              <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                Base Consolidada & Aderência
              </span>
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight mt-0.5">
              Acompanhamento Diário por {groupBy === 'categoria_produtividade' ? 'Categoria de Produtividade' : 'Modal'} (Pedidos, Peças e Cubagem)
            </h2>
          </div>
        </div>

        {/* Ações e Filtros */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Botão de Importar Planilha da pasta PMTs */}
          {onOpenImportModal && (
            <button
              onClick={onOpenImportModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50/90 hover:bg-indigo-100 text-indigo-700 text-xs font-bold shadow-2xs transition-all cursor-pointer"
              title="Importar ou atualizar planilha de metas da pasta PMTs/"
            >
              <UploadCloud size={14} className="text-indigo-600" />
              <span>Importar PMT (Pasta PMTs)</span>
            </button>
          )}

          {/* Botão de Importar Planilhas de Aderência (Liberado / Faturado) */}
          <button
            onClick={() => setIsUploadModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50/80 hover:bg-blue-100 text-blue-700 text-xs font-bold shadow-2xs transition-all cursor-pointer"
            title="Importar planilhas de Liberação e Faturamento"
          >
            <UploadCloud size={14} />
            <span>Atualizar Liberação / Faturamento</span>
          </button>

          {/* BOTÃO E POPOVER DO FILTRO DE CALENDÁRIO */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsDateDropdownOpen(!isDateDropdownOpen)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border transition-all text-xs font-bold shadow-2xs cursor-pointer ${selectedDays.length > 0 || startDateFilter || endDateFilter
                ? 'bg-amber-500 border-amber-600 text-white shadow-amber-500/20'
                : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                }`}
            >
              <div className="flex items-center gap-1.5">
                <CalendarDays size={14} className={selectedDays.length > 0 || startDateFilter || endDateFilter ? 'text-white' : 'text-amber-600'} />
                <span className={`text-[10px] uppercase tracking-wider font-mono ${selectedDays.length > 0 || startDateFilter || endDateFilter ? 'text-white/80' : 'text-slate-400'}`}>PERÍODO:</span>
                <span className="font-extrabold">
                  {selectedDays.length === 0 && !startDateFilter && !endDateFilter
                    ? `Mês Todo (${matrix?.days?.length || 0}d)`
                    : selectedDays.length > 0
                      ? `${selectedDays.length} dia(s)`
                      : 'Faixa de Datas'}
                </span>
              </div>
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-extrabold shadow-2xs ${selectedDays.length > 0 || startDateFilter || endDateFilter
                ? 'bg-white/20 text-white'
                : 'bg-amber-100 text-amber-800'
                }`}>
                {activeFilteredDays.length}
              </span>
            </button>

            {isDateDropdownOpen && matrix && (
              <div className="absolute top-full right-0 lg:left-0 lg:right-auto mt-2 w-[340px] sm:w-[360px] bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 p-4 space-y-3.5 animate-in fade-in zoom-in-95">
                {/* Cabeçalho do Calendário */}
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-amber-50 text-amber-600">
                      <CalendarDays size={16} />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">Filtro de Calendário</h4>
                      <p className="text-[10px] text-slate-400 font-medium">
                        {mes.toString().padStart(2, '0')}/{ano}
                      </p>
                    </div>
                  </div>
                  {(selectedDays.length > 0 || startDateFilter || endDateFilter) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setSelectedDays([])
                        setStartDateFilter('')
                        setEndDateFilter('')
                      }}
                      className="flex items-center gap-1 text-[11px] text-amber-600 hover:text-amber-800 font-bold bg-amber-50 hover:bg-amber-100/80 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                    >
                      <RotateCcw size={12} />
                      Limpar
                    </button>
                  )}
                </div>

                {/* Atalhos Rápidos (Presets) */}
                <div className="grid grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDays([])
                      setStartDateFilter('')
                      setEndDateFilter('')
                    }}
                    className={`px-2 py-1.5 rounded-lg text-[10px] font-bold text-center transition-all cursor-pointer ${selectedDays.length === 0 && !startDateFilter && !endDateFilter
                      ? 'bg-amber-500 text-white shadow-xs'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200/60'
                      }`}
                  >
                    Mês Todo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const workDays = matrix.days.filter(d => {
                        const dt = new Date(ano, mes - 1, d.day)
                        const w = dt.getDay()
                        return w !== 0 && w !== 6
                      }).map(d => d.day)
                      setSelectedDays(workDays)
                      setStartDateFilter('')
                      setEndDateFilter('')
                    }}
                    className="px-2 py-1.5 rounded-lg text-[10px] font-bold text-center bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200/60 transition-all cursor-pointer"
                  >
                    Dias Úteis
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const firstHalf = matrix.days.filter(d => d.day <= 15).map(d => d.day)
                      setSelectedDays(firstHalf)
                      setStartDateFilter('')
                      setEndDateFilter('')
                    }}
                    className="px-2 py-1.5 rounded-lg text-[10px] font-bold text-center bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200/60 transition-all cursor-pointer"
                  >
                    1ª Quinzena
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const secondHalf = matrix.days.filter(d => d.day > 15).map(d => d.day)
                      setSelectedDays(secondHalf)
                      setStartDateFilter('')
                      setEndDateFilter('')
                    }}
                    className="px-2 py-1.5 rounded-lg text-[10px] font-bold text-center bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200/60 transition-all cursor-pointer"
                  >
                    2ª Quinzena
                  </button>
                </div>

                {/* Grade Visual do Calendário Mensal */}
                <div className="bg-slate-50/70 p-3 rounded-xl border border-slate-200/80">
                  <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
                    {['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'].map((dia, idx) => (
                      <span
                        key={dia}
                        className={`text-[9px] font-bold uppercase tracking-wider ${idx === 0 || idx === 6 ? 'text-amber-600' : 'text-slate-400'
                          }`}
                      >
                        {dia}
                      </span>
                    ))}
                  </div>

                  {(() => {
                    const firstDayWeekIdx = new Date(ano, mes - 1, 1).getDay()
                    const emptyPrefixSlots = Array.from({ length: firstDayWeekIdx })

                    return (
                      <div className="grid grid-cols-7 gap-1">
                        {emptyPrefixSlots.map((_, i) => (
                          <div key={`empty-${i}`} className="h-7 rounded-lg" />
                        ))}
                        {matrix.days.map(d => {
                          const isSingleSelected = selectedDays.includes(d.day)
                          const dayIso = `${ano}-${String(mes).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
                          const isInRange = Boolean(
                            (startDateFilter && endDateFilter && dayIso >= startDateFilter && dayIso <= endDateFilter) ||
                            (startDateFilter && !endDateFilter && dayIso === startDateFilter) ||
                            (!startDateFilter && endDateFilter && dayIso === endDateFilter)
                          )
                          const isSelected = isSingleSelected || isInRange
                          const dt = new Date(ano, mes - 1, d.day)
                          const isWeekend = dt.getDay() === 0 || dt.getDay() === 6

                          return (
                            <button
                              key={`cal-btn-${d.day}`}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setStartDateFilter('')
                                setEndDateFilter('')
                                toggleDayFilter(d.day)
                              }}
                              title={`Dia ${d.day}`}
                              className={`h-7 rounded-lg text-[11px] font-bold flex flex-col items-center justify-center transition-all cursor-pointer ${isSelected
                                ? 'bg-amber-500 text-white shadow-sm shadow-amber-500/30 scale-105 z-10'
                                : isWeekend
                                  ? 'bg-amber-100/50 hover:bg-amber-200/60 text-amber-900 border border-amber-200/40'
                                  : 'bg-white hover:bg-slate-200/60 text-slate-700 border border-slate-200/50 hover:border-slate-300'
                                }`}
                            >
                              <span>{d.day}</span>
                            </button>
                          )
                        })}
                      </div>
                    )
                  })()}
                </div>

                {/* Seletor de Faixa de Datas (Início / Fim) */}
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold text-slate-700 uppercase tracking-tight">FAIXA DE DATAS:</span>
                    {(startDateFilter || endDateFilter) && (
                      <span className="text-[9px] text-amber-600 font-bold bg-amber-50 px-1.5 py-0.5 rounded">Range Ativo</span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="block text-[9px] font-semibold text-slate-400 mb-0.5 uppercase">INÍCIO</span>
                      <input
                        type="date"
                        value={startDateFilter}
                        onChange={e => {
                          setStartDateFilter(e.target.value)
                          setSelectedDays([])
                        }}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 text-[11px] text-slate-700 font-medium focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <span className="block text-[9px] font-semibold text-slate-400 mb-0.5 uppercase">FIM</span>
                      <input
                        type="date"
                        value={endDateFilter}
                        onChange={e => {
                          setEndDateFilter(e.target.value)
                          setSelectedDays([])
                        }}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 text-[11px] text-slate-700 font-medium focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Rodapé do Dropdown */}
                <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px] text-slate-400 font-medium">
                  <span>{activeFilteredDays.length} de {matrix.days.length} dias exibidos</span>
                  <button
                    type="button"
                    onClick={() => setIsDateDropdownOpen(false)}
                    className="text-amber-600 hover:text-amber-800 font-bold cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Alternância: Por Modal vs Por Categoria de Produtividade */}
          <div className="inline-flex p-1 bg-amber-50 border border-amber-200 rounded-xl text-xs font-semibold text-amber-900">
            <button
              onClick={() => setGroupBy('modal')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${groupBy === 'modal'
                ? 'bg-amber-600 text-white shadow-2xs font-bold'
                : 'hover:bg-amber-100 text-amber-800'
                }`}
            >
              Por Modal
            </button>
            <button
              onClick={() => setGroupBy('categoria_produtividade')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${groupBy === 'categoria_produtividade'
                ? 'bg-amber-600 text-white shadow-2xs font-bold'
                : 'hover:bg-amber-100 text-amber-800'
                }`}
            >
              Por Categoria Produtividade
            </button>
          </div>

          {/* Tabs para alternar entre Todos / Pedidos / Peças / Cubagem */}
          <div className="inline-flex p-1 bg-slate-100 rounded-xl text-xs font-semibold text-slate-600">
            <button
              onClick={() => setSelectedSection('all')}
              className={`px-3 py-1.5 rounded-lg transition-all ${selectedSection === 'all'
                ? 'bg-white text-blue-700 shadow-2xs font-bold'
                : 'hover:text-slate-900'
                }`}
            >
              Todos
            </button>
            <button
              onClick={() => setSelectedSection('pedidos')}
              className={`px-3 py-1.5 rounded-lg transition-all ${selectedSection === 'pedidos'
                ? 'bg-white text-blue-700 shadow-2xs font-bold'
                : 'hover:text-slate-900'
                }`}
            >
              Pedidos TT
            </button>
            <button
              onClick={() => setSelectedSection('pecas')}
              className={`px-3 py-1.5 rounded-lg transition-all ${selectedSection === 'pecas'
                ? 'bg-white text-blue-700 shadow-2xs font-bold'
                : 'hover:text-slate-900'
                }`}
            >
              Peças TT
            </button>
            <button
              onClick={() => setSelectedSection('cubagem')}
              className={`px-3 py-1.5 rounded-lg transition-all ${selectedSection === 'cubagem'
                ? 'bg-white text-blue-700 shadow-2xs font-bold'
                : 'hover:text-slate-900'
                }`}
            >
              Cubagem TT
            </button>
          </div>

          {/* Busca de Modal ou Categoria */}
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchModal}
              onChange={(e) => setSearchModal(e.target.value)}
              placeholder={groupBy === 'categoria_produtividade' ? 'Buscar categoria...' : 'Buscar modal...'}
              className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 w-36 sm:w-44"
            />
          </div>

          {/* Botão Minimizar / Expandir Conteúdo */}
          <button
            onClick={() => setIsContentMinimized(!isContentMinimized)}
            title={isContentMinimized ? 'Expandir linhas detalhadas de modais' : 'Minimizar linhas detalhadas e mostrar apenas Totais e Aderência'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold shadow-2xs transition-all cursor-pointer ${isContentMinimized
              ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
              : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
          >
            {isContentMinimized ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            <span>{isContentMinimized ? 'Expandir Linhas' : 'Minimizar Conteúdo'}</span>
          </button>

          {/* Botão Exportar CSV */}
          <button
            onClick={handleExportCSV}
            title="Exportar dados para planilha CSV"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold shadow-2xs transition-colors"
          >
            <Download size={13} />
            <span>Exportar CSV</span>
          </button>
        </div>
      </div>

      {/* Cards de Indicadores Superiores (se fornecidos) */}
      {cardsContent && (
        <div className="w-full">
          {cardsContent}
        </div>
      )}

      {/* =========================================================================
          TABELA MATRIZ COM LINHAS DE ADERÊNCIA INTEGRADA
          ========================================================================= */}
      <div className="relative border border-slate-200 rounded-xl overflow-hidden shadow-2xs bg-white">
        <div className="overflow-x-auto max-h-[650px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-[11px] font-sans">
            {/* Cabeçalho da Tabela */}
            <thead className="sticky top-0 z-30 bg-[#e0f2fe] border-b border-sky-300">
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 z-40 bg-[#e0f2fe] px-3 py-1.5 font-bold text-slate-800 border-r border-sky-200 min-w-[190px] w-[190px] shadow-[2px_0_4px_rgba(0,0,0,0.03)]"
                >
                  <div className="flex items-center justify-between">
                    <span>Data / Indicador</span>
                  </div>
                </th>

                {activeFilteredDays.map((d) => {
                  const dt = new Date(ano, mes - 1, d.day)
                  const isWeekend = dt.getDay() === 0 || dt.getDay() === 6
                  return (
                    <th
                      key={d.dayStr}
                      scope="col"
                      className={`px-1.5 py-1 text-center font-normal min-w-[38px] border-r border-sky-200/80 ${isWeekend ? 'bg-sky-200/50' : ''
                        }`}
                    >
                      <div className="flex flex-col items-center leading-tight">
                        <span className="italic text-[10px] text-slate-600 font-semibold">{d.weekdayLetter}</span>
                        <span className="font-bold text-[11px] text-slate-900 mt-0.5">{d.day}</span>
                      </div>
                    </th>
                  )
                })}

                <th
                  scope="col"
                  className="bg-[#e0f2fe] px-2 py-2 text-right font-bold text-slate-900 min-w-[70px] border-r border-sky-300 shadow-[-2px_0_4px_rgba(0,0,0,0.01)]"
                >
                  Média
                </th>

                <th
                  scope="col"
                  className="sticky right-0 z-40 bg-[#e0f2fe] px-3 py-2 text-right font-bold text-slate-900 min-w-[90px] border-l border-sky-300 shadow-[-2px_0_4px_rgba(0,0,0,0.03)]"
                >
                  Total Geral
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100">
              {/* ===============================================================
                  BLOCO 1: PEDIDOS TT
                  =============================================================== */}
              {(selectedSection === 'all' || selectedSection === 'pedidos') && (
                <>
                  {!isContentMinimized && filteredModals.map((modalName) => {
                    const rowData = matrix.data.pedidos[modalName] || { total: 0 }
                    const dynamicTotal = getRowTotal(rowData)
                    const dynamicAvg = getRowAverage(rowData)
                    return (
                      <tr key={`ped-${modalName}`} className="hover:bg-blue-50/40 transition-colors">
                        <td className="sticky left-0 z-20 bg-white hover:bg-inherit px-3 py-1.5 font-medium text-slate-700 border-r border-slate-200 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.02)]">
                          {cleanModalName(modalName)}
                        </td>
                        {activeFilteredDays.map((d) => {
                          const val = rowData[d.dayStr] || 0
                          const isZero = val === 0
                          return (
                            <td
                              key={`ped-${modalName}-${d.dayStr}`}
                              className={`px-1.5 py-1.5 text-center font-mono text-[12px] border-r border-slate-100 ${isZero ? 'text-slate-400 italic' : 'text-slate-800'
                                }`}
                            >
                              {formatNum(val)}
                            </td>
                          )
                        })}
                        <td className="px-2 py-1.5 text-right font-mono text-[12px] font-semibold text-slate-700 border-r border-slate-200 bg-slate-50/50">
                          {formatNum(dynamicAvg)}
                        </td>
                        <td className="sticky right-0 z-20 bg-white hover:bg-inherit px-3 py-1.5 text-right font-mono font-semibold text-slate-900 border-l border-slate-200 text-[12px] shadow-[-2px_0_4px_rgba(0,0,0,0.02)]">
                          {formatNum(dynamicTotal)}
                        </td>
                      </tr>
                    )
                  })}

                  {/* Linha de Totalização: Pedidos TT (Planejado PMT) */}
                  <tr className="bg-[#e0f2fe]/90 border-y-2 border-sky-300 font-bold">
                    <td className="sticky left-0 z-20 bg-[#e0f2fe] px-3 py-2 font-bold text-blue-900 border-r border-sky-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] text-xs">
                      Pedidos TT (PMT Planejado)
                    </td>
                    {activeFilteredDays.map((d) => (
                      <td
                        key={`ped-tt-${d.dayStr}`}
                        className="px-1.5 py-2 text-center font-mono font-bold text-blue-900 border-r border-sky-200 text-[13px]"
                      >
                        {formatNum(matrix.totals.pedidos[d.dayStr])}
                      </td>
                    ))}
                    <td className="px-2 py-2 text-right font-mono font-bold text-blue-900 border-r border-sky-300 text-[13px] bg-[#e0f2fe]">
                      {formatNum(getRowAverage(matrix.totals.pedidos))}
                    </td>
                    <td className="sticky right-0 z-20 bg-[#e0f2fe] px-3 py-2 text-right font-mono font-bold text-blue-900 border-l border-sky-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)]">
                      {formatNum(getRowTotal(matrix.totals.pedidos))}
                    </td>
                  </tr>

                  {/* LINHAS DE ADERÊNCIA: LIBERADO, % ADERÊNCIA, FATURADO, CAPACIDADE, % FAT X CAP */}
                  {renderAderenciaRows('pedidos', 'Pedidos')}

                  {/* Espaçador visual se 'all' estiver ativo */}
                  {selectedSection === 'all' && (
                    <tr className="bg-slate-100/50 h-3">
                      <td colSpan={activeFilteredDays.length + 3} className="p-0 border-y border-slate-200"></td>
                    </tr>
                  )}
                </>
              )}

              {/* ===============================================================
                  BLOCO 2: PEÇAS TT
                  =============================================================== */}
              {(selectedSection === 'all' || selectedSection === 'pecas') && (
                <>
                  {!isContentMinimized && filteredModals.map((modalName) => {
                    const rowData = matrix.data.pecas[modalName] || { total: 0 }
                    const dynamicTotal = getRowTotal(rowData)
                    const dynamicAvg = getRowAverage(rowData)
                    return (
                      <tr key={`pec-${modalName}`} className="hover:bg-blue-50/40 transition-colors">
                        <td className="sticky left-0 z-20 bg-white hover:bg-inherit px-3 py-1.5 font-medium text-slate-700 border-r border-slate-200 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.02)] text-xs">
                          {cleanModalName(modalName)}
                        </td>
                        {activeFilteredDays.map((d) => {
                          const val = rowData[d.dayStr] || 0
                          const isZero = val === 0
                          return (
                            <td
                              key={`pec-${modalName}-${d.dayStr}`}
                              className={`px-1.5 py-1.5 text-center font-mono text-[12px] border-r border-slate-100 ${isZero ? 'text-slate-400 italic' : 'text-slate-800'
                                }`}
                            >
                              {formatNum(val)}
                            </td>
                          )
                        })}
                        <td className="px-2 py-1.5 text-right font-mono text-[12px] font-semibold text-slate-700 border-r border-slate-200 bg-slate-50/50">
                          {formatNum(dynamicAvg)}
                        </td>
                        <td className="sticky right-0 z-20 bg-white hover:bg-inherit px-3 py-1.5 text-right font-mono font-semibold text-slate-900 border-l border-slate-200 text-[12px] shadow-[-2px_0_4px_rgba(0,0,0,0.02)]">
                          {formatNum(dynamicTotal)}
                        </td>
                      </tr>
                    )
                  })}

                  {/* Linha de Totalização: Peças TT (Planejado PMT) */}
                  <tr className="bg-[#e0f2fe]/90 border-y-2 border-sky-300 font-bold">
                    <td className="sticky left-0 z-20 bg-[#e0f2fe] px-3 py-2 font-bold text-blue-900 border-r border-sky-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] text-xs">
                      Peças TT (PMT Planejado)
                    </td>
                    {activeFilteredDays.map((d) => (
                      <td
                        key={`pec-tt-${d.dayStr}`}
                        className="px-1.5 py-2 text-center font-mono font-bold text-blue-900 border-r border-sky-200 text-[13px]"
                      >
                        {formatNum(matrix.totals.pecas[d.dayStr])}
                      </td>
                    ))}
                    <td className="px-2 py-2 text-right font-mono font-bold text-blue-900 border-r border-sky-300 text-[13px] bg-[#e0f2fe]">
                      {formatNum(getRowAverage(matrix.totals.pecas))}
                    </td>
                    <td className="sticky right-0 z-20 bg-[#e0f2fe] px-3 py-2 text-right font-mono font-bold text-blue-900 border-l border-sky-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)]">
                      {formatNum(getRowTotal(matrix.totals.pecas))}
                    </td>
                  </tr>

                  {/* LINHAS DE ADERÊNCIA: LIBERADO, % ADERÊNCIA, FATURADO, CAPACIDADE, % FAT X CAP */}
                  {renderAderenciaRows('pecas', 'Peças')}

                  {/* Espaçador visual se 'all' estiver ativo */}
                  {selectedSection === 'all' && (
                    <tr className="bg-slate-100/50 h-3">
                      <td colSpan={activeFilteredDays.length + 3} className="p-0 border-y border-slate-200"></td>
                    </tr>
                  )}
                </>
              )}

              {/* ===============================================================
                  BLOCO 3: CUBAGEM TT
                  =============================================================== */}
              {(selectedSection === 'all' || selectedSection === 'cubagem') && (
                <>
                  {!isContentMinimized && filteredModals.map((modalName) => {
                    const rowData = matrix.data.cubagem[modalName] || { total: 0 }
                    const dynamicTotal = getRowTotal(rowData)
                    const dynamicAvg = getRowAverage(rowData)
                    return (
                      <tr key={`cub-${modalName}`} className="hover:bg-blue-50/40 transition-colors">
                        <td className="sticky left-0 z-20 bg-white hover:bg-inherit px-3 py-1.5 font-medium text-slate-700 border-r border-slate-200 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.02)] text-xs">
                          {cleanModalName(modalName)}
                        </td>
                        {activeFilteredDays.map((d) => {
                          const val = rowData[d.dayStr] || 0
                          const isZero = val === 0
                          return (
                            <td
                              key={`cub-${modalName}-${d.dayStr}`}
                              className={`px-1.5 py-1.5 text-center font-mono text-[12px] border-r border-slate-100 ${isZero ? 'text-slate-400 italic' : 'text-slate-800'
                                }`}
                            >
                              {formatNum(val)}
                            </td>
                          )
                        })}
                        <td className="px-2 py-1.5 text-right font-mono text-[12px] font-semibold text-slate-700 border-r border-slate-200 bg-slate-50/50">
                          {formatNum(dynamicAvg)}
                        </td>
                        <td className="sticky right-0 z-20 bg-white hover:bg-inherit px-3 py-1.5 text-right font-mono font-semibold text-slate-900 border-l border-slate-200 text-[12px] shadow-[-2px_0_4px_rgba(0,0,0,0.02)]">
                          {formatNum(dynamicTotal)}
                        </td>
                      </tr>
                    )
                  })}

                  {/* Linha de Totalização: Cubagem TT (Planejado PMT) */}
                  <tr className="bg-[#e0f2fe]/90 border-y-2 border-sky-300 font-bold">
                    <td className="sticky left-0 z-20 bg-[#e0f2fe] px-3 py-2 font-bold text-blue-900 border-r border-sky-300 whitespace-nowrap shadow-[2px_0_4px_rgba(0,0,0,0.03)] text-xs">
                      Cubagem TT (PMT Planejado)
                    </td>
                    {activeFilteredDays.map((d) => (
                      <td
                        key={`cub-tt-${d.dayStr}`}
                        className="px-1.5 py-2 text-center font-mono font-bold text-blue-900 border-r border-sky-200 text-[13px]"
                      >
                        {formatNum(matrix.totals.cubagem[d.dayStr])}
                      </td>
                    ))}
                    <td className="px-2 py-2 text-right font-mono font-bold text-blue-900 border-r border-sky-300 text-[13px] bg-[#e0f2fe]">
                      {formatNum(getRowAverage(matrix.totals.cubagem))}
                    </td>
                    <td className="sticky right-0 z-20 bg-[#e0f2fe] px-3 py-2 text-right font-mono font-bold text-blue-900 border-l border-sky-300 text-[13px] shadow-[-2px_0_4px_rgba(0,0,0,0.03)]">
                      {formatNum(getRowTotal(matrix.totals.cubagem))}
                    </td>
                  </tr>

                  {/* LINHAS DE ADERÊNCIA: LIBERADO, % ADERÊNCIA, FATURADO, CAPACIDADE, % FAT X CAP */}
                  {renderAderenciaRows('cubagem', 'Cubagem')}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer com Resumo e Legenda */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs text-slate-500 gap-2 pt-1 px-1">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#e0f2fe] border border-sky-300"></span>
            <span>Planejado PMT</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-100 border border-emerald-300"></span>
            <span>Liberado & % Aderência</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-100 border border-amber-300"></span>
            <span>Faturado</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-indigo-100 border border-indigo-300"></span>
            <span>Capacidade & % Fat x Cap</span>
          </span>
        </div>
        <div className="text-right text-[11px] font-mono text-slate-400">
          Base: CD {cd} • {mes.toString().padStart(2, '0')}/{ano} • Sincronizado no Banco
        </div>
      </div>

      {/* =========================================================================
          MODAL DE IMPORTAÇÃO DE PLANILHAS (LIBERAÇÃO / FATURAMENTO)
          ========================================================================= */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <UploadCloud size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-800">
                    Importar Planilhas de Aderência
                  </h3>
                  <p className="text-xs text-slate-500">
                    Atualize os dados de Liberação e Faturamento para o mês {mes.toString().padStart(2, '0')}/{ano}
                  </p>
                </div>
              </div>
              <button
                onClick={() => { setIsUploadModalOpen(false); setUploadFeedback(null); }}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {uploadFeedback && (
              <div className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${uploadFeedback.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'
                }`}>
                <CheckCircle2 size={16} />
                <span>{uploadFeedback.text}</span>
              </div>
            )}

            <div className="space-y-4">
              {/* Card Upload Liberação */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    <h4 className="text-xs font-bold text-slate-800">Planilha de Liberação</h4>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Arquivo: <strong>Carteira CDs_Extração Dados_Tabela_Liberado.xlsx</strong>
                  </p>
                </div>
                <label className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-xs transition-colors shrink-0">
                  <span>Selecionar</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => handleFileUpload(e, 'liberado')}
                    className="hidden"
                    disabled={isProcessingFile}
                  />
                </label>
              </div>

              {/* Card Upload Faturamento */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    <h4 className="text-xs font-bold text-slate-800">Planilha de Faturamento</h4>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Arquivo: <strong>Carteira CDs_Extração Dados_Tabela_Faturado.xlsx</strong>
                  </p>
                </div>
                <label className="px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white cursor-pointer shadow-xs transition-colors shrink-0">
                  <span>Selecionar</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => handleFileUpload(e, 'faturado')}
                    className="hidden"
                    disabled={isProcessingFile}
                  />
                </label>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
              <span>* O sistema calcula os totais diários automaticamente para todas as visões.</span>
              <button
                onClick={() => { setIsUploadModalOpen(false); setUploadFeedback(null); }}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

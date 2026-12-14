import React, { useState, useEffect, useMemo } from 'react'
import {
  Search,
  ExternalLink,
  Package,
  Truck,
  MapPin,
  Clock,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  User,
  Mail,
  Phone,
  FileText,
  Building2,
  Calendar,
  Eye,
  EyeOff,
  Loader2,
  History,
  RefreshCw,
  ShoppingBag,
  Tag,
  X,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
} from 'lucide-react'
import {
  querySanOrder,
  parseSanQueries,
  type SanOrderRecord,
  type SanSubOrder,
  type SanTimelineEvent,
  type SanPhone,
  type SanAddress,
} from '../lib/sanService'

const RECENT_STORAGE_KEY = 'magalog_san_recent_queries_v1'
const HIDE_PII_STORAGE_KEY = 'magalog_san_hide_pii_v1'

function buildCarrierChargeText(order: SanOrderRecord, sub: SanSubOrder): string {
  const customer = order.customer || {}
  const shipping = sub.shipping || {}
  const recipient = shipping.recipient || {}
  const deadline = shipping.deadline || {}
  const carriers = shipping.carriers || []
  const currentCarrier = carriers.find(c => c.current) || carriers[carriers.length - 1]
  const billingCd = shipping.branch?.billing?.id
  const departureCd = shipping.branch?.departure?.id
  const addr = recipient.address
  const addrParts = [
    [addr?.street, addr?.number].filter(Boolean).join(', '),
    addr?.complement,
    addr?.district,
    [addr?.city, addr?.state].filter(Boolean).join(' - '),
  ].filter(Boolean)
  const recipientPhones = (recipient.phones && recipient.phones.length > 0 ? recipient.phones : customer.phones || [])
    .map(p => formatPhone(p))
    .filter(Boolean)
    .join(' / ')
  const lastEventText =
    typeof sub.lastEvent === 'string'
      ? sub.lastEvent
      : sub.lastEvent?.description || sub.status?.description || ''

  const lines: string[] = [
    `*Pacote:* ${sub.id}`,
    `*Transportadora:* ${currentCarrier?.name || '—'}${shipping.service?.name ? ` (${shipping.service.name})` : ''}`,
    `*Cliente:* ${recipient.name || customer.name || '—'}`,
  ]
  if (addrParts.length > 0) lines.push(`*Endereço:* ${addrParts.join(' - ')}`)
  if (addr?.zipcode) lines.push(`*CEP:* ${addr.zipcode}`)
  if (recipientPhones) lines.push(`*Tel:* ${recipientPhones}`)
  lines.push(
    `*Prev. Entrega:* ${deadline.date || '—'}${deadline.deliveredAt ? ` (Entregue: ${formatDateTimeBR(deadline.deliveredAt)})` : ''} | *Prazo:* ${formatWorkday(deadline.workday)}`
  )
  lines.push(`*CD Fatur.:* ${billingCd ?? '—'} | *CD Entrega:* ${departureCd ?? '—'}`)
  if (lastEventText) lines.push(`*Status:* ${lastEventText}`)
  return lines.join('\n')
}

function formatCurrencyBR(value?: number | string | null): string {
  if (value === null || value === undefined || value === '') return '—'
  const num = Number(value)
  if (isNaN(num)) return String(value)
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function formatDateTimeBR(raw?: string | null): string {
  if (!raw) return '—'
  if (/^\d{2}\/\d{2}\/\d{4}/.test(raw)) return raw
  const d = new Date(raw)
  if (isNaN(d.getTime())) return raw
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}

function formatCpf(cpf?: string | null): string {
  if (!cpf) return '—'
  const d = String(cpf).replace(/\D/g, '')
  if (d.length !== 11) return cpf
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
}

function formatPhone(p?: SanPhone | null): string {
  if (!p) return ''
  const ddd = p.ddd ? `(${p.ddd}) ` : ''
  return `${ddd}${p.number || ''}`.trim()
}

function formatAddressLines(addr?: SanAddress | null): string[] {
  if (!addr) return []
  const lines: string[] = []
  const l1 = [addr.street, addr.number].filter(Boolean).join(', ')
  if (l1) lines.push(l1)
  const l2 = [addr.complement, addr.district, [addr.city, addr.state].filter(Boolean).join(' - ')].filter(Boolean).join(', ')
  if (l2) lines.push(l2)
  if (addr.zipcode) lines.push(`CEP: ${addr.zipcode}`)
  if (addr.reference) lines.push(`Ref.: ${addr.reference}`)
  return lines
}

function formatWorkday(workday?: number | string | null): string {
  if (workday === null || workday === undefined || workday === '') return '—'
  const n = Number(workday)
  if (isNaN(n)) return String(workday)
  return n === 1 ? '1 dia útil' : `${n} dias úteis`
}

function extractNfeNumberAndSeries(inv: { number?: string | number; series?: string | number; key?: string; accessKey?: string }): { number: string; series: string } {
  let num = inv.number ? String(inv.number) : ''
  let ser = inv.series ? String(inv.series) : ''
  const key = String(inv.accessKey || inv.key || '').replace(/\D/g, '')
  if (key.length === 44) {
    if (!ser) ser = String(Number(key.slice(22, 25)))
    if (!num) num = String(Number(key.slice(25, 34)))
  }
  return { number: num || '—', series: ser }
}

function parseAttributes(attrs?: Array<{ name?: string; label?: string; value?: string }> | Record<string, any>): string[] {
  if (!attrs) return []
  if (Array.isArray(attrs)) {
    return attrs
      .map(a => {
        if (!a) return ''
        if (typeof a === 'string') return a
        const val = a.value || a.label || ''
        return val ? String(val) : ''
      })
      .filter(Boolean)
  }
  if (typeof attrs === 'object') {
    return Object.values(attrs)
      .filter(v => typeof v === 'string' || typeof v === 'number')
      .map(String)
  }
  return []
}

export const SanTab: React.FC = () => {
  const [queryInput, setQueryInput] = useState('')
  const [searchType, setSearchType] = useState<'auto' | 'suborder' | 'order' | 'cpf'>('auto')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [records, setRecords] = useState<SanOrderRecord[]>([])
  const [notFoundList, setNotFoundList] = useState<string[]>([])
  const [lastQuery, setLastQuery] = useState<string>('')
  const [source, setSource] = useState<'local' | 'sentinel' | undefined>(undefined)
  const [showPrivateEvents, setShowPrivateEvents] = useState<Record<string, boolean>>({})
  const [collapsedPackages, setCollapsedPackages] = useState<Record<string, boolean>>({})
  const [hideCustomerPii, setHideCustomerPii] = useState<boolean>(() => {
    try {
      return localStorage.getItem(HIDE_PII_STORAGE_KEY) === 'true'
    } catch {
      return false
    }
  })
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [recentQueries, setRecentQueries] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(RECENT_STORAGE_KEY)
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentQueries.slice(0, 10)))
    } catch {}
  }, [recentQueries])

  useEffect(() => {
    try {
      localStorage.setItem(HIDE_PII_STORAGE_KEY, String(hideCustomerPii))
    } catch {}
  }, [hideCustomerPii])

  const parsedInputTokens = useMemo(() => parseSanQueries(queryInput), [queryInput])

  const handleCopy = (text: string, key: string) => {
    if (!text) return
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 1800)
    })
  }

  const executeSearch = async (overrideQuery?: string) => {
    const raw = (overrideQuery ?? queryInput).trim()
    const tokens = parseSanQueries(raw)
    if (tokens.length === 0) return
    if (overrideQuery !== undefined) setQueryInput(raw)

    setLoading(true)
    setError(null)
    setNotFoundList([])
    setLastQuery(raw)

    const res = await querySanOrder(raw, searchType)
    setLoading(false)

    if (!res.success) {
      setError(res.error || 'Erro ao consultar o pedido no San Diego.')
      setRecords([])
      return
    }

    setRecords(res.records || [])
    setNotFoundList(res.not_found || [])
    setSource(res.source)
    setRecentQueries(prev => {
      const next = [...tokens.slice(0, 4), ...prev.filter(x => !tokens.includes(x))]
      return next.slice(0, 10)
    })

    if (!res.records || res.records.length === 0) {
      setError(`Nenhum pedido encontrado no San Diego para: ${tokens.join(', ')}.`)
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    executeSearch()
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      executeSearch()
    }
  }

  const removeRecent = (q: string) => {
    setRecentQueries(prev => prev.filter(x => x !== q))
  }

  // Lista plana de pacotes para contagem e navegação rápida
  const flatPackages = useMemo(() => {
    const list: Array<{ order: SanOrderRecord; sub: SanSubOrder }> = []
    for (const order of records) {
      for (const sub of order.subOrders || []) {
        list.push({ order, sub })
      }
    }
    return list
  }, [records])

  const allCollapsed = useMemo(
    () => flatPackages.length > 0 && flatPackages.every(({ order, sub }) => !!collapsedPackages[`${order.id}_${sub.id}`]),
    [flatPackages, collapsedPackages]
  )

  const toggleCollapsePackage = (key: string) => {
    setCollapsedPackages(prev => ({ ...prev, [key]: !prev[key] }))
  }

  const toggleCollapseAll = () => {
    const nextState = !allCollapsed
    const map: Record<string, boolean> = {}
    for (const { order, sub } of flatPackages) {
      map[`${order.id}_${sub.id}`] = nextState
    }
    setCollapsedPackages(map)
  }

  return (
    <div className="max-w-6xl mx-auto space-y-3.5">
      {/* BARRA DE BUSCA SAN DIEGO (SUPORTA 1 OU VÁRIOS PEDIDOS) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-3.5 sm:p-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-linear-to-br from-[#0086ff] to-blue-700 text-white flex items-center justify-center shadow-sm shrink-0">
              <Package size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 tracking-tight">
                  SAN — Consulta de Pedidos San Diego
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                  Ao Vivo
                </span>
                {source && (
                  <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {source === 'local' ? 'Servidor Local' : 'Sentinela Corporativo'}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Consulte um ou vários pacotes/pedidos ao mesmo tempo (separe por espaço, vírgula ou cole uma lista do Excel).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
            <button
              type="button"
              onClick={() => setHideCustomerPii(prev => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                hideCustomerPii
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
              title="Ocultar/exibir CPF, Código, Telefone e E-mail do cliente"
            >
              {hideCustomerPii ? <EyeOff size={12} /> : <Eye size={12} />}
              {hideCustomerPii ? 'Dados cliente ocultos' : 'Ocultar dados cliente'}
            </button>

            {flatPackages.length === 1 && (
              <a
                href={`https://sandiego.magazineluiza.com.br/pedidos?id=${encodeURIComponent(flatPackages[0].sub.id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors"
              >
                <ExternalLink size={12} />
                Abrir no San Diego
              </a>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-start gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-3 text-slate-400 pointer-events-none" />
            <textarea
              rows={parsedInputTokens.length > 3 ? 2 : 1}
              value={queryInput}
              onChange={e => setQueryInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Digite 1 ou vários Pacotes / Pedidos / CPFs (ex: 1195137236, 1193527911 ou cole várias linhas)..."
              className="w-full pl-9 pr-24 py-2 text-xs sm:text-sm font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all resize-none leading-5"
            />
            <div className="absolute right-2.5 top-2 flex items-center gap-1.5">
              {parsedInputTokens.length > 1 && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-100 text-blue-700 border border-blue-200">
                  {parsedInputTokens.length} itens
                </span>
              )}
              {queryInput && (
                <button
                  type="button"
                  onClick={() => setQueryInput('')}
                  className="p-0.5 rounded text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Limpar"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <select
            value={searchType}
            onChange={e => setSearchType(e.target.value as any)}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-500 h-[38px]"
            title="Tipo de busca"
          >
            <option value="auto">Automático</option>
            <option value="suborder">Nº Pacote</option>
            <option value="order">Pedido Cliente</option>
            <option value="cpf">CPF</option>
          </select>

          <button
            type="submit"
            disabled={loading || parsedInputTokens.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 h-[38px] rounded-xl text-xs sm:text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-xs transition-all cursor-pointer shrink-0"
          >
            {loading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
            {loading
              ? parsedInputTokens.length > 1
                ? `Consultando (${parsedInputTokens.length})...`
                : 'Consultando...'
              : parsedInputTokens.length > 1
              ? `Consultar (${parsedInputTokens.length})`
              : 'Consultar'}
          </button>
        </form>

        {/* Buscas recentes */}
        {recentQueries.length > 0 && (
          <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 mr-0.5">
              <History size={11} />
              Recentes:
            </span>
            {recentQueries.map(q => (
              <span
                key={q}
                className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200/80 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => executeSearch(q)}
                  className="cursor-pointer font-mono"
                >
                  {q}
                </button>
                <button
                  type="button"
                  onClick={() => removeRecent(q)}
                  className="p-0.5 rounded-full hover:bg-slate-200/80 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Remover"
                >
                  <X size={9} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* ERRO */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 flex items-start gap-2.5">
          <AlertCircle size={16} className="text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs text-red-800">
            <div className="font-bold">Não foi possível retornar o pedido</div>
            <div className="text-red-700 mt-0.5">{error}</div>
          </div>
        </div>
      )}

      {/* AVISO DE NÃO ENCONTRADOS EM CONSULTA MÚLTIPLA */}
      {!loading && notFoundList.length > 0 && records.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-xs text-amber-900">
          <AlertTriangle size={15} className="text-amber-600 shrink-0" />
          <span>
            <strong>Não encontrado(s) ({notFoundList.length}):</strong>{' '}
            <span className="font-mono">{notFoundList.join(', ')}</span>
          </span>
        </div>
      )}

      {/* LOADING */}
      {loading && (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 flex flex-col items-center justify-center text-center gap-2.5">
          <Loader2 size={28} className="text-blue-600 animate-spin" />
          <div className="text-sm font-bold text-slate-800">
            Consultando {parsedInputTokens.length > 1 ? `${parsedInputTokens.length} pedidos` : 'pedido'} no San Diego...
          </div>
          <div className="text-xs text-slate-500">Buscando cliente, linha do tempo e dados logísticos em tempo real.</div>
        </div>
      )}

      {/* ESTADO INICIAL VAZIO */}
      {!loading && !error && records.length === 0 && (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 flex flex-col items-center justify-center text-center gap-2.5">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
            <Search size={22} />
          </div>
          <div className="max-w-md">
            <h3 className="text-sm font-bold text-slate-800">Informe um ou mais Pacotes / Pedidos para consultar</h3>
            <p className="text-xs text-slate-500 mt-1">
              Exemplo: <span className="font-mono font-bold text-slate-700">1195120237, 1195137236</span> — ou cole uma coluna de pedidos direto do Excel e pressione <strong>Enter</strong>.
            </p>
          </div>
        </div>
      )}

      {/* BARRA RESUMO QUANDO HÁ MÚLTIPLOS PACOTES */}
      {!loading && flatPackages.length > 1 && (
        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-extrabold text-slate-700">
              {flatPackages.length} pacotes encontrados:
            </span>
            {flatPackages.map(({ sub }) => (
              <a
                key={`jump_${sub.id}`}
                href={`#san-pkg-${sub.id}`}
                className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-slate-100 hover:bg-blue-100 text-slate-700 hover:text-blue-800 border border-slate-200 transition-colors"
              >
                #{sub.id}
              </a>
            ))}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={toggleCollapseAll}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300 transition-colors cursor-pointer"
              title={allCollapsed ? 'Expandir todos os pacotes' : 'Recolher todos os pacotes'}
            >
              <ChevronsUpDown size={12} />
              {allCollapsed ? 'Expandir todos' : 'Recolher todos'}
            </button>
            <button
              type="button"
              onClick={() => {
                const allText = flatPackages
                  .map(({ order, sub }) => buildCarrierChargeText(order, sub))
                  .join('\n\n────────────────────\n\n')
                handleCopy(allText, 'copy_all_charge')
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                copiedKey === 'copy_all_charge'
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200'
              }`}
              title="Copiar todos os pacotes formatados para enviar no grupo dos transportadores"
            >
              {copiedKey === 'copy_all_charge' ? <Check size={12} /> : <Copy size={12} />}
              {copiedKey === 'copy_all_charge'
                ? 'Todos copiados!'
                : `Copiar Todos p/ Cobrança (${flatPackages.length})`}
            </button>
            <button
              type="button"
              onClick={() => executeSearch(lastQuery)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
            >
              <RefreshCw size={12} />
              Atualizar todos
            </button>
          </div>
        </div>
      )}

      {/* CARDS COMPACTOS E AGRUPADOS POR PACOTE */}
      {!loading && flatPackages.length > 0 && (
        <div className="space-y-4">
          {flatPackages.map(({ order, sub }) => {
            const customer = order.customer || {}
            const phones = customer.phones || []
            const subKey = `${order.id}_${sub.id}`
            const isCollapsed = !!collapsedPackages[subKey]
            const isPrivateVisible = !!showPrivateEvents[subKey]
            const timelineAll: SanTimelineEvent[] = sub.events?.timeline || []
            const privateCount = timelineAll.filter(ev => ev.status === 'private').length
            const visibleTimeline = isPrivateVisible
              ? timelineAll
              : timelineAll.filter(ev => ev.status !== 'private')

            const shipping = sub.shipping || {}
            const recipient = shipping.recipient || {}
            const deadline = shipping.deadline || {}
            const carriers = shipping.carriers || []
            const currentCarrier = carriers.find(c => c.current) || carriers[carriers.length - 1]
            const billingCd = shipping.branch?.billing?.id
            const departureCd = shipping.branch?.departure?.id
            const recipientLines = formatAddressLines(recipient.address)
            const billingLines = formatAddressLines(order.billingAddress || customer.address || recipient.address)
            const invoices = sub.invoices || []
            const returnExchanges = sub.returnExchanges || []

            const lastEventText =
              typeof sub.lastEvent === 'string'
                ? sub.lastEvent
                : sub.lastEvent?.description || sub.status?.description || ''

            const isDelivered =
              lastEventText.toLowerCase().includes('entregue') ||
              timelineAll.some(ev => ev.status === 'finisher')

            return (
              <div
                id={`san-pkg-${sub.id}`}
                key={subKey}
                className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
              >
                {/* TOPO UNIFICADO: PACOTE + PEDIDO + CLIENTE + STATUS */}
                <div className={`bg-slate-50 px-4 py-2.5 flex flex-col gap-2 ${isCollapsed ? '' : 'border-b border-slate-200'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 flex-wrap text-xs">
                      <button
                        type="button"
                        onClick={() => toggleCollapsePackage(subKey)}
                        className="p-1 rounded-lg bg-white hover:bg-slate-200/80 text-slate-600 hover:text-slate-900 border border-slate-200 transition-colors cursor-pointer"
                        title={isCollapsed ? 'Expandir detalhes do pacote' : 'Recolher detalhes do pacote'}
                      >
                        {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleCollapsePackage(subKey)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold tracking-wide cursor-pointer transition-colors"
                        title={isCollapsed ? 'Clique para expandir os dados' : 'Clique para recolher os dados'}
                      >
                        <Package size={12} />
                        Pacote {sub.id}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy(String(sub.id), `pkg_${sub.id}`)}
                        className="p-1 rounded hover:bg-slate-200/80 text-slate-400 hover:text-slate-700 cursor-pointer"
                        title="Copiar número do pacote"
                      >
                        {copiedKey === `pkg_${sub.id}` ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                      </button>

                      <span className="text-slate-300">|</span>

                      <div className="flex items-center gap-1">
                        <span className="text-slate-500">Pedido:</span>
                        <span className="font-mono font-bold text-slate-900">{order.id}</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(String(order.id), `ord_${order.id}`)}
                          className="p-0.5 rounded hover:bg-slate-200/80 text-slate-400 hover:text-slate-700 cursor-pointer"
                          title="Copiar número do pedido"
                        >
                          {copiedKey === `ord_${order.id}` ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                        </button>
                      </div>

                      <div className="flex items-center gap-1 text-slate-600">
                        <Calendar size={12} className="text-slate-400" />
                        <strong className="text-slate-800">{formatDateTimeBR(order.createdAt)}</strong>
                      </div>

                      {order.salesChannel?.description && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#0086ff] text-white">
                          {order.salesChannel.description}
                        </span>
                      )}
                      {sub.seller?.description && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
                          <ShoppingBag size={10} />
                          {sub.seller.description}
                        </span>
                      )}
                      {shipping.modality?.description && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                          <Tag size={10} />
                          {shipping.modality.description}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isCollapsed && (
                        <button
                          type="button"
                          onClick={() => handleCopy(buildCarrierChargeText(order, sub), `charge_${sub.id}`)}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                            copiedKey === `charge_${sub.id}`
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200'
                          }`}
                          title="Copiar dados para cobrar a transportadora"
                        >
                          {copiedKey === `charge_${sub.id}` ? <Check size={11} /> : <Copy size={11} />}
                          {copiedKey === `charge_${sub.id}` ? 'Copiado!' : 'Copiar p/ Cobrança'}
                        </button>
                      )}
                      {lastEventText && (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${
                            isDelivered
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}
                        >
                          {isDelivered ? <CheckCircle2 size={12} /> : <Clock size={12} />}
                          {lastEventText}
                        </span>
                      )}
                      <a
                        href={`https://sandiego.magazineluiza.com.br/pedidos?id=${encodeURIComponent(sub.id)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 border border-slate-200 bg-white transition-colors"
                        title="Abrir pacote no San Diego"
                      >
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>

                  {/* LINHA COMPACTA DO CLIENTE */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-1.5 border-t border-slate-200/70">
                    <span className="inline-flex items-center gap-1.5 font-extrabold text-[#0086ff]">
                      <User size={13} className="text-blue-500" />
                      {customer.name || 'Cliente não informado'}
                    </span>
                    {!hideCustomerPii ? (
                      <>
                        {customer.cpf && (
                          <span>
                            <strong className="text-slate-500">CPF:</strong> {formatCpf(customer.cpf)}
                          </span>
                        )}
                        {customer.integrationCode && (
                          <span>
                            <strong className="text-slate-500">Cód:</strong> {customer.integrationCode}
                          </span>
                        )}
                        {phones.length > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Phone size={11} className="text-slate-400" />
                            {phones.map(p => formatPhone(p)).filter(Boolean).join(' / ')}
                          </span>
                        )}
                        {customer.email && (
                          <span className="inline-flex items-center gap-1 truncate max-w-[260px]" title={customer.email}>
                            <Mail size={11} className="text-slate-400" />
                            {customer.email}
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] italic text-slate-400">
                        <EyeOff size={11} />
                        CPF, código, telefone e e-mail ocultos
                      </span>
                    )}
                  </div>
                </div>

                {/* CORPO DO PACOTE (RECOLHÍVEL) */}
                {!isCollapsed && (
                  <>
                {/* PRODUTOS (COMPACTO) */}
                <div className="px-4 py-2.5 border-b border-slate-200">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          <th className="py-1.5 pr-3">Produto</th>
                          <th className="py-1.5 px-2 text-right whitespace-nowrap">Preço</th>
                          <th className="py-1.5 px-2 text-right whitespace-nowrap">Frete</th>
                          <th className="py-1.5 px-2 text-center whitespace-nowrap">Qtd</th>
                          <th className="py-1.5 pl-2 text-right whitespace-nowrap">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {(sub.items || []).map((item, idx) => {
                          const prod = item.product || {}
                          const attrs = parseAttributes(prod.attributes)
                          return (
                            <tr key={`${prod.id || idx}`} className="align-middle">
                              <td className="py-2 pr-3">
                                <div className="flex items-center gap-2.5">
                                  {prod.imageUrl ? (
                                    <img
                                      src={prod.imageUrl}
                                      alt={prod.description || 'Produto'}
                                      className="w-10 h-10 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                                      <Package size={15} />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <div className="font-semibold text-[#0086ff] leading-tight">
                                      {prod.description || 'Produto sem descrição'}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                                      {prod.id && (
                                        <span className="font-mono">
                                          Cód: <strong className="text-slate-700">{prod.id}</strong>
                                        </span>
                                      )}
                                      {attrs.length > 0 && (
                                        <span className="text-slate-400">• {attrs.join(' · ')}</span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-2 px-2 text-right font-medium text-slate-700 whitespace-nowrap">
                                {formatCurrencyBR(prod.price ?? item.value)}
                              </td>
                              <td className="py-2 px-2 text-right font-medium text-slate-600 whitespace-nowrap">
                                {formatCurrencyBR(prod.freight ?? item.freight)}
                              </td>
                              <td className="py-2 px-2 text-center font-bold text-slate-800">
                                {item.quantity ?? 1}
                              </td>
                              <td className="py-2 pl-2 text-right font-extrabold text-slate-900 whitespace-nowrap">
                                {formatCurrencyBR(prod.total ?? item.total)}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* CORPO AGRUPADO LADO A LADO: TIMELINE (ESQ) + ENTREGA & LOGÍSTICA / NF (DIR) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
                  {/* ESQUERDA (5 cols): LINHA DO TEMPO */}
                  <div className="lg:col-span-5 p-4">
                    <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                      <div className="flex items-center gap-1.5">
                        <Truck size={14} className="text-[#0086ff]" />
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
                          Linha do Tempo
                        </h4>
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                          {visibleTimeline.length}
                        </span>
                      </div>

                      {privateCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setShowPrivateEvents(prev => ({ ...prev, [subKey]: !prev[subKey] }))
                          }
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all cursor-pointer ${
                            isPrivateVisible
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {isPrivateVisible ? <Eye size={11} /> : <EyeOff size={11} />}
                          Privados ({privateCount})
                        </button>
                      )}
                    </div>

                    {visibleTimeline.length === 0 ? (
                      <div className="text-xs text-slate-500 italic py-2">
                        Nenhum evento de entrega registrado.
                      </div>
                    ) : (
                      <div className="space-y-0">
                        {visibleTimeline.map((ev, i) => {
                          const isLast = i === visibleTimeline.length - 1
                          const isPrivate = ev.status === 'private'
                          const isFinisher = ev.status === 'finisher'
                          const dateLabel = ev.fullDate || ev.date || '—'
                          const descText = ev.description || ev.title || 'Evento'
                          const hasUrl = Boolean(ev.url)
                          const linkText = descText.toLowerCase().includes('nota fiscal')
                            ? 'Aqui está ela!'
                            : 'Acompanhe a entrega'

                          return (
                            <div key={`${ev.uuid || ev.id || i}`} className="flex items-stretch gap-2.5">
                              {/* Data/Hora */}
                              <div className="w-28 shrink-0 text-right pt-0.5 text-[10px] font-mono text-slate-500 leading-tight">
                                {dateLabel}
                              </div>

                              {/* Trilho + Bolinha */}
                              <div className="flex flex-col items-center shrink-0">
                                <div
                                  className={`w-3 h-3 rounded-full border-2 mt-0.5 shrink-0 ${
                                    isFinisher
                                      ? 'bg-emerald-500 border-emerald-600'
                                      : isPrivate
                                      ? 'bg-amber-100 border-amber-500'
                                      : 'bg-white border-[#0086ff]'
                                  }`}
                                />
                                {!isLast && (
                                  <div
                                    className={`w-0.5 flex-1 min-h-[18px] ${
                                      isPrivate ? 'bg-amber-300/70' : 'bg-[#0086ff]/60'
                                    }`}
                                  />
                                )}
                              </div>

                              {/* Descrição */}
                              <div className={`pb-2.5 text-xs leading-snug flex-1 ${isPrivate ? 'text-slate-600' : 'text-[#0073e6] font-medium'}`}>
                                <span>{descText}</span>
                                {isPrivate && (
                                  <span className="ml-1.5 px-1 py-0.2 rounded text-[9px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                                    Privado
                                  </span>
                                )}
                                {hasUrl && (
                                  <a
                                    href={ev.url!}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="ml-1.5 inline-flex items-center gap-0.5 font-bold underline text-blue-700 hover:text-blue-900"
                                  >
                                    {linkText}
                                    <ExternalLink size={10} />
                                  </a>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {/* DIREITA (7 cols): ENTREGA & DADOS LOGÍSTICOS + COBRANÇA & NF AGRUPADOS */}
                  <div className="lg:col-span-7 p-4 bg-slate-50/40 space-y-3">
                    {/* BLOCO PRINCIPAL: ENTREGA & DADOS LOGÍSTICOS + Nº PACOTE NO TÍTULO */}
                    <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3">
                      <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-700">
                            <MapPin size={14} className="text-[#0086ff]" />
                            Entrega & Dados Logísticos
                          </span>
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 text-xs font-mono font-extrabold">
                            Pacote {sub.id}
                            <button
                              type="button"
                              onClick={() => handleCopy(String(sub.id), `log_pkg_${sub.id}`)}
                              className="ml-0.5 p-0.5 rounded hover:bg-blue-100 text-blue-500 hover:text-blue-800 cursor-pointer"
                              title="Copiar número do pacote"
                            >
                              {copiedKey === `log_pkg_${sub.id}` ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                            </button>
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => handleCopy(buildCarrierChargeText(order, sub), `charge_${sub.id}`)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold border transition-colors cursor-pointer ${
                              copiedKey === `charge_${sub.id}`
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200'
                            }`}
                            title="Copiar dados de entrega e logística para cobrar a transportadora"
                          >
                            {copiedKey === `charge_${sub.id}` ? <Check size={11} /> : <Copy size={11} />}
                            {copiedKey === `charge_${sub.id}` ? 'Copiado!' : 'Copiar p/ Cobrança'}
                          </button>
                          {shipping.tracking?.url && (
                            <a
                              href={shipping.tracking.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100"
                            >
                              Rastrear <ExternalLink size={10} />
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Destinatário */}
                      <div className="text-xs text-slate-600 space-y-0.5 leading-snug">
                        <div className="font-bold text-slate-900">
                          {recipient.name || customer.name || 'Destinatário não informado'}
                        </div>
                        {recipientLines.map((line, idx) => (
                          <div key={idx}>{line}</div>
                        ))}
                        {recipient.phones && recipient.phones.length > 0 && (
                          <div>
                            Tel: {recipient.phones.map(p => formatPhone(p)).filter(Boolean).join(' / ')}
                          </div>
                        )}
                      </div>

                      {/* Grade compacta de KPIs logísticos */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100">
                        <div className="p-2 rounded-lg bg-blue-50/70 border border-blue-100">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                            Prev. Entrega
                          </div>
                          <div className="text-xs sm:text-sm font-extrabold text-slate-900 mt-0.5">
                            {deadline.date || '—'}
                          </div>
                          {deadline.deliveredAt && (
                            <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                              Entregue: {formatDateTimeBR(deadline.deliveredAt)}
                            </div>
                          )}
                        </div>

                        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/80">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            Prazo
                          </div>
                          <div className="text-xs sm:text-sm font-extrabold text-slate-900 mt-0.5">
                            {formatWorkday(deadline.workday)}
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-emerald-50/60 border border-emerald-100">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                            <Building2 size={10} />
                            CD Fatur.
                          </div>
                          <div className="text-xs sm:text-sm font-extrabold text-slate-900 mt-0.5 font-mono">
                            {billingCd ?? '—'}
                          </div>
                        </div>

                        <div className="p-2 rounded-lg bg-emerald-50/60 border border-emerald-100">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                            <Building2 size={10} />
                            CD Entrega
                          </div>
                          <div className="text-xs sm:text-sm font-extrabold text-slate-900 mt-0.5 font-mono">
                            {departureCd ?? '—'}
                          </div>
                        </div>

                        <div className="col-span-2 sm:col-span-4 p-2 rounded-lg bg-indigo-50/70 border border-indigo-100 flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                              Transportadora
                            </div>
                            <div className="text-xs sm:text-sm font-extrabold text-slate-900">
                              {currentCarrier?.name || '—'}
                            </div>
                          </div>
                          {shipping.service?.name && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-white text-indigo-700 border border-indigo-200">
                              {shipping.service.name}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* BLOCO INFERIOR COMPACTO: COBRANÇA + NOTAS FISCAIS LADO A LADO */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-1">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1.5">
                          Endereço de Cobrança
                        </div>
                        <div className="text-xs text-slate-600 space-y-0.5 leading-snug pt-0.5">
                          <div className="font-bold text-slate-900">{customer.name || '—'}</div>
                          {billingLines.map((line, idx) => (
                            <div key={idx}>{line}</div>
                          ))}
                        </div>
                      </div>

                      <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-100 pb-1.5">
                          <FileText size={11} className="text-blue-600" />
                          Notas Fiscais ({invoices.length})
                        </div>
                        {invoices.length === 0 ? (
                          <div className="text-xs text-slate-400 italic pt-1">Sem nota fiscal vinculada.</div>
                        ) : (
                          <div className="space-y-1.5 pt-0.5">
                            {invoices.map((inv, idx) => {
                              const keyStr = inv.accessKey || inv.key || ''
                              const { number: nfNum, series: nfSer } = extractNfeNumberAndSeries(inv)
                              return (
                                <div key={idx} className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-slate-800">
                                      NF {nfNum} {nfSer ? `· Série ${nfSer}` : ''}
                                    </span>
                                    {inv.url && (
                                      <a
                                        href={inv.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-bold text-[11px]"
                                      >
                                        DANFE <ExternalLink size={10} />
                                      </a>
                                    )}
                                  </div>
                                  {keyStr && (
                                    <div className="flex items-center gap-1 font-mono text-[10px] text-slate-500 break-all leading-tight">
                                      <span>{keyStr}</span>
                                      <button
                                        type="button"
                                        onClick={() => handleCopy(keyStr, `nf_${idx}_${sub.id}`)}
                                        className="p-0.5 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
                                        title="Copiar chave NF-e"
                                      >
                                        {copiedKey === `nf_${idx}_${sub.id}` ? <Check size={10} className="text-emerald-600" /> : <Copy size={10} />}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* TROCAS / CANCELAMENTOS SE HOUVER */}
                    {returnExchanges.length > 0 && (
                      <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-3 space-y-1.5">
                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800">
                          Trocas / Devoluções / Cancelamentos ({returnExchanges.length})
                        </div>
                        <div className="space-y-1 text-xs text-amber-900">
                          {returnExchanges.map((re, idx) => (
                            <div key={idx} className="p-2 rounded-lg bg-white/80 border border-amber-200/70">
                              <div className="font-bold">
                                #{re.id ?? idx + 1} {re.type ? `· ${re.type}` : ''} {re.status ? `(${re.status})` : ''}
                              </div>
                              {re.reason && <div className="text-[11px] text-amber-800 mt-0.5">{re.reason}</div>}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                  </>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

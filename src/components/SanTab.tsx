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
} from 'lucide-react'
import {
  querySanOrder,
  type SanOrderRecord,
  type SanSubOrder,
  type SanTimelineEvent,
  type SanPhone,
  type SanAddress,
} from '../lib/sanService'

const RECENT_STORAGE_KEY = 'magalog_san_recent_queries_v1'

function formatCurrencyBR(value?: number | string | null): string {
  if (value === null || value === undefined || value === '') return '—'
  const num = Number(value)
  if (isNaN(num)) return String(value)
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function formatDateTimeBR(raw?: string | null): string {
  if (!raw) return '—'
  // Se já vier no formato dd/mm/yyyy...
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
  const [lastQuery, setLastQuery] = useState<string>('')
  const [matchedBy, setMatchedBy] = useState<string | null>(null)
  const [source, setSource] = useState<'local' | 'sentinel' | undefined>(undefined)
  const [showPrivateEvents, setShowPrivateEvents] = useState<Record<string, boolean>>({})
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
      localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(recentQueries.slice(0, 8)))
    } catch {}
  }, [recentQueries])

  const handleCopy = (text: string, key: string) => {
    if (!text) return
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 1800)
    })
  }

  const executeSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? queryInput).trim()
    if (!q) return
    if (overrideQuery !== undefined) setQueryInput(q)

    setLoading(true)
    setError(null)
    setLastQuery(q)

    const res = await querySanOrder(q, searchType)
    setLoading(false)

    if (!res.success) {
      setError(res.error || 'Erro ao consultar o pedido no San Diego.')
      setRecords([])
      setMatchedBy(null)
      return
    }

    setRecords(res.records || [])
    setMatchedBy(res.matched_by ?? null)
    setSource(res.source)
    setRecentQueries(prev => [q, ...prev.filter(x => x !== q)].slice(0, 8))

    if (!res.records || res.records.length === 0) {
      setError(`Nenhum pedido encontrado no San Diego para "${q}".`)
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    executeSearch()
  }

  const removeRecent = (q: string) => {
    setRecentQueries(prev => prev.filter(x => x !== q))
  }

  const totalSubOrders = useMemo(
    () => records.reduce((acc, rec) => acc + (rec.subOrders?.length || 0), 0),
    [records]
  )

  return (
    <div className="space-y-4">
      {/* BARRA DE BUSCA SAN DIEGO */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-linear-to-br from-[#0086ff] to-blue-700 text-white flex items-center justify-center shadow-sm shrink-0">
              <Package size={20} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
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
              <p className="text-xs text-slate-500">
                Consulte pacote, pedido cliente ou CPF para visualizar linha do tempo da entrega, transportadora, prazo, CD Faturamento e CD Entrega.
              </p>
            </div>
          </div>

          {lastQuery && (
            <a
              href={`https://sandiego.magazineluiza.com.br/pedidos?id=${encodeURIComponent(lastQuery)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors self-start lg:self-auto"
            >
              <ExternalLink size={13} />
              Abrir no San Diego
            </a>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={queryInput}
              onChange={e => setQueryInput(e.target.value)}
              placeholder="Digite o nº do Pacote (ex: 1195120237), Pedido Cliente ou CPF..."
              className="w-full pl-10 pr-10 py-2.5 text-sm font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
            />
            {queryInput && (
              <button
                type="button"
                onClick={() => setQueryInput('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                title="Limpar"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <select
            value={searchType}
            onChange={e => setSearchType(e.target.value as any)}
            className="px-3 py-2.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-500"
            title="Tipo de busca"
          >
            <option value="auto">Busca Automática</option>
            <option value="suborder">Nº Pacote</option>
            <option value="order">Pedido Cliente</option>
            <option value="cpf">CPF do Cliente</option>
          </select>

          <button
            type="submit"
            disabled={loading || !queryInput.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-xs transition-all cursor-pointer"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
            {loading ? 'Consultando...' : 'Consultar'}
          </button>
        </form>

        {/* Buscas recentes */}
        {recentQueries.length > 0 && (
          <div className="mt-3 flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 mr-1">
              <History size={12} />
              Recentes:
            </span>
            {recentQueries.map(q => (
              <span
                key={q}
                className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full text-xs font-medium bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 border border-slate-200/80 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => executeSearch(q)}
                  className="cursor-pointer"
                >
                  {q}
                </button>
                <button
                  type="button"
                  onClick={() => removeRecent(q)}
                  className="p-0.5 rounded-full hover:bg-slate-200/80 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Remover do histórico"
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* ERRO */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start gap-3">
          <AlertCircle size={18} className="text-red-600 shrink-0 mt-0.5" />
          <div className="text-sm text-red-800">
            <div className="font-bold">Não foi possível retornar o pedido</div>
            <div className="text-xs text-red-700 mt-0.5">{error}</div>
          </div>
        </div>
      )}

      {/* LOADING */}
      {loading && (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 flex flex-col items-center justify-center text-center gap-3">
          <Loader2 size={32} className="text-blue-600 animate-spin" />
          <div className="text-sm font-bold text-slate-800">Consultando pedido no San Diego...</div>
          <div className="text-xs text-slate-500">Buscando dados do cliente, timeline completa e informações logísticas.</div>
        </div>
      )}

      {/* ESTADO INICIAL VAZIO */}
      {!loading && !error && records.length === 0 && (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
            <Search size={26} />
          </div>
          <div className="max-w-md">
            <h3 className="text-base font-bold text-slate-800">Informe um Pacote ou Pedido para consultar</h3>
            <p className="text-xs text-slate-500 mt-1">
              Exemplo: digite <span className="font-mono font-bold text-slate-700">1195120237</span> acima e clique em <strong>Consultar</strong> para trazer o rastreamento completo do San Diego em tempo real.
            </p>
          </div>
        </div>
      )}

      {/* RESULTADOS */}
      {!loading && records.length > 0 && (
        <div className="space-y-5">
          {records.length > 1 && (
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-bold text-slate-600">
                {records.length} pedido(s) encontrado(s) ({totalSubOrders} pacote(s))
                {matchedBy ? ` · Filtro: ${matchedBy}` : ''}
              </span>
              <button
                type="button"
                onClick={() => executeSearch(lastQuery)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
              >
                <RefreshCw size={12} />
                Atualizar
              </button>
            </div>
          )}

          {records.map(order => {
            const customer = order.customer || {}
            const phones = customer.phones || []
            const subOrders = order.subOrders || []

            return (
              <div key={order.id || order.uuid} className="space-y-4">
                {/* CABEÇALHO DO CLIENTE */}
                <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5">
                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className="w-11 h-11 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
                        <User size={20} />
                      </div>
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Cliente</div>
                        <h3 className="text-lg sm:text-xl font-extrabold text-[#0086ff] leading-tight">
                          {customer.name || 'Cliente não informado'}
                        </h3>
                        <div className="flex items-center gap-3 flex-wrap mt-1 text-xs text-slate-600">
                          {customer.cpf && (
                            <span className="inline-flex items-center gap-1">
                              <strong className="text-slate-500">CPF:</strong> {formatCpf(customer.cpf)}
                            </span>
                          )}
                          {customer.integrationCode && (
                            <span className="inline-flex items-center gap-1">
                              <strong className="text-slate-500">Cliente:</strong> {customer.integrationCode}
                            </span>
                          )}
                          {customer.birthDate && (
                            <span className="inline-flex items-center gap-1">
                              <strong className="text-slate-500">Nasc.:</strong> {formatDateTimeBR(customer.birthDate)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-xs text-slate-600 bg-slate-50 rounded-xl px-3.5 py-2.5 border border-slate-200/80">
                      <div className="flex items-center gap-1.5">
                        <Mail size={13} className="text-slate-400 shrink-0" />
                        <span className="truncate max-w-[230px]" title={customer.email || ''}>
                          {customer.email || '—'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Phone size={13} className="text-slate-400 shrink-0" />
                        <span>
                          {phones.length > 0
                            ? phones.map(p => formatPhone(p)).filter(Boolean).join(' / ')
                            : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* CARDS POR PACOTE (SUBORDER) */}
                {subOrders.map((sub: SanSubOrder) => {
                  const subKey = `${order.id}_${sub.id}`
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
                      key={subKey}
                      className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                    >
                      {/* FAIXA SUPERIOR DO PEDIDO */}
                      <div className="bg-slate-100/90 border-b border-slate-200 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-4 flex-wrap text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-500">Pedido cliente</span>
                            <span className="font-mono font-extrabold text-slate-900 text-sm">{order.id}</span>
                            <button
                              type="button"
                              onClick={() => handleCopy(String(order.id), `ord_${order.id}`)}
                              className="p-1 rounded hover:bg-slate-200/80 text-slate-400 hover:text-slate-700 cursor-pointer"
                              title="Copiar número do pedido"
                            >
                              {copiedKey === `ord_${order.id}` ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5 text-slate-600">
                            <Calendar size={13} className="text-slate-400" />
                            <span>Data do pedido:</span>
                            <strong className="text-slate-800">{formatDateTimeBR(order.createdAt)}</strong>
                          </div>

                          {order.salesChannel?.description && (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#0086ff] text-white">
                              {order.salesChannel.description}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {lastEventText && (
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                isDelivered
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-blue-50 text-blue-700 border-blue-200'
                              }`}
                            >
                              {isDelivered ? <CheckCircle2 size={13} /> : <Clock size={13} />}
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
                            <ExternalLink size={13} />
                          </a>
                        </div>
                      </div>

                      {/* CABEÇALHO DO PACOTE + PRODUTOS */}
                      <div className="px-4 sm:px-5 py-4 border-b border-slate-200">
                        <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-900 text-white text-xs font-extrabold tracking-wide">
                              <Package size={13} />
                              Pacote {sub.id}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(String(sub.id), `pkg_${sub.id}`)}
                              className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer"
                              title="Copiar número do pacote"
                            >
                              {copiedKey === `pkg_${sub.id}` ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                            </button>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            {sub.seller?.description && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">
                                <ShoppingBag size={11} />
                                {sub.seller.description}
                              </span>
                            )}
                            {shipping.modality?.description && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                                <Tag size={11} />
                                {shipping.modality.description}
                              </span>
                            )}
                            {shipping.service?.name && (
                              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                {shipping.service.name}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* TABELA DE ITENS */}
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                <th className="py-2 pr-3">Produto</th>
                                <th className="py-2 px-3 text-right">Preço</th>
                                <th className="py-2 px-3 text-right">Frete</th>
                                <th className="py-2 px-3 text-center">Quant.</th>
                                <th className="py-2 pl-3 text-right">Total</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-xs">
                              {(sub.items || []).map((item, idx) => {
                                const prod = item.product || {}
                                const attrs = parseAttributes(prod.attributes)
                                return (
                                  <tr key={`${prod.id || idx}`} className="align-middle">
                                    <td className="py-3 pr-3">
                                      <div className="flex items-center gap-3">
                                        {prod.imageUrl ? (
                                          <img
                                            src={prod.imageUrl}
                                            alt={prod.description || 'Produto'}
                                            className="w-12 h-12 rounded-lg object-contain border border-slate-200 bg-white p-1 shrink-0"
                                          />
                                        ) : (
                                          <div className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                                            <Package size={18} />
                                          </div>
                                        )}
                                        <div className="min-w-0">
                                          <div className="font-semibold text-[#0086ff] leading-snug">
                                            {prod.description || 'Produto sem descrição'}
                                          </div>
                                          <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                                            {prod.id && (
                                              <span className="font-mono">
                                                Código: <strong className="text-slate-700">{prod.id}</strong>
                                              </span>
                                            )}
                                            {attrs.length > 0 && (
                                              <span className="text-slate-400">• {attrs.join(' · ')}</span>
                                            )}
                                          </div>
                                        </div>
                                      </div>
                                    </td>
                                    <td className="py-3 px-3 text-right font-medium text-slate-700 whitespace-nowrap">
                                      {formatCurrencyBR(prod.price ?? item.value)}
                                    </td>
                                    <td className="py-3 px-3 text-right font-medium text-slate-600 whitespace-nowrap">
                                      {formatCurrencyBR(prod.freight ?? item.freight)}
                                    </td>
                                    <td className="py-3 px-3 text-center font-bold text-slate-800">
                                      {item.quantity ?? 1}
                                    </td>
                                    <td className="py-3 pl-3 text-right font-extrabold text-slate-900 whitespace-nowrap">
                                      {formatCurrencyBR(prod.total ?? item.total)}
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* TIMELINE DE ENTREGA */}
                      <div className="px-4 sm:px-5 py-4 border-b border-slate-200">
                        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
                          <div className="flex items-center gap-2">
                            <Truck size={16} className="text-[#0086ff]" />
                            <h4 className="text-sm font-extrabold text-slate-900">
                              Linha do Tempo da Entrega
                            </h4>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600">
                              {visibleTimeline.length} evento(s)
                            </span>
                          </div>

                          {privateCount > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setShowPrivateEvents(prev => ({ ...prev, [subKey]: !prev[subKey] }))
                              }
                              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer ${
                                isPrivateVisible
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-slate-50 text-slate-600 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              {isPrivateVisible ? <Eye size={13} /> : <EyeOff size={13} />}
                              Eventos privados ({privateCount})
                            </button>
                          )}
                        </div>

                        {visibleTimeline.length === 0 ? (
                          <div className="text-xs text-slate-500 italic py-2">
                            Nenhum evento de entrega registrado para este pacote.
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
                                : 'Acompanhe a entrega aqui :)'

                              return (
                                <div key={`${ev.uuid || ev.id || i}`} className="flex items-stretch gap-3 sm:gap-4">
                                  {/* Data/Hora */}
                                  <div className="w-32 sm:w-36 shrink-0 text-right pr-1 pt-0.5 text-[11px] font-mono text-slate-500">
                                    {dateLabel}
                                  </div>

                                  {/* Trilho + Bolinha */}
                                  <div className="flex flex-col items-center shrink-0">
                                    <div
                                      className={`w-3.5 h-3.5 rounded-full border-2 mt-0.5 shrink-0 ${
                                        isFinisher
                                          ? 'bg-emerald-500 border-emerald-600'
                                          : isPrivate
                                          ? 'bg-amber-100 border-amber-500'
                                          : 'bg-white border-[#0086ff]'
                                      }`}
                                    />
                                    {!isLast && (
                                      <div
                                        className={`w-0.5 flex-1 min-h-[22px] ${
                                          isPrivate ? 'bg-amber-300/70' : 'bg-[#0086ff]/60'
                                        }`}
                                      />
                                    )}
                                  </div>

                                  {/* Descrição */}
                                  <div className={`pb-3.5 text-xs leading-relaxed flex-1 ${isPrivate ? 'text-slate-600' : 'text-[#0073e6] font-medium'}`}>
                                    <span>{descText}</span>
                                    {isPrivate && (
                                      <span className="ml-2 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-amber-50 text-amber-700 border border-amber-200">
                                        Privado
                                      </span>
                                    )}
                                    {hasUrl && (
                                      <a
                                        href={ev.url!}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="ml-2 inline-flex items-center gap-1 font-bold underline text-blue-700 hover:text-blue-900"
                                      >
                                        {linkText}
                                        <ExternalLink size={11} />
                                      </a>
                                    )}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>

                      {/* RODAPÉ LOGÍSTICO — DESTINATÁRIO, PRAZO, TRANSPORTADORA, CD FATURAMENTO & CD ENTREGA */}
                      <div className="p-4 sm:p-5 bg-slate-50/70 grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {/* Coluna Esquerda: Entrega & Logística */}
                        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
                          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 border-b border-slate-100 pb-2">
                            <MapPin size={14} className="text-[#0086ff]" />
                            Entrega & Dados Logísticos
                          </div>

                          <div className="space-y-1 text-xs text-slate-600">
                            <div className="text-sm font-bold text-slate-900">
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

                          {/* Grade de indicadores logísticos em destaque */}
                          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                            <div className="p-2.5 rounded-lg bg-blue-50/70 border border-blue-100">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-blue-600">
                                Data Prevista de Entrega
                              </div>
                              <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                                {deadline.date || '—'}
                              </div>
                              {deadline.deliveredAt && (
                                <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                                  Entregue: {formatDateTimeBR(deadline.deliveredAt)}
                                </div>
                              )}
                            </div>

                            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Prazo
                              </div>
                              <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                                {formatWorkday(deadline.workday)}
                              </div>
                            </div>

                            <div className="col-span-2 p-2.5 rounded-lg bg-indigo-50/70 border border-indigo-100 flex items-center justify-between gap-2">
                              <div>
                                <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                                  Transportadora
                                </div>
                                <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                                  {currentCarrier?.name || '—'}
                                </div>
                              </div>
                              {shipping.tracking?.url && (
                                <a
                                  href={shipping.tracking.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white text-indigo-700 border border-indigo-200 hover:bg-indigo-50 shrink-0"
                                >
                                  Rastrear
                                  <ExternalLink size={11} />
                                </a>
                              )}
                            </div>

                            <div className="p-2.5 rounded-lg bg-emerald-50/60 border border-emerald-100">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                                <Building2 size={11} />
                                CD Faturamento
                              </div>
                              <div className="text-sm font-extrabold text-slate-900 mt-0.5 font-mono">
                                {billingCd ?? '—'}
                              </div>
                            </div>

                            <div className="p-2.5 rounded-lg bg-emerald-50/60 border border-emerald-100">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 flex items-center gap-1">
                                <Building2 size={11} />
                                CD Entrega
                              </div>
                              <div className="text-sm font-extrabold text-slate-900 mt-0.5 font-mono">
                                {departureCd ?? '—'}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Coluna Direita: Cobrança, NF e Ocorrências */}
                        <div className="space-y-3">
                          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
                            <div className="text-xs font-extrabold uppercase tracking-wider text-slate-700 border-b border-slate-100 pb-2">
                              Endereço de Cobrança
                            </div>
                            <div className="space-y-1 text-xs text-slate-600">
                              <div className="font-bold text-slate-900">{customer.name || '—'}</div>
                              {billingLines.map((line, idx) => (
                                <div key={idx}>{line}</div>
                              ))}
                            </div>
                          </div>

                          {/* Notas Fiscais */}
                          {invoices.length > 0 && (
                            <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
                              <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-700 border-b border-slate-100 pb-2">
                                <FileText size={13} className="text-blue-600" />
                                Notas Fiscais ({invoices.length})
                              </div>
                              <div className="space-y-2">
                                {invoices.map((inv, idx) => {
                                  const keyStr = inv.accessKey || inv.key || ''
                                  return (
                                    <div key={idx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs space-y-1">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-bold text-slate-800">
                                          NF {inv.number ?? '—'} {inv.series ? `· Série ${inv.series}` : ''}
                                        </span>
                                        {inv.url && (
                                          <a
                                            href={inv.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-bold"
                                          >
                                            Ver DANFE <ExternalLink size={11} />
                                          </a>
                                        )}
                                      </div>
                                      {keyStr && (
                                        <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-500 break-all">
                                          <span>{keyStr}</span>
                                          <button
                                            type="button"
                                            onClick={() => handleCopy(keyStr, `nf_${idx}_${sub.id}`)}
                                            className="p-0.5 rounded hover:bg-slate-200 text-slate-400 hover:text-slate-700 shrink-0 cursor-pointer"
                                            title="Copiar chave NF-e"
                                          >
                                            {copiedKey === `nf_${idx}_${sub.id}` ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            </div>
                          )}

                          {/* Trocas / Cancelamentos */}
                          {returnExchanges.length > 0 && (
                            <div className="bg-amber-50/70 rounded-xl border border-amber-200 p-4 space-y-2">
                              <div className="text-xs font-extrabold uppercase tracking-wider text-amber-800">
                                Trocas / Devoluções / Cancelamentos ({returnExchanges.length})
                              </div>
                              <div className="space-y-1.5 text-xs text-amber-900">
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
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

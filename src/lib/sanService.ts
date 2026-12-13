import { supabase } from './supabase'

export interface SanPhone {
  ddd?: string
  number?: string
  type?: string
}

export interface SanAddress {
  street?: string
  number?: string
  complement?: string
  district?: string
  city?: string
  state?: string
  zipcode?: string
  reference?: string
}

export interface SanTimelineEvent {
  id?: string | number
  uuid?: string
  description?: string
  formattedDescription?: string
  date?: string
  fullDate?: string
  status?: 'progress' | 'private' | 'finisher' | string
  url?: string | null
  title?: string
}

export interface SanProduct {
  id?: string
  description?: string
  price?: number
  freight?: number
  total?: number
  imageUrl?: string
  attributes?: Array<{ name?: string; label?: string; value?: string }> | Record<string, any>
  brand?: { label?: string; name?: string }
  sku?: string
}

export interface SanOrderItem {
  quantity?: number
  value?: number
  total?: number
  freight?: number
  product?: SanProduct
}

export interface SanCarrier {
  id?: string | number
  name?: string
  current?: boolean
  document?: string
  trackingUrl?: string
}

export interface SanSubOrder {
  id: string
  uuid?: string
  status?: { id?: string | number; description?: string }
  lastEvent?: { description?: string; date?: string; fullDate?: string } | string
  seller?: { id?: string; description?: string; name?: string }
  items?: SanOrderItem[]
  events?: {
    timeline?: SanTimelineEvent[]
  }
  shipping?: {
    recipient?: {
      name?: string
      cpf?: string
      phones?: SanPhone[]
      address?: SanAddress
    }
    deadline?: {
      date?: string
      workday?: number | string
      value?: number | string
      precision?: string
      deliveredAt?: string
    }
    carriers?: SanCarrier[]
    branch?: {
      billing?: { id?: string | number; name?: string }
      departure?: { id?: string | number; name?: string }
    }
    tracking?: { url?: string; code?: string }
    modality?: { id?: string; description?: string }
    service?: { id?: string; name?: string }
    profile?: { id?: string; name?: string }
  }
  invoices?: Array<{
    number?: string | number
    series?: string | number
    key?: string
    accessKey?: string
    url?: string
    issuedAt?: string
    date?: string
  }>
  returnExchanges?: Array<{
    id?: string | number
    type?: string
    status?: string
    reason?: string
    createdAt?: string
  }>
}

export interface SanOrderRecord {
  id: string
  uuid?: string
  createdAt?: string
  salesChannel?: { id?: string | number; description?: string }
  customer?: {
    name?: string
    cpf?: string
    email?: string
    birthDate?: string
    integrationCode?: string | number
    phones?: SanPhone[]
    address?: SanAddress
  }
  billingAddress?: SanAddress
  subOrders?: SanSubOrder[]
  [key: string]: any
}

export interface SanQueryResult {
  success: boolean
  query: string
  queries?: string[]
  not_found?: string[]
  matched_by?: string | null
  total: number
  records: SanOrderRecord[]
  error?: string
  source?: 'local' | 'sentinel'
}

export function parseSanQueries(raw: string): string[] {
  const tokens = raw
    .split(/[\s,;|\n\r\t]+/)
    .map(t => t.trim())
    .filter(Boolean)
  const seen = new Set<string>()
  const unique: string[] = []
  for (const t of tokens) {
    if (!seen.has(t)) {
      seen.add(t)
      unique.push(t)
    }
    if (unique.length >= 50) break
  }
  return unique
}

export async function querySanOrder(
  query: string,
  searchType: 'auto' | 'suborder' | 'order' | 'cpf' = 'auto'
): Promise<SanQueryResult> {
  const queries = parseSanQueries(query)
  const cleanQuery = queries.join(', ')
  if (queries.length === 0) {
    return {
      success: false,
      query: '',
      queries: [],
      not_found: [],
      total: 0,
      records: [],
      error: 'Informe ao menos um número de Pacote, Pedido ou CPF.',
    }
  }

  const filters = {
    query: queries.length === 1 ? queries[0] : cleanQuery,
    queries,
    searchType,
    limit: 10,
  }

  // 1. Tenta backend local Express primeiro (instantâneo no servidor / dev local)
  try {
    const res = await fetch('/api/pcp-san/live-query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(filters),
    })
    if (res.ok) {
      const json = await res.json()
      if (json && typeof json.success === 'boolean') {
        return {
          success: json.success,
          query: cleanQuery,
          queries: json.queries || queries,
          not_found: json.not_found || [],
          matched_by: json.matched_by ?? null,
          total: json.total ?? (json.records?.length || 0),
          records: json.records || [],
          error: json.error,
          source: 'local',
        }
      }
    }
  } catch {
    // Segue para fallback via Supabase bridge multiusuário
  }

  // 2. Fallback via Supabase bridge multiusuário (pcp_san_qreq_<id> -> pcp_san_qres_<id>)
  const requestId = `s_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const reqKey = `pcp_san_qreq_${requestId}`
  const resKey = `pcp_san_qres_${requestId}`
  const now = new Date().toISOString()

  try {
    await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: reqKey,
          value: JSON.stringify({
            status: 'requested',
            request_id: requestId,
            filters,
            requested_at: now,
          }),
          updated_at: now,
        },
        { onConflict: 'cell_key' }
      )

    const timeoutMs = queries.length > 3 ? 50000 : 30000
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 800))
      const { data } = await supabase
        .from('performance_metrics')
        .select('value')
        .eq('cell_key', resKey)
        .maybeSingle()

      if (data?.value) {
        try {
          const parsed = JSON.parse(data.value)
          if (parsed.request_id === requestId) {
            if (parsed.status === 'error') {
              return {
                success: false,
                query: cleanQuery,
                queries,
                not_found: [],
                total: 0,
                records: [],
                error: parsed.error || 'Erro ao consultar pedido no San Diego.',
              }
            }
            return {
              success: true,
              query: cleanQuery,
              queries: parsed.queries || queries,
              not_found: parsed.not_found || [],
              matched_by: parsed.matched_by ?? null,
              total: parsed.total ?? (parsed.records?.length || 0),
              records: parsed.records || [],
              source: 'sentinel',
            }
          }
        } catch {}
      }
    }

    return {
      success: false,
      query: cleanQuery,
      queries,
      not_found: [],
      total: 0,
      records: [],
      error: 'Tempo esgotado aguardando o servidor corporativo (verifique se o sync_pcp_api.py atualizado está rodando no servidor).',
    }
  } catch (err: any) {
    return {
      success: false,
      query: cleanQuery,
      queries,
      not_found: [],
      total: 0,
      records: [],
      error: err?.message || 'Erro ao consultar San Diego.',
    }
  }
}

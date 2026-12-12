import { supabase } from './supabase'
import { fetchVersionedStorageJson } from './storageCache'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'
export const PCP_API_BUCKET = 'pcp-api-orders'

export const PCP_API_STATUS_MAP: Record<number, string> = {
  1: '1 - Bloqueado',
  2: '2 - Carteira',
  3: '3 - Em processamento',
  4: '4 - Em carga',
  5: '5 - Com erro',
  6: '6 - Plano de transporte não encontrado',
  7: '7 - Removido manualmente',
  8: '8 - Aguardando aprovação nota de venda',
  9: '9 - Bloqueado controle de estoque',
  10: '10 - Bloqueado SAC entrega',
  11: '11 - Bloqueado SAC endereço',
  12: '12 - Bloqueado Energisa',
  13: '13 - Aguardando pagamento',
  14: '14 - Aguardando estoque',
  15: '15 - Pedido cortado pelo GEMCO',
  16: '16 - Pedido faturado sem lote',
  17: '17 - Cancelado',
  18: '18 - Situação desconhecida',
  19: '19 - Valor de item inválido',
  20: '20 - Bloqueado motivo fiscal 3P',
  21: '21 - Bloqueado controle estoque 3P',
  22: '22 - Aguardando processamento de agrupador',
  23: '23 - Aguardando desbloqueio fulfillment',
}

export const PCP_API_ORDER_TYPE_MAP: Record<number, string> = {
  1: 'SAC / MANUAL',
  2: 'AGENDADO',
  3: 'PROGRAMADO',
  4: 'REGULAR',
}

export interface PcpApiOrder {
  status_id: number
  id_carga: string
  data_carga: string        // YYYY-MM-DD
  planos: string[]          // "(ID: 1575 - 752 (ABA+RLE) - Agrupamento: 7159)"
  lote: string
  pedido: string
  closeness: string
  tipo_entrega_id: number
  modalidade: string
  cep: string
  filial_destino: string
  data_corte: string        // YYYY-MM-DD
  data_entrega: string      // YYYY-MM-DD
  data_liberacao: string    // YYYY-MM-DD
  cubagem: number
  valor: number
  peso: number
  pecas: number
}

export interface PcpApiChunkMeta {
  month: string
  file: string
  count: number
}

export interface PcpApiManifest {
  updated_at: string
  branch: number
  days_window: number
  date_from: string
  date_to: string
  total_orders: number
  synced_days: number
  target_days: number
  status_counts: Record<string, number>
  transport_plans: Array<{ id: number; name: string }>
  delivery_modes: Array<{ code: string; description: string }>
  chunks: PcpApiChunkMeta[]
}

export interface PcpApiSyncStatus {
  status: 'idle' | 'requested' | 'running' | 'completed' | 'error'
  message?: string
  days_window?: number
  synced_days?: number
  target_days?: number
  total_orders?: number
  elapsed_seconds?: number
  updated_at?: string
  requested_at?: string
}

interface CompactChunkFile {
  month: string
  plans: string[]
  rows: Array<[
    number,   // 0: status_id
    string,   // 1: id_carga
    string,   // 2: data_carga
    number[], // 3: plan indices
    string,   // 4: lote
    string,   // 5: pedido
    string,   // 6: closeness
    number,   // 7: tipo_entrega_id
    string,   // 8: modalidade
    string,   // 9: cep
    string,   // 10: filial_destino
    string,   // 11: data_corte
    string,   // 12: data_entrega
    string,   // 13: data_liberacao
    number,   // 14: cubagem
    number,   // 15: valor
    number,   // 16: peso
    number    // 17: pecas
  ]>
}

export function getStatusLabel(statusId: number): string {
  return PCP_API_STATUS_MAP[statusId] || (statusId ? `${statusId} - Outros` : '-')
}

export function getOrderTypeLabel(typeId: number): string {
  return PCP_API_ORDER_TYPE_MAP[typeId] || (typeId ? String(typeId) : '-')
}

export function formatIsoDateBR(iso?: string | null): string {
  if (!iso) return '-'
  const s = String(iso).slice(0, 10)
  const parts = s.split('-')
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`
  }
  return s || '-'
}

export function parseTransportPlanUrl(desc: string): string | null {
  const mId = desc.match(/ID:\s*(\d+)/i)
  if (!mId) return null
  const mDist = desc.match(/Agrupamento:\s*(\d+)/i)
  const base = `https://planejamento.magazineluiza.com.br/cadastros/plano-de-transportes?transportPlanId=${mId[1]}`
  return mDist ? `${base}&distributionId=${mDist[1]}` : base
}

export async function fetchPcpApiManifest(): Promise<PcpApiManifest | null> {
  try {
    const url = `${SUPABASE_URL}/storage/v1/object/public/${PCP_API_BUCKET}/manifest.json?t=${Date.now()}`
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) return null
    return (await res.json()) as PcpApiManifest
  } catch {
    return null
  }
}

export async function fetchPcpApiChunk(file: string, cacheKey?: string): Promise<PcpApiOrder[]> {
  const baseUrl = `${SUPABASE_URL}/storage/v1/object/public/${PCP_API_BUCKET}/${file}`
  const data = await fetchVersionedStorageJson<CompactChunkFile>(
    `${PCP_API_BUCKET}/${file}`,
    cacheKey,
    baseUrl
  )
  if (!data) return []
  const plans = data.plans || []
  const rows = data.rows || []

  return rows.map(r => ({
    status_id: r[0],
    id_carga: r[1] || '',
    data_carga: r[2] || '',
    planos: Array.isArray(r[3]) ? r[3].map(idx => plans[idx] || '').filter(Boolean) : [],
    lote: r[4] || '',
    pedido: r[5] || '',
    closeness: r[6] || '',
    tipo_entrega_id: r[7],
    modalidade: r[8] || '',
    cep: r[9] || '',
    filial_destino: r[10] || '',
    data_corte: r[11] || '',
    data_entrega: r[12] || '',
    data_liberacao: r[13] || '',
    cubagem: Number(r[14] || 0),
    valor: Number(r[15] || 0),
    peso: Number(r[16] || 0),
    pecas: Number(r[17] || 0),
  }))
}

export async function getPcpApiSyncStatus(): Promise<PcpApiSyncStatus> {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value, updated_at')
      .eq('cell_key', 'pcp_api_sync_command')
      .maybeSingle()

    if (!error && data?.value) {
      const parsed = JSON.parse(data.value)
      return { ...parsed, updated_at: parsed.updated_at || data.updated_at }
    }
  } catch { }
  return { status: 'idle' }
}

export async function triggerPcpApiSync(
  days: number = 90,
  force: boolean = false,
  fast: boolean = false
): Promise<{ success: boolean; message: string }> {
  const now = new Date().toISOString()
  try {
    // 1. Tenta disparar direto no backend local Express (evita duplicar com o sentinela quando em localhost)
    try {
      const localRes = await fetch('/api/pcp-api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days, force, fast }),
      })
      if (localRes.ok) {
        return {
          success: true,
          message: fast
            ? 'Atualização rápida (~30s) iniciada no servidor local!'
            : `Sincronização de ${days} dias iniciada no servidor local!`,
        }
      }
    } catch { }

    // 2. Se estiver na Vercel/remoto, registra comando no Supabase para o sincronizador_servidor.py
    await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: 'pcp_api_sync_command',
          value: JSON.stringify({
            status: 'requested',
            days,
            force,
            fast,
            requested_at: now,
            updated_at: now,
            message: fast
              ? 'Solicitação rápida enviada... Aguardando sincronizador corporativo.'
              : `Solicitação enviada (${days} dias)... Aguardando sincronizador corporativo.`,
          }),
          updated_at: now,
        },
        { onConflict: 'cell_key' }
      )

    return {
      success: true,
      message: fast ? 'Atualização rápida solicitada!' : `Sincronização de ${days} dias solicitada!`,
    }
  } catch (err: any) {
    return { success: false, message: err?.message || 'Erro ao solicitar sincronização.' }
  }
}

export async function resetPcpApiSyncStatus(): Promise<void> {
  const now = new Date().toISOString()
  try {
    await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: 'pcp_api_sync_command',
          value: JSON.stringify({ status: 'idle', message: '', updated_at: now }),
          updated_at: now,
        },
        { onConflict: 'cell_key' }
      )
  } catch { }
}

export interface PcpApiLiveFilters {
  orderIds?: string
  status?: string
  typeOrders?: string
  cutDateStart?: string
  cutDateEnd?: string
  deliveryDateStart?: string
  deliveryDateEnd?: string
  liberationDateStart?: string
  liberationDateEnd?: string
  limit?: number
  offset?: number
}

export async function runPcpApiLiveQuery(
  filters: PcpApiLiveFilters
): Promise<{ success: boolean; records: PcpApiOrder[]; totalRecords: number; error?: string; source?: 'local' | 'sentinel' }> {
  // 1. Tenta backend local Express (instantâneo em localhost)
  try {
    const res = await fetch('/api/pcp-api/live-query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(filters),
    })
    if (res.ok) {
      const json = await res.json()
      if (json.success) {
        return {
          success: true,
          records: json.records || [],
          totalRecords: json.totalRecords ?? (json.records?.length || 0),
          source: 'local',
        }
      }
    }
  } catch { }

  // 2. Fallback via Supabase bridge multiusuário (pcp_api_qreq_<id> -> pcp_api_qres_<id>)
  // Atendido pelo sync_pcp_api.py (ou sincronizador_servidor.py) rodando no servidor corporativo!
  const requestId = `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const reqKey = `pcp_api_qreq_${requestId}`
  const resKey = `pcp_api_qres_${requestId}`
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

    // Poll a cada 1s por até 35s aguardando a resposta exclusiva deste requestId
    const deadline = Date.now() + 35000
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 1000))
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
              return { success: false, records: [], totalRecords: 0, error: parsed.error || 'Erro na consulta ao vivo.' }
            }
            return {
              success: true,
              records: parsed.records || [],
              totalRecords: parsed.totalRecords ?? (parsed.records?.length || 0),
              source: 'sentinel',
            }
          }
        } catch { }
      }
    }

    return {
      success: false,
      records: [],
      totalRecords: 0,
      error: 'Tempo esgotado aguardando o servidor (verifique se sync_pcp_api.py está rodando no servidor corporativo).',
    }
  } catch (err: any) {
    return { success: false, records: [], totalRecords: 0, error: err?.message || 'Erro ao consultar API ao vivo.' }
  }
}

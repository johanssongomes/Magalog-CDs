import { supabase } from './supabase'
import { fetchVersionedStorageJson } from './storageCache'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'
export const MOBILE_ENTREGAS_BUCKET = 'pcp-mobile-entregas'

export interface MobileStatusOption {
  id: number
  name: string
  finish: boolean
}

export const MOBILE_ENTREGAS_STATUS_LIST: MobileStatusOption[] = [
  { id: 1, name: 'Em rota de entrega', finish: false },
  { id: 2, name: 'Entrega Realizada Normalmente', finish: true },
  { id: 7, name: 'Endereço do Cliente Destino não Localizado', finish: false },
  { id: 28, name: 'Roubo de Carga', finish: true },
  { id: 38, name: 'Pedido cancelado pelo cliente', finish: false },
  { id: 47, name: '1a Tentativa Cliente Ausente', finish: false },
  { id: 62, name: 'Em processo de devolução CD', finish: false },
  { id: 79, name: 'Avaria Total', finish: true },
  { id: 92, name: 'Entrega Programada', finish: false },
  { id: 95, name: '2a Tentativa Cliente Ausente', finish: false },
  { id: 97, name: '3a Tentativa Cliente Ausente', finish: false },
  { id: 199, name: 'Cliente recusou a entrega', finish: false },
  { id: 210, name: 'Mercadoria devolvida ao CD', finish: true },
  { id: 219, name: 'Saiu para Entrega', finish: false },
  { id: 220, name: 'A caminho da loja', finish: false },
  { id: 221, name: 'Veículo chegou a filial', finish: false },
  { id: 222, name: 'Entregue na loja', finish: true },
  { id: 223, name: 'Entregue no Centro de distribuição Magazine Luiza', finish: true },
  { id: 224, name: 'Entregue na Base do transportador', finish: true },
  { id: 225, name: 'Troca de transportadora', finish: false },
]

export const MOBILE_ENTREGAS_MODALITY_OPTIONS: Array<{ label: string; codes: string[] }> = [
  { label: 'Courrier (COU, CDO)', codes: ['COU', 'CDO'] },
  { label: 'Fullfilment (FFD)', codes: ['FFD'] },
  { label: 'Retira Loja (RLE, RET)', codes: ['RLE', 'RET'] },
  { label: 'Rodoviário (PRO)', codes: ['PRO'] },
  { label: 'Ship from store (SFS)', codes: ['SFS'] },
  { label: 'Outros (OTHERS)', codes: ['OTHERS'] },
]

export interface MobileDeliveryOrder {
  id: number
  uuid: string
  pedido_gemco: string
  pedido_cliente: string
  romaneio: string
  id_carga: string
  modalidade: string
  transportadora_id: number
  transportadora: string
  motorista: string
  status_id: number
  status_nome: string
  finalizado: boolean
  data_importacao: string
  data_status: string
  previsao_entrega: string
  filial_origem?: string
}

export interface MobileEntregasManifest {
  updated_at: string
  date_from: string
  date_to: string
  total_snapshot: number
  total_api: number
  status_counts: Record<string, number>
  file: string
}

export interface MobileEntregasSyncStatus {
  status: 'idle' | 'requested' | 'running' | 'completed' | 'error'
  message?: string
  total_records?: number
  total_api?: number
  elapsed_seconds?: number
  updated_at?: string
}

export interface MobileEntregasLiveFilters {
  'order.uuid'?: string
  'backoffice.id'?: string
  'order.customer.id'?: string
  'packing.list'?: string
  'load.id'?: string
  modality?: string[]
  'carrier.id'?: string
  'status.id'?: string[]
  'import.init'?: string
  'import.end'?: string
  'delivery.init'?: string
  'delivery.end'?: string
  limit?: number
  offset?: number
  maxPages?: number
  detailId?: number | string
  carrierSearch?: string
}

export async function fetchMobileEntregasSnapshot(): Promise<{
  manifest: MobileEntregasManifest | null
  records: MobileDeliveryOrder[]
}> {
  try {
    const mUrl = `${SUPABASE_URL}/storage/v1/object/public/${MOBILE_ENTREGAS_BUCKET}/manifest.json?t=${Date.now()}`
    const mRes = await fetch(mUrl, { cache: 'no-store' })
    if (!mRes.ok) return { manifest: null, records: [] }
    const manifest = (await mRes.json()) as MobileEntregasManifest
    const file = manifest.file || 'latest.json'
    const baseUrl = `${SUPABASE_URL}/storage/v1/object/public/${MOBILE_ENTREGAS_BUCKET}/${file}`
    const data = await fetchVersionedStorageJson<{ records?: MobileDeliveryOrder[] }>(
      `${MOBILE_ENTREGAS_BUCKET}/${file}`,
      manifest.updated_at,
      baseUrl
    )
    if (!data) return { manifest, records: [] }
    return {
      manifest,
      records: Array.isArray(data?.records) ? (data.records as MobileDeliveryOrder[]) : [],
    }
  } catch {
    return { manifest: null, records: [] }
  }
}

export async function getMobileEntregasSyncStatus(): Promise<MobileEntregasSyncStatus> {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value, updated_at')
      .eq('cell_key', 'pcp_entregas_sync_command')
      .maybeSingle()

    if (!error && data?.value) {
      const parsed = JSON.parse(data.value)
      return { ...parsed, updated_at: parsed.updated_at || data.updated_at }
    }
  } catch {}
  return { status: 'idle' }
}

export async function triggerMobileEntregasSync(
  days: number = 2
): Promise<{ success: boolean; message: string }> {
  const now = new Date().toISOString()
  try {
    try {
      const localRes = await fetch('/api/pcp-entregas/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days }),
      })
      if (localRes.ok) {
        return { success: true, message: 'Atualização do Mobile Entregas iniciada no servidor local!' }
      }
    } catch {}

    await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: 'pcp_entregas_sync_command',
          value: JSON.stringify({
            status: 'requested',
            days,
            requested_at: now,
            updated_at: now,
            message: 'Solicitação enviada... Aguardando sincronizador corporativo.',
          }),
          updated_at: now,
        },
        { onConflict: 'cell_key' }
      )
    return { success: true, message: 'Atualização do Mobile Entregas solicitada!' }
  } catch (err: any) {
    return { success: false, message: err?.message || 'Erro ao solicitar atualização.' }
  }
}

export async function resetMobileEntregasSyncStatus(): Promise<void> {
  const now = new Date().toISOString()
  try {
    await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: 'pcp_entregas_sync_command',
          value: JSON.stringify({ status: 'idle', message: '', updated_at: now }),
          updated_at: now,
        },
        { onConflict: 'cell_key' }
      )
  } catch {}
}

export async function runMobileEntregasLiveQuery(
  filters: MobileEntregasLiveFilters
): Promise<{
  success: boolean
  records: MobileDeliveryOrder[]
  totalRecords: number
  detail?: any
  carriers?: Array<{ id: number; tradingName?: string; companyName?: string; cnpj?: string }>
  error?: string
  source?: 'local' | 'sentinel'
}> {
  // 1. Tenta backend local Express
  try {
    const res = await fetch('/api/pcp-entregas/live-query', {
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
          detail: json.detail,
          carriers: json.carriers,
          source: 'local',
        }
      }
    }
  } catch {}

  // 2. Fallback via Supabase bridge multiusuário (pcp_entregas_qreq_<id> -> pcp_entregas_qres_<id>)
  const requestId = `e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const reqKey = `pcp_entregas_qreq_${requestId}`
  const resKey = `pcp_entregas_qres_${requestId}`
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
              detail: parsed.detail,
              carriers: parsed.carriers,
              source: 'sentinel',
            }
          }
        } catch {}
      }
    }

    return {
      success: false,
      records: [],
      totalRecords: 0,
      error: 'Tempo esgotado aguardando o servidor corporativo (verifique se sync_pcp_api.py atualizado está rodando no servidor).',
    }
  } catch (err: any) {
    return { success: false, records: [], totalRecords: 0, error: err?.message || 'Erro ao consultar Mobile Entregas.' }
  }
}

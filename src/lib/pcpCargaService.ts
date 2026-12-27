import { supabase } from './supabase'
import { buildR2Url, fetchStorageManifestJson, fetchVersionedStorageJson } from './storageCache'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'
export const PCP_CARGA_BUCKET = 'pcp-controle-carga'

export const PCP_CARGA_STATUS_MAP: Record<number, string> = {
  2: 'Aguardando Confirmação',
  3: 'Confirmada',
  4: 'Cancelada',
  5: 'Em produção',
  6: 'Fechada',
}

export interface PcpCargaBatch {
  id: string
  consolidacao: string
  agrupar_item: string
  data_geracao: string      // YYYY-MM-DD HH:MM:SS (BRT)
  modalidade: string
  closeness: boolean
  tipo_pedido: string
  linha_producao: string
  classificacao: string
  usuario: string
  destino_filial: string
  destino_cliente: string
  pedidos: number
  pecas: number
  cubagem: number
  peso: number
  valor: number
}

export interface PcpCarga {
  filial: string
  id_carga: string
  status_id: number
  data_criacao: string       // YYYY-MM-DD HH:MM:SS
  data_carregamento: string  // YYYY-MM-DD HH:MM:SS (BRT)
  transportador: string
  tipo_veiculo: string
  capacidade_veiculo: number
  plano_transporte: string
  total_lotes: number
  total_pedidos: number
  pecas: number
  cubagem: number
  peso: number
  valor: number
  lotes: PcpCargaBatch[]
}

export interface PcpCargaChunkMeta {
  month: string
  file: string
  count: number
}

export interface PcpCargaManifest {
  updated_at: string
  branch: number
  days_window: number
  date_from: string
  date_to: string
  total_cargas: number
  total_lotes: number
  status_counts: Record<string, number>
  chunks: PcpCargaChunkMeta[]
}

export interface PcpCargaSyncStatus {
  status: 'idle' | 'requested' | 'running' | 'completed' | 'error'
  message?: string
  days_window?: number
  total_cargas?: number
  total_lotes?: number
  elapsed_seconds?: number
  updated_at?: string
  requested_at?: string
}

export interface PcpCargaLiveFilters {
  startDate?: string
  endDate?: string
  startDateCreated?: string
  endDateCreated?: string
  status?: string
  productionLine?: string
  transportPlanId?: string
  carrierDescription?: string
  shipmentId?: string
  batchId?: string
  user?: string
  orderClassification?: string
  limit?: number
  offset?: number
}

export function getCargaStatusLabel(statusId: number): string {
  return PCP_CARGA_STATUS_MAP[statusId] || (statusId ? `${statusId} - Outros` : '-')
}

export function formatDateBR(raw?: string | null): string {
  if (!raw) return '-'
  const s = String(raw).slice(0, 10)
  const parts = s.split('-')
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`
  }
  return s || '-'
}

export function formatDateTimeBR(raw?: string | null): string {
  if (!raw) return '-'
  const s = String(raw).trim()
  const datePart = s.slice(0, 10)
  const timePart = s.slice(11, 19)
  const parts = datePart.split('-')
  if (parts.length === 3 && parts[0].length === 4) {
    const brDate = `${parts[2]}/${parts[1]}/${parts[0]}`
    return timePart ? `${brDate} ${timePart}` : brDate
  }
  return s || '-'
}

export async function fetchPcpCargaManifest(): Promise<PcpCargaManifest | null> {
  return fetchStorageManifestJson<PcpCargaManifest>(PCP_CARGA_BUCKET, SUPABASE_URL)
}

export async function fetchPcpCargaChunk(file: string, cacheKey?: string): Promise<PcpCarga[]> {
  const r2Url = buildR2Url(PCP_CARGA_BUCKET, file)
  const sbUrl = `${SUPABASE_URL}/storage/v1/object/public/${PCP_CARGA_BUCKET}/${file}`
  const data = await fetchVersionedStorageJson<{ records?: PcpCarga[] }>(
    `${PCP_CARGA_BUCKET}/${file}`,
    cacheKey,
    r2Url,
    sbUrl
  )
  return Array.isArray(data?.records) ? (data.records as PcpCarga[]) : []
}

export async function getPcpCargaSyncStatus(): Promise<PcpCargaSyncStatus> {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value, updated_at')
      .eq('cell_key', 'pcp_carga_sync_command')
      .maybeSingle()

    if (!error && data?.value) {
      const parsed = JSON.parse(data.value)
      return { ...parsed, updated_at: parsed.updated_at || data.updated_at }
    }
  } catch { }
  return { status: 'idle' }
}

export async function triggerPcpCargaSync(
  days: number = 90,
  force: boolean = false
): Promise<{ success: boolean; message: string }> {
  const now = new Date().toISOString()
  try {
    // 1. Tenta disparar direto no backend local Express
    try {
      const localRes = await fetch('/api/pcp-carga/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days, force }),
      })
      if (localRes.ok) {
        return {
          success: true,
          message: `Sincronização de Controle de Carga (${days} dias) iniciada no servidor local!`,
        }
      }
    } catch { }

    // 2. Fallback via Supabase para o sentinela corporativo
    await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: 'pcp_carga_sync_command',
          value: JSON.stringify({
            status: 'requested',
            days,
            force,
            requested_at: now,
            updated_at: now,
            message: `Solicitação enviada (${days} dias)... Aguardando sincronizador corporativo.`,
          }),
          updated_at: now,
        },
        { onConflict: 'cell_key' }
      )

    return {
      success: true,
      message: `Sincronização de ${days} dias solicitada!`,
    }
  } catch (err: any) {
    return { success: false, message: err?.message || 'Erro ao solicitar sincronização.' }
  }
}

export async function resetPcpCargaSyncStatus(): Promise<void> {
  const now = new Date().toISOString()
  try {
    await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: 'pcp_carga_sync_command',
          value: JSON.stringify({ status: 'idle', message: '', updated_at: now }),
          updated_at: now,
        },
        { onConflict: 'cell_key' }
      )
  } catch { }
}

export const DEFAULT_GRADE_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/10EkLaddY38M0kdy6YcSTXkral6AJzZHoTPP0TYT86VY'

export function parseGradeSheetUrls(input: string | string[]): string[] {
  const rawList = Array.isArray(input) ? input : String(input || '').split(/[\r\n,;]+/)
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of rawList) {
    const clean = String(item || '').trim()
    if (!clean || !clean.includes('docs.google.com/spreadsheets/d/')) continue
    const idMatch = clean.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
    const gidMatch = clean.match(/[?#&]gid=(\d+)/)
    const key = `${idMatch?.[1] || clean}|${gidMatch?.[1] || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(clean)
  }
  return result
}

export interface PcpCargaGradeConfig {
  sheetUrl: string
  sheetUrls: string[]
  loteColumn: string
  updated_at?: string
}

export async function getPcpCargaGradeConfig(): Promise<PcpCargaGradeConfig> {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value')
      .eq('cell_key', 'pcp_carga_grade_config')
      .maybeSingle()

    if (!error && data?.value) {
      const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value
      const urls = parseGradeSheetUrls(
        Array.isArray(parsed.sheetUrls) && parsed.sheetUrls.length > 0
          ? parsed.sheetUrls
          : parsed.sheetUrl || DEFAULT_GRADE_SHEET_URL
      )
      const finalUrls = urls.length > 0 ? urls : [DEFAULT_GRADE_SHEET_URL]
      return {
        sheetUrl: finalUrls[finalUrls.length - 1],
        sheetUrls: finalUrls,
        loteColumn: String(parsed.loteColumn || 'M').toUpperCase(),
        updated_at: parsed.updated_at,
      }
    }
  } catch {}
  return {
    sheetUrl: DEFAULT_GRADE_SHEET_URL,
    sheetUrls: [DEFAULT_GRADE_SHEET_URL],
    loteColumn: 'M',
  }
}

export async function savePcpCargaGradeConfig(
  sheetUrlsOrUrl: string | string[],
  loteColumn: string = 'M'
): Promise<{ success: boolean; sheetUrls?: string[]; error?: string }> {
  const now = new Date().toISOString()
  const cleanUrls = parseGradeSheetUrls(sheetUrlsOrUrl)
  const cleanCol = (loteColumn.trim().toUpperCase() || 'M')
  if (cleanUrls.length === 0) {
    return { success: false, error: 'Informe pelo menos um link válido do Google Sheets.' }
  }
  const primaryUrl = cleanUrls[cleanUrls.length - 1]
  try {
    const { error } = await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: 'pcp_carga_grade_config',
          value: JSON.stringify({
            sheetUrl: primaryUrl,
            sheetUrls: cleanUrls,
            loteColumn: cleanCol,
            updated_at: now,
          }),
          updated_at: now,
        },
        { onConflict: 'cell_key' }
      )
    if (error) return { success: false, error: error.message }
    return { success: true, sheetUrls: cleanUrls }
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao salvar links da Grade.' }
  }
}

export async function getGradeLotesCache(): Promise<{
  lotes: string[]
  count: number
  tabName?: string
  checked_at?: string
} | null> {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value')
      .eq('cell_key', 'pcp_carga_grade_cache')
      .maybeSingle()
    if (!error && data?.value) {
      const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value
      if (Array.isArray(parsed.lotes) && parsed.lotes.length > 0) {
        return {
          lotes: parsed.lotes,
          count: Number(parsed.count || parsed.lotes.length),
          tabName: parsed.tabName,
          checked_at: parsed.checked_at,
        }
      }
    }
  } catch {}
  return null
}

export async function fetchGradeLotes(
  sheetUrlOrUrls?: string | string[],
  loteColumn?: string,
  gid?: string,
  tabName?: string
): Promise<{
  success: boolean
  lotes: string[]
  count: number
  gid?: string
  tabName?: string
  sheetUrls?: string[]
  sheetCount?: number
  checked_at?: string
  error?: string
}> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 55000)
  const parsedUrls = sheetUrlOrUrls ? parseGradeSheetUrls(sheetUrlOrUrls) : []
  try {
    const res = await fetch('/api/pcp-carga/grade-lotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        sheetUrl: parsedUrls.length === 1 ? parsedUrls[0] : undefined,
        sheetUrls: parsedUrls.length > 0 ? parsedUrls : undefined,
        loteColumn: loteColumn || undefined,
        gid: parsedUrls.length <= 1 ? (gid || undefined) : undefined,
        tabName: parsedUrls.length <= 1 ? (tabName || undefined) : undefined,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok || !json.success) {
      return {
        success: false,
        lotes: [],
        count: 0,
        error: json.error || `Erro HTTP ${res.status} ao verificar a Grade.`,
      }
    }
    return {
      success: true,
      lotes: Array.isArray(json.lotes) ? json.lotes : [],
      count: Number(json.count || 0),
      gid: json.gid || '',
      tabName: json.tabName,
      sheetUrls: Array.isArray(json.sheetUrls) ? json.sheetUrls : undefined,
      sheetCount: typeof json.sheetCount === 'number' ? json.sheetCount : undefined,
      checked_at: json.checked_at,
    }
  } catch (err: any) {
    return {
      success: false,
      lotes: [],
      count: 0,
      error:
        err?.name === 'AbortError'
          ? 'Tempo esgotado (55s) aguardando o Google Sheets. Clique em "Verificar Grade" novamente.'
          : err?.message || 'Erro ao conectar com o verificador da Grade.',
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function runPcpCargaLiveQuery(
  filters: PcpCargaLiveFilters
): Promise<{ success: boolean; records: PcpCarga[]; totalRecords: number; error?: string; source?: 'local' | 'sentinel' }> {
  // 1. Tenta backend local Express
  try {
    const res = await fetch('/api/pcp-carga/live-query', {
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

  // 2. Fallback via Supabase bridge multiusuário (pcp_carga_qreq_<id> -> pcp_carga_qres_<id>)
  const requestId = `c_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const reqKey = `pcp_carga_qreq_${requestId}`
  const resKey = `pcp_carga_qres_${requestId}`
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

export interface GradeCronogramaRow {
  data: string
  idCarga: string
  turno: string
  faixaCarreg: string
  rota: string
  pedidos: number
  pecas: number
  cubTotal: number
  peso: number
  valorTotal: number
  ocupacao: number
  cubCarro: number
  placa: string
  tipo: string
  motorista: string
  transportador: string
  docado: string
  pecasNDocado: number
  status: string
  dataSaida: string
  hsSaida: string
}

export interface GradeCronogramaData {
  spreadsheetId?: string
  sheetUrl?: string
  sheetUrls?: string[]
  dates: string[]
  rows: GradeCronogramaRow[]
  count: number
  updated_at?: string
}

const CRONOGRAMA_LOCAL_KEY = 'magalog_pcp_grade_cronograma_cache_v1'

export async function getGradeCronogramaCache(): Promise<GradeCronogramaData | null> {
  // 1) Instantâneo do localStorage (0 bytes de rede!)
  try {
    const localRaw = localStorage.getItem(CRONOGRAMA_LOCAL_KEY)
    if (localRaw) {
      const parsed = JSON.parse(localRaw)
      if (Array.isArray(parsed?.rows) && parsed.rows.length > 0) {
        return {
          spreadsheetId: parsed.spreadsheetId,
          sheetUrl: parsed.sheetUrl,
          sheetUrls: Array.isArray(parsed.sheetUrls) ? parsed.sheetUrls : undefined,
          dates: Array.isArray(parsed.dates) ? parsed.dates : [],
          rows: parsed.rows,
          count: parsed.count ?? parsed.rows.length,
          updated_at: parsed.updated_at,
        }
      }
    }
  } catch {}

  // 2) Cloudflare R2 via /api/r2-read (0 egress no Supabase!)
  try {
    const r2Res = await fetch('/api/r2-read?key=pcp-grade-cache%2Fcronograma.json')
    if (r2Res.ok) {
      const parsed = await r2Res.json()
      if (Array.isArray(parsed?.rows) && parsed.rows.length > 0) {
        const result: GradeCronogramaData = {
          spreadsheetId: parsed.spreadsheetId,
          sheetUrl: parsed.sheetUrl,
          sheetUrls: Array.isArray(parsed.sheetUrls) ? parsed.sheetUrls : undefined,
          dates: Array.isArray(parsed.dates) ? parsed.dates : [],
          rows: parsed.rows,
          count: parsed.count ?? parsed.rows.length,
          updated_at: parsed.updated_at,
        }
        try {
          localStorage.setItem(CRONOGRAMA_LOCAL_KEY, JSON.stringify(result))
        } catch {}
        return result
      }
    }
  } catch {}

  return null
}

export async function fetchGradeCronograma(
  sheetUrlOrUrls?: string | string[]
): Promise<{ success: boolean; data?: GradeCronogramaData; error?: string }> {
  const parsedUrls = sheetUrlOrUrls ? parseGradeSheetUrls(sheetUrlOrUrls) : []
  try {
    const res = await fetch('/api/pcp-carga/grade-cronograma', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        parsedUrls.length > 0
          ? { sheetUrls: parsedUrls, sheetUrl: parsedUrls[parsedUrls.length - 1] }
          : {}
      ),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok || !json.success) {
      return {
        success: false,
        error: json.error || `Erro HTTP ${res.status} ao consultar Painel do Cronograma.`,
      }
    }
    const cronoData: GradeCronogramaData = {
      spreadsheetId: json.spreadsheetId,
      sheetUrl: json.sheetUrl,
      sheetUrls: Array.isArray(json.sheetUrls) ? json.sheetUrls : undefined,
      dates: json.dates || [],
      rows: json.rows || [],
      count: json.count ?? (json.rows?.length || 0),
      updated_at: json.updated_at,
    }
    try {
      localStorage.setItem(CRONOGRAMA_LOCAL_KEY, JSON.stringify(cronoData))
    } catch {}
    return {
      success: true,
      data: cronoData,
    }
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Erro ao conectar ao servidor para ler o Cronograma.',
    }
  }
}

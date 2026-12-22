import { supabase } from './supabase'
import {
  buildR2Url,
  fetchStorageManifestJson,
  fetchVersionedStorageJson,
  getCachedBlob,
  setCachedBlob,
} from './storageCache'

const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'

const STORAGE_BUCKET = 'pcp-checkin-expedicao'
const IDB_CACHE_KEY = 'pcp_checkin_expedicao_v1'
const CMD_KEY = 'checkin_expedicao_sync_command'
const STATUS_KEY = 'checkin_expedicao_sync_status'
const AUTOSYNC_CONFIG_KEY = 'checkin_expedicao_autosync_config'

export interface CheckInAutoSyncConfig {
  enabled: boolean
  intervalMinutes: number
  dateMode: 'today_plus_1' | 'custom'
  dateStart?: string
  dateEnd?: string
  updated_at?: string
}

export const DEFAULT_CHECKIN_AUTOSYNC_CONFIG: CheckInAutoSyncConfig = {
  enabled: false,
  intervalMinutes: 2,
  dateMode: 'today_plus_1',
}

export interface CheckInExpedicaoColumn {
  key: string
  label: string
  align?: 'left' | 'center' | 'right'
  type?: 'str' | 'num' | 'date'
}

// Todas as 45 colunas na ordem exata do arquivo "Check in Expedição/check in.sql"
// Colunas repetidas diferenciadas com o número 2 (e 3 quando aparece 3 vezes)
export const CHECKIN_EXPEDICAO_COLUMNS: CheckInExpedicaoColumn[] = [
  { key: 'CD_EMPRESA', label: 'CD_EMPRESA', align: 'center' },
  { key: 'NU_CONTENEDOR', label: 'NU_CONTENEDOR', align: 'center' },
  { key: 'NU_SEQ_SEPARACAO', label: 'NU_SEQ_SEPARACAO', align: 'right', type: 'num' },
  { key: 'NU_SEPARACAO', label: 'NU_SEPARACAO', align: 'center' },
  { key: 'NU_TAREFA', label: 'NU_TAREFA', align: 'center' },
  { key: 'ID_CARGA_PCP', label: 'ID_CARGA_PCP', align: 'center' },
  { key: 'CD_CARGA', label: 'CD_CARGA', align: 'center' },
  { key: 'DT_CONVOCACAO', label: 'DT_CONVOCACAO', align: 'center', type: 'date' },
  { key: 'DT_ACEITE', label: 'DT_ACEITE', align: 'center', type: 'date' },
  { key: 'DT_CONCLUSAO', label: 'DT_CONCLUSAO', align: 'center', type: 'date' },
  { key: 'CD_FUNCIONARIO', label: 'CD_FUNCIONARIO', align: 'center' },
  { key: 'NU_TAREFA_2', label: 'NU_TAREFA 2', align: 'center' },
  { key: 'NU_PRIORIDADE', label: 'NU_PRIORIDADE', align: 'right', type: 'num' },
  { key: 'CD_BARRAS_ORIGINAL', label: 'CD_BARRAS_ORIGINAL', align: 'center' },
  { key: 'CD_PRODUTO', label: 'CD_PRODUTO', align: 'center' },
  { key: 'DS_PRODUTO', label: 'DS_PRODUTO', align: 'left' },
  { key: 'CD_ENDERECO', label: 'CD_ENDERECO', align: 'center' },
  { key: 'ID_ENDERECO_BAIXO', label: 'ID_ENDERECO_BAIXO', align: 'center' },
  { key: 'CD_ENDERECO_DESTINO', label: 'CD_ENDERECO_DESTINO', align: 'center' },
  { key: 'CD_PORTA', label: 'CD_PORTA', align: 'center' },
  { key: 'QT_PRODUTO', label: 'QT_PRODUTO', align: 'right', type: 'num' },
  { key: 'QT_SEPARADO', label: 'QT_SEPARADO', align: 'right', type: 'num' },
  { key: 'NU_SEPARACAO_2', label: 'NU_SEPARACAO 2', align: 'center' },
  { key: 'NU_TAREFA_3', label: 'NU_TAREFA 3', align: 'center' },
  { key: 'CD_FUNCIONARIO_2', label: 'CD_FUNCIONARIO 2', align: 'center' },
  { key: 'NM_FUNCIONARIO', label: 'NM_FUNCIONARIO', align: 'left' },
  { key: 'DT_CONVOCACAO_2', label: 'DT_CONVOCACAO 2', align: 'center', type: 'date' },
  { key: 'DT_ACEITE_2', label: 'DT_ACEITE 2', align: 'center', type: 'date' },
  { key: 'DT_SEPARACAO', label: 'DT_SEPARACAO', align: 'center', type: 'date' },
  { key: 'DT_CONCLUSAO_2', label: 'DT_CONCLUSAO 2', align: 'center', type: 'date' },
  { key: 'DT_INICIO_DISTRIBUICAO', label: 'DT_INICIO_DISTRIBUICAO', align: 'center', type: 'date' },
  { key: 'DT_DISTRIBUICAO', label: 'DT_DISTRIBUICAO', align: 'center', type: 'date' },
  { key: 'QT_CONFERIDO', label: 'QT_CONFERIDO', align: 'right', type: 'num' },
  { key: 'NU_NOTA', label: 'NU_NOTA', align: 'center' },
  { key: 'DT_NOTA_FISCAL', label: 'DT_NOTA_FISCAL', align: 'center', type: 'date' },
  { key: 'CUBAGEM', label: 'CUBAGEM', align: 'right', type: 'num' },
  { key: 'DS_MODAL_FRETE', label: 'DS_MODAL_FRETE', align: 'center' },
  { key: 'NU_PEDIDO_ORIGEM', label: 'NU_PEDIDO_ORIGEM', align: 'center' },
  { key: 'DS_SITUACAO', label: 'DS_SITUACAO', align: 'center' },
  { key: 'CD_FILIAL_VENDA', label: 'CD_FILIAL_VENDA', align: 'center' },
  { key: 'DT_ENTREGA', label: 'DT_ENTREGA', align: 'center', type: 'date' },
  { key: 'DT_CARREGAMENTO_PCP', label: 'DT_CARREGAMENTO_PCP', align: 'center', type: 'date' },
  { key: 'CD_GRUPO_SEPARACAO', label: 'CD_GRUPO_SEPARACAO', align: 'center' },
  { key: 'CD_POSTO', label: 'CD_POSTO', align: 'center' },
  { key: 'DS_POSTO', label: 'DS_POSTO', align: 'left' },
]

export interface CheckInExpedicaoManifest {
  updated_at: string
  total_rows: number
  columns: string[]
  files: string[]
  date_start?: string
  date_end?: string
  date_start_br?: string
  date_end_br?: string
  sql_source?: string
}

export interface CheckInExpedicaoSyncStatus {
  status: 'idle' | 'requested' | 'running' | 'success' | 'error'
  message: string
  progress?: number
  total?: number
  elapsed_seconds?: number
  date_start?: string
  date_end?: string
  updated_at?: string
}

export type CheckInExpedicaoRow = Record<string, string | number>

export interface CheckInExpedicaoDataset {
  manifest: CheckInExpedicaoManifest
  columns: string[]
  rows: CheckInExpedicaoRow[]
}

export function getDefaultDateRange(): { start: string; end: string } {
  const now = new Date()
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const fmt = (d: Date) => {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }
  return { start: fmt(now), end: fmt(tomorrow) }
}

export async function fetchCheckInExpedicaoDataset(
  forceRefresh = false
): Promise<CheckInExpedicaoDataset | null> {
  const manifest = await fetchStorageManifestJson<CheckInExpedicaoManifest>(
    STORAGE_BUCKET,
    SUPABASE_URL
  )
  if (!manifest) return null

  const version = manifest.updated_at || `${manifest.total_rows}_${manifest.date_start}_${manifest.date_end}`
  if (!forceRefresh) {
    const cached = await getCachedBlob<CheckInExpedicaoDataset>(IDB_CACHE_KEY, version)
    if (cached && Array.isArray(cached.rows)) {
      return cached
    }
  }

  const files = Array.isArray(manifest.files) ? manifest.files : []
  const chunks = await Promise.all(
    files.map(fname =>
      fetchVersionedStorageJson<{ columns?: string[]; rows?: (string | number)[][] }>(
        `${IDB_CACHE_KEY}_${fname}`,
        version,
        buildR2Url(STORAGE_BUCKET, fname),
        `${SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${fname}`
      )
    )
  )

  const columns =
    Array.isArray(manifest.columns) && manifest.columns.length > 0
      ? manifest.columns
      : CHECKIN_EXPEDICAO_COLUMNS.map(c => c.key)

  const rows: CheckInExpedicaoRow[] = []
  for (const chunk of chunks) {
    if (!chunk || !Array.isArray(chunk.rows)) continue
    const colList = Array.isArray(chunk.columns) && chunk.columns.length > 0 ? chunk.columns : columns
    for (const arr of chunk.rows) {
      const obj: CheckInExpedicaoRow = {}
      for (let i = 0; i < colList.length; i++) {
        obj[colList[i]] = arr[i] ?? ''
      }
      rows.push(obj)
    }
  }

  const dataset: CheckInExpedicaoDataset = { manifest, columns, rows }
  await setCachedBlob(IDB_CACHE_KEY, version, dataset)
  return dataset
}

export async function triggerCheckInExpedicaoSync(
  dateStart: string,
  dateEnd: string
): Promise<void> {
  const nowIso = new Date().toISOString()
  const payload = {
    status: 'requested',
    requested_at: nowIso,
    date_start: dateStart,
    date_end: dateEnd,
    message: `Solicitação enviada ao servidor (${dateStart} até ${dateEnd})...`,
    progress: 5,
    updated_at: nowIso,
  }
  const { error } = await supabase
    .from('performance_metrics')
    .upsert(
      {
        cell_key: CMD_KEY,
        value: JSON.stringify(payload),
        updated_at: nowIso,
      },
      { onConflict: 'cell_key' }
    )
  if (error) throw new Error(error.message)
}

export async function getCheckInExpedicaoSyncStatus(): Promise<CheckInExpedicaoSyncStatus | null> {
  const { data, error } = await supabase
    .from('performance_metrics')
    .select('cell_key, value, updated_at')
    .in('cell_key', [STATUS_KEY, CMD_KEY])

  if (error || !data || data.length === 0) return null

  const parse = (row: any): CheckInExpedicaoSyncStatus | null => {
    try {
      const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch {
      return null
    }
  }

  const cmdRow = data.find(d => d.cell_key === CMD_KEY)
  const statusRow = data.find(d => d.cell_key === STATUS_KEY)
  const cmdParsed = cmdRow ? parse(cmdRow) : null
  const statusParsed = statusRow ? parse(statusRow) : null

  if (cmdParsed && statusParsed) {
    const tCmd = new Date(cmdParsed.updated_at || 0).getTime()
    const tSt = new Date(statusParsed.updated_at || 0).getTime()
    return tCmd >= tSt ? cmdParsed : statusParsed
  }
  return statusParsed || cmdParsed
}

export async function getCheckInAutoSyncConfig(): Promise<CheckInAutoSyncConfig> {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value')
      .eq('cell_key', AUTOSYNC_CONFIG_KEY)
      .maybeSingle()
    if (!error && data?.value) {
      const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value
      if (parsed && typeof parsed === 'object') {
        return {
          enabled: Boolean(parsed.enabled),
          intervalMinutes: Math.max(1, Math.min(120, Number(parsed.intervalMinutes) || 2)),
          dateMode: parsed.dateMode === 'custom' ? 'custom' : 'today_plus_1',
          dateStart: parsed.dateStart || undefined,
          dateEnd: parsed.dateEnd || undefined,
          updated_at: parsed.updated_at,
        }
      }
    }
  } catch {}
  return { ...DEFAULT_CHECKIN_AUTOSYNC_CONFIG }
}

export async function saveCheckInAutoSyncConfig(
  cfg: CheckInAutoSyncConfig
): Promise<CheckInAutoSyncConfig> {
  const nowIso = new Date().toISOString()
  const normalized: CheckInAutoSyncConfig = {
    enabled: Boolean(cfg.enabled),
    intervalMinutes: Math.max(1, Math.min(120, Math.round(Number(cfg.intervalMinutes) || 2))),
    dateMode: cfg.dateMode === 'custom' ? 'custom' : 'today_plus_1',
    dateStart: cfg.dateStart || undefined,
    dateEnd: cfg.dateEnd || undefined,
    updated_at: nowIso,
  }
  const { error } = await supabase
    .from('performance_metrics')
    .upsert(
      {
        cell_key: AUTOSYNC_CONFIG_KEY,
        value: JSON.stringify(normalized),
        updated_at: nowIso,
      },
      { onConflict: 'cell_key' }
    )
  if (error) throw new Error(error.message)
  return normalized
}

// ========================================================================
// LIBERAÇÃO DE COMANDAS (expedicao.magazineluiza.com.br -> R2 pcp-comandas/)
// ========================================================================
const COMANDAS_BUCKET = 'pcp-comandas'
const COMANDAS_IDB_KEY = 'pcp_comandas_v2'

export interface ExpedicaoComandaRecord {
  idcarga: string
  commandId: number
  commandNumber: string
  commandDate: string
  releaseOut: string
  status: string
  statusLabel: string
  vehiclePendence: number
  carPlate?: string
  carrier?: string
  driver?: string
  minutaId?: string
}

export interface ExpedicaoComandaManifest {
  updated_at: string
  branch: number
  date_from: string
  date_to: string
  total_records: number
  file: string
}

export async function fetchExpedicaoComandas(
  forceRefresh = false
): Promise<{ manifest: ExpedicaoComandaManifest | null; records: ExpedicaoComandaRecord[] }> {
  const manifest = await fetchStorageManifestJson<ExpedicaoComandaManifest>(
    COMANDAS_BUCKET,
    SUPABASE_URL
  )
  if (!manifest) return { manifest: null, records: [] }

  const version = manifest.updated_at || String(manifest.total_records || 0)
  if (!forceRefresh) {
    const cached = await getCachedBlob<ExpedicaoComandaRecord[]>(COMANDAS_IDB_KEY, version)
    if (cached && Array.isArray(cached)) {
      return { manifest, records: cached }
    }
  }

  const fname = manifest.file || 'comandas.json'
  const payload = await fetchVersionedStorageJson<{ records?: ExpedicaoComandaRecord[] }>(
    `${COMANDAS_IDB_KEY}_raw`,
    version,
    buildR2Url(COMANDAS_BUCKET, fname),
    `${SUPABASE_URL}/storage/v1/object/public/${COMANDAS_BUCKET}/${fname}`
  )
  const records = Array.isArray(payload?.records) ? payload.records : []
  await setCachedBlob(COMANDAS_IDB_KEY, version, records)
  return { manifest, records }
}

export async function triggerComandasSync(days = 15): Promise<void> {
  const nowIso = new Date().toISOString()
  await supabase
    .from('performance_metrics')
    .upsert(
      {
        cell_key: 'pcp_comandas_sync_command',
        value: JSON.stringify({
          status: 'requested',
          requested_at: nowIso,
          days,
          updated_at: nowIso,
        }),
        updated_at: nowIso,
      },
      { onConflict: 'cell_key' }
    )
}

// ========================================================================
// REGRAS DE SINALIZAÇÃO DE LIBERAÇÃO DE SAÍDA POR TURNO (Check-in 994)
// ========================================================================
export type ShiftRuleKey = '1º' | '2º' | '3º'

export interface ShiftReleaseRule {
  enabled: boolean
  limitTime: string // HH:MM (ex.: "10:00")
}

export interface LiberacaoSaidaRulesConfig {
  shifts: Record<ShiftRuleKey, ShiftReleaseRule>
  flagMissingAfterLimit: boolean
  updatedAt?: string
}

const LIBERACAO_RULES_KEY = 'pcp_checkin_liberacao_rules'

export const DEFAULT_LIBERACAO_SAIDA_RULES: LiberacaoSaidaRulesConfig = {
  shifts: {
    '1º': { enabled: false, limitTime: '22:00' },
    '2º': { enabled: false, limitTime: '23:59' },
    '3º': { enabled: true, limitTime: '10:00' },
  },
  flagMissingAfterLimit: false,
}

function normalizeLiberacaoRules(raw: any): LiberacaoSaidaRulesConfig {
  const normShift = (key: ShiftRuleKey): ShiftReleaseRule => {
    const def = DEFAULT_LIBERACAO_SAIDA_RULES.shifts[key]
    const src = raw?.shifts?.[key]
    const timeStr = typeof src?.limitTime === 'string' && /^\d{2}:\d{2}$/.test(src.limitTime)
      ? src.limitTime
      : def.limitTime
    return {
      enabled: typeof src?.enabled === 'boolean' ? src.enabled : def.enabled,
      limitTime: timeStr,
    }
  }
  return {
    shifts: {
      '1º': normShift('1º'),
      '2º': normShift('2º'),
      '3º': normShift('3º'),
    },
    flagMissingAfterLimit:
      typeof raw?.flagMissingAfterLimit === 'boolean'
        ? raw.flagMissingAfterLimit
        : DEFAULT_LIBERACAO_SAIDA_RULES.flagMissingAfterLimit,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
  }
}

export async function getLiberacaoSaidaRules(): Promise<LiberacaoSaidaRulesConfig> {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value')
      .eq('cell_key', LIBERACAO_RULES_KEY)
      .maybeSingle()

    if (!error && data?.value) {
      const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value
      const normalized = normalizeLiberacaoRules(parsed)
      try {
        localStorage.setItem(LIBERACAO_RULES_KEY, JSON.stringify(normalized))
      } catch {}
      return normalized
    }
  } catch {}

  try {
    const local = localStorage.getItem(LIBERACAO_RULES_KEY)
    if (local) return normalizeLiberacaoRules(JSON.parse(local))
  } catch {}

  return DEFAULT_LIBERACAO_SAIDA_RULES
}

export async function saveLiberacaoSaidaRules(
  cfg: LiberacaoSaidaRulesConfig
): Promise<LiberacaoSaidaRulesConfig> {
  const nowIso = new Date().toISOString()
  const normalized: LiberacaoSaidaRulesConfig = {
    ...normalizeLiberacaoRules(cfg),
    updatedAt: nowIso,
  }
  try {
    localStorage.setItem(LIBERACAO_RULES_KEY, JSON.stringify(normalized))
  } catch {}
  await supabase
    .from('performance_metrics')
    .upsert(
      {
        cell_key: LIBERACAO_RULES_KEY,
        value: JSON.stringify(normalized),
        updated_at: nowIso,
      },
      { onConflict: 'cell_key' }
    )
  return normalized
}

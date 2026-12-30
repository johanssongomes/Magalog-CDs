import { fetchStorageManifestJson } from './storageCache'

const STORAGE_PREFIX = 'ns-eclusa-tableau'
const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'

export interface NsEclusaModalItem {
  modal: string
  qtd: number
  ns_pct: number
}

export interface NsEclusaDailyItem {
  data: string
  ns_pct: number
  qtd?: number
}

export interface NsEclusaTableauManifest {
  updated_at: string
  source_updated_at?: string
  workbook?: string
  cd: string
  total_pedidos: number
  ns_pct: number
  diario_data?: string
  diario_ns_pct?: number
  modais: NsEclusaModalItem[]
  daily?: NsEclusaDailyItem[]
  views_debug?: Array<{
    view: string
    id: string
    headers: string[]
    row_count: number
  }>
}

export async function fetchNsEclusaTableauManifest(
  _forceRefresh = false
): Promise<NsEclusaTableauManifest | null> {
  try {
    const data = await fetchStorageManifestJson<NsEclusaTableauManifest>(
      STORAGE_PREFIX,
      SUPABASE_URL
    )
    if (!data || typeof data !== 'object') return null
    return {
      ...data,
      modais: Array.isArray(data.modais) ? data.modais : [],
      daily: Array.isArray(data.daily) ? data.daily : [],
    }
  } catch {
    return null
  }
}

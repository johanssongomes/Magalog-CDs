import { supabase } from './supabase'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://alwkfgqylejckbgienju.supabase.co'
export const RPP_ESTOQUE_BUCKET = 'rpp-estoque'

export type RppEstoqueCell = string | number | boolean | null

export interface RppEstoqueManifest {
  updated_at: string
  total_rows: number
  columns: string[]
  files: string[]
  sql_source?: string
}

export interface RppEstoqueSyncStatus {
  status: 'idle' | 'requested' | 'running' | 'success' | 'error'
  message?: string
  progress?: number
  total?: number
  elapsed_seconds?: number
  updated_at?: string
}

export async function fetchRppEstoqueSnapshot(): Promise<{
  manifest: RppEstoqueManifest | null
  columns: string[]
  rows: RppEstoqueCell[][]
}> {
  try {
    const mUrl = `${SUPABASE_URL}/storage/v1/object/public/${RPP_ESTOQUE_BUCKET}/manifest.json?t=${Date.now()}`
    const mRes = await fetch(mUrl, { cache: 'no-store' })
    if (!mRes.ok) {
      return { manifest: null, columns: [], rows: [] }
    }
    const manifest = (await mRes.json()) as RppEstoqueManifest
    const columns = Array.isArray(manifest.columns) ? manifest.columns : []
    const files = Array.isArray(manifest.files) ? manifest.files : []

    if (files.length === 0) {
      return { manifest, columns, rows: [] }
    }

    const stamp = encodeURIComponent(manifest.updated_at || String(Date.now()))
    const chunks = await Promise.all(
      files.map(async fname => {
        const url = `${SUPABASE_URL}/storage/v1/object/public/${RPP_ESTOQUE_BUCKET}/${fname}?t=${stamp}`
        const res = await fetch(url, { cache: 'no-store' })
        if (!res.ok) return [] as RppEstoqueCell[][]
        const json = await res.json()
        return Array.isArray(json?.rows) ? (json.rows as RppEstoqueCell[][]) : []
      })
    )

    const rows: RppEstoqueCell[][] = []
    for (const ch of chunks) {
      for (let i = 0; i < ch.length; i++) {
        rows.push(ch[i])
      }
    }

    return { manifest, columns, rows }
  } catch {
    return { manifest: null, columns: [], rows: [] }
  }
}

export async function getEstoqueSyncStatus(): Promise<RppEstoqueSyncStatus | null> {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value, updated_at')
      .eq('cell_key', 'estoque_sync_status')
      .maybeSingle()

    if (error || !data?.value) return null
    const parsed = JSON.parse(data.value) as RppEstoqueSyncStatus
    return { ...parsed, updated_at: parsed.updated_at || data.updated_at }
  } catch {
    return null
  }
}

export async function triggerEstoqueSync(): Promise<{ ok: boolean; error?: string }> {
  try {
    const now = new Date().toISOString()
    const payload = {
      status: 'requested',
      message: 'Solicitação de atualização do Estoque WIS50 enviada ao servidor...',
      progress: 5,
      requested_at: now,
      updated_at: now,
    }
    const { error } = await supabase.from('performance_metrics').upsert(
      [
        { cell_key: 'estoque_sync_command', value: JSON.stringify(payload), updated_at: now },
        { cell_key: 'estoque_sync_status', value: JSON.stringify(payload), updated_at: now },
      ],
      { onConflict: 'cell_key' }
    )
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Erro ao solicitar sincronização' }
  }
}

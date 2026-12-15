import { supabase } from './supabase'
import { buildR2Url, fetchStorageManifestJson, fetchVersionedStorageJson, getCachedBlob, setCachedBlob } from './storageCache'
import { parseNsCsvText, type NsBaseManifest } from './nsBaseService'

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'

export const NS_ECLUSA_BUCKET = 'ns-eclusa-base'
const PM_MANIFEST_KEY = 'ns_eclusa_manifest'
const PM_CHUNK_PREFIX = 'ns_eclusa_chunk_'
const PM_LIVE_OVERLAY_KEY = 'ns_eclusa_live_delivered'

export interface NsEclusaLiveDeliveredItem {
  status_id?: number
  status_nome: string
  data_status: string
  source?: 'mobile' | 'sandiego'
}

export interface NsEclusaLiveStatusItem {
  status_nome: string
  data_status: string
  bucket_override?: 'em_rota' | 'insucesso' | 'nao_rota' | 'ag_saida'
  source: 'mobile' | 'sandiego'
}

export interface NsEclusaLiveOverlay {
  manifest_version: string
  checked_at: string
  total_checked: number
  delivered: Record<string, NsEclusaLiveDeliveredItem>
  latest_status?: Record<string, NsEclusaLiveStatusItem>
}

export async function fetchNsEclusaLiveOverlay(manifestVersion: string): Promise<NsEclusaLiveOverlay | null> {
  if (!manifestVersion) return null
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value')
      .eq('cell_key', PM_LIVE_OVERLAY_KEY)
      .maybeSingle()
    if (error || !data?.value) return null
    const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value
    if (parsed && parsed.manifest_version === manifestVersion && parsed.delivered && typeof parsed.delivered === 'object') {
      return parsed as NsEclusaLiveOverlay
    }
  } catch {}
  return null
}

export async function saveNsEclusaLiveOverlay(overlay: NsEclusaLiveOverlay): Promise<void> {
  try {
    await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: PM_LIVE_OVERLAY_KEY,
          value: JSON.stringify(overlay),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'cell_key' }
      )
  } catch {}
}

export { parseNsCsvText }
export type NsEclusaManifest = NsBaseManifest

async function fetchStorageManifest(): Promise<NsEclusaManifest | null> {
  try {
    const m = await fetchStorageManifestJson<NsEclusaManifest>(NS_ECLUSA_BUCKET, SUPABASE_URL)
    return m ? { ...m, storage_mode: 'storage' } : null
  } catch {
    return null
  }
}

async function fetchMetricsManifest(): Promise<NsEclusaManifest | null> {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value, updated_at')
      .eq('cell_key', PM_MANIFEST_KEY)
      .maybeSingle()
    if (error || !data?.value) return null
    const m = JSON.parse(data.value) as NsEclusaManifest
    return { ...m, updated_at: m.updated_at || data.updated_at, storage_mode: 'metrics' }
  } catch {
    return null
  }
}

export async function fetchNsEclusaSnapshot(): Promise<{
  manifest: NsEclusaManifest | null
  columns: string[]
  rows: string[][]
}> {
  try {
    const [storageMan, metricsMan] = await Promise.all([fetchStorageManifest(), fetchMetricsManifest()])

    let chosen: NsEclusaManifest | null = null
    if (storageMan && metricsMan) {
      const tStorage = new Date(storageMan.updated_at || 0).getTime()
      const tMetrics = new Date(metricsMan.updated_at || 0).getTime()
      chosen = tMetrics >= tStorage ? metricsMan : storageMan
    } else {
      chosen = metricsMan || storageMan
    }

    if (!chosen) return { manifest: null, columns: [], rows: [] }

    const columns = Array.isArray(chosen.columns) ? chosen.columns : []
    const files = Array.isArray(chosen.files) ? chosen.files : []
    if (files.length === 0) return { manifest: chosen, columns, rows: [] }

    if (chosen.storage_mode === 'metrics') {
      const version = chosen.updated_at || ''
      const cacheKey = `${NS_ECLUSA_BUCKET}/metrics_all`
      const expectedRows = Number(chosen.total_rows || 0)
      if (version) {
        const cachedRows = await getCachedBlob<string[][]>(cacheKey, version)
        if (cachedRows && (expectedRows === 0 || cachedRows.length >= expectedRows)) {
          return { manifest: chosen, columns, rows: cachedRows }
        }
      }
      const chunks: string[][][] = new Array(files.length).fill([])
      const concurrency = 3
      for (let i = 0; i < files.length; i += concurrency) {
        const batch = files.slice(i, i + concurrency)
        await Promise.all(
          batch.map(async (cellKey, bIdx) => {
            for (let attempt = 0; attempt < 3; attempt++) {
              const { data, error } = await supabase
                .from('performance_metrics')
                .select('value')
                .eq('cell_key', cellKey)
                .maybeSingle()
              if (!error && data?.value) {
                try {
                  const parsed = JSON.parse(data.value)
                  if (Array.isArray(parsed?.rows)) {
                    chunks[i + bIdx] = parsed.rows as string[][]
                    return
                  }
                } catch {}
              }
              await new Promise(r => setTimeout(r, 400 * (attempt + 1)))
            }
          })
        )
      }
      const rows: string[][] = []
      for (const ch of chunks) {
        for (let i = 0; i < ch.length; i++) rows.push(ch[i])
      }
      if (version && rows.length > 0 && (expectedRows === 0 || rows.length >= expectedRows)) {
        await setCachedBlob(cacheKey, version, rows)
      }
      return { manifest: chosen, columns, rows }
    }

    // Modo Storage público: R2 (Egress grátis) + cache IndexedDB + fallback Supabase
    const version = chosen.updated_at || ''
    const chunks: string[][][] = new Array(files.length).fill([])
    const r2Concurrency = 4
    for (let i = 0; i < files.length; i += r2Concurrency) {
      const batch = files.slice(i, i + r2Concurrency)
      await Promise.all(
        batch.map(async (fname, bIdx) => {
          const r2Url = buildR2Url(NS_ECLUSA_BUCKET, fname)
          const sbUrl = `${SUPABASE_URL}/storage/v1/object/public/${NS_ECLUSA_BUCKET}/${fname}`
          for (let attempt = 0; attempt < 2; attempt++) {
            const json = await fetchVersionedStorageJson<{ rows?: string[][] }>(
              `${NS_ECLUSA_BUCKET}/${fname}`,
              version,
              r2Url,
              sbUrl
            )
            if (Array.isArray(json?.rows)) {
              chunks[i + bIdx] = json.rows as string[][]
              return
            }
            await new Promise(r => setTimeout(r, 300 * (attempt + 1)))
          }
        })
      )
    }

    const rows: string[][] = []
    for (const ch of chunks) {
      for (let i = 0; i < ch.length; i++) rows.push(ch[i])
    }
    return { manifest: chosen, columns, rows }
  } catch {
    return { manifest: null, columns: [], rows: [] }
  }
}

async function tryUploadViaServerless(filename: string, payload: unknown): Promise<boolean> {
  try {
    const res = await fetch('/api/ns/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, payload, bucket: NS_ECLUSA_BUCKET }),
    })
    return res.ok
  } catch {
    return false
  }
}

export async function uploadNsEclusaSnapshot(
  columns: string[],
  rows: string[][],
  sourceFile: string,
  onProgress?: (pct: number, msg: string) => void
): Promise<{ ok: boolean; manifest?: NsEclusaManifest; error?: string }> {
  try {
    const nowIso = new Date().toISOString()

    // 1. Tenta primeiro via endpoint serverless (/api/ns/upload -> Cloudflare R2)
    const storageChunkSize = 1500
    const firstSlice = rows.slice(0, storageChunkSize)
    onProgress?.(22, 'Verificando canal de armazenamento (R2)...')
    const canUseServerless = await tryUploadViaServerless('chunk_0.json', { rows: firstSlice })

    if (canUseServerless) {
      const totalChunks = Math.max(1, Math.ceil(rows.length / storageChunkSize))
      const files: string[] = ['chunk_0.json']

      for (let ci = 1; ci < totalChunks; ci++) {
        const start = ci * storageChunkSize
        const slice = rows.slice(start, start + storageChunkSize)
        const fname = `chunk_${ci}.json`
        onProgress?.(
          Math.round(((ci + 0.5) / (totalChunks + 1)) * 100),
          `Enviando parte ${ci + 1} de ${totalChunks} (${slice.length.toLocaleString('pt-BR')} linhas)...`
        )
        const ok = await tryUploadViaServerless(fname, { rows: slice })
        if (!ok) throw new Error(`Falha ao enviar ${fname} via servidor.`)
        files.push(fname)
      }

      const manifest: NsEclusaManifest = {
        updated_at: nowIso,
        total_rows: rows.length,
        columns,
        files,
        source_file: sourceFile,
        storage_mode: 'storage',
      }
      onProgress?.(95, 'Salvando manifesto da NS Eclusa Base...')
      const okMan = await tryUploadViaServerless('manifest.json', manifest)
      if (!okMan) throw new Error('Falha ao salvar manifest.json via servidor.')
      onProgress?.(100, 'NS Eclusa Base publicada com sucesso!')
      return { ok: true, manifest }
    }

    // 2. Fallback automático: grava em chunks na tabela performance_metrics
    const dbChunkSize = 2000
    const totalChunks = Math.max(1, Math.ceil(rows.length / dbChunkSize))
    const chunkKeys: string[] = []

    for (let ci = 0; ci < totalChunks; ci++) {
      const start = ci * dbChunkSize
      const slice = rows.slice(start, start + dbChunkSize)
      const cellKey = `${PM_CHUNK_PREFIX}${ci}`
      onProgress?.(
        Math.round(((ci + 0.5) / (totalChunks + 1)) * 100),
        `Salvando parte ${ci + 1} de ${totalChunks} (${slice.length.toLocaleString('pt-BR')} linhas)...`
      )
      const { error } = await supabase.from('performance_metrics').upsert(
        {
          cell_key: cellKey,
          value: JSON.stringify({ rows: slice }),
          updated_at: nowIso,
        },
        { onConflict: 'cell_key' }
      )
      if (error) {
        throw new Error(`Falha ao gravar ${cellKey}: ${error.message}`)
      }
      chunkKeys.push(cellKey)
    }

    const manifest: NsEclusaManifest = {
      updated_at: nowIso,
      total_rows: rows.length,
      columns,
      files: chunkKeys,
      source_file: sourceFile,
      storage_mode: 'metrics',
    }

    onProgress?.(95, 'Salvando manifesto da NS Eclusa Base...')
    const { error: manErr } = await supabase.from('performance_metrics').upsert(
      {
        cell_key: PM_MANIFEST_KEY,
        value: JSON.stringify(manifest),
        updated_at: nowIso,
      },
      { onConflict: 'cell_key' }
    )
    if (manErr) {
      throw new Error(`Falha ao gravar manifesto: ${manErr.message}`)
    }

    onProgress?.(100, 'NS Eclusa Base salva na nuvem com sucesso!')
    return { ok: true, manifest }
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Erro ao publicar NS Eclusa Base na nuvem.' }
  }
}

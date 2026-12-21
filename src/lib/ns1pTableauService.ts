import {
  fetchStorageManifestJson,
  fetchVersionedStorageJson,
  buildR2Url,
  buildDirectR2Url,
} from './storageCache'

const STORAGE_PREFIX = 'ns-1p-tableau'
const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'

export interface Ns1pTableauManifest {
  updated_at: string
  source_updated_at?: string
  workbook?: string
  view?: string
  total_rows: number
  total_pedidos: number
  cds: string[]
  dicts: {
    modais: string[]
    prazos: string[]
    statuses: string[]
    transps: string[]
    linhas: string[]
  }
  files: string[]
}

export interface Ns1pTableauRow {
  cd: string
  dataPrevista: string // DD/MM/YYYY
  modal: string
  prazo: string
  status: string
  transportador: string
  linha: string
  qtd: number
}

export interface Ns1pTableauDataset {
  manifest: Ns1pTableauManifest
  rows: Ns1pTableauRow[]
}

export function isStatusNoPrazo(statusRaw: string): boolean {
  const s = String(statusRaw || '').trim().toUpperCase()
  if (!s) return false
  return (
    s.includes('NO PRAZO') ||
    s.includes('OK') ||
    s.includes('DENTRO') ||
    s.includes('ENTREGUE NO PRAZO') ||
    s === 'PRAZO OK'
  )
}

export async function fetchNs1pTableauDataset(
  forceRefresh = false
): Promise<Ns1pTableauDataset | null> {
  const manifest = await fetchStorageManifestJson<Ns1pTableauManifest>(
    STORAGE_PREFIX,
    SUPABASE_URL
  )
  if (!manifest || !Array.isArray(manifest.files) || manifest.files.length === 0) {
    return null
  }

  const version = forceRefresh ? `${manifest.updated_at}_${Date.now()}` : manifest.updated_at
  const parts = await Promise.all(
    manifest.files.map(file =>
      fetchVersionedStorageJson<{ rows: any[][] }>(
        `ns1p_tableau_${file}`,
        version,
        buildR2Url(STORAGE_PREFIX, file),
        buildDirectR2Url(STORAGE_PREFIX, file)
      ).catch(() => ({ rows: [] }))
    )
  )

  const { modais, prazos, statuses, transps, linhas } = manifest.dicts
  const expanded: Ns1pTableauRow[] = []
  for (const part of parts) {
    const rawRows = Array.isArray(part?.rows) ? part.rows : []
    for (const r of rawRows) {
      expanded.push({
        cd: String(r[0] ?? ''),
        dataPrevista: String(r[1] ?? ''),
        modal: modais[r[2]] ?? '',
        prazo: prazos[r[3]] ?? '',
        status: statuses[r[4]] ?? '',
        transportador: transps[r[5]] ?? '',
        linha: linhas[r[6]] ?? '',
        qtd: Number(r[7] ?? 0) || 0,
      })
    }
  }

  return { manifest, rows: expanded }
}

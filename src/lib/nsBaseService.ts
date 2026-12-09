const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://alwkfgqylejckbgienju.supabase.co'
const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFsd2tmZ3F5bGVqY2tiZ2llbmp1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ2MTMzMjksImV4cCI6MjA5MDE4OTMyOX0.k2M8e6P4k0vQ2sS_aB2K8r9w3e7s8F5v2j0h7f4c9qE'

export const NS_BASE_BUCKET = 'ns-base'

export interface NsBaseManifest {
  updated_at: string
  total_rows: number
  columns: string[]
  files: string[]
  source_file?: string
}

/**
 * Parser CSV rápido para arquivos separados por ponto-e-vírgula (;) com suporte a aspas.
 */
export function parseNsCsvText(rawText: string): { columns: string[]; rows: string[][] } {
  const text = rawText.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false

  const len = text.length
  for (let i = 0; i < len; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          currentField += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        currentField += ch
      }
    } else {
      if (ch === '"') {
        inQuotes = true
      } else if (ch === ';') {
        currentRow.push(currentField.trim())
        currentField = ''
      } else if (ch === '\r') {
        if (i + 1 < len && text[i + 1] === '\n') i++
        currentRow.push(currentField.trim())
        if (currentRow.length > 1 || currentRow[0] !== '') {
          rows.push(currentRow)
        }
        currentRow = []
        currentField = ''
      } else if (ch === '\n') {
        currentRow.push(currentField.trim())
        if (currentRow.length > 1 || currentRow[0] !== '') {
          rows.push(currentRow)
        }
        currentRow = []
        currentField = ''
      } else {
        currentField += ch
      }
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim())
    if (currentRow.length > 1 || currentRow[0] !== '') {
      rows.push(currentRow)
    }
  }

  if (rows.length === 0) return { columns: [], rows: [] }
  const columns = rows[0]
  const dataRows = rows.slice(1)
  return { columns, rows: dataRows }
}

export async function fetchNsBaseSnapshot(): Promise<{
  manifest: NsBaseManifest | null
  columns: string[]
  rows: string[][]
}> {
  try {
    const mUrl = `${SUPABASE_URL}/storage/v1/object/public/${NS_BASE_BUCKET}/manifest.json?t=${Date.now()}`
    const mRes = await fetch(mUrl, { cache: 'no-store' })
    if (!mRes.ok) return { manifest: null, columns: [], rows: [] }

    const manifest = (await mRes.json()) as NsBaseManifest
    const columns = Array.isArray(manifest.columns) ? manifest.columns : []
    const files = Array.isArray(manifest.files) ? manifest.files : []
    if (files.length === 0) return { manifest, columns, rows: [] }

    const stamp = encodeURIComponent(manifest.updated_at || String(Date.now()))
    const chunks = await Promise.all(
      files.map(async fname => {
        const url = `${SUPABASE_URL}/storage/v1/object/public/${NS_BASE_BUCKET}/${fname}?t=${stamp}`
        const res = await fetch(url, { cache: 'no-store' })
        if (!res.ok) return [] as string[][]
        const json = await res.json()
        return Array.isArray(json?.rows) ? (json.rows as string[][]) : []
      })
    )

    const rows: string[][] = []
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

export async function uploadNsBaseSnapshot(
  columns: string[],
  rows: string[][],
  sourceFile: string,
  onProgress?: (pct: number, msg: string) => void
): Promise<{ ok: boolean; manifest?: NsBaseManifest; error?: string }> {
  try {
    const chunkSize = 5000
    const totalChunks = Math.max(1, Math.ceil(rows.length / chunkSize))
    const files: string[] = []

    const uploadJson = async (filename: string, obj: unknown) => {
      const url = `${SUPABASE_URL}/storage/v1/object/${NS_BASE_BUCKET}/${filename}`
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          'Content-Type': 'application/json',
          'x-upsert': 'true',
          'cache-control': '60',
        },
        body: JSON.stringify(obj),
      })
      if (!res.ok) {
        const txt = await res.text().catch(() => '')
        throw new Error(`Falha ao enviar ${filename} (HTTP ${res.status}): ${txt.slice(0, 180)}`)
      }
    }

    for (let ci = 0; ci < totalChunks; ci++) {
      const start = ci * chunkSize
      const slice = rows.slice(start, start + chunkSize)
      const fname = `chunk_${ci}.json`
      onProgress?.(
        Math.round(((ci + 0.5) / (totalChunks + 1)) * 100),
        `Enviando parte ${ci + 1} de ${totalChunks} (${slice.length.toLocaleString('pt-BR')} linhas)...`
      )
      await uploadJson(fname, { rows: slice })
      files.push(fname)
    }

    const manifest: NsBaseManifest = {
      updated_at: new Date().toISOString(),
      total_rows: rows.length,
      columns,
      files,
      source_file: sourceFile,
    }
    onProgress?.(95, 'Salvando manifesto da NS Base...')
    await uploadJson('manifest.json', manifest)
    onProgress?.(100, 'NS Base publicada com sucesso!')

    return { ok: true, manifest }
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Erro ao publicar NS Base no Supabase Storage.' }
  }
}

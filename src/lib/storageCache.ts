// Cache persistente em IndexedDB versionado por `manifest.updated_at`
// Evita re-download de dezenas de MB do Supabase Storage em F5 / trocas de aba (~95% menos Egress)

const DB_NAME = 'magalog_storage_cache_v1'
const STORE_NAME = 'blobs'

interface CachedEntry<T = any> {
  key: string
  version: string
  data: T
  savedAt: number
}

let dbPromise: Promise<IDBDatabase> | null = null

function openCacheDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB indisponível'))
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbPromise
}

export async function getCachedBlob<T = any>(key: string, expectedVersion?: string): Promise<T | null> {
  try {
    const db = await openCacheDb()
    return await new Promise<T | null>(resolve => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => {
        const entry = req.result as CachedEntry<T> | undefined
        if (!entry) return resolve(null)
        if (expectedVersion && entry.version !== expectedVersion) return resolve(null)
        resolve(entry.data)
      }
      req.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

export async function setCachedBlob<T = any>(key: string, version: string, data: T): Promise<void> {
  try {
    const db = await openCacheDb()
    await new Promise<void>(resolve => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const entry: CachedEntry<T> = { key, version, data, savedAt: Date.now() }
      tx.objectStore(STORE_NAME).put(entry)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch {}
}

/**
 * Busca um JSON de URL do Supabase Storage usando cache IndexedDB versionado.
 * Se a versão (ex.: `manifest.updated_at`) já estiver salva localmente, retorna em 0ms sem gastar banda (Egress).
 */
export async function fetchVersionedStorageJson<T = any>(
  cacheKey: string,
  version: string | undefined,
  baseUrl: string
): Promise<T | null> {
  const cleanVersion = (version || '').trim()
  if (cleanVersion) {
    const cached = await getCachedBlob<T>(cacheKey, cleanVersion)
    if (cached !== null) return cached
  }

  const sep = baseUrl.includes('?') ? '&' : '?'
  const url = cleanVersion ? `${baseUrl}${sep}v=${encodeURIComponent(cleanVersion)}` : baseUrl
  const res = await fetch(url)
  if (!res.ok) return null
  const json = (await res.json()) as T

  if (cleanVersion && json !== null) {
    await setCachedBlob(cacheKey, cleanVersion, json)
  }
  return json
}

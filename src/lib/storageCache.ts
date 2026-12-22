// Cache persistente em IndexedDB versionado por `manifest.updated_at`
// + Leitura prioritária no Cloudflare R2 (Egress grátis ilimitado) com fallback automático para Supabase Storage

const DB_NAME = 'magalog_storage_cache_v1'
const STORE_NAME = 'blobs'

export const R2_PUBLIC_URL = (
  import.meta.env.VITE_R2_PUBLIC_URL || 'https://pub-53871ee50c0e40e1b7ddb8d3777b792b.r2.dev'
).replace(/\/+$/, '')

// Proxy externo opcional (ex.: Cloudflare Worker gratuito) para ZERO tráfego de dados na Vercel
export const R2_PROXY_BASE_URL = (
  import.meta.env.VITE_R2_PROXY_URL || ''
).replace(/\/+$/, '')

// Detecta automaticamente bloqueio de firewall corporativo (ex.: 403 Web Filter Violation em *.workers.dev)
// e chaveia instantaneamente para o proxy server-side /api/r2-read da Vercel durante a sessão.
let externalProxyBlocked = false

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

export function buildVercelR2ProxyUrl(bucket: string, file: string): string {
  const key = encodeURIComponent(`${bucket}/${file}`)
  return `/api/r2-read?key=${key}`
}

export function buildR2Url(bucket: string, file: string): string {
  const key = encodeURIComponent(`${bucket}/${file}`)
  // Prioriza Cloudflare Worker externo (0 GB na Vercel) se configurado e acessível nesta rede
  if (R2_PROXY_BASE_URL && !externalProxyBlocked) {
    return `${R2_PROXY_BASE_URL}?key=${key}`
  }
  // Fallback seguro: proxy Edge na própria Vercel (/api/r2-read) — liberado na rede corporativa
  return `/api/r2-read?key=${key}`
}

function rewriteExternalProxyToVercel(url: string): string | null {
  if (!R2_PROXY_BASE_URL || !url.startsWith(R2_PROXY_BASE_URL)) return null
  return url.replace(R2_PROXY_BASE_URL, '/api/r2-read')
}

export function buildDirectR2Url(bucket: string, file: string): string {
  return `${R2_PUBLIC_URL}/${bucket}/${file}`
}

function appendCacheBuster(url: string, ts: number): string {
  return url.includes('?') ? `${url}&t=${ts}` : `${url}?t=${ts}`
}

/**
 * Busca manifest.json priorizando Cloudflare R2 (via /api/r2-read sem bloqueio de firewall),
 * com fallback para R2 direto e Supabase Storage.
 */
export async function fetchStorageManifestJson<T = any>(
  bucket: string,
  supabaseUrl: string
): Promise<T | null> {
  const ts = Date.now()
  const primaryManifestUrl = buildR2Url(bucket, 'manifest.json')
  try {
    // Sem ?t= no proxy para permitir compartilhamento de cache na Edge (s-maxage=30) entre todos os usuários
    const proxyRes = await fetch(primaryManifestUrl)
    if (proxyRes.ok) {
      return (await proxyRes.json()) as T
    }
    if (R2_PROXY_BASE_URL && primaryManifestUrl.startsWith(R2_PROXY_BASE_URL)) {
      externalProxyBlocked = true
    }
  } catch {
    if (R2_PROXY_BASE_URL && primaryManifestUrl.startsWith(R2_PROXY_BASE_URL)) {
      externalProxyBlocked = true
    }
  }

  // Fallback imediato para proxy server-side da Vercel (evita bloqueio corporativo em *.workers.dev)
  if (externalProxyBlocked && primaryManifestUrl !== buildVercelR2ProxyUrl(bucket, 'manifest.json')) {
    try {
      const vercelRes = await fetch(buildVercelR2ProxyUrl(bucket, 'manifest.json'))
      if (vercelRes.ok) {
        return (await vercelRes.json()) as T
      }
    } catch {}
  }

  if (!externalProxyBlocked) {
    try {
      const r2Res = await fetch(appendCacheBuster(buildDirectR2Url(bucket, 'manifest.json'), ts), { cache: 'no-store' })
      if (r2Res.ok) {
        return (await r2Res.json()) as T
      }
    } catch {}
  }

  try {
    const sbRes = await fetch(`${supabaseUrl}/storage/v1/object/public/${bucket}/manifest.json?t=${ts}`, {
      cache: 'no-store',
    })
    if (sbRes.ok) {
      return (await sbRes.json()) as T
    }
  } catch {}

  return null
}

/**
 * Busca um JSON versionado usando:
 * 1) Cache local IndexedDB (0 ms, 0 bytes de rede) se a versão coincidir;
 * 2) Cloudflare R2 (Egress grátis ilimitado);
 * 3) Fallback automático para Supabase Storage.
 */
export async function fetchVersionedStorageJson<T = any>(
  cacheKey: string,
  version: string | undefined,
  primaryUrl: string,
  fallbackUrl?: string
): Promise<T | null> {
  const cleanVersion = (version || '').trim()
  if (cleanVersion) {
    const cached = await getCachedBlob<T>(cacheKey, cleanVersion)
    if (cached !== null) return cached
  }

  const withVersion = (u: string) => {
    const sep = u.includes('?') ? '&' : '?'
    return cleanVersion ? `${u}${sep}v=${encodeURIComponent(cleanVersion)}` : u
  }

  let json: T | null = null
  const rewrittenPrimary = externalProxyBlocked
    ? rewriteExternalProxyToVercel(primaryUrl) || primaryUrl
    : primaryUrl

  try {
    const res = await fetch(withVersion(rewrittenPrimary))
    if (res.ok) {
      json = (await res.json()) as T
    } else if (R2_PROXY_BASE_URL && rewrittenPrimary.startsWith(R2_PROXY_BASE_URL)) {
      externalProxyBlocked = true
    }
  } catch {
    if (R2_PROXY_BASE_URL && rewrittenPrimary.startsWith(R2_PROXY_BASE_URL)) {
      externalProxyBlocked = true
    }
  }

  // Fallback imediato para /api/r2-read na Vercel se o Worker externo estiver bloqueado pelo firewall
  if (json === null && externalProxyBlocked) {
    const vercelUrl = rewriteExternalProxyToVercel(primaryUrl)
    if (vercelUrl && vercelUrl !== rewrittenPrimary) {
      try {
        const resV = await fetch(withVersion(vercelUrl))
        if (resV.ok) {
          json = (await resV.json()) as T
        }
      } catch {}
    }
  }

  if (json === null && fallbackUrl) {
    try {
      const res2 = await fetch(withVersion(fallbackUrl))
      if (res2.ok) {
        json = (await res2.json()) as T
      }
    } catch {}
  }

  if (cleanVersion && json !== null) {
    await setCachedBlob(cacheKey, cleanVersion, json)
  }
  return json
}

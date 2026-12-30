export const config = {
  runtime: 'edge',
}

const R2_PUBLIC_URL = (
  process.env.VITE_R2_PUBLIC_URL ||
  process.env.R2_PUBLIC_URL ||
  'https://pub-53871ee50c0e40e1b7ddb8d3777b792b.r2.dev'
).replace(/\/+$/, '')

const ALLOWED_PREFIXES = [
  'ns-eclusa-base/',
  'ns-eclusa-tableau/',
  'ns-1p-tableau/',
  'ns-base/',
  'pcp-api-orders/',
  'pcp-controle-carga/',
  'pcp-mobile-entregas/',
  'pcp-estoque/',
  'pcp-checkin-expedicao/',
  'pcp-comandas/',
  'pcp-grade-cache/',
  'pcp-js-martins/',
  'kanban-cd994/',
  'rpp-estoque/',
]

export default async function handler(req) {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    })
  }

  const url = new URL(req.url)
  const rawKey = (url.searchParams.get('key') || '').trim().replace(/^\/+/, '')

  if (
    !rawKey ||
    rawKey.includes('..') ||
    !ALLOWED_PREFIXES.some(prefix => rawKey.startsWith(prefix))
  ) {
    return new Response(JSON.stringify({ error: 'Invalid key' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    })
  }

  const isManifest = rawKey.endsWith('manifest.json')
  const versionParam = (url.searchParams.get('v') || '').trim()
  const hasVersion = Boolean(versionParam)

  // Faz proxy server-side na Vercel (NÃO redireciona 302 para *.workers.dev porque a rede corporativa
  // bloqueia *.workers.dev e *.r2.dev com 403 Web Filter Violation).
  const targetUrl = hasVersion
    ? `${R2_PUBLIC_URL}/${rawKey}?v=${encodeURIComponent(versionParam)}`
    : `${R2_PUBLIC_URL}/${rawKey}`

  try {
    const upstream = await fetch(targetUrl, {
      cache: isManifest ? 'no-store' : 'default',
    })

    if (!upstream.ok) {
      return new Response(JSON.stringify({ error: `R2 HTTP ${upstream.status}` }), {
        status: upstream.status,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        },
      })
    }

    const headers = new Headers()
    headers.set('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8')
    headers.set('Access-Control-Allow-Origin', '*')
    // Cache agressivo na Edge da Vercel para cortar drasticamente Fast Origin Transfer (10 GB grátis)
    if (isManifest) {
      headers.set('Cache-Control', 'public, max-age=0, s-maxage=30, stale-while-revalidate=60')
      headers.set('CDN-Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60')
    } else if (hasVersion) {
      headers.set('Cache-Control', 'public, max-age=86400, s-maxage=86400, immutable')
      headers.set('CDN-Cache-Control', 'public, s-maxage=86400, immutable')
    } else {
      headers.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=120')
      headers.set('CDN-Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120')
    }

    return new Response(upstream.body, {
      status: 200,
      headers,
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: err?.message || 'R2 proxy error' }), {
      status: 502,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    })
  }
}

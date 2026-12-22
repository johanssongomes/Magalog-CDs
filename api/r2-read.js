export const config = {
  runtime: 'edge',
}

const R2_PUBLIC_URL = (
  process.env.VITE_R2_PUBLIC_URL ||
  process.env.R2_PUBLIC_URL ||
  'https://pub-53871ee50c0e40e1b7ddb8d3777b792b.r2.dev'
).replace(/\/+$/, '')

const R2_PROXY_URL = (
  process.env.VITE_R2_PROXY_URL ||
  process.env.R2_PROXY_URL ||
  'https://magalog-r2-proxy.johanssonmartinsx.workers.dev'
).replace(/\/+$/, '')

const ALLOWED_PREFIXES = [
  'ns-eclusa-base/',
  'ns-1p-tableau/',
  'ns-base/',
  'pcp-api-orders/',
  'pcp-controle-carga/',
  'pcp-mobile-entregas/',
  'pcp-estoque/',
  'pcp-checkin-expedicao/',
  'pcp-comandas/',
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
  const hasVersion = Boolean(url.searchParams.get('v'))

  // Redireciona (302) direto para o Cloudflare Worker para ZERO bytes de corpo trafegando pela Vercel,
  // inclusive para abas antigas que ainda não deram F5!
  if (R2_PROXY_URL) {
    const redirectUrl = new URL(R2_PROXY_URL)
    redirectUrl.searchParams.set('key', rawKey)
    if (hasVersion) redirectUrl.searchParams.set('v', url.searchParams.get('v'))
    return new Response(null, {
      status: 302,
      headers: {
        Location: redirectUrl.toString(),
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': isManifest ? 'public, max-age=0, s-maxage=30' : 'public, max-age=3600',
      },
    })
  }

  const targetUrl = `${R2_PUBLIC_URL}/${rawKey}`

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
      headers.set('Cache-Control', 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400')
      headers.set('CDN-Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400')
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

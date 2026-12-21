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
    headers.set(
      'Cache-Control',
      isManifest ? 'no-store, max-age=0' : 'public, max-age=300, stale-while-revalidate=600'
    )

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

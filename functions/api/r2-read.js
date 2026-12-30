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

export async function onRequest(context) {
  const { request, env } = context

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    })
  }

  const url = new URL(request.url)
  const rawKey = (url.searchParams.get('key') || '').trim().replace(/^\/+/, '')

  if (
    !rawKey ||
    rawKey.includes('..') ||
    !ALLOWED_PREFIXES.some(prefix => rawKey.startsWith(prefix))
  ) {
    return new Response(JSON.stringify({ error: 'Invalid key' }), {
      status: 400,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      },
    })
  }

  const isManifest = rawKey.endsWith('manifest.json')
  const versionParam = (url.searchParams.get('v') || '').trim()
  const hasVersion = Boolean(versionParam)

  const headers = new Headers()
  headers.set('Access-Control-Allow-Origin', '*')
  if (isManifest) {
    headers.set('Cache-Control', 'public, max-age=0, s-maxage=20, stale-while-revalidate=60')
  } else if (hasVersion) {
    headers.set('Cache-Control', 'public, max-age=86400, s-maxage=86400, immutable')
  } else {
    headers.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=120')
  }

  // 1) Leitura NATIVA do Cloudflare R2 (binding "R2") — 0 egress, 0 latência externa
  if (env?.R2 && typeof env.R2.get === 'function') {
    try {
      const obj = await env.R2.get(rawKey)
      if (!obj) {
        return new Response(JSON.stringify({ error: 'Not found in R2' }), {
          status: 404,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store',
          },
        })
      }
      headers.set('Content-Type', obj.httpMetadata?.contentType || 'application/json; charset=utf-8')
      if (obj.httpEtag) headers.set('ETag', obj.httpEtag)
      return new Response(obj.body, { status: 200, headers })
    } catch (err) {
      return new Response(JSON.stringify({ error: err?.message || 'R2 binding error' }), {
        status: 502,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        },
      })
    }
  }

  // 2) Fallback caso o binding R2 ainda não esteja anexado no painel do Cloudflare Pages
  const r2PublicUrl = (
    env?.VITE_R2_PUBLIC_URL ||
    env?.R2_PUBLIC_URL ||
    'https://pub-53871ee50c0e40e1b7ddb8d3777b792b.r2.dev'
  ).replace(/\/+$/, '')

  const targetUrl = hasVersion
    ? `${r2PublicUrl}/${rawKey}?v=${encodeURIComponent(versionParam)}`
    : `${r2PublicUrl}/${rawKey}`

  try {
    const upstream = await fetch(targetUrl, {
      cf: {
        cacheEverything: true,
        cacheTtl: isManifest ? 20 : hasVersion ? 86400 : 60,
      },
    })

    if (!upstream.ok) {
      return new Response(JSON.stringify({ error: `R2 HTTP ${upstream.status}` }), {
        status: upstream.status,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        },
      })
    }

    headers.set('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8')
    return new Response(upstream.body, { status: 200, headers })
  } catch (err) {
    return new Response(JSON.stringify({ error: err?.message || 'R2 proxy error' }), {
      status: 502,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      },
    })
  }
}

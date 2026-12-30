/**
 * Cloudflare Worker gratuito para servir os arquivos do R2 com ZERO tráfego na Vercel!
 *
 * Como ativar (leva ~3 minutos, 100% grátis):
 * 1. Acesse dash.cloudflare.com -> Workers & Pages -> Create -> Create Worker.
 * 2. Dê o nome "magalog-r2-proxy" e cole este código inteiro -> Deploy.
 * 3. Copie a URL gerada (ex.: https://magalog-r2-proxy.<sua-conta>.workers.dev).
 * 4. Na Vercel (Settings -> Environment Variables), adicione:
 *      VITE_R2_PROXY_URL = https://magalog-r2-proxy.<sua-conta>.workers.dev
 *    e faça Redeploy.
 *
 * Pronto! 100% dos chunks JSON passam a sair direto da Cloudflare (Egress ilimitado grátis),
 * zerando o consumo de Fast Origin Transfer na Vercel.
 */

const R2_PUBLIC_URL = 'https://pub-53871ee50c0e40e1b7ddb8d3777b792b.r2.dev'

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
  'kanban-cd994/',
  'rpp-estoque/',
]

export default {
  async fetch(request) {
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
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      })
    }

    const isManifest = rawKey.endsWith('manifest.json')
    const versionParam = (url.searchParams.get('v') || '').trim()
    const hasVersion = Boolean(versionParam)
    const upstreamUrl = hasVersion
      ? `${R2_PUBLIC_URL}/${rawKey}?v=${encodeURIComponent(versionParam)}`
      : `${R2_PUBLIC_URL}/${rawKey}`

    const upstream = await fetch(upstreamUrl, {
      cf: {
        cacheEverything: true,
        cacheTtl: isManifest ? 20 : hasVersion ? 86400 : 60,
      },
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
      isManifest
        ? 'public, max-age=0, s-maxage=20, stale-while-revalidate=60'
        : hasVersion
          ? 'public, max-age=86400, s-maxage=86400, immutable'
          : 'public, max-age=0, s-maxage=60, stale-while-revalidate=120'
    )

    return new Response(upstream.body, {
      status: 200,
      headers,
    })
  },
}

import { createClient } from '@supabase/supabase-js'
import {
  DEFAULT_SUPABASE_ANON_KEY,
  DEFAULT_SUPABASE_URL,
  corsHeaders,
  jsonResponse,
} from '../../_helpers.js'

const SNAPSHOT_KEY = 'pcp-js-martins/snapshot.json'

export async function onRequest(context) {
  const { request, env } = context

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders('GET, OPTIONS') })
  }

  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  const url = new URL(request.url)
  const expectedVersion = (url.searchParams.get('v') || '').trim()
  const force = url.searchParams.get('force') === '1'

  // 1) Sempre tenta servir direto do Cloudflare R2 (0 egress no Supabase!)
  if (!force && env?.R2 && typeof env.R2.get === 'function') {
    try {
      const obj = await env.R2.get(SNAPSHOT_KEY)
      if (obj) {
        const metaVersion = String(obj.customMetadata?.version || '').trim()
        const versionMatches = !expectedVersion || (metaVersion && metaVersion === expectedVersion)
        if (versionMatches) {
          return new Response(obj.body, {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              ...corsHeaders('GET, OPTIONS'),
              'Cache-Control': expectedVersion
                ? 'public, max-age=300, s-maxage=3600'
                : 'public, max-age=60, s-maxage=120',
              'X-Cache': 'R2-HIT',
              'X-Snapshot-Version': metaVersion,
            },
          })
        }
      }
    } catch {}
  }

  // 2) Cache miss ou nova versão do Oracle sync -> baixa 1 ÚNICA VEZ do Supabase e grava no R2 para todos os demais usuários
  try {
    const supabaseUrl = env?.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL
    const supabaseKey =
      env?.SUPABASE_SERVICE_ROLE_KEY ||
      env?.VITE_SUPABASE_ANON_KEY ||
      DEFAULT_SUPABASE_ANON_KEY

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false },
    })

    let resolvedVersion = expectedVersion
    if (!resolvedVersion) {
      try {
        const { data: statusRow } = await supabase
          .from('performance_metrics')
          .select('value, updated_at')
          .eq('cell_key', 'pcp_sync_command')
          .maybeSingle()
        if (statusRow?.value) {
          const parsed = typeof statusRow.value === 'string' ? JSON.parse(statusRow.value) : statusRow.value
          resolvedVersion = String(parsed?.updated_at || statusRow.updated_at || '').trim()
        }
      } catch {}
    }

    const { count, error: countErr } = await supabase
      .from('pcp_js_martins')
      .select('id', { count: 'exact', head: true })

    if (countErr) {
      return jsonResponse({ error: countErr.message }, 502)
    }

    const total = count || 0
    const batchSize = 1000
    const numBatches = Math.ceil(total / batchSize)
    const parts = await Promise.all(
      Array.from({ length: numBatches }, (_, b) => {
        const from = b * batchSize
        return supabase
          .from('pcp_js_martins')
          .select('*')
          .order('id', { ascending: true })
          .range(from, from + batchSize - 1)
          .then(res => (res.error ? [] : res.data || []))
      })
    )

    const rows = parts.flat()
    const payload = {
      version: resolvedVersion || new Date().toISOString(),
      updated_at: new Date().toISOString(),
      count: rows.length,
      rows,
    }
    const raw = JSON.stringify(payload)

    if (rows.length > 0 && env?.R2 && typeof env.R2.put === 'function') {
      try {
        await env.R2.put(SNAPSHOT_KEY, raw, {
          httpMetadata: {
            contentType: 'application/json; charset=utf-8',
            cacheControl: 'public, max-age=300, s-maxage=3600',
          },
          customMetadata: {
            version: payload.version,
          },
        })
      } catch {}
    }

    return new Response(raw, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...corsHeaders('GET, OPTIONS'),
        'Cache-Control': 'public, max-age=60, s-maxage=300',
        'X-Cache': 'R2-MISS-WARMED',
        'X-Snapshot-Version': payload.version,
      },
    })
  } catch (err) {
    return jsonResponse({ error: err?.message || 'Erro ao gerar snapshot pcp_js_martins' }, 500)
  }
}

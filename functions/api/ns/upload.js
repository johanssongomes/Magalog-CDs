import { DEFAULT_SUPABASE_URL, corsHeaders, jsonResponse, parseJsonBody } from '../../_helpers.js'

const ALLOWED_BUCKETS = new Set(['ns-base', 'ns-eclusa-base'])

export async function onRequest(context) {
  const { request, env } = context

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders('POST, OPTIONS') })
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  try {
    const body = await parseJsonBody(request)
    const { filename, payload, bucket: reqBucket } = body
    if (!filename || typeof filename !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
      return jsonResponse({ error: 'Invalid filename' }, 400)
    }

    const bucket = ALLOWED_BUCKETS.has(reqBucket) ? reqBucket : 'ns-base'
    const raw = JSON.stringify(payload)

    // 1) Upload nativo direto no R2 via binding (sem HMAC, sem egress)
    if (env?.R2 && typeof env.R2.put === 'function') {
      await env.R2.put(`${bucket}/${filename}`, raw, {
        httpMetadata: {
          contentType: 'application/json; charset=utf-8',
          cacheControl: filename.endsWith('manifest.json') ? 'no-cache, max-age=0' : 'public, max-age=3600',
        },
      })
      return jsonResponse({ ok: true, filename, storage: 'r2' })
    }

    // 2) Fallback: Supabase Storage
    const supabaseUrl = env?.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL
    const serviceKey = env?.SUPABASE_SERVICE_ROLE_KEY || ''

    if (!serviceKey) {
      return jsonResponse({ error: 'Neither R2 binding nor SUPABASE_SERVICE_ROLE_KEY configured' }, 503)
    }

    const url = `${supabaseUrl}/storage/v1/object/${bucket}/${filename}`
    const up = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        'x-upsert': 'true',
        'cache-control': '60',
      },
      body: raw,
    })

    if (!up.ok) {
      const txt = await up.text().catch(() => '')
      return jsonResponse({ error: txt.slice(0, 300) }, up.status)
    }

    return jsonResponse({ ok: true, filename, storage: 'supabase' })
  } catch (e) {
    return jsonResponse({ error: e?.message || 'Upload error' }, 500)
  }
}

import { isR2Configured, uploadToR2 } from '../_r2.js'

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '10mb',
    },
  },
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  try {
    const { filename, payload, bucket: reqBucket } = req.body || {}
    if (!filename || typeof filename !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
      return res.status(400).json({ error: 'Invalid filename' })
    }

    const ALLOWED_BUCKETS = new Set(['ns-base', 'ns-eclusa-base'])
    const bucket = ALLOWED_BUCKETS.has(reqBucket) ? reqBucket : 'ns-base'
    const raw = JSON.stringify(payload)

    // Prioriza Cloudflare R2 (Egress grátis ilimitado)
    if (isR2Configured()) {
      const r2Res = await uploadToR2(`${bucket}/${filename}`, raw, 'application/json')
      if (r2Res.ok) {
        return res.status(200).json({ ok: true, filename, storage: 'r2' })
      }
    }

    const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''

    if (!serviceKey) {
      return res.status(503).json({ error: 'Neither R2 nor SUPABASE_SERVICE_ROLE_KEY configured' })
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
      return res.status(up.status).json({ error: txt.slice(0, 300) })
    }

    return res.status(200).json({ ok: true, filename, storage: 'supabase' })
  } catch (e) {
    return res.status(500).json({ error: e?.message || 'Upload error' })
  }
}

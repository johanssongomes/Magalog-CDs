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
    const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''

    if (!serviceKey) {
      return res.status(503).json({ error: 'SUPABASE_SERVICE_ROLE_KEY not configured' })
    }

    const { filename, payload } = req.body || {}
    if (!filename || typeof filename !== 'string' || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
      return res.status(400).json({ error: 'Invalid filename' })
    }

    const bucket = 'ns-base'
    const url = `${supabaseUrl}/storage/v1/object/${bucket}/${filename}`
    const raw = JSON.stringify(payload)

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

    return res.status(200).json({ ok: true, filename })
  } catch (e) {
    return res.status(500).json({ error: e?.message || 'Upload error' })
  }
}

import crypto from 'crypto'

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest()
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex')
}

export function isR2Configured() {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY
  )
}

export async function uploadToR2(objectKey, bodyBuffer, contentType = 'application/json') {
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim()
  const bucket = (process.env.R2_BUCKET || 'magalog-dados').trim() || 'magalog-dados'
  const accessKey = (process.env.R2_ACCESS_KEY_ID || '').trim()
  const secretKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim()

  if (!accountId || !accessKey || !secretKey) {
    return { ok: false, reason: 'R2 not configured' }
  }

  const cleanKey = String(objectKey || '').replace(/^\/+/, '')
  const host = `${accountId}.r2.cloudflarestorage.com`
  const path = `/${bucket}/${cleanKey}`

  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const region = 'auto'
  const service = 's3'

  const buf = Buffer.isBuffer(bodyBuffer) ? bodyBuffer : Buffer.from(bodyBuffer, 'utf8')
  const payloadHash = sha256Hex(buf)

  const headersToSign = {
    'content-type': contentType,
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  }
  const signedKeys = Object.keys(headersToSign).sort()
  const canonicalHeaders = signedKeys.map(k => `${k}:${headersToSign[k]}\n`).join('')
  const signedHeaders = signedKeys.join(';')

  const canonicalRequest = [
    'PUT',
    path,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n')

  const credScope = `${dateStamp}/${region}/${service}/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credScope,
    sha256Hex(canonicalRequest),
  ].join('\n')

  const kDate = hmac(`AWS4${secretKey}`, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, service)
  const kSigning = hmac(kService, 'aws4_request')
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex')

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${credScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  const res = await fetch(`https://${host}${path}`, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
    body: buf,
  })

  if (!res.ok) {
    const errTxt = await res.text().catch(() => '')
    return { ok: false, status: res.status, error: errTxt.slice(0, 200) }
  }
  return { ok: true, status: res.status }
}

export const DEFAULT_SUPABASE_URL = 'https://lihxhfcduoaftsvxhsio.supabase.co'
export const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_5nov7U2W5WelFQnB_c8vJQ_4D8gI4Sh'

export function corsHeaders(methods = 'GET, POST, OPTIONS') {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Content-Type',
  }
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(),
      ...extraHeaders,
    },
  })
}

export function base64ToUint8Array(base64Str) {
  const binary = atob(String(base64Str || '').trim())
  const len = binary.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export async function parseJsonBody(request) {
  try {
    return (await request.json()) || {}
  } catch {
    return {}
  }
}

export function getQueryObject(url) {
  const obj = {}
  for (const [k, v] of url.searchParams.entries()) {
    obj[k] = v
  }
  return obj
}

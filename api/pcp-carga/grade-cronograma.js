import { createClient } from '@supabase/supabase-js'

export const maxDuration = 60

const DEFAULT_GRADE_URL = 'https://docs.google.com/spreadsheets/d/1ZyYr_e4ylQ0w-3daE3Ji8BGm524mXd7VzzW1nJkX0II/edit?usp=sharing'

async function fetchWithTimeout(url, options = {}, timeoutMs = 25000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function parseSheetUrl(url) {
  const s = String(url || '').trim()
  const idMatch = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
  const gidMatch = s.match(/[?#&]gid=(\d+)/)
  return {
    spreadsheetId: idMatch ? idMatch[1] : '',
    gid: gidMatch ? gidMatch[1] : ''
  }
}

function parseCsvLine(line) {
  const res = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      res.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  res.push(cur)
  return res
}

function parsePtBrNumber(raw) {
  const s = String(raw || '')
    .replace(/R\$/gi, '')
    .replace(/%/g, '')
    .replace(/\s+/g, '')
    .trim()
  if (!s) return 0
  // Se contém vírgula, ponto é separador de milhar e vírgula é decimal
  if (s.includes(',')) {
    const num = Number(s.replace(/\./g, '').replace(',', '.'))
    return Number.isFinite(num) ? num : 0
  }
  // Se contém ponto com 3 dígitos depois (ex: 8.177), trata como milhar
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    const num = Number(s.replace(/\./g, ''))
    return Number.isFinite(num) ? num : 0
  }
  const num = Number(s)
  return Number.isFinite(num) ? num : 0
}

function parseCronogramaCsv(csvText) {
  const rows = []
  const lines = String(csvText || '').split(/\r?\n/)
  for (const rawLine of lines) {
    if (!rawLine.trim()) continue
    const c = parseCsvLine(rawLine)
    const data = String(c[0] || '').trim()
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(data)) continue

    const rota = String(c[1] || '').trim()
    const turno = String(c[2] || '').trim()
    const faixaCarreg = String(c[3] || '').trim()
    const dataSaida = String(c[4] || '').trim()
    const hsSaida = String(c[5] || '').trim()
    const idCarga = String(c[6] || '').trim()
    const status = String(c[7] || '').trim()
    const pedidos = Math.round(parsePtBrNumber(c[8]))
    const pecas = Math.round(parsePtBrNumber(c[9]))
    const cubTotal = parsePtBrNumber(c[10])
    const peso = parsePtBrNumber(c[11])
    const valorTotal = parsePtBrNumber(c[12])
    const transportador = String(c[13] || '').trim()
    const motorista = String(c[14] || '').trim()
    const placa = String(c[15] || '').trim()
    const cubCarro = parsePtBrNumber(c[16])
    const tipo = String(c[17] || '').trim()
    const pecasNDocado = Math.round(parsePtBrNumber(c[18]))
    const docado = String(c[19] || '').trim()

    // Ignora linhas template vazias sem IDCARGA e sem ROTA
    if (!idCarga && !rota) continue

    const ocupacao = cubCarro > 0 ? (cubTotal / cubCarro) * 100 : 0

    rows.push({
      data,
      idCarga,
      turno,
      faixaCarreg,
      rota,
      pedidos,
      pecas,
      cubTotal,
      peso,
      valorTotal,
      ocupacao,
      cubCarro,
      placa,
      tipo,
      motorista,
      transportador,
      docado,
      pecasNDocado,
      status,
      dataSaida,
      hsSaida,
    })
  }
  return rows
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  res.setHeader('Cache-Control', 'no-store')

  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }

  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      'sb_publishable_5nov7U2W5WelFQnB_c8vJQ_4D8gI4Sh'

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false }
    })

    let sheetUrl = String(req.body?.sheetUrl || req.query?.sheetUrl || '').trim()
    if (!sheetUrl) {
      try {
        const { data } = await supabase
          .from('performance_metrics')
          .select('value')
          .eq('cell_key', 'pcp_carga_grade_config')
          .maybeSingle()
        if (data?.value) {
          const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value
          if (parsed?.sheetUrl) sheetUrl = String(parsed.sheetUrl).trim()
        }
      } catch {}
    }

    if (!sheetUrl) sheetUrl = DEFAULT_GRADE_URL
    const { spreadsheetId, gid } = parseSheetUrl(sheetUrl)
    if (!spreadsheetId) {
      return res.status(400).json({ success: false, error: 'URL da planilha da Grade inválida.' })
    }

    const tq = encodeURIComponent('select A,B,C,D,E,F,H,J,N,O,P,Q,R,U,V,W,X,Y,AB,AC where A is not null')
    const cacheBuster = Date.now()

    // Tenta primeiro diretamente pela aba GRADE_V1; se falhar e houver gid na URL, tenta pelo gid
    const candidateUrls = [
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=GRADE_V1&tq=${tq}&_=${cacheBuster}`,
    ]
    if (gid) {
      candidateUrls.push(
        `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&gid=${gid}&tq=${tq}&_=${cacheBuster}`
      )
    }

    let csvText = ''
    let lastStatus = 0
    for (const url of candidateUrls) {
      const r = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 25000)
      lastStatus = r.status
      if (r.ok) {
        const txt = await r.text()
        if (txt && !txt.trim().startsWith('<')) {
          csvText = txt
          break
        }
      }
    }

    if (!csvText) {
      const msg =
        lastStatus === 401 || lastStatus === 403 || lastStatus === 404
          ? `Não foi possível acessar a planilha da Grade (HTTP ${lastStatus}). Verifique se o link está correto e compartilhado como "Qualquer pessoa com o link → Leitor".`
          : `Falha ao ler o cronograma da Grade (HTTP ${lastStatus || 500}).`
      return res.status(lastStatus === 401 || lastStatus === 403 ? 403 : 500).json({
        success: false,
        error: msg,
        sheetUrl,
      })
    }

    const rows = parseCronogramaCsv(csvText)
    const datesSet = new Set(rows.map(r => r.data))
    const dates = Array.from(datesSet).sort((a, b) => {
      const [da, ma, ya] = a.split('/').map(Number)
      const [db, mb, yb] = b.split('/').map(Number)
      return new Date(ya, ma - 1, da).getTime() - new Date(yb, mb - 1, db).getTime()
    })

    const updatedAt = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })

    try {
      await supabase
        .from('performance_metrics')
        .upsert(
          {
            cell_key: 'pcp_grade_cronograma_cache',
            value: JSON.stringify({
              spreadsheetId,
              sheetUrl,
              dates,
              rows,
              count: rows.length,
              updated_at: updatedAt,
            }),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'cell_key' }
        )
    } catch {}

    return res.json({
      success: true,
      spreadsheetId,
      sheetUrl,
      dates,
      rows,
      count: rows.length,
      updated_at: updatedAt,
    })
  } catch (err) {
    const isAbort = err?.name === 'AbortError'
    return res.status(isAbort ? 504 : 500).json({
      success: false,
      error: isAbort
        ? 'Google Sheets demorou mais de 25s para responder. Tente atualizar novamente.'
        : (err?.message || 'Erro interno ao consultar o Painel do Cronograma.'),
    })
  }
}

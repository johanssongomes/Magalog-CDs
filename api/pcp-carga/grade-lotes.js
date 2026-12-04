import { createClient } from '@supabase/supabase-js'

const DEFAULT_GRADE_URL = 'https://docs.google.com/spreadsheets/d/1ZyYr_e4ylQ0w-3daE3Ji8BGm524mXd7VzzW1nJkX0II/edit?usp=sharing'
const DEFAULT_LOTE_COL = 'M'

// Cache em memória das abas descobertas por spreadsheetId (evita baixar /htmlview a cada clique)
const TABS_CACHE = new Map()

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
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

async function discoverSheetTabs(spreadsheetId) {
  const cached = TABS_CACHE.get(spreadsheetId)
  if (cached) return cached
  try {
    const htmlRes = await fetchWithTimeout(
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/htmlview`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } },
      7000
    )
    if (!htmlRes.ok) return { gradeGid: '', gradeTabName: '', lotesGid: '' }
    const html = await htmlRes.text()
    const matches = [...html.matchAll(/name:\s*"([^"]+)",\s*pageUrl:\s*"[^"]+",\s*gid:\s*"(\d+)"/g)]
    if (matches.length === 0) return { gradeGid: '', gradeTabName: '', lotesGid: '' }
    const gradeTab = matches.find(m => /grade/i.test(m[1])) || matches[0]
    const lotesTab = matches.find(m => /^lotes$/i.test(m[1].trim()))
    const info = {
      gradeGid: gradeTab[2],
      gradeTabName: gradeTab[1],
      lotesGid: lotesTab ? lotesTab[2] : ''
    }
    TABS_CACHE.set(spreadsheetId, info)
    return info
  } catch {
    return { gradeGid: '', gradeTabName: '', lotesGid: '' }
  }
}

function extractLotesFromText(csvText, targetSet) {
  for (const line of csvText.split(/\r?\n/)) {
    const cleaned = line.replace(/"/g, '').trim()
    if (!cleaned) continue
    // Normaliza separador de milhar eventual (ex: 1.004.500 -> 1004500)
    const normalized = cleaned.replace(/(\d)\.(\d{3})(?=\.|\b)/g, '$1$2')
    const tokens = normalized.match(/\b\d{4,12}\b/g)
    if (tokens) {
      for (const t of tokens) targetSet.add(t)
    }
  }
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
    const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://alwkfgqylejckbgienju.supabase.co'
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      'sb_publishable_dG6fHMjcet0Iek_PiS52IA_1xiveTKh'

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false }
    })

    let sheetUrl = String(req.body?.sheetUrl || req.query?.sheetUrl || '').trim()
    let loteColumn = String(req.body?.loteColumn || req.query?.loteColumn || '').trim().toUpperCase()
    let reqGid = String(req.body?.gid || req.query?.gid || '').trim()
    let tabName = String(req.body?.tabName || req.query?.tabName || '').trim()

    if (!sheetUrl) {
      const { data: cfgRow } = await supabase
        .from('performance_metrics')
        .select('value')
        .eq('cell_key', 'pcp_carga_grade_config')
        .maybeSingle()
      if (cfgRow?.value) {
        try {
          const parsed = typeof cfgRow.value === 'string' ? JSON.parse(cfgRow.value) : cfgRow.value
          if (parsed.sheetUrl) sheetUrl = String(parsed.sheetUrl).trim()
          if (!loteColumn && parsed.loteColumn) loteColumn = String(parsed.loteColumn).trim().toUpperCase()
        } catch {}
      }
    }

    if (!sheetUrl) sheetUrl = DEFAULT_GRADE_URL
    if (!/^[A-Z]{1,2}$/.test(loteColumn)) loteColumn = DEFAULT_LOTE_COL

    const { spreadsheetId, gid: urlGid } = parseSheetUrl(sheetUrl)
    if (!spreadsheetId) {
      return res.status(400).json({ success: false, error: 'URL da planilha Google Sheets inválida.' })
    }

    const tabs = await discoverSheetTabs(spreadsheetId)
    const gid = reqGid || urlGid || tabs.gradeGid
    if (!tabName) tabName = tabs.gradeTabName || (gid ? `gid=${gid}` : 'Padrão')

    const tq = encodeURIComponent(`select ${loteColumn} where ${loteColumn} is not null`)
    const cacheBuster = Date.now()
    const gvizUrl = gid
      ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&gid=${gid}&tq=${tq}&_=${cacheBuster}`
      : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&tq=${tq}&_=${cacheBuster}`

    // Consulta em paralelo a aba GRADE_V1 (gviz) e a aba LOTES (CSV completo sem perda de tipo texto/número)
    const tasks = [
      fetchWithTimeout(gvizUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 12000).then(async r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return await r.text()
      })
    ]
    if (tabs.lotesGid && tabs.lotesGid !== gid) {
      const lotesUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${tabs.lotesGid}&_=${cacheBuster}`
      tasks.push(
        fetchWithTimeout(lotesUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 12000).then(async r => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`)
          return await r.text()
        })
      )
    }

    const settled = await Promise.allSettled(tasks)
    const lotesSet = new Set()
    let okCount = 0
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) {
        okCount++
        extractLotesFromText(s.value, lotesSet)
      }
    }

    if (okCount === 0) {
      const firstErr = settled.find(s => s.status === 'rejected')
      throw firstErr?.reason || new Error('Não foi possível ler a planilha da Grade.')
    }

    const lotes = Array.from(lotesSet)
    const checkedAt = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    const labelTab = tabs.lotesGid && settled[1]?.status === 'fulfilled' ? `${tabName} + LOTES` : tabName

    return res.json({
      success: true,
      lotes,
      count: lotes.length,
      sheetUrl,
      gid: gid || '',
      tabName: labelTab,
      loteColumn,
      checked_at: checkedAt
    })
  } catch (err) {
    const isAbort = err?.name === 'AbortError'
    console.error('Erro /api/pcp-carga/grade-lotes:', err)
    return res.status(isAbort ? 504 : 500).json({
      success: false,
      error: isAbort
        ? 'Google Sheets demorou para responder (timeout 12s). Clique em "Verificar Grade" novamente.'
        : (err?.message || 'Erro interno ao consultar a planilha da Grade.')
    })
  }
}

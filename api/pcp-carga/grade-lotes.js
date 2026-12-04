import { createClient } from '@supabase/supabase-js'

const DEFAULT_GRADE_URL = 'https://docs.google.com/spreadsheets/d/1ZyYr_e4ylQ0w-3daE3Ji8BGm524mXd7VzzW1nJkX0II/edit?usp=sharing'
const DEFAULT_LOTE_COL = 'M'

function parseSheetUrl(url) {
  const s = String(url || '').trim()
  const idMatch = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
  const gidMatch = s.match(/[?#&]gid=(\d+)/)
  return {
    spreadsheetId: idMatch ? idMatch[1] : '',
    gid: gidMatch ? gidMatch[1] : ''
  }
}

async function discoverGradeGid(spreadsheetId) {
  try {
    const htmlRes = await fetch(
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/htmlview`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } }
    )
    if (!htmlRes.ok) return { gid: '', tabName: '' }
    const html = await htmlRes.text()
    const matches = [...html.matchAll(/name:\s*"([^"]+)",\s*pageUrl:\s*"[^"]+",\s*gid:\s*"(\d+)"/g)]
    if (matches.length === 0) return { gid: '', tabName: '' }
    const gradeTab = matches.find(m => /grade/i.test(m[1])) || matches[0]
    return { gid: gradeTab[2], tabName: gradeTab[1] }
  } catch {
    return { gid: '', tabName: '' }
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

    let gid = urlGid
    let tabName = ''
    if (!gid) {
      const discovered = await discoverGradeGid(spreadsheetId)
      gid = discovered.gid
      tabName = discovered.tabName
    }

    const gvizUrl = gid
      ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&gid=${gid}&tq=${encodeURIComponent(`select ${loteColumn} where ${loteColumn} is not null`)}`
      : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&tq=${encodeURIComponent(`select ${loteColumn} where ${loteColumn} is not null`)}`

    const gRes = await fetch(gvizUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } })
    if (!gRes.ok) {
      return res.status(502).json({
        success: false,
        error: `Não foi possível ler a planilha (HTTP ${gRes.status}). Verifique se está compartilhada como "Qualquer pessoa com o link pode ver".`
      })
    }

    const csvText = await gRes.text()
    const lotesSet = new Set()
    for (const line of csvText.split(/\r?\n/)) {
      const cleaned = line.replace(/"/g, '').trim()
      if (!cleaned) continue
      // Extrai IDs numéricos de lote (4 a 12 dígitos)
      const tokens = cleaned.match(/\b\d{4,12}\b/g)
      if (tokens) {
        for (const t of tokens) lotesSet.add(t)
      }
    }

    const lotes = Array.from(lotesSet)
    const checkedAt = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })

    return res.json({
      success: true,
      lotes,
      count: lotes.length,
      sheetUrl,
      tabName: tabName || (gid ? `gid=${gid}` : 'Padrão'),
      loteColumn,
      checked_at: checkedAt
    })
  } catch (err) {
    console.error('Erro /api/pcp-carga/grade-lotes:', err)
    return res.status(500).json({
      success: false,
      error: err?.message || 'Erro interno ao consultar a planilha da Grade.'
    })
  }
}

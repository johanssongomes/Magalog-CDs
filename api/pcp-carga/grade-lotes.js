import { createClient } from '@supabase/supabase-js'

export const maxDuration = 60

const DEFAULT_GRADE_URL = 'https://docs.google.com/spreadsheets/d/1ZyYr_e4ylQ0w-3daE3Ji8BGm524mXd7VzzW1nJkX0II/edit?usp=sharing'
const DEFAULT_LOTE_COL = 'M'
const DEFAULT_GRADE_GID = '429711062'
const DEFAULT_LOTES_GID = '636666666'
const GRADE_EXPORT_MAX_ROW = 10000

const TABS_CACHE = new Map()

async function fetchWithTimeout(url, options = {}, timeoutMs = 35000) {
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

async function discoverSheetTabs(spreadsheetId, cachedTabs = null) {
  // Atalho imediato para a planilha padrão (evita baixar /htmlview em cold start)
  if (spreadsheetId === '1ZyYr_e4ylQ0w-3daE3Ji8BGm524mXd7VzzW1nJkX0II') {
    return {
      gradeGid: DEFAULT_GRADE_GID,
      gradeTabName: 'GRADE_V1',
      lotesGid: DEFAULT_LOTES_GID
    }
  }
  const memCached = TABS_CACHE.get(spreadsheetId)
  if (memCached?.gradeGid) return memCached
  if (cachedTabs?.gradeGid) {
    TABS_CACHE.set(spreadsheetId, cachedTabs)
    return cachedTabs
  }
  try {
    const htmlRes = await fetchWithTimeout(
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/htmlview`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } },
      8000
    )
    if (!htmlRes.ok) return { gradeGid: DEFAULT_GRADE_GID, gradeTabName: 'GRADE_V1', lotesGid: '' }
    const html = await htmlRes.text()
    const matches = [...html.matchAll(/name:\s*"([^"]+)",\s*pageUrl:\s*"[^"]+",\s*gid:\s*"(\d+)"/g)]
    if (matches.length === 0) return { gradeGid: DEFAULT_GRADE_GID, gradeTabName: 'GRADE_V1', lotesGid: '' }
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
    return { gradeGid: DEFAULT_GRADE_GID, gradeTabName: 'GRADE_V1', lotesGid: '' }
  }
}

function extractLotesFromText(csvText, targetSet) {
  for (const line of csvText.split(/\r?\n/)) {
    const cleaned = line.replace(/"/g, '').trim()
    if (!cleaned) continue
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
    const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      'sb_publishable_5nov7U2W5WelFQnB_c8vJQ_4D8gI4Sh'

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false }
    })

    let sheetUrl = String(req.body?.sheetUrl || req.query?.sheetUrl || '').trim()
    let loteColumn = String(req.body?.loteColumn || req.query?.loteColumn || '').trim().toUpperCase()
    let reqGid = String(req.body?.gid || req.query?.gid || '').trim()
    let tabName = String(req.body?.tabName || req.query?.tabName || '').trim()

    // Carrega config e cache anterior em 1 única consulta ao Supabase
    let prevCacheLotes = []
    let prevCacheSpreadsheetId = ''
    let prevCacheTabs = null
    try {
      const { data: rows } = await supabase
        .from('performance_metrics')
        .select('cell_key, value')
        .in('cell_key', ['pcp_carga_grade_config', 'pcp_carga_grade_cache'])

      for (const row of rows || []) {
        if (row.cell_key === 'pcp_carga_grade_config' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (!sheetUrl && parsed.sheetUrl) sheetUrl = String(parsed.sheetUrl).trim()
          if (!loteColumn && parsed.loteColumn) loteColumn = String(parsed.loteColumn).trim().toUpperCase()
        }
        if (row.cell_key === 'pcp_carga_grade_cache' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (Array.isArray(parsed.lotes)) prevCacheLotes = parsed.lotes
          if (parsed.spreadsheetId) prevCacheSpreadsheetId = String(parsed.spreadsheetId)
          if (parsed.tabs && parsed.tabs.gradeGid) prevCacheTabs = parsed.tabs
        }
      }
    } catch {}

    if (!sheetUrl) sheetUrl = DEFAULT_GRADE_URL
    if (!/^[A-Z]{1,2}$/.test(loteColumn)) loteColumn = DEFAULT_LOTE_COL

    const { spreadsheetId, gid: urlGid } = parseSheetUrl(sheetUrl)
    if (!spreadsheetId) {
      return res.status(400).json({ success: false, error: 'URL da planilha Google Sheets inválida.' })
    }

    const cachedTabsForSheet = prevCacheSpreadsheetId === spreadsheetId ? prevCacheTabs : null
    const tabs = await discoverSheetTabs(spreadsheetId, cachedTabsForSheet)
    const gid = reqGid || urlGid || tabs.gradeGid
    if (!tabName) tabName = tabs.gradeTabName || (gid ? `gid=${gid}` : 'Padrão')

    const colRange = `${loteColumn}1:${loteColumn}${GRADE_EXPORT_MAX_ROW}`
    // /export?format=csv com range limitado inclui TODAS as linhas ocultas/recolhidas por agrupamento!
    const exportGradeUrl = gid
      ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}&range=${colRange}`
      : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&range=${colRange}`

    // gviz/tq como rede de segurança rápida (caso /export falhe pontualmente)
    const tq = encodeURIComponent(`select ${loteColumn} where ${loteColumn} is not null`)
    const gvizUrl = gid
      ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&gid=${gid}&tq=${tq}`
      : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&tq=${tq}`

    // Estratégia sequencial (sem disputa de lock de recálculo no Google Sheets):
    // 1) Tenta /export (22s — inclui linhas ocultas/agrupadas)
    // 2) Se falhar/timeout, tenta /gviz/tq (14s)
    // 3) Se houver aba LOTES e a etapa 1 ou 2 funcionou, consulta a aba LOTES (10s)
    const lotesSet = new Set()
    let exportOk = false
    let gvizOk = false
    let lotesTabOk = false
    let okCount = 0
    let lastErr = null

    try {
      const r = await fetchWithTimeout(exportGradeUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 22000)
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status })
      const txt = await r.text()
      if (!txt || txt.trim().startsWith('<')) throw Object.assign(new Error('HTML retornado'), { status: 403 })
      extractLotesFromText(txt, lotesSet)
      exportOk = true
      okCount++
    } catch (err1) {
      lastErr = err1
      try {
        const r2 = await fetchWithTimeout(gvizUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 14000)
        if (!r2.ok) throw Object.assign(new Error(`HTTP ${r2.status}`), { status: r2.status })
        const txt2 = await r2.text()
        if (!txt2 || txt2.trim().startsWith('<')) throw Object.assign(new Error('HTML retornado'), { status: 403 })
        extractLotesFromText(txt2, lotesSet)
        gvizOk = true
        okCount++
      } catch (err2) {
        lastErr = err2
      }
    }

    const hasLotesTab = Boolean(tabs.lotesGid && tabs.lotesGid !== gid)
    if (hasLotesTab && okCount > 0) {
      try {
        const lotesUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${tabs.lotesGid}`
        const r3 = await fetchWithTimeout(lotesUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 10000)
        if (r3.ok) {
          const txt3 = await r3.text()
          if (txt3 && !txt3.trim().startsWith('<')) {
            extractLotesFromText(txt3, lotesSet)
            lotesTabOk = true
            okCount++
          }
        }
      } catch {}
    }

    // Se /export (linhas ocultas) ou aba LOTES falhou no horário de pico, preserva os lotes históricos do cache da mesma planilha
    if (okCount > 0 && (!exportOk || (hasLotesTab && !lotesTabOk)) && prevCacheSpreadsheetId === spreadsheetId) {
      for (const l of prevCacheLotes) lotesSet.add(l)
    }

    // Se o Google Sheets estiver travado recalculando fórmulas (timeout), devolve o último cache válido sem zerar a tela!
    if (okCount === 0) {
      const errStatus = lastErr?.status || 0
      if (errStatus !== 401 && errStatus !== 403 && errStatus !== 404 && prevCacheSpreadsheetId === spreadsheetId && prevCacheLotes.length > 0) {
        return res.json({
          success: true,
          stale: true,
          lotes: prevCacheLotes,
          count: prevCacheLotes.length,
          sheetUrl,
          gid: gid || '',
          tabName: `${tabName} (cache)`,
          loteColumn,
          checked_at: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + ' (cache)',
          includedHiddenRows: true
        })
      }
      throw lastErr || new Error('Não foi possível ler a planilha da Grade.')
    }

    const lotes = Array.from(lotesSet)
    const checkedAt = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    const labelTab = lotesTabOk ? `${tabName} + LOTES` : tabName

    // Atualiza cache no Supabase (incluindo tabs descobertas para evitar /htmlview em cold start)
    try {
      await supabase
        .from('performance_metrics')
        .upsert(
          {
            cell_key: 'pcp_carga_grade_cache',
            value: JSON.stringify({
              spreadsheetId,
              lotes,
              count: lotes.length,
              tabName: labelTab,
              checked_at: checkedAt,
              tabs
            }),
            updated_at: new Date().toISOString()
          },
          { onConflict: 'cell_key' }
        )
    } catch {}

    return res.json({
      success: true,
      lotes,
      count: lotes.length,
      sheetUrl,
      gid: gid || '',
      tabName: labelTab,
      loteColumn,
      checked_at: checkedAt,
      includedHiddenRows: exportOk
    })
  } catch (err) {
    const isAbort = err?.name === 'AbortError'
    console.error('Erro /api/pcp-carga/grade-lotes:', err)
    return res.status(isAbort ? 504 : 500).json({
      success: false,
      error: isAbort
        ? 'Google Sheets demorou mais de 35s para responder (planilha recalculando fórmulas). Tente novamente em alguns segundos.'
        : (err?.message || 'Erro interno ao consultar a planilha da Grade.')
    })
  }
}

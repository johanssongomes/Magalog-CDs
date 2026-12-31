import { createClient } from '@supabase/supabase-js'
import {
  DEFAULT_SUPABASE_ANON_KEY,
  DEFAULT_SUPABASE_URL,
  corsHeaders,
  getQueryObject,
  jsonResponse,
  parseJsonBody,
} from '../../_helpers.js'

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
    gid: gidMatch ? gidMatch[1] : '',
  }
}

async function discoverSheetTabs(spreadsheetId, cachedTabs = null) {
  if (spreadsheetId === '1ZyYr_e4ylQ0w-3daE3Ji8BGm524mXd7VzzW1nJkX0II') {
    return {
      gradeGid: DEFAULT_GRADE_GID,
      gradeTabName: 'GRADE_V1',
      lotesGid: DEFAULT_LOTES_GID,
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
      lotesGid: lotesTab ? lotesTab[2] : '',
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

function parseSheetUrlList(input) {
  const rawItems = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[\r\n,;]+/)
      : []
  const seen = new Set()
  const list = []
  for (const raw of rawItems) {
    const s = String(raw || '').trim()
    if (!s) continue
    const { spreadsheetId, gid } = parseSheetUrl(s)
    if (!spreadsheetId) continue
    const key = `${spreadsheetId}|${gid || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    list.push({ url: s, spreadsheetId, gid })
  }
  return list
}

async function fetchLotesForSheet(sheet, loteColumn, reqGid, reqTabName, cachedTabsForSheet, prevLotesForSheet) {
  const { spreadsheetId, gid: urlGid, url: sheetUrl } = sheet
  const tabs = await discoverSheetTabs(spreadsheetId, cachedTabsForSheet)
  const gid = reqGid || urlGid || tabs.gradeGid
  const tabName = reqTabName || tabs.gradeTabName || (gid ? `gid=${gid}` : 'Padrão')

  const colRange = `${loteColumn}1:${loteColumn}${GRADE_EXPORT_MAX_ROW}`
  const exportGradeUrl = gid
    ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}&range=${colRange}`
    : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&range=${colRange}`

  const tq = encodeURIComponent(`select ${loteColumn} where ${loteColumn} is not null`)
  const gvizUrl = gid
    ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&gid=${gid}&tq=${tq}`
    : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&tq=${tq}`

  const lotesSet = new Set()
  let exportOk = false
  let lotesTabOk = false
  let okCount = 0
  let lastErr = null

  try {
    const r = await fetchWithTimeout(exportGradeUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 20000)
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
      okCount++
    } catch (err2) {
      lastErr = err2
    }
  }

  const hasLotesTab = Boolean(tabs.lotesGid && tabs.lotesGid !== gid)
  if (hasLotesTab && okCount > 0) {
    try {
      const lotesUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${tabs.lotesGid}`
      const r3 = await fetchWithTimeout(lotesUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 9000)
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

  if (okCount > 0 && (!exportOk || (hasLotesTab && !lotesTabOk)) && Array.isArray(prevLotesForSheet)) {
    for (const l of prevLotesForSheet) lotesSet.add(l)
  }

  if (okCount === 0) {
    const errStatus = lastErr?.status || 0
    if (errStatus !== 401 && errStatus !== 403 && errStatus !== 404 && Array.isArray(prevLotesForSheet) && prevLotesForSheet.length > 0) {
      return {
        ok: true,
        stale: true,
        spreadsheetId,
        sheetUrl,
        gid,
        tabName: `${tabName} (cache)`,
        tabs,
        lotes: prevLotesForSheet,
        includedHiddenRows: true,
      }
    }
    return {
      ok: false,
      stale: false,
      spreadsheetId,
      sheetUrl,
      gid,
      tabName,
      tabs,
      lotes: [],
      error: lastErr,
      includedHiddenRows: false,
    }
  }

  return {
    ok: true,
    stale: false,
    spreadsheetId,
    sheetUrl,
    gid,
    tabName: lotesTabOk ? `${tabName} + LOTES` : tabName,
    tabs,
    lotes: Array.from(lotesSet),
    includedHiddenRows: exportOk,
  }
}

export async function onRequest(context) {
  const { request, env } = context

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders('GET, POST, OPTIONS') })
  }

  try {
    const url = new URL(request.url)
    const query = getQueryObject(url)
    const body = request.method === 'POST' ? await parseJsonBody(request) : {}

    const supabaseUrl = env?.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL
    const supabaseKey =
      env?.SUPABASE_SERVICE_ROLE_KEY ||
      env?.VITE_SUPABASE_ANON_KEY ||
      DEFAULT_SUPABASE_ANON_KEY

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false },
    })

    let reqUrls = body?.sheetUrls ?? query?.sheetUrls ?? body?.sheetUrl ?? query?.sheetUrl ?? ''
    let configSheetUrls = []
    let loteColumn = String(body?.loteColumn || query?.loteColumn || '').trim().toUpperCase()
    let reqGid = String(body?.gid || query?.gid || '').trim()
    let reqTabName = String(body?.tabName || query?.tabName || '').trim()

    let prevCacheLotes = []
    let prevCacheSpreadsheetId = ''
    let prevCacheTabs = null
    let prevBySheet = {}
    try {
      let rows = []
      if (env?.DB && typeof env.DB.prepare === 'function') {
        const d1Res = await env.DB
          .prepare(
            'SELECT "cell_key", "value" FROM "performance_metrics" WHERE "cell_key" IN (?, ?, ?)'
          )
          .bind('pcp_carga_grade_config', 'pcp_carga_grade_cache', 'pcp_carga_grade_cache_by_sheet')
          .all()
        rows = d1Res?.results || []
      }
      if (!rows.length) {
        const { data: sbRows } = await supabase
          .from('performance_metrics')
          .select('cell_key, value')
          .in('cell_key', ['pcp_carga_grade_config', 'pcp_carga_grade_cache', 'pcp_carga_grade_cache_by_sheet'])
        rows = sbRows || []
      }

      for (const row of rows || []) {
        if (row.cell_key === 'pcp_carga_grade_config' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (Array.isArray(parsed.sheetUrls) && parsed.sheetUrls.length > 0) {
            configSheetUrls = parsed.sheetUrls
          } else if (parsed.sheetUrl) {
            configSheetUrls = [String(parsed.sheetUrl).trim()]
          }
          if (!loteColumn && parsed.loteColumn) loteColumn = String(parsed.loteColumn).trim().toUpperCase()
        }
        if (row.cell_key === 'pcp_carga_grade_cache' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (Array.isArray(parsed.lotes)) prevCacheLotes = parsed.lotes
          if (parsed.spreadsheetId) prevCacheSpreadsheetId = String(parsed.spreadsheetId)
          if (parsed.tabs && parsed.tabs.gradeGid) prevCacheTabs = parsed.tabs
        }
        if (row.cell_key === 'pcp_carga_grade_cache_by_sheet' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (parsed && typeof parsed === 'object') prevBySheet = parsed
        }
      }
    } catch {}

    if (!/^[A-Z]{1,2}$/.test(loteColumn)) loteColumn = DEFAULT_LOTE_COL

    let parsedSheets = parseSheetUrlList(reqUrls)
    if (parsedSheets.length === 0) parsedSheets = parseSheetUrlList(configSheetUrls)
    if (parsedSheets.length === 0) parsedSheets = parseSheetUrlList([DEFAULT_GRADE_URL])
    if (parsedSheets.length === 0) {
      return jsonResponse({ success: false, error: 'URL da planilha Google Sheets inválida.' }, 400, {
        'Cache-Control': 'no-store',
      })
    }

    const useSingleGid = parsedSheets.length === 1 ? reqGid : ''
    const useSingleTab = parsedSheets.length === 1 ? reqTabName : ''

    const results = await Promise.all(
      parsedSheets.map(sh => {
        const cachedTabsForSheet = prevCacheSpreadsheetId === sh.spreadsheetId ? prevCacheTabs : null
        const prevLotesForSheet =
          Array.isArray(prevBySheet[sh.spreadsheetId]) && prevBySheet[sh.spreadsheetId].length > 0
            ? prevBySheet[sh.spreadsheetId]
            : prevCacheSpreadsheetId === sh.spreadsheetId
              ? prevCacheLotes
              : []
        return fetchLotesForSheet(sh, loteColumn, useSingleGid, useSingleTab, cachedTabsForSheet, prevLotesForSheet)
      })
    )

    const okResults = results.filter(r => r.ok)
    if (okResults.length === 0) {
      const firstErr = results[0]?.error
      throw firstErr || new Error('Não foi possível ler a planilha da Grade.')
    }

    const mergedLotesSet = new Set()
    const nextBySheet = {}
    let anyStale = false
    for (const r of results) {
      if (r.ok) {
        if (r.stale) anyStale = true
        nextBySheet[r.spreadsheetId] = r.lotes
        for (const l of r.lotes) mergedLotesSet.add(l)
      } else if (Array.isArray(prevBySheet[r.spreadsheetId])) {
        nextBySheet[r.spreadsheetId] = prevBySheet[r.spreadsheetId]
      }
    }

    const lotes = Array.from(mergedLotesSet)
    const sheetUrls = parsedSheets.map(s => s.url)
    const primary = results[results.length - 1]
    const spreadsheetId = primary.spreadsheetId
    const sheetUrl = primary.sheetUrl
    const gid = primary.gid || ''
    const tabs = primary.tabs || null
    const baseLabel = okResults.map(r => r.tabName).filter(Boolean)[0] || 'GRADE_V1'
    const labelTab =
      parsedSheets.length > 1
        ? `${baseLabel} (${okResults.length}/${parsedSheets.length} planilhas${anyStale ? ' • cache' : ''})`
        : baseLabel
    const checkedAt =
      new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) +
      (anyStale ? ' (cache)' : '')

    try {
      const nowIso = new Date().toISOString()
      const mainVal = JSON.stringify({
        spreadsheetId,
        sheetUrl,
        sheetUrls,
        lotes,
        count: lotes.length,
        tabName: labelTab,
        checked_at: checkedAt,
        tabs,
      })
      const bySheetVal = JSON.stringify(nextBySheet)
      if (env?.DB && typeof env.DB.prepare === 'function') {
        await env.DB.batch([
          env.DB.prepare(
            'INSERT INTO "performance_metrics" ("cell_key", "value", "updated_at") VALUES (?, ?, ?) ON CONFLICT("cell_key") DO UPDATE SET "value" = excluded."value", "updated_at" = excluded."updated_at"'
          ).bind('pcp_carga_grade_cache', mainVal, nowIso),
          env.DB.prepare(
            'INSERT INTO "performance_metrics" ("cell_key", "value", "updated_at") VALUES (?, ?, ?) ON CONFLICT("cell_key") DO UPDATE SET "value" = excluded."value", "updated_at" = excluded."updated_at"'
          ).bind('pcp_carga_grade_cache_by_sheet', bySheetVal, nowIso),
        ])
      } else {
        await supabase
          .from('performance_metrics')
          .upsert(
            [
              { cell_key: 'pcp_carga_grade_cache', value: mainVal, updated_at: nowIso },
              { cell_key: 'pcp_carga_grade_cache_by_sheet', value: bySheetVal, updated_at: nowIso },
            ],
            { onConflict: 'cell_key' }
          )
      }
    } catch {}

    return jsonResponse(
      {
        success: true,
        stale: anyStale,
        lotes,
        count: lotes.length,
        sheetUrl,
        sheetUrls,
        sheetCount: parsedSheets.length,
        gid,
        tabName: labelTab,
        loteColumn,
        checked_at: checkedAt,
        includedHiddenRows: okResults.some(r => r.includedHiddenRows),
      },
      200,
      { 'Cache-Control': 'no-store' }
    )
  } catch (err) {
    const isAbort = err?.name === 'AbortError'
    return jsonResponse(
      {
        success: false,
        error: isAbort
          ? 'Google Sheets demorou mais de 35s para responder (planilha recalculando fórmulas). Tente novamente em alguns segundos.'
          : (err?.message || 'Erro interno ao consultar a planilha da Grade.'),
      },
      isAbort ? 504 : 500,
      { 'Cache-Control': 'no-store' }
    )
  }
}

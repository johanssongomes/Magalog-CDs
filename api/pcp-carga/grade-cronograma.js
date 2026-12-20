import { createClient } from '@supabase/supabase-js'

export const maxDuration = 60

const DEFAULT_GRADE_URL = 'https://docs.google.com/spreadsheets/d/1ZyYr_e4ylQ0w-3daE3Ji8BGm524mXd7VzzW1nJkX0II/edit?usp=sharing'
const DEFAULT_GRADE_GID = '429711062'
const EXPORT_MAX_ROW = 8000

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

async function discoverGradeGid(spreadsheetId, cachedGid = '') {
  if (cachedGid) return cachedGid
  try {
    const htmlRes = await fetchWithTimeout(
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/htmlview`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } },
      8000
    )
    if (htmlRes.ok) {
      const html = await htmlRes.text()
      const matches = [...html.matchAll(/name:\s*"([^"]+)",\s*pageUrl:\s*"[^"]+",\s*gid:\s*"(\d+)"/g)]
      const gradeTab = matches.find(m => /grade/i.test(m[1])) || matches[0]
      if (gradeTab?.[2]) return gradeTab[2]
    }
  } catch {}
  return DEFAULT_GRADE_GID
}

// Parser CSV RFC-4180 completo: preserva quebras de linha (Alt+Enter) dentro de células entre aspas
function parseCsvRows(csvText) {
  const text = String(csvText || '')
  const rows = []
  let row = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        cur += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(cur)
      cur = ''
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cur)
      cur = ''
      if (row.some(cell => cell.trim() !== '')) {
        rows.push(row)
      }
      row = []
    } else {
      cur += ch
    }
  }
  if (cur !== '' || row.length > 0) {
    row.push(cur)
    if (row.some(cell => cell.trim() !== '')) {
      rows.push(row)
    }
  }
  return rows
}

function parsePtBrNumber(raw) {
  const s = String(raw || '')
    .replace(/R\$/gi, '')
    .replace(/%/g, '')
    .replace(/\s+/g, '')
    .trim()
  if (!s) return 0
  if (s.includes(',')) {
    const num = Number(s.replace(/\./g, '').replace(',', '.'))
    return Number.isFinite(num) ? num : 0
  }
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    const num = Number(s.replace(/\./g, ''))
    return Number.isFinite(num) ? num : 0
  }
  const num = Number(s)
  return Number.isFinite(num) ? num : 0
}

// Parseia CSV bruto de A1:AC8000 da aba GRADE_V1 (preserva 100% de textos mistos, células com Alt+Enter e TODOS os IDs do mesmo bloco da grade)
function parseCronogramaExportCsv(csvText) {
  const rows = []
  const parsedLines = parseCsvRows(csvText)
  let blockIds = new Set()

  const collectIds = (raw) => {
    const s = String(raw || '').trim()
    if (!s) return
    const matches = s.match(/\d{5,}/g)
    if (matches) {
      for (const m of matches) {
        blockIds.add(m.replace(/^0+(?=\d)/, ''))
      }
    }
  }

  for (const c of parsedLines) {
    const data = String(c[0] || '').trim()
    const colTurno = String(c[2] || '').trim().toUpperCase()
    const colDoca = String(c[19] || '').trim().toUpperCase()

    // Início de um novo bloco da grade (cabeçalho "Turno" / "Doca") -> zera acumulador de IDs do bloco
    if (!data && (colTurno === 'TURNO' || colDoca === 'DOCA')) {
      blockIds = new Set()
      continue
    }

    // Linha de detalhe (lote) dentro do bloco -> acumula o ID de carga da Coluna H (c[7])
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(data)) {
      collectIds(c[7])
      continue
    }

    // Linha de resumo do bloco (possui Data dd/mm/yyyy na Coluna A)
    collectIds(c[7])
    const summaryIdRaw = String(c[7] || '').replace(/[\r\n]+/g, ',').replace(/\s*,\s*/g, ',').trim()
    const idCarga = blockIds.size > 0 ? Array.from(blockIds).join(',') : summaryIdRaw
    blockIds = new Set()

    const rota = String(c[1] || '').trim()
    const turno = String(c[2] || '').trim()
    const faixaCarreg = String(c[3] || '').trim()
    const dataSaida = String(c[4] || '').trim()
    const hsSaida = String(c[5] || '').trim()
    const status = String(c[9] || '').trim()
    const pedidos = Math.round(parsePtBrNumber(c[13]))
    const pecas = Math.round(parsePtBrNumber(c[14]))
    const cubTotal = parsePtBrNumber(c[15])
    const peso = parsePtBrNumber(c[16])
    const valorTotal = parsePtBrNumber(c[17])
    const transportador = String(c[20] || '').trim()
    const motorista = String(c[21] || '').trim()
    const placa = String(c[22] || '').trim()
    const cubCarro = parsePtBrNumber(c[23])
    const tipo = String(c[24] || '').trim()
    const pecasNDocado = Math.round(parsePtBrNumber(c[27]))
    const docado = String(c[28] || '').trim()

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

// Parseia fallback ultrarrápido gviz/tq (~1.3s) enriquecendo ROTA/MOTORISTA/PLACA do cache anterior se vierem vazios
function parseCronogramaGvizCsv(csvText, prevRows = []) {
  const prevByCarga = new Map()
  for (const pr of prevRows || []) {
    if (pr?.idCarga) prevByCarga.set(String(pr.idCarga).trim(), pr)
  }

  const rows = []
  const parsedLines = parseCsvRows(csvText)
  for (const c of parsedLines) {
    const data = String(c[0] || '').trim()
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(data)) continue

    const idCarga = String(c[6] || '').trim()
    const prev = idCarga ? prevByCarga.get(idCarga) : null

    const rota = String(c[1] || '').trim() || prev?.rota || ''
    const turno = String(c[2] || '').trim()
    const faixaCarreg = String(c[3] || '').trim()
    const dataSaida = String(c[4] || '').trim() || prev?.dataSaida || ''
    const hsSaida = String(c[5] || '').trim() || prev?.hsSaida || ''
    const status = String(c[7] || '').trim()
    const pedidos = Math.round(parsePtBrNumber(c[8]))
    const pecas = Math.round(parsePtBrNumber(c[9]))
    const cubTotal = parsePtBrNumber(c[10])
    const peso = parsePtBrNumber(c[11])
    const valorTotal = parsePtBrNumber(c[12])
    const transportador = String(c[13] || '').trim() || prev?.transportador || ''
    const motorista = String(c[14] || '').trim() || prev?.motorista || ''
    const placa = String(c[15] || '').trim() || prev?.placa || ''
    const cubCarro = parsePtBrNumber(c[16]) || prev?.cubCarro || 0
    const tipo = String(c[17] || '').trim() || prev?.tipo || ''
    const pecasNDocado = Math.round(parsePtBrNumber(c[18]))
    const docado = String(c[19] || '').trim()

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

function normalizeRowMergeKey(item) {
  const data = String(item?.data || '').trim()
  const ids = String(item?.idCarga || '')
    .match(/\d{5,}/g)
  if (ids && ids.length > 0) {
    const norm = Array.from(new Set(ids.map(id => id.replace(/^0+(?=\d)/, '')))).sort().join(',')
    return `${data}|ID|${norm}`
  }
  const rota = String(item?.rota || '').trim().toUpperCase()
  const faixa = String(item?.faixaCarreg || '').trim()
  return `${data}|ROTA|${rota}|${faixa}`
}

async function fetchOneCronogramaSheet(sheet, cachedMeta, prevSheetRows) {
  const { spreadsheetId, gid: urlGid, url: sheetUrl } = sheet
  const cachedGid = cachedMeta?.spreadsheetId === spreadsheetId ? (cachedMeta?.gradeGid || '') : ''
  const gid = urlGid || (await discoverGradeGid(spreadsheetId, cachedGid))

  const exportUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}&range=A1:AC${EXPORT_MAX_ROW}`
  const tq = encodeURIComponent('select A,B,C,D,E,F,H,J,N,O,P,Q,R,U,V,W,X,Y,AB,AC where A is not null')
  const gvizUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&gid=${gid}&tq=${tq}`

  try {
    const r = await fetchWithTimeout(exportUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 32000)
    if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status })
    const txt = await r.text()
    if (!txt || txt.trim().startsWith('<')) throw Object.assign(new Error('HTML retornado'), { status: 403 })
    const rows = parseCronogramaExportCsv(txt)
    return { ok: true, mode: 'export', stale: false, spreadsheetId, sheetUrl, gid, rows }
  } catch (exportErr) {
    try {
      const r2 = await fetchWithTimeout(gvizUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } }, 15000)
      if (!r2.ok) throw Object.assign(new Error(`HTTP ${r2.status}`), { status: r2.status })
      const txt2 = await r2.text()
      if (!txt2 || txt2.trim().startsWith('<')) throw Object.assign(new Error('HTML retornado'), { status: 403 })
      const gvizRows = parseCronogramaGvizCsv(txt2, prevSheetRows || [])

      // Nunca deixa um fallback parcial do gviz apagar linhas válidas do último export completo!
      let rows = gvizRows
      let stale = false
      if (Array.isArray(prevSheetRows) && prevSheetRows.length > 0) {
        const merged = new Map()
        for (const pr of prevSheetRows) {
          merged.set(normalizeRowMergeKey(pr), pr)
        }
        for (const gr of gvizRows) {
          const k = normalizeRowMergeKey(gr)
          const existing = merged.get(k)
          if (existing) {
            merged.set(k, {
              ...existing,
              ...gr,
              idCarga: existing.idCarga && existing.idCarga.includes(',') ? existing.idCarga : (gr.idCarga || existing.idCarga),
              rota: gr.rota || existing.rota,
              transportador: gr.transportador || existing.transportador,
              motorista: gr.motorista || existing.motorista,
              placa: gr.placa || existing.placa,
              dataSaida: gr.dataSaida || existing.dataSaida,
              hsSaida: gr.hsSaida || existing.hsSaida,
            })
          } else {
            merged.set(k, gr)
          }
        }
        if (gvizRows.length < prevSheetRows.length * 0.8) {
          stale = true
        }
        rows = Array.from(merged.values())
      }

      return { ok: true, mode: 'gviz_fallback', stale, spreadsheetId, sheetUrl, gid, rows }
    } catch (gvizErr) {
      const errStatus = exportErr?.status || gvizErr?.status || 0
      if (errStatus !== 401 && errStatus !== 403 && errStatus !== 404 && Array.isArray(prevSheetRows) && prevSheetRows.length > 0) {
        return { ok: true, mode: 'cache_fallback', stale: true, spreadsheetId, sheetUrl, gid, rows: prevSheetRows }
      }
      const isAbort = exportErr?.name === 'AbortError' || gvizErr?.name === 'AbortError'
      return {
        ok: false,
        status: errStatus,
        isAbort,
        spreadsheetId,
        sheetUrl,
        gid,
        rows: [],
        error: errStatus === 401 || errStatus === 403 || errStatus === 404
          ? `HTTP ${errStatus} ao acessar planilha ${spreadsheetId.slice(0, 8)}...`
          : isAbort
            ? `Timeout ao ler planilha ${spreadsheetId.slice(0, 8)}...`
            : (gvizErr?.message || exportErr?.message || 'Erro desconhecido'),
      }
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

    let reqUrls = req.body?.sheetUrls ?? req.query?.sheetUrls ?? req.body?.sheetUrl ?? req.query?.sheetUrl ?? ''
    let configSheetUrls = []
    let cachedGradeGid = ''
    let cachedSpreadsheetId = ''
    let prevCronogramaRows = []
    let prevCronogramaSheetId = ''
    let prevBySheet = {}

    try {
      const { data: rows } = await supabase
        .from('performance_metrics')
        .select('cell_key, value')
        .in('cell_key', [
          'pcp_carga_grade_config',
          'pcp_carga_grade_cache',
          'pcp_grade_cronograma_cache',
          'pcp_grade_cronograma_cache_by_sheet',
        ])

      for (const row of rows || []) {
        if (row.cell_key === 'pcp_carga_grade_config' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (Array.isArray(parsed?.sheetUrls) && parsed.sheetUrls.length > 0) {
            configSheetUrls = parsed.sheetUrls
          } else if (parsed?.sheetUrl) {
            configSheetUrls = [String(parsed.sheetUrl).trim()]
          }
        }
        if (row.cell_key === 'pcp_carga_grade_cache' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (parsed?.spreadsheetId) cachedSpreadsheetId = String(parsed.spreadsheetId)
          if (parsed?.tabs?.gradeGid) cachedGradeGid = String(parsed.tabs.gradeGid)
        }
        if (row.cell_key === 'pcp_grade_cronograma_cache' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (parsed?.spreadsheetId) prevCronogramaSheetId = String(parsed.spreadsheetId)
          if (Array.isArray(parsed?.rows)) prevCronogramaRows = parsed.rows
        }
        if (row.cell_key === 'pcp_grade_cronograma_cache_by_sheet' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (parsed && typeof parsed === 'object') prevBySheet = parsed
        }
      }
    } catch {}

    let parsedSheets = parseSheetUrlList(reqUrls)
    if (parsedSheets.length === 0) parsedSheets = parseSheetUrlList(configSheetUrls)
    if (parsedSheets.length === 0) parsedSheets = parseSheetUrlList([DEFAULT_GRADE_URL])
    if (parsedSheets.length === 0) {
      return res.status(400).json({ success: false, error: 'URL da planilha da Grade inválida.' })
    }

    // Busca todas as planilhas configuradas em paralelo (sem disputa de lock pois são planilhas distintas!)
    const cachedMeta = { spreadsheetId: cachedSpreadsheetId, gradeGid: cachedGradeGid }
    const sheetResults = await Promise.all(
      parsedSheets.map(sh => {
        const fallbackRows =
          (Array.isArray(prevBySheet[sh.spreadsheetId]) && prevBySheet[sh.spreadsheetId].length > 0
            ? prevBySheet[sh.spreadsheetId]
            : prevCronogramaSheetId === sh.spreadsheetId
              ? prevCronogramaRows
              : [])
        return fetchOneCronogramaSheet(sh, cachedMeta, fallbackRows)
      })
    )

    const okResults = sheetResults.filter(r => r.ok)
    if (okResults.length === 0) {
      const firstErr = sheetResults[0]
      const errStatus = firstErr?.status || 0
      const isAbort = Boolean(firstErr?.isAbort)
      const msg =
        errStatus === 401 || errStatus === 403 || errStatus === 404
          ? `Não foi possível acessar a planilha da Grade (HTTP ${errStatus}). Verifique se o link está correto e compartilhado como "Qualquer pessoa com o link → Leitor".`
          : isAbort
          ? 'Google Sheets demorou para responder (recalculando fórmulas). Clique em Atualizar novamente em alguns segundos.'
          : `Falha ao ler o cronograma da Grade (${firstErr?.error || 'erro desconhecido'}).`
      return res.status(errStatus === 401 || errStatus === 403 ? 403 : isAbort ? 504 : 500).json({
        success: false,
        error: msg,
        sheetUrl: parsedSheets[parsedSheets.length - 1].url,
        sheetUrls: parsedSheets.map(s => s.url),
      })
    }

    // Mescla linhas na ordem configurada: links mais ao final (mais recentes) sobrescrevem duplicatas (data + IDs)
    const mergedMap = new Map()
    const nextBySheet = {}
    const sheetsMeta = []
    let anyStale = false
    let mode = 'export'

    for (const resItem of sheetResults) {
      sheetsMeta.push({
        spreadsheetId: resItem.spreadsheetId,
        sheetUrl: resItem.sheetUrl,
        ok: resItem.ok,
        mode: resItem.mode || 'error',
        stale: Boolean(resItem.stale),
        count: resItem.rows.length,
        error: resItem.error || undefined,
      })
      if (resItem.ok) {
        if (resItem.stale) anyStale = true
        if (resItem.mode === 'gviz_fallback' && mode === 'export') mode = 'gviz_fallback'
        if (resItem.mode === 'cache_fallback') mode = 'cache_fallback'
        nextBySheet[resItem.spreadsheetId] = resItem.rows
        for (const r of resItem.rows) {
          mergedMap.set(normalizeRowMergeKey(r), r)
        }
      } else if (Array.isArray(prevBySheet[resItem.spreadsheetId])) {
        nextBySheet[resItem.spreadsheetId] = prevBySheet[resItem.spreadsheetId]
      }
    }

    const rows = Array.from(mergedMap.values())
    const sheetUrls = parsedSheets.map(s => s.url)
    const primarySheet = parsedSheets[parsedSheets.length - 1]
    const spreadsheetId = primarySheet.spreadsheetId
    const sheetUrl = primarySheet.url

    const dates = Array.from(new Set(rows.map(item => item.data))).sort((a, b) => {
      const [da, ma, ya] = a.split('/').map(Number)
      const [db, mb, yb] = b.split('/').map(Number)
      return new Date(ya, ma - 1, da).getTime() - new Date(yb, mb - 1, db).getTime()
    })

    const updatedAt =
      new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) +
      (anyStale ? ' (parcial/cache)' : '')

    try {
      await supabase
        .from('performance_metrics')
        .upsert(
          [
            {
              cell_key: 'pcp_grade_cronograma_cache',
              value: JSON.stringify({
                spreadsheetId,
                sheetUrl,
                sheetUrls,
                dates,
                rows,
                count: rows.length,
                sheetsMeta,
                updated_at: updatedAt,
              }),
              updated_at: new Date().toISOString(),
            },
            {
              cell_key: 'pcp_grade_cronograma_cache_by_sheet',
              value: JSON.stringify(nextBySheet),
              updated_at: new Date().toISOString(),
            },
          ],
          { onConflict: 'cell_key' }
        )
    } catch {}

    return res.json({
      success: true,
      mode,
      stale: anyStale,
      spreadsheetId,
      sheetUrl,
      sheetUrls,
      sheetsMeta,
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
        ? 'Google Sheets demorou para responder. Tente atualizar novamente.'
        : (err?.message || 'Erro interno ao consultar o Painel do Cronograma.'),
    })
  }
}

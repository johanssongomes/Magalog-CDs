const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey, Prefer',
  'Content-Type': 'application/json; charset=utf-8',
}

const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/

const ALLOWED_TABLES = new Set([
  'performance_metrics',
  'app_users',
  'pmt_records',
  'pmt_imports',
  'colaboradores',
  'base_valores',
  'useful_links',
  'supply_lojas',
  'pcp_modal_params',
  'corporate_meetings',
  'corporate_meeting_minutes',
  'corporate_action_plans',
  'corporate_events',
])

const JSON_ARRAY_COLS = new Set([
  'allowed_pages',
  'allowed_subpages',
  'selos',
  'target_roles',
  'participants',
  'present_participants',
  'absent_participants',
  'history',
])

const BOOL_COLS = new Set(['active', 'is_favorite', 'substituiu_base'])

const DEFAULT_PK = {
  performance_metrics: 'cell_key',
  app_users: 'id',
  colaboradores: 'id',
  base_valores: 'codigo',
  useful_links: 'id',
  pcp_modal_params: 'codmodal',
  corporate_meetings: 'id',
  corporate_meeting_minutes: 'id',
  corporate_action_plans: 'id',
  corporate_events: 'id',
}

function safeIdent(name) {
  const s = String(name || '').trim()
  if (!IDENT_RE.test(s)) {
    throw new Error(`Invalid identifier: ${s}`)
  }
  return `"${s}"`
}

function serializeValue(col, val) {
  if (val === undefined) return null
  if (val === null) return null
  if (JSON_ARRAY_COLS.has(col)) {
    return typeof val === 'string' ? val : JSON.stringify(val)
  }
  if (BOOL_COLS.has(col)) {
    return val ? 1 : 0
  }
  if (typeof val === 'boolean') return val ? 1 : 0
  if (typeof val === 'object') return JSON.stringify(val)
  return val
}

function deserializeRow(row) {
  if (!row || typeof row !== 'object') return row
  const out = {}
  for (const [k, v] of Object.entries(row)) {
    if (JSON_ARRAY_COLS.has(k) && typeof v === 'string') {
      try {
        out[k] = JSON.parse(v)
      } catch {
        out[k] = []
      }
    } else if (BOOL_COLS.has(k) && (v === 0 || v === 1)) {
      out[k] = v === 1
    } else {
      out[k] = v
    }
  }
  return out
}

function parseSelectCols(selectStr) {
  const raw = String(selectStr || '*').trim()
  if (!raw || raw === '*') return '*'
  const cols = raw
    .split(',')
    .map(c => c.trim())
    .filter(c => IDENT_RE.test(c))
  if (cols.length === 0) return '*'
  return cols.map(c => `"${c}"`).join(', ')
}

function buildWhere(filters = []) {
  const clauses = []
  const params = []
  for (const f of filters) {
    if (!f || !f.op) continue
    const op = String(f.op).toLowerCase()
    const val = f.val

    if (op === 'or') {
      const expr = String(val || '').trim()
      if (!expr) continue
      const orParts = []
      for (const rawPart of expr.split(',')) {
        const part = rawPart.trim()
        if (!part) continue
        const firstDot = part.indexOf('.')
        if (firstDot <= 0) continue
        const secondDot = part.indexOf('.', firstDot + 1)
        if (secondDot <= firstDot) continue
        const rawCol = part.slice(0, firstDot).trim()
        const subOp = part.slice(firstDot + 1, secondDot).trim().toLowerCase()
        const rawVal = part.slice(secondDot + 1)
        if (!IDENT_RE.test(rawCol)) continue
        const subCol = `"${rawCol}"`
        if (subOp === 'eq') {
          orParts.push(`${subCol} = ?`)
          params.push(rawVal)
        } else if (subOp === 'neq') {
          orParts.push(`${subCol} != ?`)
          params.push(rawVal)
        } else if (subOp === 'gt') {
          orParts.push(`${subCol} > ?`)
          params.push(rawVal)
        } else if (subOp === 'gte') {
          orParts.push(`${subCol} >= ?`)
          params.push(rawVal)
        } else if (subOp === 'lt') {
          orParts.push(`${subCol} < ?`)
          params.push(rawVal)
        } else if (subOp === 'lte') {
          orParts.push(`${subCol} <= ?`)
          params.push(rawVal)
        } else if (subOp === 'like' || subOp === 'ilike') {
          orParts.push(`LOWER(${subCol}) LIKE LOWER(?)`)
          params.push(rawVal.replace(/\*/g, '%'))
        } else if (subOp === 'is') {
          if (rawVal.toLowerCase() === 'null') orParts.push(`${subCol} IS NULL`)
          else if (rawVal.toLowerCase() === 'true') orParts.push(`${subCol} = 1`)
          else if (rawVal.toLowerCase() === 'false') orParts.push(`${subCol} = 0`)
        }
      }
      if (orParts.length > 0) {
        clauses.push(`(${orParts.join(' OR ')})`)
      }
      continue
    }

    if (!f.col) continue
    const colSql = safeIdent(f.col)

    if (op === 'eq') {
      if (val === null) {
        clauses.push(`${colSql} IS NULL`)
      } else {
        clauses.push(`${colSql} = ?`)
        params.push(typeof val === 'boolean' ? (val ? 1 : 0) : val)
      }
    } else if (op === 'neq') {
      if (val === null) {
        clauses.push(`${colSql} IS NOT NULL`)
      } else {
        clauses.push(`${colSql} != ?`)
        params.push(typeof val === 'boolean' ? (val ? 1 : 0) : val)
      }
    } else if (op === 'gt') {
      clauses.push(`${colSql} > ?`)
      params.push(val)
    } else if (op === 'gte') {
      clauses.push(`${colSql} >= ?`)
      params.push(val)
    } else if (op === 'lt') {
      clauses.push(`${colSql} < ?`)
      params.push(val)
    } else if (op === 'lte') {
      clauses.push(`${colSql} <= ?`)
      params.push(val)
    } else if (op === 'like' || op === 'ilike') {
      clauses.push(`LOWER(${colSql}) LIKE LOWER(?)`)
      params.push(String(val ?? '').replace(/\*/g, '%'))
    } else if (op === 'in') {
      const arr = Array.isArray(val) ? val : []
      if (arr.length === 0) {
        clauses.push('1 = 0')
      } else {
        clauses.push(`${colSql} IN (${arr.map(() => '?').join(', ')})`)
        for (const item of arr) params.push(item)
      }
    } else if (op === 'is') {
      if (val === null || String(val).toLowerCase() === 'null') {
        clauses.push(`${colSql} IS NULL`)
      } else if (val === true || String(val).toLowerCase() === 'true') {
        clauses.push(`${colSql} = 1`)
      } else if (val === false || String(val).toLowerCase() === 'false') {
        clauses.push(`${colSql} = 0`)
      }
    } else if (op === 'not') {
      const innerOp = String(f.innerOp || 'eq').toLowerCase()
      if (innerOp === 'is' && (val === null || String(val).toLowerCase() === 'null')) {
        clauses.push(`${colSql} IS NOT NULL`)
      } else if (innerOp === 'eq') {
        clauses.push(`${colSql} != ?`)
        params.push(val)
      } else if (innerOp === 'in' && Array.isArray(val) && val.length > 0) {
        clauses.push(`${colSql} NOT IN (${val.map(() => '?').join(', ')})`)
        for (const item of val) params.push(item)
      } else if (innerOp === 'like' || innerOp === 'ilike') {
        clauses.push(`LOWER(${colSql}) NOT LIKE LOWER(?)`)
        params.push(String(val ?? ''))
      }
    }
  }
  return {
    sql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  }
}

function jsonResp(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS })
}

export async function onRequest(context) {
  const { request, env } = context

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: CORS_HEADERS })
  }

  if (!env || !env.DB) {
    return jsonResp(
      {
        error: {
          message: 'Cloudflare D1 binding "DB" não configurado neste projeto Pages.',
          code: 'D1_NOT_CONFIGURED',
        },
        data: null,
      },
      503
    )
  }

  try {
    let payload
    if (request.method === 'GET') {
      const url = new URL(request.url)
      const table = url.searchParams.get('table') || ''
      const cellKey = url.searchParams.get('cell_key')
      const filters = []
      if (cellKey) filters.push({ col: 'cell_key', op: 'eq', val: cellKey })
      payload = {
        op: 'select',
        table,
        select: url.searchParams.get('select') || '*',
        filters,
        limit: url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined,
      }
    } else {
      payload = await request.json()
    }

    const op = String(payload?.op || 'select').toLowerCase()

    // RPC support
    if (op === 'rpc') {
      const fn = String(payload?.fn || '')
      const args = payload?.args || {}
      if (fn === 'remover_pmt_mes') {
        const ano = Number(args.p_ano)
        const mes = Number(args.p_mes)
        const res = await env.DB.prepare('DELETE FROM "pmt_records" WHERE "ano" = ? AND "mes" = ?')
          .bind(ano, mes)
          .run()
        return jsonResp({ data: res?.meta?.changes ?? 0, error: null })
      }
      return jsonResp({ data: null, error: null })
    }

    const table = String(payload?.table || '').trim()
    if (!ALLOWED_TABLES.has(table)) {
      return jsonResp({ data: null, error: { message: `Tabela não permitida: ${table}` } }, 400)
    }

    const tableSql = safeIdent(table)
    const { sql: whereSql, params: whereParams } = buildWhere(payload?.filters || [])

    if (op === 'select') {
      const selectSql = parseSelectCols(payload?.select)
      const headOnly = Boolean(payload?.head)
      const wantCount = Boolean(payload?.count)

      let totalCount = null
      if (wantCount) {
        const cntRow = await env.DB.prepare(`SELECT COUNT(*) AS cnt FROM ${tableSql} ${whereSql}`)
          .bind(...whereParams)
          .first()
        totalCount = Number(cntRow?.cnt ?? 0)
        if (headOnly) {
          return jsonResp({ data: null, count: totalCount, error: null })
        }
      }

      let orderSql = ''
      if (Array.isArray(payload?.orders) && payload.orders.length > 0) {
        const parts = payload.orders
          .filter(o => o && IDENT_RE.test(o.col))
          .map(o => `${safeIdent(o.col)} ${o.ascending === false ? 'DESC' : 'ASC'}`)
        if (parts.length > 0) orderSql = `ORDER BY ${parts.join(', ')}`
      }

      let limitSql = ''
      const limParams = []
      if (payload?.range && Array.isArray(payload.range) && payload.range.length === 2) {
        const from = Math.max(0, Number(payload.range[0]) || 0)
        const to = Math.max(from, Number(payload.range[1]) || 0)
        limitSql = 'LIMIT ? OFFSET ?'
        limParams.push(to - from + 1, from)
      } else if (payload?.limit !== undefined && payload?.limit !== null) {
        const lim = Math.max(0, Number(payload.limit) || 0)
        limitSql = 'LIMIT ?'
        limParams.push(lim)
        if (payload?.offset) {
          limitSql += ' OFFSET ?'
          limParams.push(Math.max(0, Number(payload.offset) || 0))
        }
      }

      const query = `SELECT ${selectSql} FROM ${tableSql} ${whereSql} ${orderSql} ${limitSql}`
      const result = await env.DB.prepare(query)
        .bind(...whereParams, ...limParams)
        .all()
      const rows = (result?.results || []).map(deserializeRow)

      if (payload?.single) {
        if (rows.length === 0) {
          return jsonResp({ data: null, error: { message: 'No rows found', code: 'PGRST116' } })
        }
        return jsonResp({ data: rows[0], count: totalCount, error: null })
      }
      if (payload?.maybeSingle) {
        return jsonResp({ data: rows[0] || null, count: totalCount, error: null })
      }
      return jsonResp({ data: rows, count: totalCount, error: null })
    }

    if (op === 'insert' || op === 'upsert') {
      const rawValues = payload?.values
      const rows = Array.isArray(rawValues) ? rawValues : rawValues ? [rawValues] : []
      if (rows.length === 0) {
        return jsonResp({ data: [], error: null })
      }

      const allCols = Array.from(
        new Set(rows.flatMap(r => Object.keys(r || {}).filter(k => IDENT_RE.test(k))))
      )
      if (allCols.length === 0) {
        return jsonResp({ data: [], error: null })
      }

      const colsSql = allCols.map(c => `"${c}"`).join(', ')
      const placeholders = allCols.map(() => '?').join(', ')

      let sql
      if (op === 'upsert') {
        const conflictCol = payload?.onConflict || DEFAULT_PK[table] || allCols[0]
        const conflictList = String(conflictCol)
          .split(',')
          .map(s => s.trim())
          .filter(s => IDENT_RE.test(s))
        const conflictSet = new Set(conflictList)
        const updateCols = allCols.filter(c => !conflictSet.has(c))
        if (updateCols.length > 0 && conflictList.length > 0) {
          const conflictSql = conflictList.map(c => `"${c}"`).join(', ')
          const setSql = updateCols.map(c => `"${c}" = excluded."${c}"`).join(', ')
          sql = `INSERT INTO ${tableSql} (${colsSql}) VALUES (${placeholders}) ON CONFLICT(${conflictSql}) DO UPDATE SET ${setSql}`
        } else {
          sql = `INSERT OR REPLACE INTO ${tableSql} (${colsSql}) VALUES (${placeholders})`
        }
      } else {
        sql = `INSERT INTO ${tableSql} (${colsSql}) VALUES (${placeholders})`
      }

      // D1 batch limit is generous; execute in slices of 100 statements for reliability
      const stmtChunk = 100
      for (let i = 0; i < rows.length; i += stmtChunk) {
        const slice = rows.slice(i, i + stmtChunk)
        const stmts = slice.map(r => {
          const vals = allCols.map(c => {
            if (r[c] === undefined && (c === 'id') && table !== 'pmt_records' && table !== 'pmt_imports' && table !== 'supply_lojas' && table !== 'pcp_modal_params') {
              return crypto.randomUUID()
            }
            return serializeValue(c, r[c])
          })
          return env.DB.prepare(sql).bind(...vals)
        })
        await env.DB.batch(stmts)
      }

      if (payload?.single) return jsonResp({ data: rows[0], error: null })
      return jsonResp({ data: rows, error: null })
    }

    if (op === 'update') {
      const patch = payload?.values || {}
      const cols = Object.keys(patch).filter(k => IDENT_RE.test(k))
      if (cols.length === 0) {
        return jsonResp({ data: [], error: null })
      }
      const setSql = cols.map(c => `"${c}" = ?`).join(', ')
      const vals = cols.map(c => serializeValue(c, patch[c]))
      const query = `UPDATE ${tableSql} SET ${setSql} ${whereSql}`
      await env.DB.prepare(query).bind(...vals, ...whereParams).run()
      return jsonResp({ data: [patch], error: null })
    }

    if (op === 'delete') {
      const query = `DELETE FROM ${tableSql} ${whereSql}`
      const res = await env.DB.prepare(query).bind(...whereParams).run()
      return jsonResp({ data: [], count: res?.meta?.changes ?? 0, error: null })
    }

    return jsonResp({ data: null, error: { message: `Operação inválida: ${op}` } }, 400)
  } catch (err) {
    return jsonResp(
      { data: null, error: { message: err?.message || 'Erro interno no D1' } },
      500
    )
  }
}

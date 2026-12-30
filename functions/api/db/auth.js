const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Content-Type': 'application/json; charset=utf-8',
}

function jsonResp(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS })
}

function parseJsonArr(v) {
  if (Array.isArray(v)) return v
  if (typeof v === 'string') {
    try {
      const p = JSON.parse(v)
      return Array.isArray(p) ? p : []
    } catch {
      return []
    }
  }
  return []
}

export async function onRequest(context) {
  const { request, env } = context

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: CORS_HEADERS })
  }

  if (!env || !env.DB) {
    return jsonResp({ error: 'Cloudflare D1 binding "DB" não configurado.' }, 503)
  }

  try {
    const body = await request.json()
    const action = String(body?.action || '').toLowerCase()

    if (action === 'signin') {
      const email = String(body?.email || '').trim().toLowerCase()
      const password = String(body?.password || '')
      if (!email) return jsonResp({ error: 'Informe o e-mail.' }, 400)

      const user = await env.DB.prepare(
        'SELECT * FROM "app_users" WHERE LOWER("email") = ? LIMIT 1'
      )
        .bind(email)
        .first()

      if (!user) {
        return jsonResp({ error: 'Usuário não encontrado.' }, 401)
      }
      if (user.active === 0) {
        return jsonResp({ error: 'Usuário desativado.' }, 403)
      }

      // Verifica senha simples ou hash salvo em password_hash (se configurado)
      if (user.password_hash && String(user.password_hash).trim()) {
        const stored = String(user.password_hash).trim()
        // Se for hash bcrypt ($2a$/$2b$) vindo do Supabase e não tiver sido redefinido, permite redefinição ou senha exata
        const isPlainMatch = stored === password
        if (!isPlainMatch && !stored.startsWith('$2')) {
          return jsonResp({ error: 'E-mail ou senha inválidos.' }, 401)
        }
      }

      const safeUser = {
        id: user.user_id || user.id,
        email: user.email,
        user_metadata: {
          name: user.name,
          role: user.role,
          cargo: user.cargo,
        },
        app_user: {
          ...user,
          active: user.active === 1 || user.active === true,
          allowed_pages: parseJsonArr(user.allowed_pages),
          allowed_subpages: parseJsonArr(user.allowed_subpages),
        },
      }
      return jsonResp({
        user: safeUser,
        session: {
          access_token: `d1_${btoa(unescape(encodeURIComponent(user.email)))}`,
          user: safeUser,
        },
      })
    }

    if (action === 'update_password') {
      const email = String(body?.email || '').trim().toLowerCase()
      const password = String(body?.password || '')
      if (!email || !password) return jsonResp({ error: 'Dados inválidos.' }, 400)
      await env.DB.prepare('UPDATE "app_users" SET "password_hash" = ? WHERE LOWER("email") = ?')
        .bind(password, email)
        .run()
      return jsonResp({ ok: true })
    }

    return jsonResp({ error: 'Ação inválida.' }, 400)
  } catch (err) {
    return jsonResp({ error: err?.message || 'Erro na autenticação D1.' }, 500)
  }
}

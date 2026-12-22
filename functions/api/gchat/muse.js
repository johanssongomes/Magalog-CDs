import { createClient } from '@supabase/supabase-js'
import {
  DEFAULT_SUPABASE_ANON_KEY,
  DEFAULT_SUPABASE_URL,
  base64ToUint8Array,
  corsHeaders,
  jsonResponse,
  parseJsonBody,
} from '../../_helpers.js'

export async function onRequest(context) {
  const { request, env } = context

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders('POST, OPTIONS') })
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  try {
    const supabaseUrl = env?.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL
    const supabaseKey =
      env?.SUPABASE_SERVICE_ROLE_KEY ||
      env?.VITE_SUPABASE_ANON_KEY ||
      DEFAULT_SUPABASE_ANON_KEY

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false },
    })

    const body = await parseJsonBody(request)
    const {
      text: rawText = '',
      title: rawTitle = '',
      sender = 'Central Operacional',
      webhookUrl: reqWebhookUrl = '',
      imageBase64 = '',
      imageUrl: reqImageUrl = '',
    } = body

    const text = String(rawText || '').trim()
    const title = String(rawTitle || '').trim()

    if (!text && !imageBase64 && !String(reqImageUrl || '').trim()) {
      return jsonResponse({ error: 'Informe uma mensagem ou anexe uma imagem/gráfico.' }, 400)
    }

    let webhookUrl = String(reqWebhookUrl || '').trim()
    let groupName = 'Gestão & PCP 994'

    const { data: cfgRow } = await supabase
      .from('performance_metrics')
      .select('value')
      .eq('cell_key', 'muse_gchat_config')
      .maybeSingle()

    if (cfgRow?.value) {
      try {
        const parsed = typeof cfgRow.value === 'string' ? JSON.parse(cfgRow.value) : cfgRow.value
        if (!webhookUrl) webhookUrl = String(parsed.webhookUrl || '').trim()
        if (parsed.groupName) groupName = String(parsed.groupName).trim()
      } catch {}
    }

    if (!webhookUrl || !webhookUrl.startsWith('https://chat.googleapis.com/')) {
      return jsonResponse(
        { error: 'Webhook do Google Chat (Muse AI) não configurado ou inválido. Configure na Central Operacional.' },
        400
      )
    }

    let publicImageUrl = String(reqImageUrl || '').trim()
    if (!publicImageUrl && imageBase64) {
      const mimeMatch = String(imageBase64).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/)
      const contentType = mimeMatch ? mimeMatch[1] : 'image/png'
      const ext = contentType.includes('jpeg') || contentType.includes('jpg')
        ? 'jpg'
        : contentType.includes('webp')
        ? 'webp'
        : 'png'
      const cleaned = String(imageBase64).replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '')
      const bytes = base64ToUint8Array(cleaned)
      const fileName = `muse_gchat_${Date.now()}.${ext}`

      const { error: uploadError } = await supabase.storage
        .from('pcp-gchat-prints')
        .upload(fileName, bytes, {
          contentType,
          upsert: true,
        })

      if (uploadError) {
        return jsonResponse(
          { error: `Falha ao salvar imagem no Supabase Storage: ${uploadError.message}` },
          500
        )
      }

      publicImageUrl = `${supabaseUrl}/storage/v1/object/public/pcp-gchat-prints/${fileName}`
    }

    const nowBR = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    let payload

    if (publicImageUrl) {
      const widgets = []
      if (text) {
        widgets.push({ textParagraph: { text } })
      }
      widgets.push({
        image: {
          imageUrl: publicImageUrl,
          altText: title || 'Relatório / Gráfico CD 994',
          onClick: { openLink: { url: publicImageUrl } },
        },
      })
      widgets.push({
        buttonList: {
          buttons: [
            {
              text: 'Ampliar Imagem (Alta Resolução)',
              onClick: { openLink: { url: publicImageUrl } },
            },
          ],
        },
      })

      payload = {
        cardsV2: [
          {
            cardId: `muse-gchat-${Date.now()}`,
            card: {
              header: {
                title: title || `Relatório — ${groupName}`,
                subtitle: `${nowBR} • ${sender}`,
              },
              sections: [{ widgets }],
            },
          },
        ],
      }
    } else {
      const formattedText = title ? `*${title}*\n${text}` : text
      payload = { text: formattedText }
    }

    const gchatRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(payload),
    })

    if (!gchatRes.ok) {
      const errTxt = await gchatRes.text()
      return jsonResponse({ error: `Google Chat retornou ${gchatRes.status}: ${errTxt}` }, 502)
    }

    const entry = {
      id: `msg_${Date.now()}`,
      sent_at: nowBR,
      sent_iso: new Date().toISOString(),
      title,
      text: text.slice(0, 600),
      imageUrl: publicImageUrl || '',
      sender: String(sender || 'Central Operacional'),
      groupName,
    }

    let history = [entry]
    try {
      const { data: histRow } = await supabase
        .from('performance_metrics')
        .select('value')
        .eq('cell_key', 'muse_gchat_history')
        .maybeSingle()
      if (histRow?.value) {
        const prev = typeof histRow.value === 'string' ? JSON.parse(histRow.value) : histRow.value
        if (Array.isArray(prev)) {
          history = [entry, ...prev].slice(0, 20)
        }
      }
      await supabase
        .from('performance_metrics')
        .upsert(
          { cell_key: 'muse_gchat_history', value: JSON.stringify(history), updated_at: new Date().toISOString() },
          { onConflict: 'cell_key' }
        )
    } catch {}

    return jsonResponse({
      success: true,
      sent_at: nowBR,
      groupName,
      imageUrl: publicImageUrl || '',
      entry,
      history,
    })
  } catch (err) {
    return jsonResponse(
      { error: err?.message || 'Erro interno ao enviar mensagem para o Google Chat.' },
      500
    )
  }
}

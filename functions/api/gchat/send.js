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
      webhookUrl: reqWebhookUrl,
      imageBase64,
      imageUrl: reqImageUrl,
      title = 'Painel Operacional por Modalidade - CD 994',
      subtitle,
      summaryText,
      origin = 'Manual',
      slotKey = '',
    } = body

    let webhookUrl = String(reqWebhookUrl || '').trim()
    if (!webhookUrl) {
      const { data: cfgRow } = await supabase
        .from('performance_metrics')
        .select('value')
        .eq('cell_key', 'pcp_gchat_config')
        .maybeSingle()
      if (cfgRow?.value) {
        try {
          const parsed = typeof cfgRow.value === 'string' ? JSON.parse(cfgRow.value) : cfgRow.value
          webhookUrl = String(parsed.webhookUrl || '').trim()
        } catch {}
      }
    }

    if (!webhookUrl || !webhookUrl.startsWith('https://chat.googleapis.com/')) {
      return jsonResponse({ error: 'URL do Webhook do Google Chat inválida ou não configurada.' }, 400)
    }

    let publicImageUrl = String(reqImageUrl || '').trim()

    if (!publicImageUrl && imageBase64) {
      const cleaned = String(imageBase64).replace(/^data:image\/\w+;base64,/, '')
      const bytes = base64ToUint8Array(cleaned)
      const fileName = `painel_operacional_${Date.now()}.png`

      const { error: uploadError } = await supabase.storage
        .from('pcp-gchat-prints')
        .upload(fileName, bytes, {
          contentType: 'image/png',
          upsert: true,
        })

      if (uploadError) {
        return jsonResponse(
          {
            error: `Falha ao salvar imagem no Supabase Storage: ${uploadError.message}`,
            fallbackToSentinel: true,
          },
          500
        )
      }

      publicImageUrl = `${supabaseUrl}/storage/v1/object/public/pcp-gchat-prints/${fileName}`
    }

    if (!publicImageUrl) {
      return jsonResponse({ error: 'Imagem do painel não fornecida.' }, 400)
    }

    const nowBR = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    const finalSubtitle = subtitle || `Atualizado em ${nowBR} • Envio ${origin}`

    const widgets = [
      {
        image: {
          imageUrl: publicImageUrl,
          altText: title,
          onClick: { openLink: { url: publicImageUrl } },
        },
      },
    ]

    if (summaryText) {
      widgets.push({
        decoratedText: {
          topLabel: 'Resumo Consolidado',
          text: summaryText,
          wrapText: true,
        },
      })
    }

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

    const payload = {
      cardsV2: [
        {
          cardId: `pcp-painel-${Date.now()}`,
          card: {
            header: { title, subtitle: finalSubtitle },
            sections: [{ widgets }],
          },
        },
      ],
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

    const lastSendInfo = {
      sent_at: nowBR,
      sent_iso: new Date().toISOString(),
      origin,
      status: 'success',
      image_url: publicImageUrl,
      slot_key: slotKey || '',
      message: `Enviado com sucesso (${origin}) em ${nowBR}`,
    }

    try {
      await supabase
        .from('performance_metrics')
        .upsert({ cell_key: 'pcp_gchat_last_send', value: JSON.stringify(lastSendInfo) }, { onConflict: 'cell_key' })
    } catch {}

    return jsonResponse({
      success: true,
      imageUrl: publicImageUrl,
      lastSend: lastSendInfo,
    })
  } catch (err) {
    return jsonResponse({ error: err?.message || 'Erro interno ao enviar para o GChat.' }, 500)
  }
}

import { createClient } from '@supabase/supabase-js'

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '15mb'
    }
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

  if (req.method === 'OPTIONS') {
    return res.status(200).end()
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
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

    const {
      webhookUrl: reqWebhookUrl,
      imageBase64,
      imageUrl: reqImageUrl,
      title = 'Painel Operacional por Modalidade - CD 994',
      subtitle,
      summaryText,
      origin = 'Manual',
      slotKey = ''
    } = req.body || {}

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
      return res.status(400).json({ error: 'URL do Webhook do Google Chat inválida ou não configurada.' })
    }

    let publicImageUrl = String(reqImageUrl || '').trim()

    if (!publicImageUrl && imageBase64) {
      const cleaned = String(imageBase64).replace(/^data:image\/\w+;base64,/, '')
      const buffer = Buffer.from(cleaned, 'base64')
      const fileName = `painel_operacional_${Date.now()}.png`

      const { error: uploadError } = await supabase.storage
        .from('pcp-gchat-prints')
        .upload(fileName, buffer, {
          contentType: 'image/png',
          upsert: true
        })

      if (uploadError) {
        return res.status(500).json({
          error: `Falha ao salvar imagem no Supabase Storage: ${uploadError.message}`,
          fallbackToSentinel: true
        })
      }

      publicImageUrl = `${supabaseUrl}/storage/v1/object/public/pcp-gchat-prints/${fileName}`
    }

    if (!publicImageUrl) {
      return res.status(400).json({ error: 'Imagem do painel não fornecida.' })
    }

    const nowBR = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    const finalSubtitle = subtitle || `Atualizado em ${nowBR} • Envio ${origin}`

    const widgets = [
      {
        image: {
          imageUrl: publicImageUrl,
          altText: title,
          onClick: {
            openLink: { url: publicImageUrl }
          }
        }
      }
    ]

    if (summaryText) {
      widgets.push({
        decoratedText: {
          topLabel: 'Resumo Consolidado',
          text: summaryText,
          wrapText: true
        }
      })
    }

    widgets.push({
      buttonList: {
        buttons: [
          {
            text: 'Ampliar Imagem (Alta Resolução)',
            onClick: {
              openLink: { url: publicImageUrl }
            }
          }
        ]
      }
    })

    const payload = {
      cardsV2: [
        {
          cardId: `pcp-painel-${Date.now()}`,
          card: {
            header: {
              title,
              subtitle: finalSubtitle
            },
            sections: [{ widgets }]
          }
        }
      ]
    }

    const gchatRes = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(payload)
    })

    if (!gchatRes.ok) {
      const errTxt = await gchatRes.text()
      return res.status(502).json({ error: `Google Chat retornou ${gchatRes.status}: ${errTxt}` })
    }

    const lastSendInfo = {
      sent_at: nowBR,
      sent_iso: new Date().toISOString(),
      origin,
      status: 'success',
      image_url: publicImageUrl,
      slot_key: slotKey || '',
      message: `Enviado com sucesso (${origin}) em ${nowBR}`
    }

    try {
      await supabase
        .from('performance_metrics')
        .upsert({ cell_key: 'pcp_gchat_last_send', value: JSON.stringify(lastSendInfo) }, { onConflict: 'cell_key' })
    } catch {}

    return res.status(200).json({
      success: true,
      imageUrl: publicImageUrl,
      lastSend: lastSendInfo
    })
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Erro interno ao enviar para o GChat.' })
  }
}

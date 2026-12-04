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
    const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://alwkfgqylejckbgienju.supabase.co'
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      'sb_publishable_dG6fHMjcet0Iek_PiS52IA_1xiveTKh'

    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false }
    })

    const {
      text: rawText = '',
      title: rawTitle = '',
      sender = 'Central Operacional',
      webhookUrl: reqWebhookUrl = '',
      imageBase64 = '',
      imageUrl: reqImageUrl = ''
    } = req.body || {}

    const text = String(rawText || '').trim()
    const title = String(rawTitle || '').trim()

    if (!text && !imageBase64 && !String(reqImageUrl || '').trim()) {
      return res.status(400).json({ error: 'Informe uma mensagem ou anexe uma imagem/gráfico.' })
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
        if (!webhookUrl) {
          webhookUrl = String(parsed.webhookUrl || '').trim()
        }
        if (parsed.groupName) {
          groupName = String(parsed.groupName).trim()
        }
      } catch {}
    }

    if (!webhookUrl || !webhookUrl.startsWith('https://chat.googleapis.com/')) {
      return res.status(400).json({
        error: 'Webhook do Google Chat (Muse AI) não configurado ou inválido. Configure na Central Operacional.'
      })
    }

    // Se vier imagem em base64, sobe para o bucket público pcp-gchat-prints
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
      const buffer = Buffer.from(cleaned, 'base64')
      const fileName = `muse_gchat_${Date.now()}.${ext}`

      const { error: uploadError } = await supabase.storage
        .from('pcp-gchat-prints')
        .upload(fileName, buffer, {
          contentType,
          upsert: true
        })

      if (uploadError) {
        return res.status(500).json({
          error: `Falha ao salvar imagem no Supabase Storage: ${uploadError.message}`
        })
      }

      publicImageUrl = `${supabaseUrl}/storage/v1/object/public/pcp-gchat-prints/${fileName}`
    }

    const nowBR = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    let payload

    if (publicImageUrl) {
      const widgets = []
      if (text) {
        widgets.push({
          textParagraph: {
            text
          }
        })
      }
      widgets.push({
        image: {
          imageUrl: publicImageUrl,
          altText: title || 'Relatório / Gráfico CD 994',
          onClick: {
            openLink: { url: publicImageUrl }
          }
        }
      })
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

      payload = {
        cardsV2: [
          {
            cardId: `muse-gchat-${Date.now()}`,
            card: {
              header: {
                title: title || `Relatório — ${groupName}`,
                subtitle: `${nowBR} • ${sender}`
              },
              sections: [{ widgets }]
            }
          }
        ]
      }
    } else {
      const formattedText = title ? `*${title}*\n${text}` : text
      payload = { text: formattedText }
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

    const entry = {
      id: `msg_${Date.now()}`,
      sent_at: nowBR,
      sent_iso: new Date().toISOString(),
      title,
      text: text.slice(0, 600),
      imageUrl: publicImageUrl || '',
      sender: String(sender || 'Central Operacional'),
      groupName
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

    return res.json({
      success: true,
      sent_at: nowBR,
      groupName,
      imageUrl: publicImageUrl || '',
      entry,
      history
    })
  } catch (err) {
    console.error('Erro /api/gchat/muse:', err)
    return res.status(500).json({ error: err?.message || 'Erro interno ao enviar mensagem para o Google Chat.' })
  }
}

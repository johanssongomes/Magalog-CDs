import React, { useState, useEffect, useCallback } from 'react'
import {
  Activity,
  BarChart3,
  ShieldCheck,
  Sliders,
  CheckCircle2,
  Clock,
  Plus,
  RefreshCw,
  Truck,
  AlertCircle,
  Send,
  MessageSquare,
  Settings,
  Save,
  Eye,
  EyeOff,
  Bot,
  Image as ImageIcon,
  Upload,
  X,
  ExternalLink,
} from 'lucide-react'

import { useAuth } from '../lib/authContext'
import { supabase } from '../lib/supabase'

interface OperationalPageItem {
  id: number
  label: string
  title: string
  description: string
  badge: string
  icon: React.ReactNode
}

interface MuseGchatConfig {
  groupName: string
  webhookUrl: string
  updated_at?: string
}

interface MuseGchatHistoryEntry {
  id: string
  sent_at: string
  sent_iso: string
  title?: string
  text: string
  imageUrl?: string
  sender: string
  groupName: string
}

const PAGES_CONFIG: OperationalPageItem[] = [
  {
    id: 1,
    label: 'Mensagens GChat',
    title: 'Enviar Mensagem GChat (Muse AI)',
    description: 'Canal dedicado para envio de avisos e mensagens ao grupo Gestão & PCP 994 sem alterar o webhook do painel PCP Master.',
    badge: 'Módulo 01',
    icon: <MessageSquare size={18} />
  },
  {
    id: 2,
    label: 'Página 2',
    title: 'Gestão de Docas & Expedição',
    description: 'Acompanhamento de janelas de carregamento, ocupação de docas e saída de cargas.',
    badge: 'Módulo 02',
    icon: <Truck size={18} />
  },
  {
    id: 3,
    label: 'Página 3',
    title: 'Métricas & Indicadores de Turno',
    description: 'Produtividade por equipe, metas horárias e comparativos operacionais do CD.',
    badge: 'Módulo 03',
    icon: <BarChart3 size={18} />
  },
  {
    id: 4,
    label: 'Página 4',
    title: 'Auditoria & Não Conformidades',
    description: 'Registro de ocorrências em pista, conferência de lotes e tratativas de exceções.',
    badge: 'Módulo 04',
    icon: <ShieldCheck size={18} />
  },
  {
    id: 5,
    label: 'Página 5',
    title: 'Parâmetros & Configurações da Central',
    description: 'Regras de alocação de pedidos, cadastros auxiliares e integrações de sistema.',
    badge: 'Módulo 05',
    icon: <Sliders size={18} />
  }
]

function maskWebhookUrl(url: string): string {
  if (!url) return 'Não configurado'
  const m = url.match(/spaces\/([^/]+)/)
  return m ? `spaces/${m[1]} (chave protegida)` : 'Webhook configurado (chave protegida)'
}

export const CentralOperacionalPage: React.FC = () => {
  const { hasPermission, user } = useAuth()
  const visiblePages = PAGES_CONFIG.filter(page => hasPermission('settings', `sub-settings-p${page.id}`))
  const [activePageId, setActivePageId] = useState<number>(() => visiblePages[0]?.id || 1)

  const currentActiveId = visiblePages.some(p => p.id === activePageId)
    ? activePageId
    : visiblePages[0]?.id || 1
  const activePage = visiblePages.find(p => p.id === currentActiveId) || PAGES_CONFIG[0]

  // Estado do Canal Muse AI -> Google Chat (chave exclusiva muse_gchat_config, totalmente separada de pcp_gchat_config)
  const [gchatConfig, setGchatConfig] = useState<MuseGchatConfig>({
    groupName: 'Gestão & PCP 994',
    webhookUrl: '',
  })
  const [loadingCfg, setLoadingCfg] = useState(true)
  const [showWebhookConfig, setShowWebhookConfig] = useState(false)
  const [showWebhookText, setShowWebhookText] = useState(false)
  const [editGroupName, setEditGroupName] = useState('Gestão & PCP 994')
  const [editWebhookUrl, setEditWebhookUrl] = useState('')
  const [savingCfg, setSavingCfg] = useState(false)

  // Formulário de envio de mensagem / relatório / gráfico
  const [msgTitle, setMsgTitle] = useState('')
  const [msgText, setMsgText] = useState('')
  const [imageBase64, setImageBase64] = useState('')
  const [imageName, setImageName] = useState('')
  const [imageUrlInput, setImageUrlInput] = useState('')
  const [sending, setSending] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [history, setHistory] = useState<MuseGchatHistoryEntry[]>([])

  const readFileAsDataUrl = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'error', text: 'Selecione apenas arquivos de imagem (PNG, JPG, WEBP).' })
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setFeedback({ type: 'error', text: 'A imagem deve ter no máximo 10 MB.' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageBase64(reader.result)
        setImageName(file.name || 'grafico.png')
        setImageUrlInput('')
        setFeedback(null)
      }
    }
    reader.readAsDataURL(file)
  }

  const handlePasteImage = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items
    if (!items) return
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile()
        if (file) {
          e.preventDefault()
          readFileAsDataUrl(file)
          break
        }
      }
    }
  }

  const loadMuseGchatData = useCallback(async () => {
    setLoadingCfg(true)
    try {
      const { data } = await supabase
        .from('performance_metrics')
        .select('cell_key, value')
        .in('cell_key', ['muse_gchat_config', 'muse_gchat_history'])

      for (const row of data || []) {
        if (row.cell_key === 'muse_gchat_config' && row.value) {
          try {
            const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
            const cfg: MuseGchatConfig = {
              groupName: String(parsed.groupName || 'Gestão & PCP 994'),
              webhookUrl: String(parsed.webhookUrl || ''),
              updated_at: parsed.updated_at,
            }
            setGchatConfig(cfg)
            setEditGroupName(cfg.groupName)
            setEditWebhookUrl(cfg.webhookUrl)
          } catch {}
        }
        if (row.cell_key === 'muse_gchat_history' && row.value) {
          try {
            const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
            if (Array.isArray(parsed)) {
              setHistory(parsed)
            }
          } catch {}
        }
      }
    } catch {} finally {
      setLoadingCfg(false)
    }
  }, [])

  useEffect(() => {
    loadMuseGchatData()
  }, [loadMuseGchatData])

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanUrl = editWebhookUrl.trim()
    const cleanName = editGroupName.trim() || 'Gestão & PCP 994'
    if (!cleanUrl.startsWith('https://chat.googleapis.com/')) {
      setFeedback({ type: 'error', text: 'Informe uma URL válida de Webhook do Google Chat (https://chat.googleapis.com/...).' })
      return
    }
    setSavingCfg(true)
    setFeedback(null)
    try {
      const nowIso = new Date().toISOString()
      const payload: MuseGchatConfig = {
        groupName: cleanName,
        webhookUrl: cleanUrl,
        updated_at: nowIso,
      }
      const { error } = await supabase
        .from('performance_metrics')
        .upsert(
          { cell_key: 'muse_gchat_config', value: JSON.stringify(payload), updated_at: nowIso },
          { onConflict: 'cell_key' }
        )
      if (error) throw error
      setGchatConfig(payload)
      setShowWebhookConfig(false)
      setFeedback({ type: 'success', text: `Webhook do grupo "${cleanName}" salvo com sucesso no Supabase!` })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Erro ao salvar configuração do Webhook.' })
    } finally {
      setSavingCfg(false)
    }
  }

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanText = msgText.trim()
    const cleanImgUrl = imageUrlInput.trim()
    if (!cleanText && !imageBase64 && !cleanImgUrl) {
      setFeedback({ type: 'error', text: 'Digite uma mensagem ou anexe uma imagem/gráfico antes de enviar.' })
      return
    }
    setSending(true)
    setFeedback(null)
    try {
      const res = await fetch('/api/gchat/muse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: msgTitle.trim(),
          text: cleanText,
          imageBase64: imageBase64 || undefined,
          imageUrl: cleanImgUrl || undefined,
          sender: user?.name || user?.email || 'Central Operacional',
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.success) {
        throw new Error(json.error || `Erro HTTP ${res.status} ao enviar mensagem.`)
      }
      setMsgText('')
      setMsgTitle('')
      setImageBase64('')
      setImageName('')
      setImageUrlInput('')
      if (Array.isArray(json.history)) {
        setHistory(json.history)
      } else {
        loadMuseGchatData()
      }
      setFeedback({
        type: 'success',
        text: `Enviado para o grupo "${json.groupName || gchatConfig.groupName}" em ${json.sent_at}!`,
      })
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Falha ao enviar mensagem para o Google Chat.' })
    } finally {
      setSending(false)
    }
  }

  const isWebhookConfigured = Boolean(gchatConfig.webhookUrl && gchatConfig.webhookUrl.startsWith('https://chat.googleapis.com/'))

  return (
    <div className="space-y-5 w-full">
      {/* BARRA DE MENUS DE PÁGINAS */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2.5 shadow-xs">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
          {visiblePages.map((page) => {
            const isActive = currentActiveId === page.id
            return (
              <button
                key={page.id}
                onClick={() => setActivePageId(page.id)}
                className={`flex items-center justify-center gap-2.5 px-3.5 py-3 rounded-xl text-sm font-semibold transition-all duration-200 cursor-pointer border ${
                  isActive
                    ? 'bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-500/20 translate-y-[-1px]'
                    : 'bg-slate-50 hover:bg-blue-50/60 text-slate-700 hover:text-blue-700 border-slate-200/90 hover:border-blue-200'
                }`}
              >
                <span className={`p-1 rounded-lg ${isActive ? 'bg-blue-500/40 text-white' : 'bg-white text-slate-500 border border-slate-200'}`}>
                  {page.icon}
                </span>
                <div className="flex flex-col text-left">
                  <span className="leading-tight text-xs uppercase tracking-wider opacity-75 font-mono">
                    {page.badge}
                  </span>
                  <span className="text-sm font-bold leading-tight">
                    {page.label}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* CONTEÚDO DA PÁGINA SELECIONADA */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-6">
        {/* Cabeçalho da Sub-Página Ativa */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="flex items-start gap-3.5">
            <div className="p-3 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 shrink-0 mt-0.5">
              {activePage.icon}
            </div>
            <div>
              <div className="flex items-center gap-2.5 mb-1">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200 font-mono">
                  {activePage.label}
                </span>
                <span className="text-xs text-slate-400">•</span>
                <span className="text-xs font-medium text-emerald-600 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  Módulo Ativo
                </span>
              </div>
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                {activePage.title}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">
                {activePage.description}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            {currentActiveId === 1 ? (
              <>
                <button
                  type="button"
                  onClick={loadMuseGchatData}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  <RefreshCw size={14} className={loadingCfg ? 'animate-spin' : ''} />
                  Atualizar
                </button>
                <button
                  type="button"
                  onClick={() => setShowWebhookConfig(v => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <Settings size={14} />
                  {showWebhookConfig ? 'Ocultar Webhook' : 'Configurar Webhook'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {}}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
                >
                  <RefreshCw size={14} />
                  Atualizar
                </button>
                <button
                  type="button"
                  onClick={() => {}}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 shadow-xs transition-colors"
                >
                  <Plus size={14} />
                  Nova Ação ({activePage.label})
                </button>
              </>
            )}
          </div>
        </div>

        {/* PÁGINA 1: ENVIAR MENSAGEM GCHAT (MUSE AI) */}
        {currentActiveId === 1 ? (
          <div className="space-y-5">
            {/* Cards de status da conexão */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold text-slate-500 uppercase">Grupo de Destino</span>
                  <Bot size={15} className="text-blue-600" />
                </div>
                <div className="text-base font-black text-slate-900 truncate">
                  {gchatConfig.groupName || 'Gestão & PCP 994'}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">Canal exclusivo (independente do PCP Master)</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold text-slate-500 uppercase">Status do Webhook</span>
                  <span className={`w-2.5 h-2.5 rounded-full ${isWebhookConfigured ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                </div>
                <div className={`text-base font-black ${isWebhookConfigured ? 'text-emerald-700' : 'text-amber-600'}`}>
                  {loadingCfg ? 'Carregando...' : isWebhookConfigured ? 'Conectado' : 'Não configurado'}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 font-mono truncate">
                  {maskWebhookUrl(gchatConfig.webhookUrl)}
                </p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-bold text-slate-500 uppercase">Últimos Envios</span>
                  <Clock size={15} className="text-indigo-600" />
                </div>
                <div className="text-base font-black text-slate-900">
                  {history.length} registro(s)
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {history[0]?.sent_at ? `Último: ${history[0].sent_at}` : 'Nenhuma mensagem enviada ainda'}
                </p>
              </div>
            </div>

            {/* Alerta de feedback */}
            {feedback && (
              <div
                className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                  feedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-700'
                }`}
              >
                <span className="flex items-center gap-2">
                  {feedback.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
                  {feedback.text}
                </span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="text-[11px] underline cursor-pointer"
                >
                  Fechar
                </button>
              </div>
            )}

            {/* Painel recolhível de configuração do Webhook */}
            {showWebhookConfig && (
              <form
                onSubmit={handleSaveConfig}
                className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black text-slate-800 uppercase flex items-center gap-1.5">
                    <Settings size={14} className="text-blue-600" />
                    Configuração do Webhook (Salvo no Supabase)
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    Chave: <code className="font-mono bg-white px-1.5 py-0.5 rounded border border-slate-200">muse_gchat_config</code>
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="muse-gchat-group-name" className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      Nome do Grupo
                    </label>
                    <input
                      id="muse-gchat-group-name"
                      type="text"
                      value={editGroupName}
                      onChange={e => setEditGroupName(e.target.value)}
                      placeholder="Ex: Gestão & PCP 994"
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor="muse-gchat-webhook-url" className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                      URL do Webhook do Google Chat
                    </label>
                    <div className="relative">
                      <input
                        id="muse-gchat-webhook-url"
                        type={showWebhookText ? 'text' : 'password'}
                        value={editWebhookUrl}
                        onChange={e => setEditWebhookUrl(e.target.value)}
                        placeholder="https://chat.googleapis.com/v1/spaces/.../messages?key=...&token=..."
                        className="w-full pl-3 pr-10 py-2 rounded-lg border border-slate-200 bg-white text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowWebhookText(v => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        title={showWebhookText ? 'Ocultar link' : 'Mostrar link'}
                      >
                        {showWebhookText ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowWebhookConfig(false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingCfg}
                    className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save size={13} />
                    {savingCfg ? 'Salvando...' : 'Salvar Configuração'}
                  </button>
                </div>
              </form>
            )}

            {/* Formulário principal de envio de mensagem */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
              <form
                onSubmit={handleSendMessage}
                className="lg:col-span-3 p-5 rounded-xl border border-slate-200 bg-slate-50/40 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <Send size={15} className="text-blue-600" />
                    Nova Mensagem para {gchatConfig.groupName || 'Gestão & PCP 994'}
                  </h3>
                  <span className="text-[11px] text-slate-500">Suporta *negrito* e _itálico_</span>
                </div>

                <div>
                  <label htmlFor="muse-gchat-title" className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Título (opcional)
                  </label>
                  <input
                    id="muse-gchat-title"
                    type="text"
                    value={msgTitle}
                    onChange={e => setMsgTitle(e.target.value)}
                    placeholder="Ex: Alerta Operacional CD 994"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label htmlFor="muse-gchat-message" className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    Mensagem / Relatório para o Google Chat
                  </label>
                  <textarea
                    id="muse-gchat-message"
                    rows={5}
                    value={msgText}
                    onChange={e => setMsgText(e.target.value)}
                    onPaste={handlePasteImage}
                    placeholder="Digite ou cole aqui a mensagem (ou pressione Ctrl+V para colar um gráfico/print)..."
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
                  />
                </div>

                {/* Anexo de Gráfico / Imagem (Upload, Ctrl+V ou URL) */}
                <div className="p-3.5 rounded-xl border border-dashed border-slate-300 bg-white space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-bold text-slate-700 uppercase flex items-center gap-1.5">
                      <ImageIcon size={13} className="text-blue-600" />
                      Imagem / Gráfico (opcional)
                    </span>
                    <label
                      htmlFor="muse-gchat-image-file"
                      className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Upload size={12} /> Selecionar PNG/JPG
                    </label>
                    <input
                      id="muse-gchat-image-file"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={e => {
                        const file = e.target.files?.[0]
                        if (file) readFileAsDataUrl(file)
                        e.target.value = ''
                      }}
                    />
                  </div>

                  {imageBase64 || imageUrlInput.trim() ? (
                    <div className="relative rounded-lg border border-slate-200 bg-slate-50 p-2 flex items-center gap-3">
                      <img
                        src={imageBase64 || imageUrlInput.trim()}
                        alt="Prévia do gráfico"
                        className="w-24 h-16 object-cover rounded border border-slate-200 bg-white shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-800 truncate">
                          {imageName || 'Imagem por URL'}
                        </p>
                        <p className="text-[10px] text-slate-500">
                          Será enviada em Card com alta resolução + botão Ampliar Imagem
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setImageBase64('')
                          setImageName('')
                          setImageUrlInput('')
                        }}
                        className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                        title="Remover imagem"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ) : (
                    <input
                      id="muse-gchat-image-url"
                      type="url"
                      value={imageUrlInput}
                      onChange={e => setImageUrlInput(e.target.value)}
                      onPaste={handlePasteImage}
                      placeholder="Cole Ctrl+V de um print/gráfico ou informe uma URL pública de imagem (https://...)"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-[11px] text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500">
                    {msgText.length} caractere(s){imageBase64 || imageUrlInput.trim() ? ' • Com imagem anexada' : ''}
                  </span>
                  <button
                    id="muse-gchat-send-btn"
                    type="submit"
                    disabled={sending || (!msgText.trim() && !imageBase64 && !imageUrlInput.trim()) || !isWebhookConfigured}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-black flex items-center gap-2 shadow-sm cursor-pointer transition-colors"
                  >
                    <Send size={14} className={sending ? 'animate-pulse' : ''} />
                    {sending ? 'Enviando...' : 'Enviar no GChat'}
                  </button>
                </div>
              </form>

              {/* Histórico recente de envios */}
              <div className="lg:col-span-2 p-5 rounded-xl border border-slate-200 bg-white flex flex-col">
                <h3 className="text-sm font-black text-slate-900 mb-3 flex items-center gap-2">
                  <Clock size={15} className="text-indigo-600" />
                  Histórico de Envios
                </h3>

                {history.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-slate-400">
                    <MessageSquare size={26} className="mb-2 opacity-40" />
                    <p className="text-xs font-semibold text-slate-500">Nenhuma mensagem enviada ainda</p>
                    <p className="text-[11px] mt-0.5">As mensagens enviadas por aqui ou pela Muse AI aparecerão nesta lista.</p>
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                    {history.map(item => (
                      <div key={item.id} className="p-3 rounded-lg border border-slate-100 bg-slate-50/70 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500">
                          <span className="font-bold text-slate-700 truncate">{item.sender}</span>
                          <span className="font-mono shrink-0">{item.sent_at}</span>
                        </div>
                        {item.title && (
                          <div className="text-xs font-bold text-slate-900">{item.title}</div>
                        )}
                        {item.text && (
                          <p className="text-xs text-slate-600 whitespace-pre-wrap break-words line-clamp-4">
                            {item.text}
                          </p>
                        )}
                        {item.imageUrl && (
                          <a
                            href={item.imageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-blue-600 hover:underline pt-1"
                          >
                            <ImageIcon size={12} /> Ver gráfico/imagem enviada <ExternalLink size={10} />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Cards e Área de Conteúdo das Páginas 2..5 */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-500 uppercase">Status do Módulo</span>
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                </div>
                <div className="text-2xl font-bold text-slate-800">Operando</div>
                <p className="text-[11px] text-slate-500 mt-1">Central Operacional CD 994</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-500 uppercase">Sub-menu Selecionado</span>
                  <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-blue-100 text-blue-700 font-mono">{activePage.badge}</span>
                </div>
                <div className="text-2xl font-bold text-blue-600">{activePage.label}</div>
                <p className="text-[11px] text-slate-500 mt-1">Navegação ativa na barra superior</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-500 uppercase">Pronto para Customização</span>
                  <CheckCircle2 size={16} className="text-emerald-500" />
                </div>
                <div className="text-2xl font-bold text-slate-800">100% Livre</div>
                <p className="text-[11px] text-slate-500 mt-1">Pronto para inclusão de tabelas, gráficos ou formulários</p>
              </div>
            </div>

            <div className="border-2 border-dashed border-slate-200 rounded-xl p-8 flex flex-col items-center justify-center text-center bg-slate-50/30">
              <div className="p-3.5 rounded-full bg-blue-50 text-blue-600 mb-3 border border-blue-100">
                {activePage.icon}
              </div>
              <h3 className="text-base font-bold text-slate-800">
                Área de Trabalho da {activePage.label}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mt-1 mb-4">
                Você está navegando na <strong className="text-slate-700">{activePage.label}</strong> da Central Operacional.
                Este espaço pode ser abastecido com tabelas operacionais, controles de estoque, listas de carregamento ou integrações.
              </p>
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-600 font-mono shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping" />
                central-operacional/{activePage.label.toLowerCase().replace(' ', '-')}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

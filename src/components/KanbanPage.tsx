import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ExternalLink,
  Maximize2,
  Minimize2,
  RefreshCw,
  ShieldAlert,
  Kanban,
  DatabaseZap,
  Loader2,
  Clock,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react'
import { useAuth } from '../lib/authContext'
import { supabase } from '../lib/supabase'

const SYNC_CMD_KEY = 'kanban_sync_command'

interface KanbanSyncStatus {
  status?: 'idle' | 'requested' | 'running' | 'success' | 'error'
  step?: string
  progress?: number
  message?: string
  updated_at?: string
}

export const KanbanPage: React.FC = () => {
  const { hasPermission } = useAuth()
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const pollRef = useRef<number | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [lastManifestAt, setLastManifestAt] = useState<string>('')
  const [syncing, setSyncing] = useState(false)
  const [syncInfo, setSyncInfo] = useState<KanbanSyncStatus>({ status: 'idle' })

  const loadManifestInfo = useCallback(async () => {
    try {
      const res = await fetch('/api/r2-read?key=kanban-cd994%2Fmanifest.json')
      if (!res.ok) return
      const json = await res.json()
      if (json?.updated_at) setLastManifestAt(String(json.updated_at))
    } catch {}
  }, [])

  useEffect(() => {
    loadManifestInfo()
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current)
    }
  }, [loadManifestInfo])

  const handleTriggerOracleSync = async () => {
    if (syncing) return
    setSyncing(true)
    const nowIso = new Date().toISOString()
    setSyncInfo({ status: 'requested', step: 'Solicitando atualização ao servidor...', progress: 5 })

    try {
      await supabase
        .from('performance_metrics')
        .upsert(
          {
            cell_key: SYNC_CMD_KEY,
            value: JSON.stringify({
              status: 'requested',
              requested_at: nowIso,
              updated_at: nowIso,
              step: 'Aguardando sincronizador...',
              progress: 5,
            }),
            updated_at: nowIso,
          },
          { onConflict: 'cell_key' }
        )

      let ticks = 0
      if (pollRef.current) window.clearInterval(pollRef.current)
      pollRef.current = window.setInterval(async () => {
        ticks++
        try {
          const { data } = await supabase
            .from('performance_metrics')
            .select('value')
            .eq('cell_key', SYNC_CMD_KEY)
            .maybeSingle()
          if (!data?.value) return
          const parsed = (typeof data.value === 'string' ? JSON.parse(data.value) : data.value) as KanbanSyncStatus
          setSyncInfo(parsed)

          if (parsed.status === 'success') {
            if (pollRef.current) window.clearInterval(pollRef.current)
            pollRef.current = null
            setSyncing(false)
            await loadManifestInfo()
            iframeRef.current?.contentWindow?.postMessage({ type: 'KANBAN_RELOAD_R2' }, '*')
          } else if (parsed.status === 'error') {
            if (pollRef.current) window.clearInterval(pollRef.current)
            pollRef.current = null
            setSyncing(false)
          } else if (parsed.status === 'requested' && ticks >= 8) {
            setSyncInfo({
              ...parsed,
              step: 'Aguardando script sync_kanban_oracle.py no servidor...',
            })
          }
        } catch {}
      }, 2500)
    } catch (e: any) {
      setSyncing(false)
      setSyncInfo({ status: 'error', message: e?.message || 'Erro ao solicitar atualização.' })
    }
  }

  if (!hasPermission('kanban', 'sub-kanban-painel')) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 shadow-2xs flex flex-col items-center justify-center text-center space-y-3 min-h-[380px]">
        <div className="w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
          <ShieldAlert size={28} />
        </div>
        <h3 className="text-base font-black text-slate-800">Acesso restrito ao Kanban</h3>
        <p className="text-xs text-slate-500 max-w-sm">
          Solicite ao administrador a liberação da página <strong>Kanban</strong> em <strong>Usuários & Permissões</strong>.
        </p>
      </div>
    )
  }

  const formattedLastAt = lastManifestAt
    ? new Date(lastManifestAt).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Aguardando 1ª sync'

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[9990] flex flex-col bg-[#0f141e]'
          : 'flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden h-[calc(100vh-24px)]'
      }
    >
      {/* Barra superior compacta */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0f172a] text-white border-b border-slate-700/80 shrink-0 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-sky-400 shrink-0">
            <Kanban size={15} />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-black tracking-wide uppercase truncate">
              Kanban — Porta-Paletes CD 994 &amp; Pulmão P04
            </h2>
          </div>
          <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[10px] font-semibold text-slate-300">
            <Clock size={11} className="text-sky-400" />
            {formattedLastAt}
          </span>
          {syncInfo.status === 'running' || syncInfo.status === 'requested' ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/40 text-[10px] font-bold text-amber-200">
              <Loader2 size={11} className="animate-spin" />
              {syncInfo.step || 'Atualizando...'}
            </span>
          ) : syncInfo.status === 'success' && syncInfo.message ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-bold text-emerald-200">
              <CheckCircle2 size={11} />
              {syncInfo.message}
            </span>
          ) : syncInfo.status === 'error' ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/20 border border-rose-400/40 text-[10px] font-bold text-rose-200" title={syncInfo.message}>
              <AlertCircle size={11} />
              {syncInfo.message || 'Erro ao atualizar'}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleTriggerOracleSync}
            disabled={syncing}
            className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            title="Atualiza todas as 6 queries Oracle (WIS50 + MLPDW) sob demanda e publica no R2"
          >
            {syncing ? <Loader2 size={12} className="animate-spin" /> : <DatabaseZap size={12} />}
            {syncing ? 'Atualizando...' : 'Atualizar Kanban'}
          </button>
          <button
            type="button"
            onClick={() => {
              loadManifestInfo()
              setReloadKey(k => k + 1)
            }}
            className="px-2.5 py-1 rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            title="Recarregar Kanban"
          >
            <RefreshCw size={12} />
            Recarregar
          </button>
          <a
            href="/kanban.html"
            target="_blank"
            rel="noopener noreferrer"
            className="px-2.5 py-1 rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-bold flex items-center gap-1.5 transition-colors"
            title="Abrir Kanban em nova aba"
          >
            <ExternalLink size={12} />
            Nova aba
          </a>
          <button
            type="button"
            onClick={() => setIsFullscreen(v => !v)}
            className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          >
            {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
            {isFullscreen ? 'Sair' : 'Tela cheia'}
          </button>
        </div>
      </div>

      {/* HTML standalone do Kanban */}
      <iframe
        key={reloadKey}
        ref={iframeRef}
        src="/kanban.html"
        title="Kanban Porta-Paletes CD 994"
        className="w-full flex-1 border-0 bg-[#0f141e]"
      />
    </div>
  )
}

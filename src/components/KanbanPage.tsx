import React, { useRef, useState } from 'react'
import { ExternalLink, Maximize2, Minimize2, RefreshCw, ShieldAlert, Kanban } from 'lucide-react'
import { useAuth } from '../lib/authContext'

export const KanbanPage: React.FC = () => {
  const { hasPermission } = useAuth()
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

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

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[9990] flex flex-col bg-[#0f141e]'
          : 'flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden h-[calc(100vh-24px)]'
      }
    >
      {/* Barra superior compacta */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0f172a] text-white border-b border-slate-700/80 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-sky-400 shrink-0">
            <Kanban size={15} />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs font-black tracking-wide uppercase truncate">
              Kanban — Porta-Paletes CD 994 &amp; Pulmão P04
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setReloadKey(k => k + 1)}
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

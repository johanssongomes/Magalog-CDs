import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock,
  DatabaseZap,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Truck,
} from 'lucide-react'
import { useAuth } from '../lib/authContext'
import { supabase } from '../lib/supabase'
import {
  fetchNsEclusaTableauManifest,
  type NsEclusaTableauManifest,
} from '../lib/nsEclusaTableauService'

const SYNC_CMD_KEY = 'tableau_ns_eclusa_sync_command'

interface SyncStatus {
  status?: 'idle' | 'requested' | 'running' | 'success' | 'error'
  step?: string
  progress?: number
  message?: string
  updated_at?: string
}

function fmtPct(v?: number | null): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '-'
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
}

function fmtInt(v?: number | null): string {
  return Math.round(v || 0).toLocaleString('pt-BR')
}

function formatUpdatedAt(iso?: string): string {
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}

export const NsEclusaTableauPage: React.FC = () => {
  const { hasPermission } = useAuth()
  const [manifest, setManifest] = useState<NsEclusaTableauManifest | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncInfo, setSyncInfo] = useState<SyncStatus>({ status: 'idle' })
  const pollRef = useRef<number | null>(null)

  const loadData = useCallback(async (force = false) => {
    if (force) setRefreshing(true)
    else setLoading(true)
    try {
      const data = await fetchNsEclusaTableauManifest(force)
      setManifest(data)
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    loadData(false)
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current)
    }
  }, [loadData])

  const handleTriggerSync = async () => {
    if (syncing) return
    setSyncing(true)
    const nowIso = new Date().toISOString()
    setSyncInfo({ status: 'requested', step: 'Solicitando atualização ao Tableau (NS_CD)...', progress: 5 })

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
              step: 'Aguardando script sync_tableau_ns1p.py...',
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
          const parsed = (typeof data.value === 'string' ? JSON.parse(data.value) : data.value) as SyncStatus
          setSyncInfo(parsed)

          if (parsed.status === 'success') {
            if (pollRef.current) window.clearInterval(pollRef.current)
            pollRef.current = null
            setSyncing(false)
            await loadData(true)
          } else if (parsed.status === 'error') {
            if (pollRef.current) window.clearInterval(pollRef.current)
            pollRef.current = null
            setSyncing(false)
          } else if (parsed.status === 'requested' && ticks >= 8) {
            setSyncInfo({
              ...parsed,
              step: 'Aguardando script sync_tableau_ns1p.py rodando no servidor...',
            })
          }
        } catch {}
      }, 2500)
    } catch (e: any) {
      setSyncing(false)
      setSyncInfo({ status: 'error', message: e?.message || 'Erro ao solicitar atualização.' })
    }
  }

  if (!hasPermission('pmts', 'sub-pmt-ns-eclusa-tableau')) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 shadow-2xs flex flex-col items-center justify-center text-center space-y-3 min-h-[320px]">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
          <ShieldAlert size={24} />
        </div>
        <h3 className="text-base font-black text-slate-800">Acesso restrito</h3>
        <p className="text-xs text-slate-500 max-w-sm">
          Solicite ao administrador a liberação de <strong>NS 1P Eclusa Tableau</strong> em{' '}
          <strong>Gestão de Usuários → Dados de Acesso &amp; Permissões por Cargo</strong>.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        <div className="h-1.5 bg-gradient-to-r from-amber-400 via-rose-500 via-50% to-sky-500" />
        <div className="p-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0e3b66] text-white flex items-center justify-center shadow-2xs">
              <Activity size={18} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
                NS 1P Eclusa Tableau — Nível de Serviço CD (NS Saída)
              </h2>
              <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1 font-semibold text-sky-700">
                  <Clock size={11} />
                  Tableau: {manifest?.source_updated_at || '-'}
                </span>
                <span>•</span>
                <span>Sync R2: {formatUpdatedAt(manifest?.updated_at)}</span>
                <span>•</span>
                <span className="font-bold text-slate-700">CD {manifest?.cd || '994'}</span>
                {syncInfo.status === 'running' || syncInfo.status === 'requested' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800">
                    <Loader2 size={10} className="animate-spin" />
                    {syncInfo.step || 'Atualizando...'}
                  </span>
                ) : syncInfo.status === 'success' && syncInfo.message ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800">
                    <CheckCircle2 size={10} />
                    {syncInfo.message}
                  </span>
                ) : syncInfo.status === 'error' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-[10px] font-bold text-rose-700" title={syncInfo.message}>
                    <AlertCircle size={10} />
                    {syncInfo.message || 'Erro ao atualizar'}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTriggerSync}
              disabled={syncing}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="Dispara atualização imediata do workbook NS_CD no Tableau"
            >
              {syncing ? <Loader2 size={12} className="animate-spin" /> : <DatabaseZap size={12} />}
              {syncing ? 'Atualizando...' : 'Atualizar Tableau'}
            </button>
            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="px-2.5 py-1.5 rounded-xl bg-[#0e3b66] hover:bg-[#092a49] disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
              Recarregar
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-14 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 size={18} className="animate-spin text-blue-600" />
          Carregando NS 1P Eclusa Tableau...
        </div>
      ) : !manifest ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-2">
          <p className="text-sm font-bold text-slate-700">Nenhum snapshot encontrado ainda no R2.</p>
          <p className="text-xs text-slate-500">
            Execute <code className="px-1.5 py-0.5 rounded bg-slate-100 font-mono">py scripts\sync_tableau_ns1p.py</code> no servidor para sincronizar <strong>NS 1P</strong> e <strong>NS 1P Eclusa</strong> juntos.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4">
              <div className="text-[10px] font-black uppercase text-amber-800">% NS CD {manifest.cd || '994'}</div>
              <div className="text-2xl font-black text-amber-700 mt-1">{fmtPct(manifest.ns_pct)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-[10px] font-black uppercase text-slate-500">Total Pedidos</div>
              <div className="text-2xl font-black text-slate-900 mt-1">{fmtInt(manifest.total_pedidos)}</div>
            </div>
            {(['MICRO', 'COURIER', 'RODO'] as const).map(mk => {
              const item = manifest.modais.find(m => m.modal === mk)
              return (
                <div key={mk} className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="text-[10px] font-black uppercase text-slate-500 flex items-center gap-1">
                    <Truck size={11} className="text-blue-600" />
                    {mk}
                  </div>
                  <div className="text-2xl font-black text-blue-700 mt-1">{fmtPct(item?.ns_pct)}</div>
                  <div className="text-[11px] font-mono text-slate-500">{fmtInt(item?.qtd)} ped</div>
                </div>
              )
            })}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700">
              NS CD — Modal Transportador (1P CD)
            </h3>
            {manifest.modais.length === 0 ? (
              <div className="space-y-2">
                <p className="text-xs text-slate-400">Nenhum modal retornado no último snapshot.</p>
                {Array.isArray(manifest.views_debug) && manifest.views_debug.length > 0 && (
                  <div className="text-[11px] bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1 font-mono text-slate-600 overflow-x-auto">
                    {manifest.views_debug.map(vd => (
                      <div key={vd.id}>
                        <span className="font-bold text-slate-800">{vd.view}</span> ({vd.row_count} linhas):{' '}
                        {vd.headers.join(' | ')}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {manifest.modais.map(m => (
                  <div key={m.modal} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-slate-800">{m.modal}</span>
                      <span className="font-mono text-slate-700">
                        {fmtPct(m.ns_pct)} • {fmtInt(m.qtd)} ped
                      </span>
                    </div>
                    <div className="h-3 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-blue-600 to-sky-500 rounded-full transition-all"
                        style={{ width: `${Math.max(0, Math.min(100, m.ns_pct || 0))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

import React, { useState, useEffect } from 'react'
import { ClipboardCheck, Layers, Clock, ShieldAlert, Moon, Sun } from 'lucide-react'
import { useAuth } from '../lib/authContext'
import { CheckInExpedicaoBaseSubpage } from './CheckInExpedicaoBaseSubpage'
import { CheckInExpedicaoDashboardSubpage } from './CheckInExpedicaoDashboardSubpage'
import { CheckInExpedicaoSeparacaoSubpage } from './CheckInExpedicaoSeparacaoSubpage'

type CheckInSubPageId = '1' | '2' | '3' | '4'

interface CheckInSubPageMeta {
  id: CheckInSubPageId
  permissionId: string
  label: string
  title: string
  description: string
  accentBg: string
  accentBorder: string
  accentText: string
  pillActive: string
}

const CHECKIN_SUBPAGES: CheckInSubPageMeta[] = [
  {
    id: '1',
    permissionId: 'sub-pcp-checkin-expedicao-1',
    label: '1',
    title: 'Subpágina 1',
    description: 'Espaço reservado para o painel 1 do módulo Check in Expedição.',
    accentBg: 'from-sky-50 to-blue-100',
    accentBorder: 'border-sky-200',
    accentText: 'text-sky-600',
    pillActive: 'bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow-sm',
  },
  {
    id: '2',
    permissionId: 'sub-pcp-checkin-expedicao-2',
    label: '2',
    title: 'Subpágina 2',
    description: 'Espaço reservado para o painel 2 do módulo Check in Expedição.',
    accentBg: 'from-indigo-50 to-violet-100',
    accentBorder: 'border-indigo-200',
    accentText: 'text-indigo-600',
    pillActive: 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm',
  },
  {
    id: '3',
    permissionId: 'sub-pcp-checkin-expedicao-3',
    label: '3',
    title: 'Subpágina 3',
    description: 'Espaço reservado para o painel 3 do módulo Check in Expedição.',
    accentBg: 'from-emerald-50 to-teal-100',
    accentBorder: 'border-emerald-200',
    accentText: 'text-emerald-600',
    pillActive: 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm',
  },
  {
    id: '4',
    permissionId: 'sub-pcp-checkin-expedicao-4',
    label: '4',
    title: 'Subpágina 4',
    description: 'Espaço reservado para o painel 4 do módulo Check in Expedição.',
    accentBg: 'from-amber-50 to-orange-100',
    accentBorder: 'border-amber-200',
    accentText: 'text-amber-600',
    pillActive: 'bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-sm',
  },
]

export const CheckInExpedicaoTab: React.FC = () => {
  const { hasPermission } = useAuth()

  const allowedSubpages = CHECKIN_SUBPAGES.filter(sp =>
    hasPermission('pcp-js-martins', sp.permissionId)
  )

  const [subPage, setSubPage] = useState<CheckInSubPageId>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_checkin_expedicao_subpage')
      if (saved === '1' || saved === '2' || saved === '3' || saved === '4') {
        return saved
      }
    } catch {}
    return '1'
  })

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('magalog_pcp_checkin_dark_mode') === '1'
    } catch {
      return false
    }
  })
  const [gradeSlotEl, setGradeSlotEl] = useState<HTMLDivElement | null>(null)
  const [wisSlotEl, setWisSlotEl] = useState<HTMLDivElement | null>(null)
  const [ruleSlotEl, setRuleSlotEl] = useState<HTMLDivElement | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_checkin_dark_mode', darkMode ? '1' : '0')
    } catch {}
  }, [darkMode])

  useEffect(() => {
    if (allowedSubpages.length > 0 && !allowedSubpages.some(sp => sp.id === subPage)) {
      setSubPage(allowedSubpages[0].id)
    }
  }, [allowedSubpages, subPage])

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_checkin_expedicao_subpage', subPage)
    } catch {}
  }, [subPage])

  if (allowedSubpages.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 shadow-2xs flex flex-col items-center justify-center text-center space-y-3 min-h-[360px]">
        <div className="w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
          <ShieldAlert size={28} />
        </div>
        <h3 className="text-base font-black text-slate-800">Nenhuma subpágina liberada</h3>
        <p className="text-xs text-slate-500 max-w-sm">
          Solicite ao administrador a liberação de pelo menos uma subpágina de <strong>Check in Expedição</strong> em Gestão de Usuários.
        </p>
      </div>
    )
  }

  const current = allowedSubpages.find(sp => sp.id === subPage) || allowedSubpages[0]

  const isDarkActive = darkMode && (current.id === '1' || current.id === '2')

  return (
    <div className="space-y-4">
      {/* SUB-NAVEGAÇÃO CHECK IN EXPEDIÇÃO */}
      <div
        className={`rounded-2xl border px-3 py-2 shadow-2xs flex items-center justify-between gap-3 flex-wrap transition-colors ${
          isDarkActive
            ? 'bg-[#0f172a] border-slate-700/80 text-slate-100'
            : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-black mr-1 ${
              isDarkActive
                ? 'bg-slate-800 text-slate-100 border border-slate-700'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            <ClipboardCheck size={14} className={isDarkActive ? 'text-sky-400' : 'text-blue-600'} />
            Check in Expedição
          </div>
          {allowedSubpages.map(sp => {
            const isActive = current.id === sp.id
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => setSubPage(sp.id)}
                className={`min-w-[38px] px-3.5 py-1.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  isActive
                    ? sp.pillActive
                    : isDarkActive
                      ? 'text-slate-300 hover:bg-slate-800 border border-slate-700'
                      : 'text-slate-600 hover:bg-slate-100 border border-slate-200/80'
                }`}
              >
                {sp.label}
              </button>
            )
          })}
        </div>

        {current.id === '1' && (
          <div ref={setGradeSlotEl} className="flex items-center gap-1 flex-wrap" />
        )}

        <div className="flex items-center gap-2.5 flex-wrap">
          {current.id === '1' && (
            <div ref={setWisSlotEl} className="flex items-center gap-2 flex-wrap" />
          )}
          {(current.id === '1' || current.id === '2') && (
            <button
              type="button"
              onClick={() => setDarkMode(v => !v)}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 border transition-all cursor-pointer ${
                darkMode
                  ? 'bg-amber-400/15 border-amber-400/40 text-amber-300 hover:bg-amber-400/25'
                  : 'bg-slate-900 border-slate-800 text-slate-100 hover:bg-slate-800'
              }`}
              title={darkMode ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
            >
              {darkMode ? <Sun size={13} /> : <Moon size={13} />}
              {darkMode ? 'Tema Claro' : 'Tema Escuro'}
            </button>
          )}
          {current.id === '1' && (
            <div ref={setRuleSlotEl} className="flex items-center gap-2 flex-wrap" />
          )}
          {current.id !== '1' && (
            <span
              className={`text-[11px] font-medium hidden sm:inline ${
                isDarkActive ? 'text-slate-400' : 'text-slate-400'
              }`}
            >
              Check in Expedição • {current.title}
            </span>
          )}
        </div>
      </div>

      {/* CONTEÚDO DA SUBPÁGINA */}
      {current.id === '1' ? (
        <CheckInExpedicaoDashboardSubpage
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode(v => !v)}
          gradeSlotEl={gradeSlotEl}
          wisSlotEl={wisSlotEl}
          ruleSlotEl={ruleSlotEl}
        />
      ) : current.id === '2' ? (
        <CheckInExpedicaoSeparacaoSubpage
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode(v => !v)}
        />
      ) : current.id === '4' ? (
        <CheckInExpedicaoBaseSubpage />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 shadow-2xs flex flex-col items-center justify-center text-center space-y-5 min-h-[420px]">
          <div
            className={`w-20 h-20 rounded-2xl bg-gradient-to-br ${current.accentBg} border ${current.accentBorder} flex items-center justify-center ${current.accentText} shadow-inner`}
          >
            <span className="text-3xl font-black">{current.label}</span>
          </div>

          <div className="max-w-md space-y-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold bg-slate-100 text-slate-700 rounded-lg border border-slate-200 uppercase tracking-wider">
              <Layers size={12} />
              Check in Expedição • {current.title}
            </span>
            <h2 className="text-xl font-black text-slate-900 tracking-tight">
              {current.title} pronta para configuração
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              {current.description}
            </p>
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-500">
            <Clock size={12} />
            Aguardando definição do conteúdo
          </div>
        </div>
      )}
    </div>
  )
}

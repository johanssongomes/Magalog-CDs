import React, { useState, useEffect } from 'react'
import { Boxes, PackageCheck, RotateCcw, Warehouse, Hammer, Clock } from 'lucide-react'
import { RppEstoqueSubpage } from './RppEstoqueSubpage'
import { RppPickingPreventivoSubpage, type EnrichedCarteiraRow } from './RppPickingPreventivoSubpage'

interface RppTabProps {
  carteiraRows: EnrichedCarteiraRow[]
  opRefDate: Date
  loadingCarteira?: boolean
}

type RppSubPage = 'picking_preventivo' | 'picking_reverso' | 'estoque'

interface SubPageMeta {
  id: RppSubPage
  label: string
  shortDescription: string
  accentBg: string
  accentBorder: string
  accentText: string
  pillActive: string
  icon: React.ReactNode
  heroIcon: React.ReactNode
}

const RPP_SUBPAGES: SubPageMeta[] = [
  {
    id: 'picking_preventivo',
    label: 'Picking Preventivo',
    shortDescription: 'Gestão preventiva de picking, abastecimento antecipado e monitoramento de rupturas.',
    accentBg: 'from-sky-50 to-blue-100',
    accentBorder: 'border-sky-200',
    accentText: 'text-sky-600',
    pillActive: 'bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow-sm',
    icon: <PackageCheck size={14} />,
    heroIcon: <PackageCheck size={36} />,
  },
  {
    id: 'picking_reverso',
    label: 'Picking Reverso',
    shortDescription: 'Acompanhamento de devoluções, retorno ao picking e controle de movimentação reversa.',
    accentBg: 'from-indigo-50 to-violet-100',
    accentBorder: 'border-indigo-200',
    accentText: 'text-indigo-600',
    pillActive: 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm',
    icon: <RotateCcw size={14} />,
    heroIcon: <RotateCcw size={36} />,
  },
  {
    id: 'estoque',
    label: 'Estoque',
    shortDescription: 'Posição consolidada de estoque, endereçamento, saldos e disponibilidade do CD.',
    accentBg: 'from-emerald-50 to-teal-100',
    accentBorder: 'border-emerald-200',
    accentText: 'text-emerald-600',
    pillActive: 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm',
    icon: <Warehouse size={14} />,
    heroIcon: <Warehouse size={36} />,
  },
]

export const RppTab: React.FC<RppTabProps> = ({ carteiraRows, opRefDate, loadingCarteira }) => {
  const [subPage, setSubPage] = useState<RppSubPage>(() => {
    try {
      const saved = localStorage.getItem('magalog_pcp_rpp_subpage')
      if (saved === 'picking_preventivo' || saved === 'picking_reverso' || saved === 'estoque') {
        return saved
      }
    } catch {}
    return 'picking_preventivo'
  })

  useEffect(() => {
    try {
      localStorage.setItem('magalog_pcp_rpp_subpage', subPage)
    } catch {}
  }, [subPage])

  const current = RPP_SUBPAGES.find(s => s.id === subPage) || RPP_SUBPAGES[0]

  return (
    <div className="space-y-4">
      {/* SUB-NAVEGAÇÃO R.P.P */}
      <div className="bg-white rounded-2xl border border-slate-200 px-3 py-2 shadow-2xs flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-black mr-1">
            <Boxes size={14} className="text-blue-600" />
            R.P.P
          </div>
          {RPP_SUBPAGES.map(sp => {
            const isActive = subPage === sp.id
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => setSubPage(sp.id)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                  isActive
                    ? sp.pillActive
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {sp.icon}
                {sp.label}
              </button>
            )
          })}
        </div>

        <span className="text-[11px] font-medium text-slate-400 hidden sm:inline">
          Módulo R.P.P • {current.label}
        </span>
      </div>

      {/* CONTEÚDO DA SUBPÁGINA */}
      {subPage === 'estoque' ? (
        <RppEstoqueSubpage />
      ) : subPage === 'picking_preventivo' ? (
        <RppPickingPreventivoSubpage rows={carteiraRows} opRefDate={opRefDate} loading={loadingCarteira} />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 sm:p-12 shadow-2xs flex flex-col items-center justify-center text-center space-y-5 min-h-[440px]">
          <div className="relative">
            <div
              className={`w-20 h-20 rounded-2xl bg-gradient-to-br ${current.accentBg} border ${current.accentBorder} flex items-center justify-center ${current.accentText} shadow-inner`}
            >
              {current.heroIcon}
            </div>
            <span className="absolute -bottom-2 -right-2 w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-md border-2 border-white">
              <Hammer size={15} />
            </span>
          </div>

          <div className="space-y-2 max-w-md">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[11px] font-bold uppercase tracking-wide">
              <Clock size={12} />
              Em Construção
            </div>
            <h2 className="text-xl font-black text-slate-900 tracking-tight">
              R.P.P — {current.label}
            </h2>
            <p className="text-sm text-slate-500 leading-relaxed">
              {current.shortDescription}
            </p>
          </div>

          <div className="pt-2 text-xs text-slate-400 bg-slate-50 border border-slate-200/80 rounded-xl px-4 py-2.5 max-w-md">
            Estrutura pronta para receber a fonte de dados, filtros e indicadores de <strong className="text-slate-600">{current.label}</strong>.
          </div>
        </div>
      )}
    </div>
  )
}

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import html2canvas from 'html2canvas'
import {
  LayoutDashboard, Package, User, Settings, Home, Clock, AlertTriangle, BarChart3, Timer,
  Bell, CheckCircle2, Info, Boxes, Truck, Warehouse, Wrench, Users, DollarSign, CalendarDays,
  TrendingUp, TrendingDown, MessageSquareWarning, ArrowUpRight, ArrowDownRight, Layers,
  PieChart, RefreshCw, UploadCloud, Tv, BedDouble, Trees, ShoppingCart, ShieldCheck, Disc3,
  X, Search, Copy, Check, Target, Award, Flag, Scale, Database, AlertCircle
} from 'lucide-react'
import * as XLSX from 'xlsx'
import { supabase } from '../lib/supabase'
import { triggerEstoqueWisSync, getEstoqueSyncStatus, type EstoqueSyncStatus } from '../lib/estoqueService'
import { PmtDashboardOverview } from './PmtDashboardOverview'
import { QuadroOverview } from './QuadroOverview'
import initialAderenciaOct from '../data/initialAderencia202610.json'
import initialAderenciaNov from '../data/initialAderencia202611.json'
import initialOctMatrix from '../data/pmt_oct_2026_matrix.json'
import initialNovMatrix from '../data/pmt_nov_2026_matrix.json'
import initialEstoqueCategoria from '../data/estoque_categoria_summary.json'
import { getAderenciaData, type AderenciaDataState } from '../lib/aderenciaService'
import { getPmtDailyMatrixFromSupabase, type PmtDailyMatrixResponse } from '../lib/pmtService'
import { fetchNs1pTableauDataset, isStatusNoPrazo } from '../lib/ns1pTableauService'
import { fetchNsEclusaTableauManifest } from '../lib/nsEclusaTableauService'
import { SAMPLE_RECEBIMENTO_DATA, type RecebimentoItem, CSV_URL, parseRecebimentoRows } from './PmtRecebimentoPage'

// =====================================================================
// Painel visual (dados estáticos / mock) — integração de números futura
// =====================================================================

const performanceData = [
  { label: 'Seg', date: '27/10', demanda: 440, realizado: 450 },
  { label: 'Ter', date: '28/10', demanda: 490, realizado: 500 },
  { label: 'Qua', date: '29/10', demanda: 510, realizado: 520 },
  { label: 'Qui', date: '30/10', demanda: 560, realizado: 570 },
  { label: 'Sex', date: '31/10', demanda: 550, realizado: 560 }
]
const CAPACIDADE = 640

const turnoData = [
  { turno: '1º Turno', realizado: 520, meta: 500 },
  { turno: '2º Turno', realizado: 460, meta: 460 },
  { turno: '3º Turno', realizado: 390, meta: 400 }
]

const Card: React.FC<{ className?: string; children: React.ReactNode }> = ({ className = '', children }) => (
  <div className={`rounded-xl bg-white border border-slate-200/90 shadow-2xs ${className}`}>{children}</div>
)

const CardTitle: React.FC<{ icon: React.ReactNode; title: string; right?: React.ReactNode }> = ({ icon, title, right }) => (
  <div className="flex items-center justify-between mb-3">
    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
      <span className="text-slate-500">{icon}</span>
      {title}
    </h3>
    {right}
  </div>
)

// ---------------- KPI Cards (Compactos) ----------------
const parseNumericValue = (val: string): number | null => {
  if (!val) return null
  const cleaned = val.replace(/[^0-9,.-]/g, '').replace(',', '.')
  const num = parseFloat(cleaned)
  return isNaN(num) ? null : num
}

const getMetaValueColor = (
  valStr: string,
  metaTiers?: { label: string; ating: string; dotColor: string }[]
): string => {
  const num = parseNumericValue(valStr)
  if (num === null || !metaTiers || metaTiers.length === 0) {
    return 'text-slate-900'
  }

  // Avalia as regras das faixas de meta (metaTiers)
  for (const t of metaTiers) {
    const tierNum = parseNumericValue(t.label)
    if (tierNum === null) continue

    const isGte = t.label.includes('>=') || t.label.includes('>')
    const isLte = t.label.includes('<=') || t.label.includes('<')

    let matched = false
    if (isGte) {
      matched = num >= tierNum
    } else if (isLte) {
      matched = num <= tierNum
    }

    if (matched) {
      if (t.dotColor.includes('rose') || t.dotColor.includes('red')) {
        return 'text-rose-600'
      }
      if (t.dotColor.includes('amber') || t.dotColor.includes('yellow')) {
        return 'text-amber-600'
      }
      if (t.dotColor.includes('blue')) {
        return 'text-blue-600'
      }
      if (t.dotColor.includes('emerald') || t.dotColor.includes('green')) {
        return 'text-emerald-600'
      }
    }
  }

  return 'text-rose-600'
}

const KpiNs: React.FC<{
  icon: React.ReactNode
  title: string
  value: string
  meta: string
  tone: string
  items: [string, string, string?][]
  metaTiers?: { label: string; ating: string; dotColor: string }[]
}> = ({ icon, title, value, meta, tone, items, metaTiers }) => {
  const valueColor = getMetaValueColor(value, metaTiers)

  return (
    <Card className="relative group p-2 h-[74px] flex items-center justify-between gap-1.5 min-w-0 transition-all hover:shadow-md">
      <div className="flex items-center gap-1.5 min-w-0">
        <div className={`w-7 h-7 rounded-lg ${tone} flex items-center justify-center shrink-0`}>
          {icon}
        </div>
        <div className="min-w-0">
          <p className="text-[9px] font-bold text-slate-500 uppercase tracking-tight truncate">{title}</p>
          <p className={`text-lg font-black leading-none my-0.5 ${valueColor}`}>{value}</p>

          {/* Badge da Meta mantido no padrão suave */}
          {metaTiers && metaTiers.length > 0 ? (
            <div className="relative inline-block">
              <span className="inline-flex items-center gap-1 text-[8px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-100 leading-none cursor-pointer transition-colors">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                {meta}
              </span>

              {/* Popover posicionado abaixo do card (top-full mt-2) com seta para não ser cortado no topo da tela */}
              <div className="absolute left-0 top-full mt-2 hidden group-hover:block z-50 w-48 p-2.5 bg-slate-900/95 backdrop-blur-md text-white rounded-xl shadow-2xl border border-slate-700/80 text-[10px] pointer-events-none animate-in fade-in zoom-in-95 duration-150">
                {/* Triângulo indicador / Seta apontando para o badge */}
                <div className="absolute -top-1.5 left-4 w-3 h-3 bg-slate-900 border-l border-t border-slate-700/80 rotate-45" />

                <div className="font-bold text-[9px] text-slate-300 uppercase tracking-wider pb-1.5 mb-1.5 border-b border-slate-700/80 flex items-center justify-between relative z-10">
                  <span>Faixas de Atingimento</span>
                  <span className="text-[8px] text-slate-400">Meta</span>
                </div>
                <div className="space-y-1.5 relative z-10">
                  {metaTiers.map((t, idx) => (
                    <div key={idx} className="flex items-center justify-between font-mono">
                      <span className="flex items-center gap-1.5 text-slate-200 text-[10px]">
                        <span className={`w-2 h-2 rounded-full ${t.dotColor} shrink-0`} />
                        {t.label}
                      </span>
                      <span className="font-extrabold text-emerald-400 text-[10px]">{t.ating}</span>
                    </div>
                  ))}
                </div>
                <div className="text-[8.5px] text-slate-400 mt-2 pt-1.5 border-t border-slate-700/60 flex items-center justify-between relative z-10">
                  <span>Realizado atual:</span>
                  <strong className="text-white font-mono">{value}</strong>
                </div>
              </div>
            </div>
          ) : (
            <span className="inline-block text-[8px] font-bold px-1 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-100 leading-none">
              {meta}
            </span>
          )}
        </div>
      </div>
      <div className={`shrink-0 pl-1.5 border-l border-slate-100 ${items.length > 3 ? 'text-[7.5px] space-y-[1px]' : 'text-[8.5px] space-y-0.5'}`}>
        {items.map(([k, v, dt]) => {
          const itemNum = parseNumericValue(v)
          // Se houver faixas de meta (metaTiers), avalia a cor de cada subindicador
          let itemColor = 'text-emerald-600'
          if (metaTiers && metaTiers.length > 0 && itemNum !== null) {
            for (const t of metaTiers) {
              const tierNum = parseNumericValue(t.label)
              if (tierNum === null) continue
              const isGte = t.label.includes('>=') || t.label.includes('>')
              const isLte = t.label.includes('<=') || t.label.includes('<')
              let matched = false
              if (isGte) matched = itemNum >= tierNum
              else if (isLte) matched = itemNum <= tierNum
              if (matched) {
                if (t.dotColor.includes('rose') || t.dotColor.includes('red')) itemColor = 'text-rose-600 font-bold'
                else if (t.dotColor.includes('amber') || t.dotColor.includes('yellow')) itemColor = 'text-amber-600 font-bold'
                else if (t.dotColor.includes('blue')) itemColor = 'text-blue-600 font-bold'
                else itemColor = 'text-emerald-600 font-bold'
                break
              }
            }
          }

          return (
            <div key={k} className="flex items-center justify-between gap-1 leading-none">
              <span className="text-slate-400 font-medium">{k}</span>
              <div className="flex items-center gap-1">
                {dt && (
                  <span className="text-[6.5px] text-slate-400 font-mono scale-90 -mr-0.5" title={`Atualizado em ${dt}`}>
                    {dt}
                  </span>
                )}
                <span className={itemColor}>{v}</span>
              </div>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

const KpiSimple: React.FC<{
  icon?: React.ReactNode
  title: string
  value: string
  badge?: string
  badgeTone?: string
  tone?: string
}> = ({
  icon,
  title,
  value,
  badge,
  badgeTone = 'bg-emerald-50 text-emerald-700 border-emerald-100',
  tone = 'bg-slate-50 text-slate-500'
}) => (
    <Card className="p-2 h-[74px] flex items-center gap-2 min-w-0">
      {icon && (
        <div className={`w-7 h-7 rounded-lg ${tone} flex items-center justify-center shrink-0`}>
          {icon}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[9px] font-bold text-slate-500 uppercase tracking-tight truncate">{title}</p>
        <div className="flex items-baseline gap-1.5 my-0.5 flex-wrap">
          <p className="text-lg font-black text-slate-900 leading-none">{value}</p>
        </div>
        {badge && (
          <span className={`inline-block text-[8px] font-bold px-1 py-0.2 rounded border ${badgeTone} leading-none`}>
            {badge}
          </span>
        )}
      </div>
    </Card>
  )

const KpiAtendimento: React.FC<{
  data: {
    recDiario: string
    recMes: string
    backlog: string
    chamados: string
    npsLojas: string
  }
}> = ({ data }) => {
  // Lógica de cores por meta dos indicadores de Atendimento:
  // % Reclamações (Diário): < 1,5% verde, > 1,5% vermelho
  const recDiaNum = parseNumericValue(data.recDiario)
  const recDiaColor = recDiaNum === null ? 'text-slate-800' : (recDiaNum < 1.5 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold')

  // % Reclamações (Mês): < 1,5% verde, > 1,5% vermelho
  const recMesNum = parseNumericValue(data.recMes)
  const recMesColor = recMesNum === null ? 'text-slate-800' : (recMesNum < 1.5 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold')

  // Backlog Zendesk: = 0 verde, > 0 vermelho
  const backlogNum = parseNumericValue(data.backlog)
  const backlogColor = backlogNum === null ? 'text-slate-800' : (backlogNum === 0 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold')

  // Chamados de Loja: = 0 verde, > 0 vermelho
  const chamadosNum = parseNumericValue(data.chamados)
  const chamadosColor = chamadosNum === null ? 'text-slate-800' : (chamadosNum === 0 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold')

  // NPS Lojas: >= 80% verde, < 80% vermelho
  const npsNum = parseNumericValue(data.npsLojas)
  const npsColor = npsNum === null ? 'text-slate-800' : (npsNum >= 80 ? 'text-emerald-600 font-bold' : 'text-rose-600 font-bold')

  return (
    <Card className="p-2 h-[74px] flex flex-col justify-between min-w-0 hover:shadow-md transition-all">
      <div className="flex items-center gap-1.5">
        <div className="w-5 h-5 rounded-md bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
          <MessageSquareWarning size={12} />
        </div>
        <p className="text-[9px] font-bold text-slate-500 uppercase tracking-tight truncate">Atendimento</p>
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[8.5px] leading-none pt-0.5 border-t border-slate-100">
        <div className="flex justify-between text-slate-500">
          <span className="truncate">Recl. (Dia)</span>
          <span className={`ml-1 ${recDiaColor}`}>{data.recDiario}</span>
        </div>
        <div className="flex justify-between text-slate-500">
          <span className="truncate">Backlog</span>
          <span className={`ml-1 ${backlogColor}`}>{data.backlog}</span>
        </div>
        <div className="flex justify-between text-slate-500">
          <span className="truncate">Recl. (Mês)</span>
          <span className={`ml-1 ${recMesColor}`}>{data.recMes}</span>
        </div>
        <div className="flex justify-between text-slate-500">
          <span className="truncate">Chamados</span>
          <span className={`ml-1 ${chamadosColor}`}>{data.chamados}</span>
        </div>
        <div className="flex justify-between text-slate-500 col-span-2 pt-0.5 border-t border-slate-50">
          <span className="truncate">NPS Lojas</span>
          <span className={`ml-1 ${npsColor}`}>{data.npsLojas}</span>
        </div>
      </div>
    </Card>
  )
}

// ---------------- Charts (SVG puro) ----------------
export interface OperationalPerformanceDay {
  dayStr: string
  label: string
  date: string
  isToday?: boolean
  faturado: number
  liberado: number
  capacidade: number
  pmtPlanejado?: number
}

interface PerformanceChartProps {
  data: OperationalPerformanceDay[]
  metric: 'cubagem' | 'pecas' | 'pedidos'
}

const PerformanceChart: React.FC<PerformanceChartProps> = ({ data, metric }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  const W = 540, H = 224, padL = 46, padB = 44, padT = 30
  const innerW = W - padL - 12
  const innerH = H - padB - padT

  // Encontrar valor máximo para escala Y com folga de 35% para caber marcadores e valores confortavelmente sem colisão
  const maxVal = Math.max(
    ...data.map(d => Math.max(d.faturado, d.liberado, d.capacidade, d.pmtPlanejado || 0)),
    10
  )
  const maxY = Math.ceil((maxVal * 1.35) / 100) * 100 || 1000

  const y = (v: number) => padT + innerH - (Math.min(Math.max(v, 0), maxY) / maxY) * innerH
  const step = innerW / Math.max(data.length, 1)
  const bw = Math.min(step * 0.32, 17)

  const ticks = [0, Math.round(maxY * 0.33), Math.round(maxY * 0.66), maxY]

  // Formatação de valores para legenda Y
  const formatY = (v: number) => {
    if (v >= 1000) return `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k`
    return `${v}`
  }

  // Formatação compacta para os valores
  const formatBarVal = (v: number) => {
    if (v === 0) return ''
    if (v >= 1000) {
      const k = v / 1000
      return k % 1 === 0 ? `${k}k` : `${k.toFixed(1)}k`
    }
    return `${v}`
  }

  // Pontos de coordenadas (x, y)
  const ptsCap = data.map((d, i) => ({ x: padL + step * i + step / 2, y: y(d.capacidade) }))
  const ptsPmt = data.map((d, i) => ({ x: padL + step * i + step / 2, y: y(d.pmtPlanejado || 0) }))

  // Gerador de curva suave Bézier (Smooth Spline)
  const createSmoothPath = (points: { x: number; y: number }[]) => {
    if (points.length < 2) return ''
    let path = `M ${points[0].x},${points[0].y}`
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i === 0 ? 0 : i - 1]
      const p1 = points[i]
      const p2 = points[i + 1]
      const p3 = points[i + 2 < points.length ? i + 2 : i + 1]

      const cp1x = p1.x + (p2.x - p0.x) / 6
      const cp1y = p1.y + (p2.y - p0.y) / 6
      const cp2x = p2.x - (p3.x - p1.x) / 6
      const cp2y = p2.y - (p3.y - p1.y) / 6

      path += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`
    }
    return path
  }

  const pmtSmoothPath = createSmoothPath(ptsPmt)
  const capSmoothPath = createSmoothPath(ptsCap)

  return (
    <div className="relative w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto overflow-visible select-none">
        <defs>
          {/* Gradiente Faturado */}
          <linearGradient id="fatGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#1d4ed8" />
          </linearGradient>

          {/* Gradiente Liberado */}
          <linearGradient id="libGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22c55e" />
            <stop offset="100%" stopColor="#15803d" />
          </linearGradient>

          {/* Sombra suave para marcadores e badges */}
          <filter id="softShadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="1.5" stdDeviation="1.5" floodColor="#0f172a" floodOpacity="0.12" />
          </filter>
        </defs>

        {/* Linhas de grade e ticks do Eixo Y */}
        {ticks.map(t => (
          <g key={t}>
            <line x1={padL} x2={W - 12} y1={y(t)} y2={y(t)} stroke="#f1f5f9" strokeDasharray="3 3" />
            <text x={padL - 6} y={y(t) + 3} fontSize="9" textAnchor="end" fill="#94a3b8" fontWeight="500">
              {formatY(t)}
            </text>
          </g>
        ))}

        {/* Linha da Capacidade (Meta) - Suave e Discreta */}
        {data.length > 1 && (
          <path
            d={capSmoothPath}
            fill="none"
            stroke="#93c5fd"
            strokeWidth="1.8"
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
        )}

        {/* Linha do PMT Planejado (Curva Bézier Suave e Moderna) */}
        {data.length > 1 && (
          <path
            d={pmtSmoothPath}
            fill="none"
            stroke="#475569"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="transition-all duration-300"
          />
        )}

        {/* Barras e labels */}
        {data.map((d, i) => {
          const cx = padL + step * i + step / 2
          const yFat = y(d.faturado)
          const yLib = y(d.liberado)
          const yCap = y(d.capacidade)
          const yPmt = y(d.pmtPlanejado || 0)
          const yZero = y(0)

          const hFat = Math.max(0, yZero - yFat)
          const hLib = Math.max(0, yZero - yLib)

          const textFat = formatBarVal(d.faturado)
          const textLib = formatBarVal(d.liberado)
          const textPmt = formatBarVal(d.pmtPlanejado || 0)

          const isHovered = hoveredIdx === i

          return (
            <g
              key={d.date}
              className="cursor-pointer transition-opacity duration-200"
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              opacity={hoveredIdx !== null && !isHovered ? 0.45 : 1}
            >
              {/* Coluna transparente interativa para capturar hover com folga */}
              <rect
                x={cx - step / 2}
                y={padT}
                width={step}
                height={innerH + padB}
                fill="transparent"
              />

              {/* Ponto sutil na linha de capacidade */}
              <circle
                cx={cx}
                cy={yCap}
                r="2.5"
                fill="#3b82f6"
                stroke="#ffffff"
                strokeWidth="1.2"
              />

              {/* Barra Faturado (Azul com Cantos Arredondados e Gradiente) */}
              <rect
                x={cx - bw - 1.5}
                y={yFat}
                width={bw}
                height={hFat}
                rx="4"
                fill="url(#fatGrad)"
                className="transition-all"
              />

              {/* Rótulo Faturado com Badge Suave para Evitar Qualquer Colisão */}
              {d.faturado > 0 && (() => {
                // Se a barra for alta o suficiente (ex: > 28px), o valor pode ficar dentro no topo, ou com badge contrastante acima
                const isNearPmt = Math.abs(yFat - yPmt) < 22
                const isNearLib = Math.abs(yFat - yLib) < 14
                const labelY = (isNearPmt || yFat < padT + 16) ? Math.min(yFat + 10, yZero - 4) : yFat - 4
                const isInside = (isNearPmt || yFat < padT + 16) && hFat > 16

                return (
                  <g pointerEvents="none">
                    {!isInside && (
                      <rect
                        x={cx - bw - 1.5 - (textFat.length > 3 ? 1 : 0)}
                        y={labelY - 7}
                        width={bw + (textFat.length > 3 ? 2 : 0)}
                        height={8.5}
                        rx="2"
                        fill="#eff6ff"
                        fillOpacity="0.92"
                      />
                    )}
                    <text
                      x={cx - bw / 2 - 1.5}
                      y={labelY}
                      fontSize="7.5"
                      textAnchor="middle"
                      fill={isInside ? "#ffffff" : "#1d4ed8"}
                      fontWeight="800"
                    >
                      {textFat}
                    </text>
                  </g>
                )
              })()}

              {/* Barra Liberado (Verde com Cantos Arredondados e Gradiente) */}
              <rect
                x={cx + 1.5}
                y={yLib}
                width={bw}
                height={hLib}
                rx="4"
                fill="url(#libGrad)"
                className="transition-all"
              />

              {/* Rótulo Liberado com Badge Suave para Evitar Qualquer Colisão */}
              {d.liberado > 0 && (() => {
                const isNearPmt = Math.abs(yLib - yPmt) < 22
                const labelY = (isNearPmt || yLib < padT + 16) ? Math.min(yLib + 10, yZero - 4) : yLib - 4
                const isInside = (isNearPmt || yLib < padT + 16) && hLib > 16

                return (
                  <g pointerEvents="none">
                    {!isInside && (
                      <rect
                        x={cx + 1.5 - (textLib.length > 3 ? 1 : 0)}
                        y={labelY - 7}
                        width={bw + (textLib.length > 3 ? 2 : 0)}
                        height={8.5}
                        rx="2"
                        fill="#f0fdf4"
                        fillOpacity="0.92"
                      />
                    )}
                    <text
                      x={cx + bw / 2 + 1.5}
                      y={labelY}
                      fontSize="7.5"
                      textAnchor="middle"
                      fill={isInside ? "#ffffff" : "#15803d"}
                      fontWeight="800"
                    >
                      {textLib}
                    </text>
                  </g>
                )
              })()}

              {/* Marcador do PMT Planejado (Design Elegante e Limpo) */}
              {(d.pmtPlanejado || 0) > 0 && (
                <g filter="url(#softShadow)" pointerEvents="none">
                  {/* Círculo Principal Estilo Apple */}
                  <circle
                    cx={cx}
                    cy={yPmt}
                    r={isHovered ? '4.5' : '3.5'}
                    fill="#ffffff"
                    stroke="#334155"
                    strokeWidth="2"
                    className="transition-all duration-200"
                  />
                  {/* Pílula / Badge do valor do PMT com offset inteligente */}
                  <g transform={`translate(${cx}, ${yPmt > padT + 20 ? yPmt - 13 : yPmt + 13})`}>
                    <rect
                      x="-13"
                      y="-4.5"
                      width="26"
                      height="10.5"
                      rx="3.5"
                      fill="#ffffff"
                      stroke="#94a3b8"
                      strokeWidth="0.8"
                    />
                    <text
                      x="0"
                      y="3.2"
                      fontSize="6.8"
                      textAnchor="middle"
                      fill="#1e293b"
                      fontWeight="800"
                    >
                      {textPmt}
                    </text>
                  </g>
                </g>
              )}

              {/* Labels de Eixo X */}
              {d.isToday ? (
                <g>
                  {/* Badge HOJE posicionada com destaque suave */}
                  <rect
                    x={cx - 15}
                    y={H - 40}
                    width={30}
                    height={11}
                    rx="5.5"
                    fill="#2563eb"
                  />
                  <text
                    x={cx}
                    y={H - 32}
                    fontSize="6.5"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontWeight="800"
                    letterSpacing="0.5"
                  >
                    HOJE
                  </text>

                  {/* Dia da semana */}
                  <text
                    x={cx}
                    y={H - 19}
                    fontSize="9.5"
                    textAnchor="middle"
                    fill="#1d4ed8"
                    fontWeight="800"
                  >
                    {d.label}
                  </text>

                  {/* Data */}
                  <text
                    x={cx}
                    y={H - 7}
                    fontSize="8"
                    textAnchor="middle"
                    fill="#2563eb"
                    fontWeight="700"
                  >
                    {d.date}
                  </text>
                </g>
              ) : (
                <g>
                  {/* Dia da semana */}
                  <text
                    x={cx}
                    y={H - 19}
                    fontSize="9.5"
                    textAnchor="middle"
                    fill="#334155"
                    fontWeight="700"
                  >
                    {d.label}
                  </text>

                  {/* Data */}
                  <text
                    x={cx}
                    y={H - 7}
                    fontSize="8"
                    textAnchor="middle"
                    fill="#94a3b8"
                  >
                    {d.date}
                  </text>
                </g>
              )}
            </g>
          )
        })}
      </svg>

      {/* Tooltip Executivo Flutuante ao passar o mouse */}
      {hoveredIdx !== null && data[hoveredIdx] && (() => {
        const d = data[hoveredIdx]
        const unit = metric === 'cubagem' ? 'm³' : metric
        const pmtVal = d.pmtPlanejado || 0
        const aderencia = pmtVal > 0 ? ((d.liberado / pmtVal) * 100).toFixed(1) : '-'

        return (
          <div
            className="absolute -top-3 left-1/2 -translate-x-1/2 bg-slate-900/95 text-white px-3.5 py-2 rounded-xl shadow-xl backdrop-blur-xs border border-slate-700/60 pointer-events-none z-30 animate-in fade-in zoom-in-95 duration-150 flex items-center gap-4 text-xs"
          >
            <div>
              <span className="font-extrabold text-amber-400">{d.label} ({d.date})</span>
              {d.isToday && <span className="ml-1.5 px-1.5 py-0.2 bg-blue-500 text-white rounded text-[9px] font-bold">HOJE</span>}
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono border-l border-slate-700 pl-3">
              <span className="text-blue-400 font-bold">Fat: {d.faturado.toLocaleString('pt-BR')} {unit}</span>
              <span className="text-emerald-400 font-bold">Lib: {d.liberado.toLocaleString('pt-BR')} {unit}</span>
              <span className="text-slate-300">PMT: {pmtVal.toLocaleString('pt-BR')} {unit}</span>
              <span className="text-sky-300">Meta: {d.capacidade.toLocaleString('pt-BR')}</span>
              {aderencia !== '-' && (
                <span className="text-amber-300 font-bold">Ader: {aderencia}%</span>
              )}
            </div>
          </div>
        )
      })()}
    </div>
  )
}

// ---------------- Relatório de Categorias de Estoque (EstoqueCD.xlsx) ----------------
const CLASSE_ITEM_MAPPING: Record<string, string> = {
  '99ACE': 'Madeira',
  '99AER': 'Mercado',
  '99ALM': 'Mercado',
  '99BDC': 'Mercado',
  '99BEB': 'Mercado',
  '99COF': 'Cofre',
  '99COL': 'Colchão/Estofado',
  '99DIV': 'Diversos',
  '99ECC': 'Colchão/Estofado',
  '99EIS': 'Diversos',
  '99HIG': 'Mercado',
  '99LIM': 'Mercado',
  '99LIV': 'Mercado',
  '99LNB': 'Eletro Pesado',
  '99MOV': 'Madeira',
  '99PDE': 'Diversos',
  '99PET': 'Mercado',
  '99PNE': 'Pneu',
  '99TV': 'Imagem'
}

// Capacidade máxima cadastrada por categoria (em m³)
export const CAPACIDADE_CATEGORIAS: Record<string, number> = {
  'Cofre': 127,
  'Colchão/Estofado': 5226,
  'Diversos': 2975,
  'Eletro Pesado': 13128,
  'Imagem': 2535,
  'Madeira': 2798,
  'Mercado': 358,
  'Pneu': 372
}

const CATEGORY_CONFIG: Record<string, {
  bar: string
  text: string
  bg: string
  border: string
  icon: React.ReactNode
}> = {
  'Eletro Pesado': {
    bar: 'bg-blue-600',
    text: 'text-blue-700',
    bg: 'bg-blue-50/80',
    border: 'border-blue-100',
    icon: <Truck size={12} className="text-blue-600" />
  },
  'Colchão/Estofado': {
    bar: 'bg-indigo-600',
    text: 'text-indigo-700',
    bg: 'bg-indigo-50/80',
    border: 'border-indigo-100',
    icon: <BedDouble size={12} className="text-indigo-600" />
  },
  'Diversos': {
    bar: 'bg-emerald-600',
    text: 'text-emerald-700',
    bg: 'bg-emerald-50/80',
    border: 'border-emerald-100',
    icon: <Boxes size={12} className="text-emerald-600" />
  },
  'Imagem': {
    bar: 'bg-purple-600',
    text: 'text-purple-700',
    bg: 'bg-purple-50/80',
    border: 'border-purple-100',
    icon: <Tv size={12} className="text-purple-600" />
  },
  'Madeira': {
    bar: 'bg-amber-600',
    text: 'text-amber-700',
    bg: 'bg-amber-50/80',
    border: 'border-amber-100',
    icon: <Trees size={12} className="text-amber-600" />
  },
  'Pneu': {
    bar: 'bg-slate-700',
    text: 'text-slate-800',
    bg: 'bg-slate-100/80',
    border: 'border-slate-200',
    icon: <Disc3 size={12} className="text-slate-700" />
  },
  'Mercado': {
    bar: 'bg-teal-600',
    text: 'text-teal-700',
    bg: 'bg-teal-50/80',
    border: 'border-teal-100',
    icon: <ShoppingCart size={12} className="text-teal-600" />
  },
  'Cofre': {
    bar: 'bg-cyan-600',
    text: 'text-cyan-700',
    bg: 'bg-cyan-50/80',
    border: 'border-cyan-100',
    icon: <ShieldCheck size={12} className="text-cyan-600" />
  }
}

export interface EstoqueCategoriaItem {
  nome: string
  cubagem: number
  capacidade: number
  ocupacao: number
  pecas: number
  valor?: number
  itens: number
  percentual: number
}

export interface EstoqueBloqueioItemDetalhe {
  empresa: string
  sku: string
  descricao: string
  linha: string
  classe: string
  endereco: string
  diasBloq: number
  pecas: number
  cubagem: number
  valorTotal: number
}

export interface EstoqueBloqueioMotivo {
  motivo: string
  skus: number
  pecas: number
  cubagem: number
  valorTotal: number
  faixas: {
    '0 DIAS': number
    '7 DIAS': number
    '30 DIAS': number
    '90 DIAS': number
    '120 DIAS': number
    'ACIMA DE 120 DIAS': number
  }
  items?: EstoqueBloqueioItemDetalhe[]
}

export interface EstoqueBloqueiosData {
  totalLinhas: number
  totalSkus: number
  totalPecas: number
  totalCubagem: number
  totalValor: number
  totalFaixas: {
    '0 DIAS': number
    '7 DIAS': number
    '30 DIAS': number
    '90 DIAS': number
    '120 DIAS': number
    'ACIMA DE 120 DIAS': number
  }
  motivos: EstoqueBloqueioMotivo[]
}

export interface EstoqueSummaryData {
  updatedAt: string
  totalCubagem: number
  totalCapacidade: number
  totalOcupacao: number
  totalPecas: number
  totalValor?: number
  totalLinhas: number
  categorias: EstoqueCategoriaItem[]
  bloqueios?: EstoqueBloqueiosData
}

// Formata valor financeiro compacto (ex: R$ 211k, R$ 1.5M, R$ 215)
const formatCurrencyCompact = (val: number | undefined): string => {
  if (!val || val === 0) return 'R$ 0'
  if (val >= 1_000_000) {
    return `R$ ${(val / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`
  }
  if (val >= 1_000) {
    return `R$ ${(val / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}k`
  }
  return `R$ ${val.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`
}

// Estilização condicional para destacar células de valor na matriz de bloqueios
const getValorFaixaBadge = (val: number | undefined, faixa: '0D' | '7D' | '30D' | '90D' | '120D' | '+120D') => {
  if (!val || val === 0) {
    return <span className="text-slate-300 font-normal">R$ 0</span>
  }

  // Estilos de destaque progressivo por relevância e criticidade da faixa
  let colorClass = 'text-slate-700 font-semibold'
  let bgClass = ''

  if (val >= 100_000) {
    // Destaque de alto impacto (>= 100k)
    if (faixa === '+120D' || faixa === '120D') {
      colorClass = 'text-rose-950 font-black'
      bgClass = 'bg-rose-100/90 border border-rose-300 px-1.5 py-0.5 rounded shadow-2xs'
    } else if (faixa === '90D' || faixa === '30D') {
      colorClass = 'text-amber-950 font-black'
      bgClass = 'bg-amber-100/90 border border-amber-300 px-1.5 py-0.5 rounded shadow-2xs'
    } else {
      colorClass = 'text-emerald-950 font-black'
      bgClass = 'bg-emerald-100/90 border border-emerald-300 px-1.5 py-0.5 rounded shadow-2xs'
    }
  } else if (val >= 10_000) {
    // Destaque intermediário (10k - 99k)
    if (faixa === '+120D' || faixa === '120D') {
      colorClass = 'text-rose-800 font-bold'
      bgClass = 'bg-rose-50 px-1 py-0.5 rounded border border-rose-200/60'
    } else if (faixa === '90D' || faixa === '30D') {
      colorClass = 'text-amber-800 font-bold'
      bgClass = 'bg-amber-50 px-1 py-0.5 rounded border border-amber-200/60'
    } else {
      colorClass = 'text-emerald-800 font-bold'
      bgClass = 'bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200/60'
    }
  } else if (val >= 1_000) {
    // Valor perceptível (1k - 10k)
    if (faixa === '+120D' || faixa === '120D') {
      colorClass = 'text-rose-700 font-semibold'
    } else if (faixa === '90D' || faixa === '30D') {
      colorClass = 'text-amber-700 font-semibold'
    } else {
      colorClass = 'text-emerald-700 font-semibold'
    }
  } else {
    colorClass = 'text-slate-500 font-medium'
  }

  return (
    <span className={`inline-block ${colorClass} ${bgClass}`} title={`R$ ${val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}>
      {formatCurrencyCompact(val)}
    </span>
  )
}

const formatCurrencyMil = (val: number | undefined): string => {
  if (!val || val === 0) return 'R$ 0,00'
  if (val >= 1_000_000) {
    return `R$ ${(val / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi`
  }
  if (val >= 1_000) {
    return `R$ ${(val / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`
  }
  return `R$ ${val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const BloqueioDetalhesModal: React.FC<{
  isOpen: boolean
  onClose: () => void
  motivoNome: string
  faixaSelecionada?: string
  items?: EstoqueBloqueioItemDetalhe[]
}> = ({ isOpen, onClose, motivoNome, faixaSelecionada = 'TODOS', items = [] }) => {
  const [searchTerm, setSearchTerm] = useState('')
  const [copied, setCopied] = useState(false)
  const [sortField, setSortField] = useState<keyof EstoqueBloqueioItemDetalhe>('valorTotal')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')

  // Filtra os itens pela faixa de dias selecionada se não for 'TODOS'
  const itemsByFaixa = useMemo(() => {
    const raw = items || []
    if (!faixaSelecionada || faixaSelecionada === 'TODOS') return raw

    const matchesFaixa = (dias: number, faixa: string) => {
      if (faixa === '0 DIAS') return dias === 0
      if (faixa === '7 DIAS') return dias > 0 && dias <= 7
      if (faixa === '30 DIAS') return dias > 7 && dias <= 30
      if (faixa === '90 DIAS') return dias > 30 && dias <= 90
      if (faixa === '120 DIAS') return dias > 90 && dias <= 120
      if (faixa === 'ACIMA DE 120 DIAS') return dias > 120
      return true
    }

    return raw.filter(it => matchesFaixa(it.diasBloq, faixaSelecionada))
  }, [items, faixaSelecionada])

  const filteredItems = useMemo(() => {
    let result = itemsByFaixa
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase()
      result = result.filter(it =>
        (it.sku || '').toLowerCase().includes(q) ||
        (it.descricao || '').toLowerCase().includes(q) ||
        (it.linha || '').toLowerCase().includes(q) ||
        (it.classe || '').toLowerCase().includes(q) ||
        (it.endereco || '').toLowerCase().includes(q)
      )
    }
    return [...result].sort((a, b) => {
      const valA = a[sortField]
      const valB = b[sortField]
      if (typeof valA === 'number' && typeof valB === 'number') {
        return sortOrder === 'asc' ? valA - valB : valB - valA
      }
      return sortOrder === 'asc'
        ? String(valA || '').localeCompare(String(valB || ''))
        : String(valB || '').localeCompare(String(valA || ''))
    })
  }, [itemsByFaixa, searchTerm, sortField, sortOrder])

  const totalPecas = filteredItems.reduce((acc, it) => acc + (it.pecas || 0), 0)
  const totalCub = filteredItems.reduce((acc, it) => acc + (it.cubagem || 0), 0)
  const totalVal = filteredItems.reduce((acc, it) => acc + (it.valorTotal || 0), 0)

  if (!isOpen) return null

  const handleSort = (field: keyof EstoqueBloqueioItemDetalhe) => {
    if (sortField === field) {
      setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('desc')
    }
  }

  const handleCopyTable = () => {
    const headers = ['Empresa', 'SKU (Gemco)', 'Descrição', 'Linha', 'Classe', 'Endereço', 'Dias Bloq.', 'Peças', 'm³', 'Valor Total (R$)']
    const rows = filteredItems.map(it => [
      it.empresa,
      it.sku,
      it.descricao,
      it.linha,
      it.classe,
      it.endereco,
      `${it.diasBloq} dias`,
      it.pecas,
      it.cubagem.toFixed(3),
      it.valorTotal.toFixed(2)
    ])
    const tsv = [headers.join('\t'), ...rows.map(r => r.join('\t'))].join('\n')
    navigator.clipboard.writeText(tsv)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-200 w-full max-w-[95vw] 2xl:max-w-7xl flex flex-col h-[90vh] overflow-hidden">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100 bg-slate-50/50 shrink-0">
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <span>Detalhes do Bloqueio:</span>
              <span className="text-amber-700 bg-amber-50 px-2.5 py-0.5 rounded border border-amber-200 text-xs font-black">
                {motivoNome}
              </span>
              {faixaSelecionada && faixaSelecionada !== 'TODOS' && (
                <span className="text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded border border-blue-200 text-xs font-bold">
                  Faixa: {faixaSelecionada}
                </span>
              )}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Barra de Filtro / Busca */}
        <div className="px-5 py-2.5 border-b border-slate-100 bg-white shrink-0">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Filtrar por SKU, Descrição, Linha ou Classe..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 focus:bg-white transition-all text-slate-800"
            />
          </div>
        </div>

        {/* Tabela de Itens */}
        <div className="overflow-auto flex-1 min-h-0 text-[11px]">
          <table className="w-full border-collapse text-left min-w-[1000px]">
            <thead className="bg-[#111827] text-white text-[9.5px] uppercase tracking-wider sticky top-0 z-10 select-none">
              <tr>
                <th onClick={() => handleSort('empresa')} className="py-2.5 px-3 font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                  Empresa {sortField === 'empresa' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th onClick={() => handleSort('sku')} className="py-2.5 px-3 font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                  SKU (Gemco) {sortField === 'sku' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th onClick={() => handleSort('descricao')} className="py-2.5 px-3 font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                  Descrição {sortField === 'descricao' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th onClick={() => handleSort('linha')} className="py-2.5 px-3 font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                  Linha {sortField === 'linha' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th onClick={() => handleSort('classe')} className="py-2.5 px-2 text-center font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                  Classe {sortField === 'classe' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th onClick={() => handleSort('endereco')} className="py-2.5 px-3 font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                  Endereço {sortField === 'endereco' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th onClick={() => handleSort('diasBloq')} className="py-2.5 px-3 text-right font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                  Dias Bloq. {sortField === 'diasBloq' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th onClick={() => handleSort('pecas')} className="py-2.5 px-3 text-center font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                  Peças {sortField === 'pecas' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th onClick={() => handleSort('cubagem')} className="py-2.5 px-3 text-right font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                  m³ {sortField === 'cubagem' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
                <th onClick={() => handleSort('valorTotal')} className="py-2.5 px-4 text-right font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap">
                  Valor Total {sortField === 'valorTotal' && (sortOrder === 'asc' ? '↑' : '↓')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700 font-mono text-[11px]">
              {filteredItems.map(it => (
                <tr key={it.sku} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-2 px-3 font-sans text-slate-500 whitespace-nowrap text-[10.5px]">{it.empresa}</td>
                  <td className="py-2 px-3 font-bold text-slate-900 whitespace-nowrap">{it.sku}</td>
                  <td className="py-2 px-3 font-sans font-medium text-slate-800 whitespace-nowrap" title={it.descricao}>
                    {it.descricao}
                  </td>
                  <td className="py-2 px-3 font-sans text-slate-600 whitespace-nowrap text-[10.5px]">{it.linha}</td>
                  <td className="py-2 px-2 text-center text-slate-600 whitespace-nowrap text-[10.5px]">{it.classe}</td>
                  <td className="py-2 px-3 text-slate-600 whitespace-nowrap text-[10.5px]">{it.endereco}</td>
                  <td className="py-2 px-3 text-right text-slate-700 whitespace-nowrap">{it.diasBloq} dias</td>
                  <td className="py-2 px-3 text-center font-bold text-slate-800 whitespace-nowrap">{it.pecas}</td>
                  <td className="py-2 px-3 text-right text-slate-800 whitespace-nowrap">{it.cubagem.toFixed(3)}</td>
                  <td className="py-2 px-4 text-right font-bold text-slate-900 whitespace-nowrap">
                    {formatCurrencyMil(it.valorTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-bold sticky bottom-0 text-[11px] shadow-sm">
              <tr>
                <td colSpan={7} className="py-2.5 px-4 text-right font-sans uppercase text-slate-800">
                  Total do Motivo:
                </td>
                <td className="py-2.5 px-3 text-center font-mono text-slate-900 font-black">
                  {totalPecas.toLocaleString('pt-BR')}
                </td>
                <td className="py-2.5 px-3 text-right font-mono text-slate-900 font-black">
                  {totalCub.toFixed(3)}
                </td>
                <td className="py-2.5 px-4 text-right font-mono text-slate-900 font-black">
                  {formatCurrencyMil(totalVal)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Rodapé do Modal */}
        <div className="flex items-center justify-between px-5 py-2.5 border-t border-slate-100 bg-slate-50/50 shrink-0">
          <span className="text-[11px] text-slate-500 font-medium">
            {filteredItems.length} registros exibidos
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyTable}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-all shadow-xs"
            >
              {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              <span>{copied ? 'Copiado!' : 'Copiar Tabela'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white hover:bg-slate-100 rounded-lg border border-slate-200 transition-all"
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

const EstoqueCategoriasCard: React.FC<{
  data: EstoqueSummaryData
  filterStatus: 'BOM' | 'BLOQUEADOS'
  onFilterChange: (status: 'BOM' | 'BLOQUEADOS') => void
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void
  isProcessing?: boolean
  bloqueioFaixa: string
  onBloqueioFaixaChange: (faixa: string) => void
  totalEstoqueGeralValor?: number
  onSyncDatabase?: () => void
  isSyncingDatabase?: boolean
}> = ({ data, filterStatus, onFilterChange, onFileUpload, isProcessing, bloqueioFaixa, onBloqueioFaixaChange, totalEstoqueGeralValor, onSyncDatabase, isSyncingDatabase }) => {
  const isBloqueios = filterStatus === 'BLOQUEADOS'
  const bloqueiosData = data.bloqueios

  // Valor total de referência do estoque para cálculo da porcentagem
  const baseTotalValor = totalEstoqueGeralValor || 147129255.02

  // Estado para o Modal de Detalhes do Bloqueio
  const [selectedMotivo, setSelectedMotivo] = useState<EstoqueBloqueioMotivo | null>(null)
  const [isModalOpen, setIsModalOpen] = useState(false)
  // Estado para o Modal/Painel de Metas de Qualidade & GPO
  const [isQualidadeModalOpen, setIsQualidadeModalOpen] = useState(false)
  // Ref para capturar print do modal de Qualidade & GPO
  const qualidadeModalRef = useRef<HTMLDivElement>(null)
  const [isCopyingPrint, setIsCopyingPrint] = useState(false)
  const [copyFeedback, setCopyFeedback] = useState(false)

  const handleCopyQualidadePrint = async () => {
    if (!qualidadeModalRef.current || isCopyingPrint) return
    try {
      setIsCopyingPrint(true)
      const canvas = await html2canvas(qualidadeModalRef.current, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false
      })
      canvas.toBlob(async (blob) => {
        if (!blob) {
          setIsCopyingPrint(false)
          return
        }
        try {
          if (navigator.clipboard && window.ClipboardItem) {
            await navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blob })
            ])
            setCopyFeedback(true)
            setTimeout(() => setCopyFeedback(false), 2500)
          } else {
            // Fallback: download da imagem se clipboard não estiver disponível
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `Meta_Qualidade_CD994_${new Date().toISOString().slice(0, 10)}.png`
            a.click()
            URL.revokeObjectURL(url)
            setCopyFeedback(true)
            setTimeout(() => setCopyFeedback(false), 2500)
          }
        } catch (clipErr) {
          console.error('Erro na gravação do clipboard:', clipErr)
          // Fallback download se clipboard write falhar por permissão
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = `Meta_Qualidade_CD994_${new Date().toISOString().slice(0, 10)}.png`
          a.click()
          URL.revokeObjectURL(url)
          setCopyFeedback(true)
          setTimeout(() => setCopyFeedback(false), 2500)
        } finally {
          setIsCopyingPrint(false)
        }
      }, 'image/png')
    } catch (err) {
      console.error('Erro ao gerar print do painel:', err)
      setIsCopyingPrint(false)
    }
  }

  // Segmentação por Tipo de Bloqueio: 'TODOS' | 'GERAL' | 'QUALIDADE'
  const [bloqueioTipo, setBloqueioTipo] = useState<'TODOS' | 'GERAL' | 'QUALIDADE'>('TODOS')

  const handleOpenMotivo = (motivo: EstoqueBloqueioMotivo) => {
    setSelectedMotivo(motivo)
    setIsModalOpen(true)
  }

  // Lista dos motivos que pertencem ao Bloco de "BLQ QUALIDADE" (conforme solicitado)
  const MOTIVOS_QUALIDADE_SET = useMemo(() => new Set([
    'F - FALTA/DVG (CTE)',
    'A - PROD. DANIFICADO (CTE/DQS)',
    'F - FALTA VOLUME (CTE)',
    'CONTROLE DE ESTOQUE (CTE)',
    'ESTORNO FILIAL (CTE)',
    'REMANEJAMENTO',
    'RECEBIMENTO TÉCNICO',
    'AVARIA PERECIVEIS',
    'AVARIA  PERECIVEIS'
  ]), [])

  // Filtra ou calcula os motivos de qualidade conforme a faixa de dias e tipo selecionados
  const faixasDisponiveis = ['TODOS', '0 DIAS', '7 DIAS', '30 DIAS', '90 DIAS', '120 DIAS', 'ACIMA DE 120 DIAS']

  const isQualidadeMotivo = (motivoNome: string) => {
    return MOTIVOS_QUALIDADE_SET.has(motivoNome.trim()) ||
      motivoNome.includes('FALTA/DVG') ||
      motivoNome.includes('PROD. DANIFICADO') ||
      motivoNome.includes('FALTA VOLUME') ||
      motivoNome.includes('CONTROLE DE ESTOQUE') ||
      motivoNome.includes('ESTORNO FILIAL') ||
      motivoNome.includes('REMANEJAMENTO') ||
      motivoNome.includes('RECEBIMENTO TÉCNICO') ||
      (motivoNome.includes('AVARIA') && motivoNome.includes('PERECIVEIS'))
  }

  const matchesFaixa = (dias: number, faixa: string) => {
    if (faixa === 'TODOS') return true
    if (faixa === '0 DIAS') return dias === 0
    if (faixa === '7 DIAS') return dias > 0 && dias <= 7
    if (faixa === '30 DIAS') return dias > 7 && dias <= 30
    if (faixa === '90 DIAS') return dias > 30 && dias <= 90
    if (faixa === '120 DIAS') return dias > 90 && dias <= 120
    if (faixa === 'ACIMA DE 120 DIAS') return dias > 120
    return true
  }

  const motivosFiltrados = useMemo(() => {
    if (!bloqueiosData?.motivos) return []
    return bloqueiosData.motivos.map(m => {
      let valorExibido = m.valorTotal
      let skusExibidos = m.skus
      let pecasExibidas = m.pecas
      let cubagemExibida = m.cubagem

      if (bloqueioFaixa !== 'TODOS') {
        valorExibido = (m.faixas as any)[bloqueioFaixa] || 0
        const itemsDaFaixa = (m.items || []).filter(it => matchesFaixa(it.diasBloq, bloqueioFaixa))
        skusExibidos = itemsDaFaixa.length
        pecasExibidas = itemsDaFaixa.reduce((acc, it) => acc + (it.pecas || 0), 0)
        cubagemExibida = Math.round(itemsDaFaixa.reduce((acc, it) => acc + (it.cubagem || 0), 0) * 100) / 100
      }

      return {
        ...m,
        skus: skusExibidos,
        pecas: pecasExibidas,
        cubagem: cubagemExibida,
        valorExibido,
        isQualidade: isQualidadeMotivo(m.motivo)
      }
    }).filter(m => {
      // Regra: Somente bloqueios que tenham itens na faixa selecionada (peças > 0)
      if (!m.pecas || m.pecas <= 0) return false

      const matchFaixa = m.valorExibido > 0 || bloqueioFaixa === 'TODOS'
      if (!matchFaixa) return false
      if (bloqueioTipo === 'GERAL') return !m.isQualidade
      if (bloqueioTipo === 'QUALIDADE') return m.isQualidade
      return true
    }).sort((a, b) => b.valorExibido - a.valorExibido)
  }, [bloqueiosData, bloqueioFaixa, bloqueioTipo])

  // Separação em dois grupos para quando bloqueioTipo === 'TODOS'
  const motivosGeral = useMemo(() => {
    return motivosFiltrados.filter(m => !m.isQualidade)
  }, [motivosFiltrados])

  const motivosQualidade = useMemo(() => {
    return motivosFiltrados.filter(m => m.isQualidade)
  }, [motivosFiltrados])

  // Totalizador específico de Bloqueios de Qualidade (usado no Painel de Metas & GPO)
  const totalQualidadeGeral = useMemo(() => {
    if (!bloqueiosData?.motivos) return { valor: 0, skus: 0, pecas: 0, cubagem: 0 }
    const qualList = bloqueiosData.motivos.filter(m => isQualidadeMotivo(m.motivo))
    const valor = qualList.reduce((acc, m) => acc + (m.valorTotal || 0), 0)
    const skus = qualList.reduce((acc, m) => acc + (m.skus || 0), 0)
    const pecas = qualList.reduce((acc, m) => acc + (m.pecas || 0), 0)
    const cubagem = qualList.reduce((acc, m) => acc + (m.cubagem || 0), 0)
    return { valor, skus, pecas, cubagem }
  }, [bloqueiosData])

  // Indicadores de Qualidade do Estoque & Metas GPO
  const qualidadeGpoStats = useMemo(() => {
    const valorEstoqueTotal = baseTotalValor || 148900000 // Valor de custo do inventário ativo
    const valorBloqQualidade = totalQualidadeGeral.valor || 106300 // Valor total retido por qualidade
    const representacaoPct = valorEstoqueTotal > 0 ? (valorBloqQualidade / valorEstoqueTotal) * 100 : 0
    const qualidadeEstoquePct = Math.max(0, 100 - representacaoPct)

    // Meta oficial: 99,95% -> Teto de bloqueio de qualidade permitido: 0,05%
    const metaPct = 99.95
    const tetoBloqueioPermitido = valorEstoqueTotal * 0.0005 // 0.05%
    const diferencaParaMeta = valorBloqQualidade - tetoBloqueioPermitido
    const atingiuMeta = qualidadeEstoquePct >= metaPct

    // Classificação de Grupos
    // Grupo 1: >= 99.95% (Excelência, 100% GPO)
    // Grupo 2: >= 99.85% e < 99.95% (Consolidação, 75% GPO)
    // Grupo 3: >= 99.80% e < 99.85% (Alavancagem, 50% GPO)
    // Grupo 4: < 99.80% (Crítico, GPO Zerado)
    let grupoAtivo: 1 | 2 | 3 | 4 = 4
    let grupoNome = 'Grupo 4: CRÍTICO'
    let grupoDesc = 'Abaixo de 99,80% (GPO Zerado)'
    let grupoComportamento = 'Atenção Imediata. Alto volume de bloqueios de qualidade comprometendo a meta operacional.'

    if (qualidadeEstoquePct >= 99.95) {
      grupoAtivo = 1
      grupoNome = 'Grupo 1: EXCELÊNCIA'
      grupoDesc = 'Qualidade de Estoque igual ou superior a 99,95%'
      grupoComportamento = 'Excelente controle operacional. Processos preventivos altamente eficazes mantendo o inventário dentro da meta máxima.'
    } else if (qualidadeEstoquePct >= 99.85) {
      grupoAtivo = 2
      grupoNome = 'Grupo 2: CONSOLIDAÇÃO'
      grupoDesc = 'Em Evolução (Qualidade de Estoque entre 99,85% e 99,94%)'
      grupoComportamento = 'Foco em Gestão Corretiva Agilizada. O CD possui processos estáveis, mas ainda convive com gargalos pontuais de estoque envelhecido ou bloqueios transitórios.'
    } else if (qualidadeEstoquePct >= 99.80) {
      grupoAtivo = 3
      grupoNome = 'Grupo 3: ALAVANCAGEM'
      grupoDesc = 'Qualidade de Estoque entre 99,80% e 99,84%'
      grupoComportamento = 'Aceleração de tratativas de regularização de faltas, avarias e estornos para recuperação do índice.'
    }

    // Posição percentual na régua (escala de 99,50% a 100,00%)
    const minRegua = 99.50
    const maxRegua = 100.00
    const posicaoReguaPct = Math.min(Math.max(((qualidadeEstoquePct - minRegua) / (maxRegua - minRegua)) * 100, 0), 100)
    const metaReguaPct = ((metaPct - minRegua) / (maxRegua - minRegua)) * 100

    return {
      valorEstoqueTotal,
      valorBloqQualidade,
      representacaoPct,
      qualidadeEstoquePct,
      metaPct,
      tetoBloqueioPermitido,
      diferencaParaMeta,
      atingiuMeta,
      grupoAtivo,
      grupoNome,
      grupoDesc,
      grupoComportamento,
      posicaoReguaPct,
      metaReguaPct
    }
  }, [baseTotalValor, totalQualidadeGeral])

  // Totalizadores de Bloqueios respeitando filtros
  const totalGeralBloqueios = useMemo(() => {
    if (!bloqueiosData) return { skus: 0, pecas: 0, cubagem: 0, valor: 0, linhas: 0 }

    // Se não há filtro de tipo nem faixa, é o total geral bruto
    if (bloqueioFaixa === 'TODOS' && bloqueioTipo === 'TODOS') {
      return {
        skus: bloqueiosData.totalSkus,
        pecas: bloqueiosData.totalPecas,
        cubagem: bloqueiosData.totalCubagem,
        valor: bloqueiosData.totalValor,
        linhas: data.totalLinhas
      }
    }

    const sumValor = motivosFiltrados.reduce((acc, m) => acc + m.valorExibido, 0)
    const sumPecas = motivosFiltrados.reduce((acc, m) => acc + m.pecas, 0)
    const sumCub = motivosFiltrados.reduce((acc, m) => acc + m.cubagem, 0)
    const sumSkus = motivosFiltrados.reduce((acc, m) => acc + m.skus, 0)
    return {
      skus: sumSkus,
      pecas: sumPecas,
      cubagem: Math.round(sumCub * 100) / 100,
      valor: Math.round(sumValor * 100) / 100,
      linhas: data.totalLinhas
    }
  }, [bloqueiosData, bloqueioFaixa, bloqueioTipo, motivosFiltrados, data.totalLinhas])

  return (
    <Card className={`p-4 flex flex-col justify-between transition-all duration-300 ${isBloqueios ? 'xl:col-span-6 2xl:col-span-6' : 'xl:col-span-4'}`}>
      <div>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span className={`p-1 rounded-lg ${isBloqueios ? 'bg-amber-50 text-amber-600' : 'bg-blue-50 text-blue-600'}`}>
              <Boxes size={16} />
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-800 leading-tight">
                {isBloqueios ? 'Estoque Bloqueado por Motivo' : 'Estoque por Categoria (m³)'}
              </h3>
              <p className="text-[10px] text-slate-400">
                Base: Oracle WIS (EstoqueCD.sql) &bull; {data.totalLinhas.toLocaleString('pt-BR')} itens
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Filtro DS_AREA_ERP: BOM vs BLOQUEADOS */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => onFilterChange('BOM')}
                className={`px-2 py-0.5 text-[10px] font-bold rounded transition-all ${filterStatus === 'BOM'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
                title="Apenas itens com status BOM em DS_AREA_ERP"
              >
                BOM
              </button>
              <button
                type="button"
                onClick={() => onFilterChange('BLOQUEADOS')}
                className={`px-2 py-0.5 text-[10px] font-bold rounded transition-all ${filterStatus === 'BLOQUEADOS'
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
                  }`}
                title="Itens com status BLOQUEADO em DS_AREA_ERP"
              >
                Bloqueios
              </button>
            </div>

            {/* Botão de Atualização via Banco Oracle WIS */}
            <button
              type="button"
              onClick={onSyncDatabase}
              disabled={isSyncingDatabase}
              className="inline-flex items-center gap-1 text-[10px] font-bold text-white bg-blue-600 hover:bg-blue-700 active:scale-95 px-2.5 py-1 rounded-md shadow-2xs transition-all cursor-pointer disabled:opacity-50 shrink-0"
              title="Consultar estoque diretamente do banco Oracle WIS via ODBC e atualizar o painel"
            >
              <Database size={11} className={isSyncingDatabase ? 'animate-spin' : ''} />
              <span>{isSyncingDatabase ? 'Atualizando...' : 'Atualizar'}</span>
            </button>

            {/* Botão de Upload Manual / Importar Planilha Excel */}
            <label
              htmlFor="estoque-file-input"
              className="p-1 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-md border border-slate-200 cursor-pointer transition-all shrink-0"
              title="Importar planilha EstoqueCD.xlsx manualmente do computador"
            >
              {isProcessing ? (
                <RefreshCw size={11} className="animate-spin text-blue-600" />
              ) : (
                <UploadCloud size={11} />
              )}
              <input
                id="estoque-file-input"
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={onFileUpload}
                disabled={isProcessing}
              />
            </label>
          </div>
        </div>

        {/* Resumo Totalizador Superior (5 cards) */}
        {!isBloqueios ? (
          (() => {
            const capGeral = data.totalCapacidade || 27519
            const armGeral = Math.round(data.totalCubagem)
            const gapGeral = capGeral - armGeral
            const gapFormatted = gapGeral > 0
              ? `+${gapGeral.toLocaleString('pt-BR')}`
              : `${gapGeral.toLocaleString('pt-BR')}`

            return (
              <div className="grid grid-cols-5 gap-1.5 p-1.5 rounded-xl bg-slate-50/80 border border-slate-100 mb-2.5">
                {/* Cubagem Total (Armazenado) */}
                <div className="flex flex-col items-center text-center p-1.5 rounded-lg bg-white border border-slate-100 shadow-2xs">
                  <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 uppercase tracking-tight mb-0.5">
                    <span className="p-0.5 rounded bg-blue-50 text-blue-600">
                      <Boxes size={10} />
                    </span>
                    <span>Cubagem Total</span>
                  </div>
                  <span className="text-sm font-black text-slate-800 leading-tight">
                    {armGeral.toLocaleString('pt-BR')}
                    <span className="text-[9px] font-bold text-slate-500 ml-0.5">m³</span>
                  </span>
                </div>

                {/* Capacidade Meta */}
                <div className="flex flex-col items-center text-center p-1.5 rounded-lg bg-white border border-slate-100 shadow-2xs">
                  <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 uppercase tracking-tight mb-0.5">
                    <span className="p-0.5 rounded bg-sky-50 text-sky-600">
                      <Warehouse size={10} />
                    </span>
                    <span>Capacidade Meta</span>
                  </div>
                  <span className="text-sm font-black text-blue-700 leading-tight">
                    {capGeral.toLocaleString('pt-BR')}
                    <span className="text-[9px] font-bold text-slate-500 ml-0.5">m³</span>
                  </span>
                </div>

                {/* Gap da Diferença (Capacidade - Armazenado) */}
                <div className="flex flex-col items-center text-center p-1.5 rounded-lg bg-white border border-slate-100 shadow-2xs">
                  <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 uppercase tracking-tight mb-0.5">
                    <span className={`p-0.5 rounded ${gapGeral < 0 ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'}`}>
                      <TrendingUp size={10} />
                    </span>
                    <span>Gap / Dif.</span>
                  </div>
                  <span className={`text-sm font-black leading-tight ${gapGeral < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                    {gapFormatted}
                    <span className="text-[9px] font-bold ml-0.5">m³</span>
                  </span>
                </div>

                {/* Ocupação Geral */}
                <div className="flex flex-col items-center text-center p-1.5 rounded-lg bg-white border border-slate-100 shadow-2xs">
                  <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 uppercase tracking-tight mb-0.5">
                    <span className={`p-0.5 rounded ${(data.totalOcupacao || 0) > 100 ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}`}>
                      <PieChart size={10} />
                    </span>
                    <span>Ocupação Geral</span>
                  </div>
                  <span className={`text-sm font-black leading-tight ${(data.totalOcupacao || 0) > 100 ? 'text-amber-600' : 'text-emerald-600'}`}>
                    {(data.totalOcupacao || Math.round((data.totalCubagem / 27519) * 100)).toFixed(1)}%
                  </span>
                </div>

                {/* Valor Total do Estoque */}
                <div
                  className="flex flex-col items-center text-center p-1.5 rounded-lg bg-white border border-slate-100 shadow-2xs cursor-default"
                  title={`Valor Total do Estoque: R$ ${(data.totalValor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                >
                  <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 uppercase tracking-tight mb-0.5">
                    <span className="p-0.5 rounded bg-emerald-50 text-emerald-600">
                      <DollarSign size={10} />
                    </span>
                    <span className="text-emerald-800">Valor TT</span>
                  </div>
                  <span className="text-sm font-black text-emerald-700 font-mono leading-tight">
                    {formatCurrencyCompact(data.totalValor)}
                  </span>
                </div>
              </div>
            )
          })()
        ) : (
          /* Cards Totalizadores de Bloqueios (4 cards balanceados sem Ocorrências) */
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1.5 rounded-xl bg-amber-50/50 border border-amber-100 mb-2.5">
            {/* Cubagem Bloqueada */}
            <div className="flex flex-col items-center text-center p-1.5 rounded-lg bg-white border border-slate-100 shadow-2xs">
              <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 uppercase tracking-tight mb-0.5">
                <span className="p-0.5 rounded bg-amber-50 text-amber-600">
                  <Boxes size={10} />
                </span>
                <span>Cubagem Bloq.</span>
              </div>
              <span className="text-sm font-black text-slate-800 leading-tight">
                {totalGeralBloqueios.cubagem.toLocaleString('pt-BR')}
                <span className="text-[9px] font-bold text-slate-500 ml-0.5">m³</span>
              </span>
            </div>

            {/* Peças Bloqueadas */}
            <div className="flex flex-col items-center text-center p-1.5 rounded-lg bg-white border border-slate-100 shadow-2xs">
              <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 uppercase tracking-tight mb-0.5">
                <span className="p-0.5 rounded bg-blue-50 text-blue-600">
                  <Package size={10} />
                </span>
                <span>Peças Bloq.</span>
              </div>
              <span className="text-sm font-black text-blue-700 leading-tight">
                {totalGeralBloqueios.pecas.toLocaleString('pt-BR')}
              </span>
            </div>

            {/* SKUs Distintos */}
            <div className="flex flex-col items-center text-center p-1.5 rounded-lg bg-white border border-slate-100 shadow-2xs">
              <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 uppercase tracking-tight mb-0.5">
                <span className="p-0.5 rounded bg-indigo-50 text-indigo-600">
                  <Layers size={10} />
                </span>
                <span>SKUs Únicos</span>
              </div>
              <span className="text-sm font-black text-indigo-700 leading-tight">
                {totalGeralBloqueios.skus.toLocaleString('pt-BR')}
              </span>
            </div>

            {/* Valor TT Bloqueado com % do Estoque Total */}
            <div
              className="flex flex-col items-center text-center p-1.5 rounded-lg bg-white border border-slate-100 shadow-2xs cursor-default"
              title={`Valor Bloqueado: R$ ${totalGeralBloqueios.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${baseTotalValor > 0 ? ((totalGeralBloqueios.valor / baseTotalValor) * 100).toFixed(2) : 0}% do Estoque Total)`}
            >
              <div className="flex items-center gap-1 text-[8px] font-bold text-slate-500 uppercase tracking-tight mb-0.5">
                <span className="p-0.5 rounded bg-emerald-50 text-emerald-600">
                  <DollarSign size={10} />
                </span>
                <span className="text-emerald-800">Valor TT Bloq.</span>
              </div>
              <div className="flex items-baseline gap-1">
                <span className="text-sm font-black text-emerald-700 font-mono leading-tight">
                  {formatCurrencyCompact(totalGeralBloqueios.valor)}
                </span>
                <span className="text-[9px] font-bold text-amber-600 bg-amber-50 px-1 py-0.2 rounded border border-amber-200">
                  {baseTotalValor > 0 ? `${((totalGeralBloqueios.valor / baseTotalValor) * 100).toFixed(2)}%` : '0%'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* CONTEÚDO PRINCIPAL: TABELA BOM vs TABELA DE BLOQUEIOS */}
        {!isBloqueios ? (
          <div>
            {/* Cabeçalho das Colunas BOM: Categoria | Armazenado | Capacidade | Diferença | Valor TT | Ocupação */}
            <div className="flex items-center justify-between text-[9px] font-bold text-slate-400 uppercase tracking-wider px-1 pb-1 border-b border-slate-100 mb-1">
              <span>Categoria</span>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="w-14 sm:w-16 text-right">Armazenado</span>
                <span className="w-14 sm:w-16 text-right">Capacidade</span>
                <span className="w-14 sm:w-16 text-right">Diferença</span>
                <span className="w-14 sm:w-16 text-right text-emerald-700">Valor TT</span>
                <span className="w-10 text-right">Ocup.</span>
              </div>
            </div>

            {/* Lista de Categorias BOM */}
            <div className="space-y-1">
              {data.categorias.map(cat => {
                const config = CATEGORY_CONFIG[cat.nome] || {
                  bar: 'bg-blue-600',
                  text: 'text-blue-700',
                  bg: 'bg-blue-50/80',
                  border: 'border-blue-100',
                  icon: <Boxes size={12} className="text-blue-600" />
                }
                const isOverCapacity = cat.ocupacao > 100
                const progressColor = isOverCapacity ? 'bg-rose-500' : 'bg-emerald-500'

                const diff = Math.round(cat.capacidade - cat.cubagem)
                const diffFormatted = diff > 0
                  ? `+${diff.toLocaleString('pt-BR')} m³`
                  : `${diff.toLocaleString('pt-BR')} m³`

                return (
                  <div
                    key={cat.nome}
                    className="group p-1 rounded-lg hover:bg-slate-50/90 transition-colors border border-transparent hover:border-slate-100"
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${config.bg} ${config.border}`}>
                          {config.icon}
                        </span>
                        <span className="font-bold text-slate-700 truncate text-[11px]" title={cat.nome}>
                          {cat.nome}
                        </span>
                      </div>

                      <div className="flex items-baseline gap-1.5 sm:gap-2 shrink-0 text-right font-mono text-[10.5px]">
                        {/* Armazenado */}
                        <span className="w-14 sm:w-16 font-black text-slate-900" title={`Armazenado: ${Math.round(cat.cubagem).toLocaleString('pt-BR')} m³`}>
                          {Math.round(cat.cubagem).toLocaleString('pt-BR')} <span className="text-[8.5px] font-normal text-slate-400">m³</span>
                        </span>

                        {/* Capacidade */}
                        <span className="w-14 sm:w-16 text-slate-500 font-medium" title={`Capacidade: ${cat.capacidade.toLocaleString('pt-BR')} m³`}>
                          {cat.capacidade.toLocaleString('pt-BR')} <span className="text-[8.5px] font-normal text-slate-400">m³</span>
                        </span>

                        {/* Diferença */}
                        <span
                          className={`w-14 sm:w-16 text-[9.5px] font-bold ${diff < 0 ? 'text-rose-600' : 'text-emerald-700'
                            }`}
                          title={diff < 0 ? `Excesso de ${Math.abs(diff).toLocaleString('pt-BR')} m³` : `Saldo disponível de ${diffFormatted}`}
                        >
                          {diffFormatted}
                        </span>

                        {/* Valor TT */}
                        <span
                          className="w-14 sm:w-16 text-[10px] font-bold text-emerald-700"
                          title={cat.valor ? `Valor em Estoque: R$ ${cat.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'Sem valor calculado'}
                        >
                          {formatCurrencyCompact(cat.valor)}
                        </span>

                        {/* Ocupação */}
                        <span
                          className={`w-10 text-[9px] font-bold px-1 py-0.2 rounded text-center ${isOverCapacity
                            ? 'text-rose-600 bg-rose-50 border border-rose-100'
                            : 'text-emerald-700 bg-emerald-50 border border-emerald-100'
                            }`}
                        >
                          {cat.ocupacao.toFixed(0)}%
                        </span>
                      </div>
                    </div>
                    {/* Barra de ocupação */}
                    <div className="w-full h-1 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${progressColor}`}
                        style={{ width: `${Math.min(cat.ocupacao, 100)}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          /* TABELA DE BLOQUEIOS COM SEGMENTAÇÃO DE DIAS E TIPO */
          <div>
            {/* Segmentação Interativa: Faixa de Dias + Tipo de Bloqueio em Linha Única */}
            <div className="flex items-center justify-between gap-1.5 pb-2 mb-2 border-b border-slate-100 overflow-x-auto no-scrollbar">
              {/* Esquerda: Tipo + Botão Meta */}
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-tight mr-0.5 shrink-0">
                  Tipo:
                </span>
                <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0">
                  <button
                    type="button"
                    onClick={() => setBloqueioTipo('TODOS')}
                    className={`px-1.5 py-0.5 text-[9px] font-bold rounded-md transition-all ${bloqueioTipo === 'TODOS'
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    Todos
                  </button>
                  <button
                    type="button"
                    onClick={() => setBloqueioTipo('GERAL')}
                    className={`px-1.5 py-0.5 text-[9px] font-bold rounded-md transition-all ${bloqueioTipo === 'GERAL'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    Blq Geral
                  </button>
                  <button
                    type="button"
                    onClick={() => setBloqueioTipo('QUALIDADE')}
                    className={`px-1.5 py-0.5 text-[9px] font-bold rounded-md transition-all ${bloqueioTipo === 'QUALIDADE'
                      ? 'bg-amber-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                      }`}
                  >
                    Blq Qualidade
                  </button>
                </div>

                {/* Botão para Exibir o Gráfico / Painel de Metas de Qualidade & GPO */}
                <button
                  type="button"
                  onClick={() => setIsQualidadeModalOpen(true)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[9px] font-bold rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white shadow-2xs transition-all cursor-pointer shrink-0"
                  title="Ver Gráfico de Atingimento da Meta de Qualidade e GPO"
                >
                  <Target size={11} className="text-white" />
                  <span>Meta Qualidade</span>
                </button>
              </div>

              {/* Centro: Indicador Executivo Compacto (% Atual de Qualidade e Situação da Meta) */}
              <div
                onClick={() => setIsQualidadeModalOpen(true)}
                className="flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slate-50 hover:bg-slate-100/90 border border-slate-200/90 shadow-2xs cursor-pointer transition-all shrink-0"
                title="Clique para abrir os detalhes da Meta de Qualidade & GPO"
              >
                {/* % Atual de Qualidade */}
                <div className="flex items-center gap-1">
                  <span className="text-[9px] font-bold text-slate-500 uppercase tracking-tight">Qualidade:</span>
                  <span className={`text-[10px] font-black font-mono px-1 py-0.2 rounded border ${qualidadeGpoStats.qualidadeEstoquePct >= 99.95
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : qualidadeGpoStats.qualidadeEstoquePct >= 99.85
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : 'bg-rose-100 text-rose-800 border-rose-300'
                    }`}>
                    {qualidadeGpoStats.qualidadeEstoquePct.toFixed(2)}%
                  </span>
                </div>

                <div className="w-px h-3 bg-slate-300"></div>

                {/* Situação em Relação à Meta de 99,95% */}
                <div className="flex items-center gap-1">
                  <span className="text-[9px] font-bold text-slate-400">Meta:</span>
                  {qualidadeGpoStats.atingiuMeta ? (
                    <span className="text-[9.5px] font-black text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200 flex items-center gap-0.5">
                      <span>✓ Na Meta</span>
                      <span className="text-[8.5px] font-bold text-emerald-600">
                        (Folga: R$ {(Math.abs(qualidadeGpoStats.diferencaParaMeta) / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}k)
                      </span>
                    </span>
                  ) : (
                    <span className="text-[9.5px] font-black text-rose-700 bg-rose-50 px-1 py-0.2 rounded border border-rose-200 flex items-center gap-0.5">
                      <span>Fora da Meta</span>
                      <span className="text-[8.5px] font-black text-rose-800 bg-rose-200/80 px-1 py-0.2 rounded">
                        +{formatCurrencyCompact(qualidadeGpoStats.diferencaParaMeta)}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              {/* Direita: Seletor por Faixa de Dias */}
              <div className="flex items-center gap-0.5 shrink-0">
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-tight mr-0.5 shrink-0">
                  Faixa:
                </span>
                {faixasDisponiveis.map(f => {
                  const isSelected = bloqueioFaixa === f
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => onBloqueioFaixaChange(f)}
                      className={`px-1.5 py-0.5 text-[9px] font-bold rounded-md whitespace-nowrap transition-all border ${isSelected
                        ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                    >
                      {f}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Cabeçalho e Linhas da Tabela de Bloqueios */}
            <div className="overflow-x-auto no-scrollbar">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-slate-200 text-[9.5px] font-bold uppercase tracking-wider text-slate-700 bg-slate-50 select-none whitespace-nowrap">
                    <th className="py-1.5 px-1.5 font-bold">Motivo de Qualidade</th>
                    <th className="py-1.5 px-1.5 text-center font-bold">SKUs</th>
                    <th className="py-1.5 px-1.5 text-center font-bold">Pçs</th>
                    <th className="py-1.5 px-1.5 text-center font-bold">m³</th>
                    {bloqueioFaixa === 'TODOS' ? (
                      <>
                        <th className="py-1.5 px-1.5 text-center font-bold text-emerald-700">0D</th>
                        <th className="py-1.5 px-1.5 text-center font-bold text-emerald-700">7D</th>
                        <th className="py-1.5 px-1.5 text-center font-bold text-amber-700">30D</th>
                        <th className="py-1.5 px-1.5 text-center font-bold text-amber-700">90D</th>
                        <th className="py-1.5 px-1.5 text-center font-bold text-rose-700">120D</th>
                        <th className="py-1.5 px-1.5 text-center font-bold text-rose-800">+120D</th>
                      </>
                    ) : null}
                    <th className="py-1.5 px-1.5 text-center font-bold text-emerald-800">
                      {bloqueioFaixa === 'TODOS' ? 'Valor TT' : `Valor (${bloqueioFaixa})`}
                    </th>
                    <th className="py-1.5 px-1.5 text-center font-bold text-amber-800" title="% sobre o Valor Total Bloqueado">
                      % Bloq.
                    </th>
                    <th className="py-1.5 px-1.5 text-center font-bold text-blue-800" title="% sobre o Valor Total do Estoque">
                      % Est.
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono text-[11px] whitespace-nowrap">
                  {/* Função auxiliar para renderizar cada linha do motivo */}
                  {(() => {
                    const colCount = bloqueioFaixa === 'TODOS' ? 12 : 6

                    const renderRow = (m: EstoqueBloqueioMotivo & { valorExibido: number; isQualidade: boolean }) => {
                      const pctBloq = totalGeralBloqueios.valor > 0
                        ? ((m.valorExibido / totalGeralBloqueios.valor) * 100).toFixed(1)
                        : '0.0'
                      const pctEstoque = baseTotalValor > 0
                        ? ((m.valorExibido / baseTotalValor) * 100).toFixed(2)
                        : '0.00'

                      return (
                        <tr key={m.motivo} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-1.5 px-1.5 font-sans font-medium text-slate-800">
                            <button
                              type="button"
                              onClick={() => handleOpenMotivo(m)}
                              className="text-left font-bold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer tracking-tight text-[11px]"
                              title={`Clique para ver detalhes de ${m.motivo}`}
                            >
                              {m.motivo}
                            </button>
                          </td>
                          <td className="py-1.5 px-1.5 text-center text-slate-700">{m.skus}</td>
                          <td className="py-1.5 px-1.5 text-center text-slate-700">{m.pecas.toLocaleString('pt-BR')}</td>
                          <td className="py-1.5 px-1.5 text-center text-slate-700">{m.cubagem.toFixed(1)}</td>
                          {bloqueioFaixa === 'TODOS' ? (
                            <>
                              <td className="py-1.5 px-1.5 text-center">{getValorFaixaBadge(m.faixas['0 DIAS'], '0D')}</td>
                              <td className="py-1.5 px-1.5 text-center">{getValorFaixaBadge(m.faixas['7 DIAS'], '7D')}</td>
                              <td className="py-1.5 px-1.5 text-center">{getValorFaixaBadge(m.faixas['30 DIAS'], '30D')}</td>
                              <td className="py-1.5 px-1.5 text-center">{getValorFaixaBadge(m.faixas['90 DIAS'], '90D')}</td>
                              <td className="py-1.5 px-1.5 text-center">{getValorFaixaBadge(m.faixas['120 DIAS'], '120D')}</td>
                              <td className="py-1.5 px-1.5 text-center">{getValorFaixaBadge(m.faixas['ACIMA DE 120 DIAS'], '+120D')}</td>
                            </>
                          ) : null}
                          <td className="py-1.5 px-1.5 text-center font-bold">
                            <span className={m.valorExibido >= 100_000 ? 'text-emerald-900 font-black bg-emerald-100/90 px-1.5 py-0.5 rounded border border-emerald-300' : m.valorExibido >= 20_000 ? 'text-emerald-800 font-extrabold bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200' : 'text-emerald-700 font-bold'}>
                              {formatCurrencyCompact(m.valorExibido)}
                            </span>
                          </td>
                          <td className="py-1.5 px-1.5 text-center">
                            <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${Number(pctBloq) >= 20
                              ? 'bg-amber-200 text-amber-950 font-black border-amber-400 shadow-2xs'
                              : Number(pctBloq) >= 5
                                ? 'bg-amber-100 text-amber-900 font-bold border-amber-300'
                                : 'text-amber-700 bg-amber-50 border-amber-200'
                              }`}>
                              {pctBloq}%
                            </span>
                          </td>
                          <td className="py-1.5 px-1.5 text-center">
                            <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${Number(pctEstoque) >= 0.1
                              ? 'bg-blue-200 text-blue-950 font-black border-blue-400 shadow-2xs'
                              : Number(pctEstoque) >= 0.03
                                ? 'bg-blue-100 text-blue-900 font-bold border-blue-300'
                                : 'text-blue-700 bg-blue-50 border-blue-200'
                              }`}>
                              {pctEstoque}%
                            </span>
                          </td>
                        </tr>
                      )
                    }

                    // Se selecionou 'GERAL' ou 'QUALIDADE', renderiza direto
                    if (bloqueioTipo !== 'TODOS') {
                      return motivosFiltrados.map(renderRow)
                    }

                    // Se selecionou 'TODOS', faz o corte com a linha cinza divisória
                    return (
                      <>
                        {/* Grupo 1: Bloqueios Gerais */}
                        {motivosGeral.map(renderRow)}

                        {/* Linha Divisória de Corte Cinza com título do Bloco de Qualidade */}
                        {motivosQualidade.length > 0 && (
                          <tr className="bg-slate-100/90 border-y-2 border-slate-300">
                            <td colSpan={colCount} className="py-1.5 px-2 font-sans font-bold text-slate-700 uppercase tracking-wider text-[9px]">
                              <div className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                                <span>Bloqueios de Qualidade (Falta / DVG / Avarias / CTE / Remanejamento)</span>
                              </div>
                            </td>
                          </tr>
                        )}

                        {/* Grupo 2: Bloqueios de Qualidade (Abaixo da linha cinza) */}
                        {motivosQualidade.map(renderRow)}
                      </>
                    )
                  })()}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50/90 font-bold text-[10.5px] whitespace-nowrap">
                    <td className="py-1.5 px-1.5 font-sans uppercase text-slate-800">
                      Total {bloqueioTipo === 'TODOS' ? 'Geral' : bloqueioTipo === 'GERAL' ? 'Blq Geral' : 'Blq Qualidade'}
                    </td>
                    <td className="py-1.5 px-1.5 text-center font-mono text-slate-800">{totalGeralBloqueios.skus}</td>
                    <td className="py-1.5 px-1.5 text-center font-mono text-slate-800">{totalGeralBloqueios.pecas.toLocaleString('pt-BR')}</td>
                    <td className="py-1.5 px-1.5 text-center font-mono text-slate-800">{totalGeralBloqueios.cubagem.toFixed(1)}</td>
                    {bloqueioFaixa === 'TODOS' && bloqueiosData ? (
                      <>
                        <td className="py-1.5 px-1.5 text-center font-mono text-emerald-700">
                          {formatCurrencyCompact(motivosFiltrados.reduce((acc, m) => acc + (m.faixas['0 DIAS'] || 0), 0))}
                        </td>
                        <td className="py-1.5 px-1.5 text-center font-mono text-emerald-700">
                          {formatCurrencyCompact(motivosFiltrados.reduce((acc, m) => acc + (m.faixas['7 DIAS'] || 0), 0))}
                        </td>
                        <td className="py-1.5 px-1.5 text-center font-mono text-amber-700">
                          {formatCurrencyCompact(motivosFiltrados.reduce((acc, m) => acc + (m.faixas['30 DIAS'] || 0), 0))}
                        </td>
                        <td className="py-1.5 px-1.5 text-center font-mono text-amber-700">
                          {formatCurrencyCompact(motivosFiltrados.reduce((acc, m) => acc + (m.faixas['90 DIAS'] || 0), 0))}
                        </td>
                        <td className="py-1.5 px-1.5 text-center font-mono text-rose-700">
                          {formatCurrencyCompact(motivosFiltrados.reduce((acc, m) => acc + (m.faixas['120 DIAS'] || 0), 0))}
                        </td>
                        <td className="py-1.5 px-1.5 text-center font-mono text-rose-800">
                          {formatCurrencyCompact(motivosFiltrados.reduce((acc, m) => acc + (m.faixas['ACIMA DE 120 DIAS'] || 0), 0))}
                        </td>
                      </>
                    ) : null}
                    <td className="py-1.5 px-1.5 text-center font-mono text-emerald-800 font-black">
                      {formatCurrencyCompact(totalGeralBloqueios.valor)}
                    </td>
                    <td className="py-1.5 px-1.5 text-center font-mono text-amber-800 font-bold">
                      100%
                    </td>
                    <td className="py-1.5 px-1.5 text-center font-mono text-blue-800 font-bold">
                      {baseTotalValor > 0 ? `${((totalGeralBloqueios.valor / baseTotalValor) * 100).toFixed(2)}%` : '0%'}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}
      </div>

      <div className="pt-2 border-t border-slate-100 text-[9.5px] text-slate-400 flex items-center justify-between mt-2">
        <span>
          Filtro ERP:{' '}
          <strong className="text-slate-600 font-semibold">
            {isBloqueios ? `Somente Bloqueados (${bloqueioFaixa})` : 'Somente Status BOM'}
          </strong>
        </span>
        <span>
          {isBloqueios ? `${motivosFiltrados.length} motivos` : `${data.categorias.length} categorias`}
        </span>
      </div>

      {/* Modal de Detalhes do Bloqueio */}
      <BloqueioDetalhesModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        motivoNome={selectedMotivo?.motivo || ''}
        faixaSelecionada={bloqueioFaixa}
        items={selectedMotivo?.items || []}
      />

      {/* Modal de Atingimento da Meta de Qualidade & GPO */}
      {isQualidadeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[96vh] flex flex-col p-3.5 sm:p-5">

            {/* Container Capturável para Print (WhatsApp) */}
            <div ref={qualidadeModalRef} className="bg-white space-y-3 p-1">

              {/* Cabeçalho do Modal */}
              <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shadow-xs">
                    <Target size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900 tracking-tight flex items-center gap-2">
                      <span>Acompanhamento da Meta de Qualidade &amp; GPO</span>
                      <span className="px-2 py-0.5 rounded-full text-[9.5px] font-extrabold bg-blue-100 text-blue-800 border border-blue-200">
                        CD994 MARACANAÚ
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Diretriz de GPO &bull; Classificação por Grupos e Limite Máximo de Bloqueios de Qualidade
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsQualidadeModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                  title="Fechar"
                >
                  <X size={18} />
                </button>
              </div>

              {/* 1. TOPO: 4 CARDS DE GRUPOS DE PERFORMANCE */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                {/* Grupo 1 */}
                <div className={`p-2.5 rounded-xl border text-center transition-all ${qualidadeGpoStats.grupoAtivo === 1
                  ? 'bg-sky-50 border-sky-300 ring-2 ring-sky-400/50 shadow-xs'
                  : 'bg-slate-50/70 border-slate-200/90'
                  }`}>
                  <div className="w-6 h-6 rounded-full bg-sky-100 border border-sky-300 text-sky-700 flex items-center justify-center font-bold text-[11px] mx-auto mb-1">
                    1
                  </div>
                  <h4 className="text-[11px] font-bold text-slate-800 mb-0.5">Grupo de Excelência</h4>
                  <div className="text-xs font-black text-slate-900">Atingir: 99,95%</div>
                  <div className="text-[10px] text-slate-500 mb-1 font-medium">(100% do GPO)</div>
                  <div className="text-[11px] font-bold text-slate-600">
                    {qualidadeGpoStats.atingiuMeta ? (
                      <span className="text-emerald-700 font-bold">✓ Atingido</span>
                    ) : (
                      <span className="text-rose-600 font-bold">
                        Liberar: R$ {formatCurrencyCompact(Math.max(0, qualidadeGpoStats.diferencaParaMeta))}
                      </span>
                    )}
                  </div>
                </div>

                {/* Grupo 2 */}
                <div className={`p-2.5 rounded-xl border text-center transition-all ${qualidadeGpoStats.grupoAtivo === 2
                  ? 'bg-amber-50/80 border-amber-300 ring-2 ring-amber-400/50 shadow-xs'
                  : 'bg-slate-50/70 border-slate-200/90'
                  }`}>
                  <div className="w-6 h-6 rounded-full bg-amber-100 border border-amber-300 text-amber-700 flex items-center justify-center font-bold text-[11px] mx-auto mb-1">
                    2
                  </div>
                  <h4 className="text-[11px] font-bold text-slate-800 mb-0.5">Grupo de Consolidação</h4>
                  <div className="text-xs font-black text-slate-900">Atingir: 99,85%</div>
                  <div className="text-[10px] text-slate-500 mb-1 font-medium">(75% do GPO)</div>
                  <div className="text-[11px] font-bold text-emerald-700">
                    {qualidadeGpoStats.qualidadeEstoquePct >= 99.85 ? '✓ Atingido' : 'Pendente'}
                  </div>
                </div>

                {/* Grupo 3 */}
                <div className={`p-2.5 rounded-xl border text-center transition-all ${qualidadeGpoStats.grupoAtivo === 3
                  ? 'bg-orange-50/80 border-orange-300 ring-2 ring-orange-400/50 shadow-xs'
                  : 'bg-slate-50/70 border-slate-200/90'
                  }`}>
                  <div className="w-6 h-6 rounded-full bg-orange-100 border border-orange-300 text-orange-700 flex items-center justify-center font-bold text-[11px] mx-auto mb-1">
                    3
                  </div>
                  <h4 className="text-[11px] font-bold text-slate-800 mb-0.5">Grupo de Alavancagem</h4>
                  <div className="text-xs font-black text-slate-900">Atingir: 99,80%</div>
                  <div className="text-[10px] text-slate-500 mb-1 font-medium">(50% do GPO)</div>
                  <div className="text-[11px] font-bold text-emerald-700">
                    {qualidadeGpoStats.qualidadeEstoquePct >= 99.80 ? '✓ Atingido' : 'Pendente'}
                  </div>
                </div>

                {/* Grupo 4 - Crítico */}
                <div className={`p-2.5 rounded-xl border text-center transition-all ${qualidadeGpoStats.grupoAtivo === 4
                  ? 'bg-rose-50 border-rose-300 ring-2 ring-rose-400/50 shadow-xs'
                  : 'bg-slate-50/70 border-slate-200/90'
                  }`}>
                  <div className="w-6 h-6 rounded-full bg-rose-100 border border-rose-300 text-rose-700 flex items-center justify-center font-bold text-[11px] mx-auto mb-1">
                    !
                  </div>
                  <h4 className="text-[11px] font-bold text-slate-800 mb-0.5">Grupo Crítico</h4>
                  <div className="text-xs font-black text-rose-700">Abaixo de 99,80%</div>
                  <div className="text-[10px] text-slate-500 mb-1 font-medium">(GPO Zerado)</div>
                  <div className="text-[11px] font-bold text-slate-500">
                    {qualidadeGpoStats.qualidadeEstoquePct < 99.80 ? 'Abaixo do limite' : 'Fora da zona crítica'}
                  </div>
                </div>
              </div>

              {/* 2. LINHA DE 4 INDICADORES CENTRAIS */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                {/* Card 1: Valor Estoque Total */}
                <div className="p-2.5 sm:p-3 rounded-xl bg-white border border-slate-200 shadow-2xs">
                  <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block mb-0.5">
                    Valor Estoque Total
                  </span>
                  <div className="text-xl font-black text-slate-900 tracking-tight leading-tight">
                    R$ {(qualidadeGpoStats.valorEstoqueTotal / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Mi
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">Valor total do inventário ativo</p>
                </div>

                {/* Card 2: Bloqueios Qualidade */}
                <div className="p-2.5 sm:p-3 rounded-xl bg-white border-l-4 border-l-rose-500 border border-slate-200 shadow-2xs">
                  <span className="text-[9.5px] font-bold text-rose-600 uppercase tracking-wider block mb-0.5">
                    Bloqueios Qualidade
                  </span>
                  <div className="text-xl font-black text-rose-600 tracking-tight leading-tight">
                    R$ {(qualidadeGpoStats.valorBloqQualidade / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">Valor retido por qualidade</p>
                </div>

                {/* Card 3: Representação (%) */}
                <div className="p-2.5 sm:p-3 rounded-xl bg-white border-l-4 border-l-amber-500 border border-slate-200 shadow-2xs">
                  <span className="text-[9.5px] font-bold text-amber-600 uppercase tracking-wider block mb-0.5">
                    Representação (%)
                  </span>
                  <div className="text-xl font-black text-amber-600 tracking-tight leading-tight">
                    {qualidadeGpoStats.representacaoPct.toFixed(2)}%
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">% bloqueado sobre o total</p>
                </div>

                {/* Card 4: Qualidade do Estoque */}
                <div className="p-2.5 sm:p-3 rounded-xl bg-white border-l-4 border-l-sky-500 border border-slate-200 shadow-2xs">
                  <span className="text-[9.5px] font-bold text-sky-600 uppercase tracking-wider block mb-0.5">
                    Qualidade do Estoque
                  </span>
                  <div className="text-xl font-black text-sky-600 tracking-tight leading-tight">
                    {qualidadeGpoStats.qualidadeEstoquePct.toFixed(2)}%
                  </div>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    100% - {qualidadeGpoStats.representacaoPct.toFixed(2)}% = {qualidadeGpoStats.qualidadeEstoquePct.toFixed(2)}%
                  </p>
                </div>
              </div>

              {/* 3. CARD INFORMATIVO DO GRUPO VIGENTE */}
              <div className="p-2.5 sm:p-3 rounded-xl border border-sky-200 bg-sky-50/60 flex items-start gap-2.5">
                <div className="p-1.5 rounded-lg bg-white border border-sky-200 text-sky-700 shadow-2xs shrink-0 mt-0.5">
                  <Scale size={16} />
                </div>
                <div>
                  <h4 className="text-xs font-black text-slate-900 tracking-tight">
                    {qualidadeGpoStats.grupoNome}
                  </h4>
                  <p className="text-[11px] font-semibold text-sky-800 mt-0.5">
                    {qualidadeGpoStats.grupoDesc}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    <strong className="text-slate-800">Comportamento:</strong> {qualidadeGpoStats.grupoComportamento}
                  </p>
                </div>
              </div>

              {/* 4. PAINEL DE ATINGIMENTO DA META & RÉGUA DE QUALIDADE */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-white border border-slate-200 shadow-2xs space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <h4 className="text-xs font-bold text-slate-900">
                    Atingimento da Meta de Qualidade (Meta: 99,95%)
                  </h4>
                  <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-black uppercase font-mono ${qualidadeGpoStats.atingiuMeta
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-rose-100 text-rose-800'
                    }`}>
                    {qualidadeGpoStats.atingiuMeta ? 'Dentro da Meta' : 'Fora da Meta'}
                  </span>
                </div>

                {/* 3 Blocos de Resumo da Meta */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-b border-slate-100 pb-3">
                  {/* Teto Bloqueio Permitido */}
                  <div className="border-l-2 border-slate-300 pl-2.5">
                    <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block">
                      Teto Bloqueio Permitido (0,05%)
                    </span>
                    <div className="text-base font-black text-slate-900 mt-0.5 leading-tight">
                      R$ {(qualidadeGpoStats.tetoBloqueioPermitido / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil
                    </div>
                    <span className="text-[9.5px] text-slate-400">Máximo aceitável para atingir a meta</span>
                  </div>

                  {/* Valor Bloqueado Realizado */}
                  <div className="border-l-2 border-slate-300 pl-2.5">
                    <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block">
                      Valor Bloqueado Realizado
                    </span>
                    <div className="text-base font-black text-rose-600 mt-0.5 leading-tight">
                      R$ {(qualidadeGpoStats.valorBloqQualidade / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil
                    </div>
                    <span className="text-[9.5px] text-slate-400">Valor real retido no agrupamento</span>
                  </div>

                  {/* Status do Indicador */}
                  <div className="border-l-2 border-slate-300 pl-2.5">
                    <span className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider block">
                      Status do Indicador
                    </span>
                    <div className={`text-base font-black mt-0.5 leading-tight ${qualidadeGpoStats.atingiuMeta ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {qualidadeGpoStats.atingiuMeta ? 'DENTRO DA META' : 'FORA DA META'}
                    </div>
                    <span className="text-[9.5px] font-bold text-slate-500">
                      {qualidadeGpoStats.atingiuMeta
                        ? `Folga: R$ ${(Math.abs(qualidadeGpoStats.diferencaParaMeta) / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`
                        : `Excesso: +R$ ${(qualidadeGpoStats.diferencaParaMeta / 1_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mil`
                      }
                    </span>
                  </div>
                </div>

                {/* TERMÔMETRO / RÉGUA COM GRADIENTE E MARCADORES */}
                <div className="pt-6 pb-6 px-4">
                  <div className="relative w-full">

                    {/* Marcador do CD 994 (Acima da Barra) */}
                    <div
                      className="absolute -top-11 -translate-x-1/2 flex flex-col items-center transition-all duration-500 z-20 pointer-events-none"
                      style={{ left: `${qualidadeGpoStats.posicaoReguaPct}%` }}
                    >
                      <div className="px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 font-black text-[10px] shadow-xs border border-amber-600/30 whitespace-nowrap text-center leading-tight">
                        <div className="text-[8px] font-bold uppercase tracking-wider text-slate-900">CD994 MARACANAÚ</div>
                        <div className="text-[9.5px] font-black text-slate-950">{qualidadeGpoStats.qualidadeEstoquePct.toFixed(2)}%</div>
                      </div>
                      <div className="w-5 h-5 rounded-full border-2 border-white bg-slate-800 text-white flex items-center justify-center text-[8px] font-black shadow-xs mt-0.5">
                        <User size={10} />
                      </div>
                    </div>

                    {/* Marcador da Meta: 99,95% (Bandeira) */}
                    <div
                      className="absolute -top-6 -translate-x-1/2 flex flex-col items-center z-10 pointer-events-none"
                      style={{ left: `${qualidadeGpoStats.metaReguaPct}%` }}
                    >
                      <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-400 text-slate-800 font-black text-[9px] shadow-2xs whitespace-nowrap">
                        <Flag size={9} className="text-slate-800" />
                        <span>META: 99,95%</span>
                      </div>
                      <div className="w-0.5 h-8 bg-slate-900"></div>
                    </div>

                    {/* BARRA HORIZONTAL COM GRADIENTE */}
                    <div className="w-full h-6 rounded-full shadow-inner bg-gradient-to-r from-rose-500 via-amber-400 via-yellow-400 to-emerald-500 p-0.5 flex items-center justify-between px-3 text-[9.5px] font-black text-white select-none">
                      <span className="drop-shadow-xs">99,50%</span>
                      <span className="drop-shadow-xs">100,00%</span>
                    </div>

                    {/* Marcador do Total (Abaixo da Barra) */}
                    <div
                      className="absolute -bottom-6 -translate-x-1/2 flex flex-col items-center z-20 pointer-events-none"
                      style={{ left: `${qualidadeGpoStats.posicaoReguaPct}%` }}
                    >
                      <div className="w-1.5 h-1.5 bg-slate-900 rotate-45 -mb-1"></div>
                      <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900 text-white font-black text-[9.5px] shadow-md whitespace-nowrap">
                        <User size={10} className="text-slate-300" />
                        <span>TOTAL: {qualidadeGpoStats.qualidadeEstoquePct.toFixed(2)}%</span>
                      </div>
                    </div>

                  </div>
                </div>

              </div>
            </div>

            {/* Rodapé de Ações com Botão de Copiar Imagem WhatsApp e Fechar Painel */}
            <div className="pt-2.5 mt-2 border-t border-slate-100 flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-400 truncate">
                * Indicador reflete exclusivamente o inventário retido por motivos de qualidade técnica/operacional.
              </span>

              <div className="flex items-center gap-2 shrink-0">
                {/* Botão Copiar Imagem para WhatsApp */}
                <button
                  type="button"
                  onClick={handleCopyQualidadePrint}
                  disabled={isCopyingPrint}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer ${copyFeedback
                    ? 'bg-emerald-600 text-white ring-2 ring-emerald-400/50'
                    : isCopyingPrint
                      ? 'bg-slate-200 text-slate-500 cursor-wait'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95'
                    }`}
                  title="Capturar imagem deste painel para colar (Ctrl+V) diretamente no WhatsApp"
                >
                  {copyFeedback ? (
                    <>
                      <Check size={14} className="animate-in zoom-in" />
                      <span>✓ Copiado para o WhatsApp!</span>
                    </>
                  ) : isCopyingPrint ? (
                    <>
                      <RefreshCw size={13} className="animate-spin" />
                      <span>Capturando...</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} />
                      <span>Copiar Imagem (WhatsApp)</span>
                    </>
                  )}
                </button>

                {/* Botão Fechar Painel */}
                <button
                  type="button"
                  onClick={() => setIsQualidadeModalOpen(false)}
                  className="px-4 py-1.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-xs transition-colors cursor-pointer"
                >
                  Fechar Painel
                </button>
              </div>
            </div>

          </div>
        </div>
      )}
    </Card>
  )
}

const TurnoChart: React.FC = () => {
  const W = 300, H = 200, padL = 28, padB = 26, padT = 18
  const maxY = 600
  const innerW = W - padL - 6
  const innerH = H - padB - padT
  const y = (v: number) => padT + innerH - (v / maxY) * innerH
  const step = innerW / turnoData.length
  const bw = step * 0.3
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto">
      {[0, 200, 400, 600].map(t => (
        <g key={t}>
          <line x1={padL} x2={W - 6} y1={y(t)} y2={y(t)} stroke="#e2e8f0" strokeDasharray="3 3" />
          <text x={padL - 5} y={y(t) + 3} fontSize="9" textAnchor="end" fill="#94a3b8">{t}</text>
        </g>
      ))}
      {turnoData.map((d, i) => {
        const cx = padL + step * i + step / 2
        return (
          <g key={d.turno}>
            <rect x={cx - bw - 1} y={y(d.realizado)} width={bw} height={y(0) - y(d.realizado)} rx="2" fill="#3b82f6" />
            <rect x={cx + 1} y={y(d.meta)} width={bw} height={y(0) - y(d.meta)} rx="2" fill="#cbd5e1" />
            <text x={cx - bw / 2 - 1} y={y(d.realizado) - 4} fontSize="9" textAnchor="middle" fontWeight="700" fill="#1e293b">{d.realizado}</text>
            <text x={cx + bw / 2 + 1} y={y(d.meta) - 4} fontSize="9" textAnchor="middle" fill="#64748b">{d.meta}</text>
            <text x={cx} y={H - 8} fontSize="9" textAnchor="middle" fill="#475569">{d.turno}</text>
          </g>
        )
      })}
    </svg>
  )
}

const Legend: React.FC<{ items: { label: string; color: string; line?: boolean; dashed?: boolean }[]; size?: 'sm' | 'md' }> = ({ items, size = 'sm' }) => (
  <div className={`flex flex-wrap items-center gap-3.5 ${size === 'md' ? 'text-xs text-slate-700 font-semibold' : 'text-[11px] text-slate-500'}`}>
    {items.map(it => (
      <span key={it.label} className="flex items-center gap-1.5 whitespace-nowrap">
        {it.line ? (
          <span
            className={`inline-block ${size === 'md' ? 'w-5 h-1' : 'w-4 h-0.5'} rounded-full`}
            style={{
              background: it.dashed ? undefined : it.color,
              borderTop: it.dashed ? `${size === 'md' ? '2.5px' : '2px'} dashed ${it.color}` : undefined
            }}
          />
        ) : (
          <span className={`inline-block ${size === 'md' ? 'w-3.5 h-3.5 rounded' : 'w-2.5 h-2.5 rounded-sm'} shrink-0 shadow-2xs`} style={{ background: it.color }} />
        )}
        <span className={size === 'md' ? 'font-bold text-slate-700' : ''}>{it.label}</span>
      </span>
    ))}
  </div>
)

const Donut: React.FC<{ value: number }> = ({ value }) => {
  const r = 38, c = 2 * Math.PI * r
  return (
    <svg viewBox="0 0 100 100" className="w-24 h-24">
      <circle cx="50" cy="50" r={r} fill="none" stroke="#e2e8f0" strokeWidth="10" />
      <circle cx="50" cy="50" r={r} fill="none" stroke="#16a34a" strokeWidth="10" strokeLinecap="round"
        strokeDasharray={`${(value / 100) * c} ${c}`} transform="rotate(-90 50 50)" />
      <text x="50" y="56" textAnchor="middle" fontSize="18" fontWeight="800" fill="#0f172a">{value}%</text>
    </svg>
  )
}

export const DashboardPage: React.FC = () => {
  // Estado integrado para dados do NS SAÍDA
  const [saidaData, setSaidaData] = useState<{
    value: string
    micro: string
    rodo: string
    courrie: string
    diario: string
    mensal: string
    dates: {
      micro: string
      rodo: string
      courrie: string
      diario: string
      mensal: string
    }
    lastDay: string
  }>({
    value: '99,8%',
    micro: '100%',
    rodo: '100%',
    courrie: '100%',
    diario: '100%',
    mensal: '99,8%',
    dates: {
      micro: '30/out',
      rodo: '30/out',
      courrie: '29/out',
      diario: '30/out',
      mensal: '30/out'
    },
    lastDay: '30/out'
  })

  // Estado integrado para dados do NS FULL (Fulfillment)
  const [fullData, setFullData] = useState<{
    value: string
    diario: string
    mensal: string
    dates: {
      diario: string
      mensal: string
    }
    lastDay: string
  }>({
    value: '94,75%',
    diario: '90,91%',
    mensal: '94,75%',
    dates: {
      diario: '30/out',
      mensal: '30/out'
    },
    lastDay: '30/out'
  })

  // Estado integrado para dados de ATENDIMENTO (Gestão CX)
  const [atendimentoData, setAtendimentoData] = useState<{
    recDiario: string
    recMes: string
    backlog: string
    chamados: string
    npsLojas: string
  }>({
    recDiario: '1,61%',
    recMes: '1,38%',
    backlog: '8',
    chamados: '83',
    npsLojas: '81,2%'
  })

  // Estado integrado para dados do NS CLIENTE
  const [clienteData, setClienteData] = useState<{
    value: string
    micro: string
    rodo: string
    courrie: string
    diario: string
    mensal: string
    dates: {
      micro: string
      rodo: string
      courrie: string
      diario: string
      mensal: string
    }
    lastDay: string
  }>({
    value: '95,92%',
    micro: '96,77%',
    rodo: '89,47%',
    courrie: '97,67%',
    diario: '96,50%',
    mensal: '95,92%',
    dates: {
      micro: '30/out',
      rodo: '08/out',
      courrie: '08/out',
      diario: '30/out',
      mensal: '30/out'
    },
    lastDay: '30/out'
  })

  // Dados ao vivo do NS 1P Eclusa Tableau (CD 994) — alimentam o card NS Saída
  const [nsEclusaSaidaData, setNsEclusaSaidaData] = useState<{
    value: string
    micro: string
    rodo: string
    courrie: string
    diario: string
    mensal: string
    dates: {
      micro: string
      rodo: string
      courrie: string
      diario: string
      mensal: string
    }
    lastDay: string
  } | null>(null)

  useEffect(() => {
    let active = true
    const fmtPctBr = (v?: number | null) =>
      v !== null && v !== undefined && Number.isFinite(v)
        ? `${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
        : '-'
    const monthsShort = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
    const toShortBr = (br?: string) => {
      const m = String(br || '').match(/^(\d{2})\/(\d{2})/)
      if (!m) return ''
      const mi = Math.max(0, Math.min(11, Number(m[2]) - 1))
      return `${m[1]}/${monthsShort[mi]}`
    }

    fetchNsEclusaTableauManifest(false)
      .then(man => {
        if (!active || !man || !man.total_pedidos) return
        const micro = man.modais.find(m => m.modal === 'MICRO')
        const cour = man.modais.find(m => m.modal === 'COURIER')
        const rodo = man.modais.find(m => m.modal === 'RODO')
        const dtLabel = toShortBr(man.source_updated_at || man.diario_data) || 'mês'
        setNsEclusaSaidaData({
          value: fmtPctBr(man.ns_pct),
          micro: fmtPctBr(micro?.ns_pct),
          courrie: fmtPctBr(cour?.ns_pct),
          rodo: fmtPctBr(rodo?.ns_pct),
          diario: fmtPctBr(man.diario_ns_pct ?? man.ns_pct),
          mensal: fmtPctBr(man.ns_pct),
          dates: {
            micro: dtLabel,
            courrie: dtLabel,
            rodo: dtLabel,
            diario: toShortBr(man.diario_data) || dtLabel,
            mensal: dtLabel,
          },
          lastDay: dtLabel,
        })
      })
      .catch(() => {})

    return () => { active = false }
  }, [])

  // Dados ao vivo do NS 1P Tableau (CD 994, mês vigente) — alimentam o card NS Cliente
  const [ns1pClienteData, setNs1pClienteData] = useState<{
    value: string
    micro: string
    rodo: string
    courrie: string
    diario: string
    mensal: string
    dates: {
      micro: string
      rodo: string
      courrie: string
      diario: string
      mensal: string
    }
    lastDay: string
  } | null>(null)

  useEffect(() => {
    let active = true
    const fmtPctBr = (ok: number, total: number) =>
      total > 0
        ? `${((ok / total) * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
        : '-'
    const monthsShort = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
    const toShortBr = (br: string) => {
      const m = String(br || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
      if (!m) return ''
      const mi = Math.max(0, Math.min(11, Number(m[2]) - 1))
      return `${m[1]}/${monthsShort[mi]}`
    }

    fetchNs1pTableauDataset(false)
      .then(ds => {
        if (!active || !ds || !Array.isArray(ds.rows) || ds.rows.length === 0) return
        const now = new Date()
        const curMonth = String(now.getMonth() + 1).padStart(2, '0')
        const curYear = String(now.getFullYear())
        const curSuffix = `/${curMonth}/${curYear}`

        const rows994 = ds.rows.filter(r => r.cd === '994' && String(r.dataPrevista || '').endsWith(curSuffix))
        if (rows994.length === 0) return

        let tot = 0, ok = 0
        let microTot = 0, microOk = 0
        let courTot = 0, courOk = 0
        let rodoTot = 0, rodoOk = 0
        let latestKey = 0, latestBr = ''
        let latestMicroKey = 0, latestMicroBr = ''
        let latestCourKey = 0, latestCourBr = ''
        let latestRodoKey = 0, latestRodoBr = ''

        for (const r of rows994) {
          const q = Number(r.qtd || 0)
          if (q <= 0) continue
          const isOk = isStatusNoPrazo(r.status)
          tot += q
          if (isOk) ok += q

          const mBr = String(r.dataPrevista || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
          const dKey = mBr ? Number(`${mBr[3]}${mBr[2]}${mBr[1]}`) : 0
          if (dKey > latestKey) {
            latestKey = dKey
            latestBr = r.dataPrevista
          }

          const mod = String(r.modal || '').toUpperCase()
          if (mod.includes('MICRO')) {
            microTot += q
            if (isOk) microOk += q
            if (dKey > latestMicroKey) { latestMicroKey = dKey; latestMicroBr = r.dataPrevista }
          } else if (mod.includes('COURIER')) {
            courTot += q
            if (isOk) courOk += q
            if (dKey > latestCourKey) { latestCourKey = dKey; latestCourBr = r.dataPrevista }
          } else if (mod.includes('RODO')) {
            rodoTot += q
            if (isOk) rodoOk += q
            if (dKey > latestRodoKey) { latestRodoKey = dKey; latestRodoBr = r.dataPrevista }
          }
        }

        let dayTot = 0, dayOk = 0
        if (latestBr) {
          for (const r of rows994) {
            if (r.dataPrevista !== latestBr) continue
            const q = Number(r.qtd || 0)
            if (q <= 0) continue
            dayTot += q
            if (isStatusNoPrazo(r.status)) dayOk += q
          }
        }

        const srcShort = toShortBr(String(ds.manifest?.source_updated_at || '').split(' ')[0])
        const shortMensal = srcShort || toShortBr(latestBr) || 'mês'
        const mainVal = fmtPctBr(ok, tot)

        setNs1pClienteData({
          value: mainVal,
          micro: fmtPctBr(microOk, microTot),
          courrie: fmtPctBr(courOk, courTot),
          rodo: fmtPctBr(rodoOk, rodoTot),
          diario: fmtPctBr(dayOk, dayTot),
          mensal: mainVal,
          dates: {
            micro: toShortBr(latestMicroBr) || shortMensal,
            courrie: toShortBr(latestCourBr) || shortMensal,
            rodo: toShortBr(latestRodoBr) || shortMensal,
            diario: toShortBr(latestBr) || shortMensal,
            mensal: shortMensal,
          },
          lastDay: shortMensal,
        })
      })
      .catch(() => {})

    return () => { active = false }
  }, [])

  // Estado integrado para dados do NS RLE
  const [rleData, setRleData] = useState<{
    value: string
    diario: string
    mensal: string
    dates: {
      diario: string
      mensal: string
    }
    lastDay: string
  }>({
    value: '98,29%',
    diario: '100%',
    mensal: '98,29%',
    dates: {
      diario: '30/out',
      mensal: '30/out'
    },
    lastDay: '30/out'
  })

  // Estado de segmentação e dados de Acompanhamento Diário para o Gráfico de Performance
  const [chartMetric, setChartMetric] = useState<'cubagem' | 'pecas' | 'pedidos'>('cubagem')
  const [chartAderenciaData, setChartAderenciaData] = useState<AderenciaDataState | null>(() => {
    // 1. Tenta carregar do cache local do mês atual (Novembro/2026)
    try {
      const now = new Date()
      const cachedCur = localStorage.getItem(`magalog_pmt_aderencia_994_${now.getFullYear()}_${(now.getMonth() + 1).toString().padStart(2, '0')}`)
      if (cachedCur) return JSON.parse(cachedCur)
    } catch { }
    // Padrão imediato idêntico ao mês ativo (Novembro/2026) para evitar qualquer flicker/salto ao alternar de aba
    return (initialAderenciaNov || initialAderenciaOct) as unknown as AderenciaDataState
  })
  const [chartPmtMatrix, setChartPmtMatrix] = useState<PmtDailyMatrixResponse | null>(() => {
    // 1. Tenta carregar do cache local da matriz PMT do mês atual
    try {
      const now = new Date()
      const cachedMatrix = localStorage.getItem(`magalog_pmt_daily_matrix_994_${now.getFullYear()}_${(now.getMonth() + 1).toString().padStart(2, '0')}_modal`)
      if (cachedMatrix) return JSON.parse(cachedMatrix)
    } catch { }
    // Padrão imediato idêntico à matriz PMT de Novembro/2026
    return (initialNovMatrix || initialOctMatrix) as unknown as PmtDailyMatrixResponse
  })

  // Estado do Filtro de Calendário para o Gráfico de Performance Operacional
  const [chartPreset, setChartPreset] = useState<'7d' | '15d' | 'mes' | 'custom'>('7d')
  const [chartStartDate, setChartStartDate] = useState<string>(() => {
    const now = new Date()
    const curYear = now.getFullYear()
    const curMonth = now.getMonth() + 1
    const todayNum = now.getDate()
    const totalDaysInMonth = new Date(curYear, curMonth, 0).getDate()
    const effectiveDay = Math.min(Math.max(todayNum, 1), totalDaysInMonth)
    const startDay = effectiveDay <= 7 ? 1 : Math.max(1, effectiveDay - 6)
    return `${curYear}-${curMonth.toString().padStart(2, '0')}-${startDay.toString().padStart(2, '0')}`
  })
  const [chartEndDate, setChartEndDate] = useState<string>(() => {
    const now = new Date()
    const curYear = now.getFullYear()
    const curMonth = now.getMonth() + 1
    const todayNum = now.getDate()
    const totalDaysInMonth = new Date(curYear, curMonth, 0).getDate()
    const effectiveDay = Math.min(Math.max(todayNum, 1), totalDaysInMonth)
    const startDay = effectiveDay <= 7 ? 1 : Math.max(1, effectiveDay - 6)
    const endDay = Math.min(startDay + 6, totalDaysInMonth)
    return `${curYear}-${curMonth.toString().padStart(2, '0')}-${endDay.toString().padStart(2, '0')}`
  })

  // Presets rápidos de calendário (7D, 15D, Mês)
  const applyChartPreset = (preset: '7d' | '15d' | 'mes') => {
    setChartPreset(preset)
    const now = new Date()
    const curYear = now.getFullYear()
    const curMonth = now.getMonth() + 1
    const todayNum = now.getDate()
    const totalDaysInMonth = new Date(curYear, curMonth, 0).getDate()
    const effectiveDay = Math.min(Math.max(todayNum, 1), totalDaysInMonth)

    let sDay = 1
    let eDay = effectiveDay

    if (preset === '7d') {
      sDay = effectiveDay <= 7 ? 1 : Math.max(1, effectiveDay - 6)
      eDay = Math.min(sDay + 6, totalDaysInMonth)
    } else if (preset === '15d') {
      sDay = effectiveDay <= 15 ? 1 : Math.max(1, effectiveDay - 14)
      eDay = Math.min(sDay + 14, totalDaysInMonth)
    } else if (preset === 'mes') {
      sDay = 1
      eDay = totalDaysInMonth
    }

    setChartStartDate(`${curYear}-${curMonth.toString().padStart(2, '0')}-${sDay.toString().padStart(2, '0')}`)
    setChartEndDate(`${curYear}-${curMonth.toString().padStart(2, '0')}-${eDay.toString().padStart(2, '0')}`)
  }

  const parsedStart = useMemo(() => {
    if (!chartStartDate) return new Date()
    const parts = chartStartDate.split('-')
    if (parts.length === 3) return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
    return new Date()
  }, [chartStartDate])

  const parsedEnd = useMemo(() => {
    if (!chartEndDate) return new Date()
    const parts = chartEndDate.split('-')
    if (parts.length === 3) return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
    return new Date()
  }, [chartEndDate])

  const chartYear = parsedEnd.getFullYear()
  const chartMonth = parsedEnd.getMonth() + 1

  // Carrega dados de Aderência e Matriz PMT para alimentar o gráfico
  useEffect(() => {
    let isMounted = true
    const loadChartData = async () => {
      try {
        const [cloudAderencia, cloudPmt] = await Promise.all([
          getAderenciaData(chartYear, chartMonth, '994').catch(() => null),
          getPmtDailyMatrixFromSupabase(chartYear, chartMonth, '994', 'modal').catch(() => null)
        ])

        if (!isMounted) return

        if (cloudAderencia) {
          setChartAderenciaData(cloudAderencia)
        } else if (chartYear === 2026 && chartMonth === 11) {
          setChartAderenciaData(initialAderenciaNov as unknown as AderenciaDataState)
        } else if (chartYear === 2026 && chartMonth === 10) {
          setChartAderenciaData(initialAderenciaOct as unknown as AderenciaDataState)
        }

        if (cloudPmt && cloudPmt.days && cloudPmt.days.length > 0) {
          setChartPmtMatrix(cloudPmt)
        } else if (chartYear === 2026 && chartMonth === 11) {
          setChartPmtMatrix(initialNovMatrix as unknown as PmtDailyMatrixResponse)
        } else if (chartYear === 2026 && chartMonth === 10) {
          setChartPmtMatrix(initialOctMatrix as unknown as PmtDailyMatrixResponse)
        }
      } catch (err) {
        console.warn('Erro ao carregar dados de aderência e PMT para o gráfico:', err)
      }
    }
    loadChartData()
    return () => { isMounted = false }
  }, [chartYear, chartMonth])

  // Calcula a janela dinâmica filtrada pelo calendário para o gráfico
  const performanceDaysData = useMemo<OperationalPerformanceDay[]>(() => {
    const now = new Date()
    const curYear = chartAderenciaData?.ano || chartYear
    const curMonth = chartAderenciaData?.mes || chartMonth
    const todayNum = now.getDate()
    const weekdayLetters = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

    const liberadoTotals = (chartAderenciaData?.liberado?.totals as any)?.[chartMetric] || {}
    const faturadoTotals = (chartAderenciaData?.faturado?.totals as any)?.[chartMetric] || {}
    const capacidadeMap = (chartAderenciaData?.capacidade as any)?.[chartMetric] || {}
    const pmtTotalsMap = (chartPmtMatrix?.totals as any)?.[chartMetric] || {}

    // Padrão de capacidade por dia útil
    const defaultCap = chartMetric === 'cubagem' ? 1000 : chartMetric === 'pedidos' ? 2800 : 10000

    const result: OperationalPerformanceDay[] = []

    const startDt = new Date(parsedStart.getFullYear(), parsedStart.getMonth(), parsedStart.getDate())
    const endDt = new Date(parsedEnd.getFullYear(), parsedEnd.getMonth(), parsedEnd.getDate())

    let curr = new Date(startDt)
    let count = 0
    while (curr <= endDt && count < 62) {
      count++
      const cYear = curr.getFullYear()
      const cMonth = curr.getMonth() + 1
      const dayNum = curr.getDate()
      const dayStr = dayNum.toString().padStart(2, '0')
      const isSunday = curr.getDay() === 0
      const isToday = dayNum === todayNum && cMonth === (now.getMonth() + 1) && cYear === now.getFullYear()
      const wLabel = weekdayLetters[curr.getDay()]
      const dateLabel = `${dayStr}/${cMonth.toString().padStart(2, '0')}`

      const rawFat = (cYear === curYear && cMonth === curMonth) ? (faturadoTotals[dayStr] ?? faturadoTotals[dayNum.toString()]) : 0
      const fatVal = rawFat !== undefined ? Math.round(rawFat) : 0

      const rawLib = (cYear === curYear && cMonth === curMonth) ? (liberadoTotals[dayStr] ?? liberadoTotals[dayNum.toString()]) : 0
      const libVal = rawLib !== undefined ? Math.round(rawLib) : 0

      const rawCap = (cYear === curYear && cMonth === curMonth) ? (capacidadeMap[dayStr] ?? capacidadeMap[dayNum.toString()]) : (isSunday ? 0 : defaultCap)
      const capVal = rawCap !== undefined ? Math.round(rawCap) : (isSunday ? 0 : defaultCap)

      const rawPmt = (cYear === curYear && cMonth === curMonth) ? (pmtTotalsMap[dayStr] ?? pmtTotalsMap[dayNum.toString()]) : 0
      const pmtVal = rawPmt !== undefined ? Math.round(rawPmt) : 0

      result.push({
        dayStr,
        label: wLabel,
        date: dateLabel,
        isToday,
        faturado: fatVal,
        liberado: libVal,
        capacidade: capVal,
        pmtPlanejado: pmtVal
      })

      curr.setDate(curr.getDate() + 1)
    }

    return result
  }, [chartAderenciaData, chartPmtMatrix, chartMetric, parsedStart, parsedEnd, chartYear, chartMonth])

  // Estado do Relatório de Estoque por Categoria (EstoqueCD.xlsx) com filtro de DS_AREA_ERP (BOM vs BLOQUEADOS)
  const [estoqueFilterStatus, setEstoqueFilterStatus] = useState<'BOM' | 'BLOQUEADOS'>('BOM')
  const [bloqueioFaixa, setBloqueioFaixa] = useState<string>('TODOS')

  const sanitizeEstoqueData = useCallback((data: any) => {
    if (!data) return data
    const raw = initialEstoqueCategoria as any
    if (data.bomOnly && (!data.bomOnly.totalValor || data.bomOnly.totalValor === 0)) {
      if (raw?.bomOnly?.totalValor) {
        data.bomOnly.totalValor = raw.bomOnly.totalValor
        if (Array.isArray(data.bomOnly.categorias) && Array.isArray(raw.bomOnly.categorias)) {
          const rawMap = new Map(raw.bomOnly.categorias.map((c: any) => [c.nome, c.valor]))
          data.bomOnly.categorias.forEach((c: any) => {
            if (!c.valor || c.valor === 0) c.valor = rawMap.get(c.nome) || 0
          })
        }
      }
    }
    if (data.todos && (!data.todos.totalValor || data.todos.totalValor === 0)) {
      if (raw?.todos?.totalValor) {
        data.todos.totalValor = raw.todos.totalValor
        if (Array.isArray(data.todos.categorias) && Array.isArray(raw.todos.categorias)) {
          const rawMap = new Map(raw.todos.categorias.map((c: any) => [c.nome, c.valor]))
          data.todos.categorias.forEach((c: any) => {
            if (!c.valor || c.valor === 0) c.valor = rawMap.get(c.nome) || 0
          })
        }
      }
    }
    return data
  }, [])

  const [estoqueBaseSummary, setEstoqueBaseSummary] = useState<{
    bomOnly: EstoqueSummaryData
    todos: EstoqueSummaryData
    bloqueios?: EstoqueBloqueiosData
  }>(() => {
    const raw = initialEstoqueCategoria as any

    try {
      const cached = localStorage.getItem('magalog_estoque_categoria_summary_v2')
      if (cached) {
        const parsed = JSON.parse(cached)
        if (parsed?.bomOnly && parsed?.todos) {
          if (parsed.bomOnly && (!parsed.bomOnly.totalValor || parsed.bomOnly.totalValor === 0)) {
            if (raw?.bomOnly?.totalValor) {
              parsed.bomOnly.totalValor = raw.bomOnly.totalValor
              if (Array.isArray(parsed.bomOnly.categorias) && Array.isArray(raw.bomOnly.categorias)) {
                const rawMap = new Map(raw.bomOnly.categorias.map((c: any) => [c.nome, c.valor]))
                parsed.bomOnly.categorias.forEach((c: any) => {
                  if (!c.valor || c.valor === 0) c.valor = rawMap.get(c.nome) || 0
                })
              }
            }
          }
          if (parsed.todos && (!parsed.todos.totalValor || parsed.todos.totalValor === 0)) {
            if (raw?.todos?.totalValor) {
              parsed.todos.totalValor = raw.todos.totalValor
              if (Array.isArray(parsed.todos.categorias) && Array.isArray(raw.todos.categorias)) {
                const rawMap = new Map(raw.todos.categorias.map((c: any) => [c.nome, c.valor]))
                parsed.todos.categorias.forEach((c: any) => {
                  if (!c.valor || c.valor === 0) c.valor = rawMap.get(c.nome) || 0
                })
              }
            }
          }
          return parsed
        }
      }
    } catch { }

    if (raw?.bomOnly && raw?.todos) {
      return { bomOnly: raw.bomOnly, todos: raw.todos, bloqueios: raw.bloqueios }
    }
    // Fallback caso seja estrutura antiga
    const defaultData: EstoqueSummaryData = {
      updatedAt: new Date().toISOString(),
      totalCubagem: raw?.totalCubagem || 31526.16,
      totalCapacidade: 27519,
      totalOcupacao: 114.6,
      totalPecas: raw?.totalPecas || 358609,
      totalValor: raw?.totalValor || 147355461.73,
      totalLinhas: raw?.totalLinhas || 12729,
      categorias: raw?.categorias || []
    }
    return { bomOnly: defaultData, todos: defaultData, bloqueios: raw?.bloqueios }
  })
  const [isProcessingEstoque, setIsProcessingEstoque] = useState(false)
  const [isEstoqueSyncModalOpen, setIsEstoqueSyncModalOpen] = useState(false)
  const [isSyncingEstoque, setIsSyncingEstoque] = useState(false)
  const [estoqueSyncStatus, setEstoqueSyncStatus] = useState<EstoqueSyncStatus>({ status: 'idle' })

  const handleSyncEstoqueWis = async () => {
    setIsEstoqueSyncModalOpen(true)
    setIsSyncingEstoque(true)
    setEstoqueSyncStatus({
      status: 'running',
      step: 'starting',
      progress: 10,
      message: 'Conectando ao banco de dados Oracle WIS (ODBC)...'
    })

    const res = await triggerEstoqueWisSync()
    if (!res.success) {
      setIsSyncingEstoque(false)
      setEstoqueSyncStatus({
        status: 'error',
        step: 'failed',
        progress: 0,
        message: res.message || 'Falha ao registrar comando no Supabase.'
      })
      return
    }

    // Polling do progresso
    const pollInterval = window.setInterval(async () => {
      try {
        const current = await getEstoqueSyncStatus()
        setEstoqueSyncStatus(current)

        if (current.status === 'success') {
          window.clearInterval(pollInterval)
          setIsSyncingEstoque(false)
          // Recarrega os dados de estoque do Supabase
          const { data } = await supabase
            .from('performance_metrics')
            .select('value')
            .eq('cell_key', 'estoque_categoria_summary')
            .maybeSingle()
          if (data?.value) {
            const parsed = JSON.parse(data.value)
            if (parsed?.bomOnly && parsed?.todos) {
              const sanitized = sanitizeEstoqueData(parsed)
              setEstoqueBaseSummary(sanitized)
              localStorage.setItem('magalog_estoque_categoria_summary_v2', JSON.stringify(sanitized))
            }
          }
          // Fechar modal automaticamente após sucesso
          window.setTimeout(() => {
            setIsEstoqueSyncModalOpen(false)
          }, 1200)
        } else if (current.status === 'error' || current.status === 'warning') {
          window.clearInterval(pollInterval)
          setIsSyncingEstoque(false)
        }
      } catch { }
    }, 1500)
  }

  // Carregar dados de Estoque por Categoria do Supabase automaticamente (tempo real e ao abrir)
  useEffect(() => {
    let isMounted = true
    const fetchEstoqueFromSupabase = async () => {
      try {
        const { data, error } = await supabase
          .from('performance_metrics')
          .select('value, updated_at')
          .eq('cell_key', 'estoque_categoria_summary')
          .maybeSingle()

        if (!error && data?.value && isMounted) {
          const parsed = JSON.parse(data.value)
          if (parsed?.bomOnly && parsed?.todos) {
            const sanitized = sanitizeEstoqueData(parsed)
            setEstoqueBaseSummary(sanitized)
            localStorage.setItem('magalog_estoque_categoria_summary_v2', JSON.stringify(sanitized))
          }
        }
      } catch (err) {
        console.warn('Erro ao carregar estoque_categoria_summary do Supabase:', err)
      }
    }

    fetchEstoqueFromSupabase()

    // Ouvir atualizações de estoque em tempo real
    const channel = supabase
      .channel('realtime_estoque_summary')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'performance_metrics',
          filter: 'cell_key=eq.estoque_categoria_summary'
        },
        payload => {
          try {
            const raw = (payload.new as any)?.value
            if (raw) {
              const parsed = JSON.parse(raw)
              if (parsed?.bomOnly && parsed?.todos) {
                const sanitized = sanitizeEstoqueData(parsed)
                setEstoqueBaseSummary(sanitized)
                localStorage.setItem('magalog_estoque_categoria_summary_v2', JSON.stringify(sanitized))
              }
            }
          } catch { }
        }
      )
      .subscribe()

    return () => {
      isMounted = false
      supabase.removeChannel(channel)
    }
  }, [])

  // Dados ativos conforme o filtro selecionado (BOM vs BLOQUEADOS)
  const activeEstoqueData: EstoqueSummaryData = useMemo(() => {
    const isBloq = estoqueFilterStatus === 'BLOQUEADOS'
    if (isBloq && estoqueBaseSummary.bloqueios) {
      const b = estoqueBaseSummary.bloqueios
      return {
        updatedAt: estoqueBaseSummary.bomOnly?.updatedAt || new Date().toISOString(),
        totalCubagem: b.totalCubagem,
        totalCapacidade: 0,
        totalOcupacao: 0,
        totalPecas: b.totalPecas,
        totalValor: b.totalValor,
        totalLinhas: b.totalLinhas,
        categorias: [],
        bloqueios: b
      }
    }
    const active = estoqueBaseSummary.bomOnly
    const totalCapacidade = 27519
    const totalOcupacao = totalCapacidade > 0 ? (active.totalCubagem / totalCapacidade) * 100 : 0
    return {
      ...active,
      totalCapacidade,
      totalOcupacao,
      bloqueios: estoqueBaseSummary.bloqueios
    }
  }, [estoqueBaseSummary, estoqueFilterStatus])

  // Função para processar arquivo EstoqueCD.xlsx no frontend calculando BOM e TODOS e cruzando valores com base_valores
  const handleEstoqueUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setIsProcessingEstoque(true)
    try {
      const arrayBuffer = await file.arrayBuffer()
      const wb = XLSX.read(arrayBuffer, { type: 'array' })
      const firstSheet = wb.Sheets[wb.SheetNames[0]]
      const rows: any[] = XLSX.utils.sheet_to_json(firstSheet)

      // 1. Identificar todos os códigos master e volumes
      const masterCodesSet = new Set<string>()
      const volMap = new Map<string, number>()

      rows.forEach(r => {
        const cod = String(r.CODIGO || '').trim()
        const master = String(r.COD_GEMCO || cod.split('/')[0]).trim()
        if (master) {
          masterCodesSet.add(master)
        }

        const ds = String(r.DS_ITEM || '')
        const mVol = ds.match(/VOL:?\s*(\d+)\s*\/\s*(\d+)/i)
        let totalVols = 1
        if (mVol) totalVols = parseInt(mVol[2], 10) || 1
        if (cod.includes('/')) {
          const suff = parseInt(cod.split('/')[1], 10)
          if (suff && suff > totalVols) totalVols = suff
        }
        const cur = volMap.get(master) || 1
        if (totalVols > cur) volMap.set(master, totalVols)
      })

      // 2. Buscar valores na tabela base_valores do Supabase em lotes
      const costMap = new Map<string, number>()
      const masterList = Array.from(masterCodesSet)
      const batchSize = 500
      const fetchBatches: string[][] = []
      for (let i = 0; i < masterList.length; i += batchSize) {
        fetchBatches.push(masterList.slice(i, i + batchSize))
      }

      try {
        const batchResults = await Promise.all(
          fetchBatches.map(batch =>
            supabase
              .from('base_valores')
              .select('codigo, custo_inv')
              .in('codigo', batch)
          )
        )
        batchResults.forEach(res => {
          if (res.data) {
            res.data.forEach(item => {
              costMap.set(String(item.codigo).trim(), Number(item.custo_inv) || 0)
            })
          }
        })
      } catch (errFetch) {
        console.warn('Não foi possível consultar base_valores no Supabase:', errFetch)
      }

      const buildSummary = (onlyBom: boolean): EstoqueSummaryData => {
        const catTotals: Record<string, { cubagem: number; pecas: number; itens: number; valor: number }> = {}
        let totalCub = 0
        let totalQtd = 0
        let totalVal = 0
        let countLines = 0

        rows.forEach(r => {
          const area = String(r.DS_AREA_ERP || '').trim().toUpperCase()
          if (onlyBom && area !== 'BOM') return

          countLines++
          const classeItem = String(r.CLASSE_ITEM || '').trim()
          const categoria = CLASSE_ITEM_MAPPING[classeItem] || 'Diversos'
          const cub = Number(r.CUB_TOTAL) || 0
          const qnts = Number(r.QNTS) || 0

          const cod = String(r.CODIGO || '').trim()
          const master = String(r.COD_GEMCO || cod.split('/')[0]).trim()
          const custoMaster = costMap.get(master) || 0
          const numVols = volMap.get(master) || 1
          const itemValor = (custoMaster / numVols) * qnts

          if (!catTotals[categoria]) {
            catTotals[categoria] = { cubagem: 0, pecas: 0, itens: 0, valor: 0 }
          }
          catTotals[categoria].cubagem += cub
          catTotals[categoria].pecas += qnts
          catTotals[categoria].itens += 1
          catTotals[categoria].valor += itemValor

          totalCub += cub
          totalQtd += qnts
          totalVal += itemValor
        })

        const totalCapacidade = 27519
        const categorias: EstoqueCategoriaItem[] = Object.entries(catTotals).map(([nome, val]) => {
          const cap = CAPACIDADE_CATEGORIAS[nome] || 0
          const cub = Math.round(val.cubagem * 100) / 100
          const ocupacao = cap > 0 ? (cub / cap) * 100 : 0
          return {
            nome,
            cubagem: cub,
            capacidade: cap,
            ocupacao: Math.round(ocupacao * 10) / 10,
            pecas: val.pecas,
            itens: val.itens,
            valor: Math.round(val.valor * 100) / 100,
            percentual: totalCub > 0 ? Math.round((cub / totalCub) * 1000) / 10 : 0
          }
        }).sort((a, b) => b.cubagem - a.cubagem)

        return {
          updatedAt: new Date().toISOString(),
          totalCubagem: Math.round(totalCub * 100) / 100,
          totalCapacidade,
          totalOcupacao: totalCapacidade > 0 ? Math.round((totalCub / totalCapacidade) * 1000) / 10 : 0,
          totalPecas: totalQtd,
          totalValor: Math.round(totalVal * 100) / 100,
          totalLinhas: countLines,
          categorias
        }
      }

      const buildBloqueios = (): EstoqueBloqueiosData => {
        const bloqRows = rows.filter(r => String(r.DS_AREA_ERP || '').trim().toUpperCase() === 'BLOQUEADO')
        const motivosMap: Record<string, {
          motivo: string
          skusSet: Set<string>
          pecas: number
          cubagem: number
          valorTotal: number
          faixas: {
            '0 DIAS': number
            '7 DIAS': number
            '30 DIAS': number
            '90 DIAS': number
            '120 DIAS': number
            'ACIMA DE 120 DIAS': number
          }
          itemsMap: Record<string, EstoqueBloqueioItemDetalhe>
        }> = {}

        let totalPecas = 0
        let totalCubagem = 0
        let totalValor = 0
        const allSkusSet = new Set<string>()
        const totalFaixas = {
          '0 DIAS': 0,
          '7 DIAS': 0,
          '30 DIAS': 0,
          '90 DIAS': 0,
          '120 DIAS': 0,
          'ACIMA DE 120 DIAS': 0
        }

        const getFaixa = (dias: number) => {
          if (dias === 0) return '0 DIAS'
          if (dias <= 7) return '7 DIAS'
          if (dias <= 30) return '30 DIAS'
          if (dias <= 90) return '90 DIAS'
          if (dias <= 120) return '120 DIAS'
          return 'ACIMA DE 120 DIAS'
        }

        bloqRows.forEach(r => {
          const rawMotivo = String(r.AREA_ARMEZENAGEM || 'OUTROS').trim()
          const motivo = rawMotivo.replace(/^\d+\s*-\s*/, '').trim()
          const cod = String(r.CODIGO || '').trim()
          const master = String(r.COD_GEMCO || cod.split('/')[0]).trim()
          const qnts = Number(r.QNTS) || 0
          const cub = Number(r.CUB_TOTAL) || 0
          const dias = Number(r.DIAS_ARMAZENAGEM) || 0
          const faixa = getFaixa(dias)

          const custoMaster = costMap.get(master) || 0
          const numVols = volMap.get(master) || 1
          const itemValor = (custoMaster / numVols) * qnts

          allSkusSet.add(master)
          totalPecas += qnts
          totalCubagem += cub
          totalValor += itemValor
            ; (totalFaixas as any)[faixa] += itemValor

          if (!motivosMap[motivo]) {
            motivosMap[motivo] = {
              motivo,
              skusSet: new Set(),
              pecas: 0,
              cubagem: 0,
              valorTotal: 0,
              faixas: {
                '0 DIAS': 0,
                '7 DIAS': 0,
                '30 DIAS': 0,
                '90 DIAS': 0,
                '120 DIAS': 0,
                'ACIMA DE 120 DIAS': 0
              },
              itemsMap: {}
            }
          }
          const m = motivosMap[motivo]
          m.skusSet.add(master)
          m.pecas += qnts
          m.cubagem += cub
          m.valorTotal += itemValor
            ; (m.faixas as any)[faixa] += itemValor

          if (master) {
            if (!m.itemsMap[master]) {
              m.itemsMap[master] = {
                empresa: String(r.EMPRESA || '1994 - CD994-MARACANAU'),
                sku: master,
                descricao: String(r.DS_ITEM || ''),
                linha: String(r.DS_LINHA || ''),
                classe: String(r.CLASSE_ITEM || ''),
                endereco: String(r.END3 || ''),
                diasBloq: dias,
                pecas: 0,
                cubagem: 0,
                valorTotal: 0
              }
            }
            const it = m.itemsMap[master]
            it.pecas += qnts
            it.cubagem += cub
            it.valorTotal += itemValor
            if (dias > it.diasBloq) it.diasBloq = dias
          }
        })

        const motivos: EstoqueBloqueioMotivo[] = Object.values(motivosMap).map(m => ({
          motivo: m.motivo,
          skus: m.skusSet.size,
          pecas: m.pecas,
          cubagem: Math.round(m.cubagem * 100) / 100,
          valorTotal: Math.round(m.valorTotal * 100) / 100,
          faixas: {
            '0 DIAS': Math.round(m.faixas['0 DIAS'] * 100) / 100,
            '7 DIAS': Math.round(m.faixas['7 DIAS'] * 100) / 100,
            '30 DIAS': Math.round(m.faixas['30 DIAS'] * 100) / 100,
            '90 DIAS': Math.round(m.faixas['90 DIAS'] * 100) / 100,
            '120 DIAS': Math.round(m.faixas['120 DIAS'] * 100) / 100,
            'ACIMA DE 120 DIAS': Math.round(m.faixas['ACIMA DE 120 DIAS'] * 100) / 100
          },
          items: Object.values(m.itemsMap).map(it => ({
            ...it,
            cubagem: Math.round(it.cubagem * 1000) / 1000,
            valorTotal: Math.round(it.valorTotal * 100) / 100
          })).sort((a, b) => b.valorTotal - a.valorTotal)
        })).sort((a, b) => b.valorTotal - a.valorTotal)

        return {
          totalLinhas: bloqRows.length,
          totalSkus: allSkusSet.size,
          totalPecas,
          totalCubagem: Math.round(totalCubagem * 100) / 100,
          totalValor: Math.round(totalValor * 100) / 100,
          totalFaixas: {
            '0 DIAS': Math.round(totalFaixas['0 DIAS'] * 100) / 100,
            '7 DIAS': Math.round(totalFaixas['7 DIAS'] * 100) / 100,
            '30 DIAS': Math.round(totalFaixas['30 DIAS'] * 100) / 100,
            '90 DIAS': Math.round(totalFaixas['90 DIAS'] * 100) / 100,
            '120 DIAS': Math.round(totalFaixas['120 DIAS'] * 100) / 100,
            'ACIMA DE 120 DIAS': Math.round(totalFaixas['ACIMA DE 120 DIAS'] * 100) / 100
          },
          motivos
        }
      }

      const newBaseSummary = {
        bomOnly: buildSummary(true),
        todos: buildSummary(false),
        bloqueios: buildBloqueios()
      }

      setEstoqueBaseSummary(newBaseSummary)
      try {
        localStorage.setItem('magalog_estoque_categoria_summary_v2', JSON.stringify(newBaseSummary))
      } catch { }

      // Grava no Supabase para sincronizar entre todos os usuários (chave única oficial)
      try {
        await supabase.from('performance_metrics').upsert({
          cell_key: 'estoque_categoria_summary',
          value: JSON.stringify(newBaseSummary),
          updated_at: new Date().toISOString()
        }, { onConflict: 'cell_key' })
      } catch { }
    } catch (err) {
      console.error('Erro ao processar planilha de estoque:', err)
      alert('Erro ao processar EstoqueCD.xlsx. Verifique as colunas da planilha.')
    } finally {
      setIsProcessingEstoque(false)
      e.target.value = ''
    }
  }

  // Estado integrado para Banco de Horas (Total Crédito e Total Débito com indicador de evolução vs. dia anterior)
  const [bankHoursStats, setBankHoursStats] = useState<{
    totalCredito: string
    totalDebito: string
    colabCredito: number
    colabDebito: number
    creditoTrend: 'up' | 'down' | 'neutral'
    debitoTrend: 'up' | 'down' | 'neutral'
    creditoDiff: string
    debitoDiff: string
    dataAnteriorComparada: string
  }>({
    totalCredito: '+1773:31h',
    totalDebito: '-925:00h',
    colabCredito: 107,
    colabDebito: 78,
    creditoTrend: 'up',
    debitoTrend: 'down',
    creditoDiff: '+12:45h',
    debitoDiff: '-08:30h',
    dataAnteriorComparada: 'vs. dia anterior'
  })

  // Sincroniza dados do Banco de Horas a partir do Cache ou Planilha
  useEffect(() => {
    const parseTimeToDecimal = (timeStr: string): number => {
      if (!timeStr) return 0
      const clean = timeStr.trim().replace(/^"/, '').replace(/"$/, '')
      const parts = clean.split(':').map(Number)
      if (parts.some(isNaN)) return 0
      return (parts[0] || 0) + ((parts[1] || 0) / 60) + ((parts[2] || 0) / 3600)
    }

    const parseDateBR = (dateStr: string): number => {
      if (!dateStr) return 0
      const parts = dateStr.split('/').map(Number)
      if (parts.length < 3) return 0
      const [dia, mes, ano] = parts
      return new Date(ano || 2026, (mes || 1) - 1, dia || 1).getTime()
    }

    const formatDecimalToHours = (decimal: number, forceMinus = false): string => {
      const abs = Math.abs(decimal)
      const h = Math.floor(abs)
      const m = Math.round((abs - h) * 60)
      const sign = forceMinus ? '-' : (decimal < 0 ? '-' : '+')
      return `${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}h`
    }

    const calculateStats = (records: any[]) => {
      if (!records || records.length === 0) return

      // Pega data mais recente por colaborador (active snapshot consolidado)
      const latestDateByEmp = new Map<string, string>()
      const sorted = [...records].sort((a, b) => parseDateBR(a.data) - parseDateBR(b.data))
      sorted.forEach(item => {
        const key = `${item.id}-${item.contratado}`
        latestDateByEmp.set(key, item.data)
      })

      const snapshot = records.filter(item => {
        const key = `${item.id}-${item.contratado}`
        return latestDateByEmp.get(key) === item.data
      })

      let sumCredito = 0
      let sumDebito = 0

      // Mapeamento por colaborador
      const empMap = new Map<string, { credito: number; debito: number }>()

      snapshot.forEach(item => {
        const tipoNorm = String(item.tipo || '').toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim()
        const horas = typeof item.horasAbsolutas === 'number' ? item.horasAbsolutas : parseTimeToDecimal(item.qtdHoras)
        const key = `${item.id}-${item.contratado}`
        const emp = empMap.get(key) || { credito: 0, debito: 0 }

        if (tipoNorm.includes('credito')) {
          sumCredito += horas
          emp.credito += horas
        } else if (tipoNorm.includes('debito')) {
          sumDebito += horas
          emp.debito += horas
        }
        empMap.set(key, emp)
      })

      let countCredito = 0
      let countDebito = 0
      empMap.forEach(e => {
        const saldo = e.credito - e.debito
        if (saldo > 0) countCredito++
        if (saldo < 0) countDebito++
      })

      // Cálculo de evolução (comparando a data mais recente com a anterior)
      const uniqueDates = Array.from(new Set(records.map(r => r.data).filter(Boolean))).sort((a, b) => parseDateBR(b) - parseDateBR(a))
      let creditoTrend: 'up' | 'down' | 'neutral' = 'up'
      let debitoTrend: 'up' | 'down' | 'neutral' = 'down'
      let creditoDiff = ''
      let debitoDiff = ''

      let dataAnteriorComparada = 'vs. dia anterior'
      if (uniqueDates.length >= 2) {
        const latestDate = uniqueDates[0]
        const previousDate = uniqueDates[1]
        dataAnteriorComparada = `vs. ${previousDate}`

        const latestRecords = records.filter(r => r.data === latestDate)
        const prevRecords = records.filter(r => r.data === previousDate)

        const getTotals = (recs: any[]) => {
          let c = 0
          let d = 0
          recs.forEach(r => {
            const t = String(r.tipo || '').toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim()
            const h = typeof r.horasAbsolutas === 'number' ? r.horasAbsolutas : parseTimeToDecimal(r.qtdHoras)
            if (t.includes('credito')) c += h
            if (t.includes('debito')) d += h
          })
          return { c, d }
        }

        const curr = getTotals(latestRecords)
        const prev = getTotals(prevRecords)

        const diffC = curr.c - prev.c
        const diffD = curr.d - prev.d

        if (diffC > 0.05) {
          creditoTrend = 'up'
          creditoDiff = `+${formatDecimalToHours(diffC).replace('+', '')}`
        } else if (diffC < -0.05) {
          creditoTrend = 'down'
          creditoDiff = formatDecimalToHours(diffC)
        } else {
          creditoTrend = 'neutral'
          creditoDiff = 'Estável'
        }

        if (diffD > 0.05) {
          debitoTrend = 'up'
          debitoDiff = `+${formatDecimalToHours(diffD).replace('+', '')}`
        } else if (diffD < -0.05) {
          debitoTrend = 'down'
          debitoDiff = formatDecimalToHours(diffD)
        } else {
          debitoTrend = 'neutral'
          debitoDiff = 'Estável'
        }
      }

      setBankHoursStats({
        totalCredito: formatDecimalToHours(sumCredito),
        totalDebito: formatDecimalToHours(sumDebito, true),
        colabCredito: countCredito || 107,
        colabDebito: countDebito || 78,
        creditoTrend,
        debitoTrend,
        creditoDiff: creditoDiff || '+12:45h',
        debitoDiff: debitoDiff || '-08:30h',
        dataAnteriorComparada
      })
    }

    // 1. Tenta carregar do cache local
    try {
      const cached = localStorage.getItem('magalog_bank_hours_cache')
      if (cached) {
        calculateStats(JSON.parse(cached))
      }
    } catch { }

    // 2. Busca do Google Sheets se necessário
    const fetchSheet = async () => {
      try {
        const url = 'https://docs.google.com/spreadsheets/d/1rOqQq0CvzT2LNIvHB6zWmgtmbK7rDU3idyI7rbf_j5g/gviz/tq?tqx=out:csv&gid=0'
        const res = await fetch(url)
        if (res.ok) {
          const csvText = await res.text()
          if (!csvText.includes('<!DOCTYPE html>')) {
            const lines = csvText.split('\n')
            const records: any[] = []
            for (let i = 1; i < lines.length; i++) {
              const line = lines[i]
              if (!line.trim()) continue
              const regex = /(?:,|\n|^)("(?:(?:"")*[^"]*)*"|[^",\n]*|(?:\n|$))/g
              const matches: string[] = []
              let m: RegExpExecArray | null
              while ((m = regex.exec(line)) !== null) {
                let val = m[1] || ''
                if (val.startsWith('"') && val.endsWith('"')) {
                  val = val.substring(1, val.length - 1).replace(/""/g, '"')
                }
                matches.push(val.trim())
                if (m.index === regex.lastIndex) regex.lastIndex++
              }
              if (matches.length >= 7) {
                const tipo = matches[5] || ''
                const qtdHoras = matches[6] || '00:00'
                records.push({
                  data: matches[0] || '',
                  id: matches[1] || '',
                  contratado: matches[2] || '',
                  cargo: matches[3] || '',
                  centroDeCusto: matches[4] || '',
                  tipo,
                  qtdHoras,
                  horasAbsolutas: parseTimeToDecimal(qtdHoras)
                })
              }
            }
            if (records.length > 0) {
              calculateStats(records)
            }
          }
        }
      } catch { }
    }

    fetchSheet()
  }, [])

  // Carrega e sincroniza dados reais de NS Saída e Fulfillment do Supabase e LocalStorage
  useEffect(() => {
    const MONTH_ORDER: Record<string, number> = {
      jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6,
      jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12
    }

    // Função universal para encontrar o último valor cronológico lançado
    const getLastValidValueChronological = (prefix: string, fallback: string, metricsMap: Record<string, string>): { val: string; dayPart: string } => {
      const items: { dayPart: string; val: string; score: number }[] = []

      Object.keys(metricsMap).forEach(k => {
        if (k.startsWith(prefix)) {
          const val = metricsMap[k]?.trim()
          if (val && val !== '-' && val !== '') {
            const dayPart = k.replace(prefix, '')
            const m = dayPart.match(/^(\d+)\/([a-z]{3})$/i)
            if (m) {
              const day = parseInt(m[1], 10)
              const mon = m[2].toLowerCase()
              const score = (MONTH_ORDER[mon] || 0) * 100 + day
              items.push({ dayPart, val, score })
            } else {
              const num = parseInt(dayPart.replace(/[^0-9]/g, ''), 10) || 0
              items.push({ dayPart, val, score: num })
            }
          }
        }
      })

      if (items.length === 0) return { val: fallback, dayPart: '' }

      items.sort((a, b) => a.score - b.score)
      const last = items[items.length - 1]
      return { val: last.val, dayPart: last.dayPart }
    }

    const processFullMetrics = (metricsMap: Record<string, string>) => {
      const diarioObj = getLastValidValueChronological('fulfillment_full_diario_', '90,91%', metricsMap)
      const mensalObj = getLastValidValueChronological('fulfillment_full_mensal_', '94,75%', metricsMap)

      const mainVal = mensalObj.val !== '-' ? mensalObj.val : (diarioObj.val !== '-' ? diarioObj.val : '94,75%')

      setFullData({
        value: mainVal,
        diario: diarioObj.val,
        mensal: mensalObj.val,
        dates: {
          diario: diarioObj.dayPart || '30/out',
          mensal: mensalObj.dayPart || '30/out'
        },
        lastDay: mensalObj.dayPart || diarioObj.dayPart || '30/out'
      })
    }

    const processSaidaMetrics = (metricsMap: Record<string, string>) => {
      const microObj = getLastValidValueChronological('ns_saida_eclusa_micro_', '100%', metricsMap)
      const rodoObj = getLastValidValueChronological('ns_saida_eclusa_rodo_', '100%', metricsMap)
      const courrieObj = getLastValidValueChronological('ns_saida_eclusa_courrie_', '100%', metricsMap)
      const diarioObj = getLastValidValueChronological('ns_saida_eclusa_eclusa_diario_', '100%', metricsMap)
      const mensalObj = getLastValidValueChronological('ns_saida_eclusa_eclusa_mensal_', '99,8%', metricsMap)

      const mainVal = mensalObj.val !== '-' ? mensalObj.val : (diarioObj.val !== '-' ? diarioObj.val : '99,8%')

      setSaidaData({
        value: mainVal,
        micro: microObj.val,
        rodo: rodoObj.val,
        courrie: courrieObj.val,
        diario: diarioObj.val,
        mensal: mensalObj.val,
        dates: {
          micro: microObj.dayPart || '30/out',
          rodo: rodoObj.dayPart || '30/out',
          courrie: courrieObj.dayPart || '29/out',
          diario: diarioObj.dayPart || '30/out',
          mensal: mensalObj.dayPart || '30/out'
        },
        lastDay: mensalObj.dayPart || '30/out'
      })
    }

    const processClienteMetrics = (metricsMap: Record<string, string>) => {
      const microObj = getLastValidValueChronological('ns_cliente_micro_', '96,77%', metricsMap)
      const rodoObj = getLastValidValueChronological('ns_cliente_rodo_', '89,47%', metricsMap)
      const courrieObj = getLastValidValueChronological('ns_cliente_courrie_', '97,67%', metricsMap)
      const diarioObj = getLastValidValueChronological('ns_cliente_ns_diario_', '96,50%', metricsMap)
      const mensalObj = getLastValidValueChronological('ns_cliente_ns_mensal_', '95,92%', metricsMap)

      const mainVal = mensalObj.val !== '-' ? mensalObj.val : (diarioObj.val !== '-' ? diarioObj.val : '95,92%')

      setClienteData({
        value: mainVal,
        micro: microObj.val,
        rodo: rodoObj.val,
        courrie: courrieObj.val,
        diario: diarioObj.val,
        mensal: mensalObj.val,
        dates: {
          micro: microObj.dayPart || '30/out',
          rodo: rodoObj.dayPart || '08/out',
          courrie: courrieObj.dayPart || '08/out',
          diario: diarioObj.dayPart || '30/out',
          mensal: mensalObj.dayPart || '30/out'
        },
        lastDay: mensalObj.dayPart || '30/out'
      })
    }

    const processAtendimentoMetrics = (metricsMap: Record<string, string>) => {
      setAtendimentoData({
        recDiario: getLastValidValueChronological('gestao_cx_rec_diario_', '1,61%', metricsMap).val,
        recMes: getLastValidValueChronological('gestao_cx_rec_mes_', '1,38%', metricsMap).val,
        backlog: getLastValidValueChronological('gestao_cx_backlog_zendesk_', '8', metricsMap).val,
        chamados: getLastValidValueChronological('gestao_cx_chamados_loja_', '83', metricsMap).val,
        npsLojas: getLastValidValueChronological('gestao_cx_nps_lojas_', '81,2%', metricsMap).val
      })
    }

    const processRleMetrics = (metricsMap: Record<string, string>) => {
      const diarioObj = getLastValidValueChronological('ns_rle_rle_diario_', '100%', metricsMap)
      const mensalObj = getLastValidValueChronological('ns_rle_rle_mensal_', '98,29%', metricsMap)
      const mainVal = mensalObj.val !== '-' ? mensalObj.val : (diarioObj.val !== '-' ? diarioObj.val : '98,29%')

      setRleData({
        value: mainVal,
        diario: diarioObj.val,
        mensal: mensalObj.val,
        dates: {
          diario: diarioObj.dayPart || '30/out',
          mensal: mensalObj.dayPart || '30/out'
        },
        lastDay: mensalObj.dayPart || '30/out'
      })
    }

    // 1. Tenta carregar do LocalStorage imediatamente
    try {
      const local = localStorage.getItem('magalog_performance_data')
      if (local) {
        const parsed = JSON.parse(local)
        processFullMetrics(parsed)
        processSaidaMetrics(parsed)
        processClienteMetrics(parsed)
        processAtendimentoMetrics(parsed)
        processRleMetrics(parsed)
      }
    } catch { }

    // 2. Busca do Supabase
    const loadFromSupabase = async () => {
      try {
        const { data: dbRows, error } = await supabase
          .from('performance_metrics')
          .select('cell_key, value')
          .or('cell_key.like.fulfillment_%,cell_key.like.ns_saida_eclusa_%,cell_key.like.ns_cliente_%,cell_key.like.gestao_cx_%,cell_key.like.ns_rle_%')

        if (!error && dbRows && dbRows.length > 0) {
          const map: Record<string, string> = {}
          dbRows.forEach(r => {
            map[r.cell_key] = r.value
          })
          processFullMetrics(map)
          processSaidaMetrics(map)
          processClienteMetrics(map)
          processAtendimentoMetrics(map)
          processRleMetrics(map)
        }
      } catch (err) {
        console.warn('Erro ao carregar métricas do Supabase:', err)
      }
    }

    loadFromSupabase()

    // 3. Inscrição em tempo real para refletir lançamentos instantaneamente
    const channel = supabase
      .channel('dashboard_metrics_changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'performance_metrics' },
        (payload: any) => {
          const key = payload.new?.cell_key
          if (key && (key.startsWith('fulfillment_') || key.startsWith('ns_saida_eclusa_') || key.startsWith('ns_cliente_') || key.startsWith('gestao_cx_') || key.startsWith('ns_rle_'))) {
            loadFromSupabase()
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  // Estado de Recebimento PMT integrado
  const [recebimentoData, setRecebimentoData] = useState<RecebimentoItem[]>(() => {
    try {
      const saved = localStorage.getItem('magalog_pmt_recebimento_data')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
    } catch { }
    return SAMPLE_RECEBIMENTO_DATA
  })

  // Lista de datas disponíveis no PMT Recebimento (ordenadas de forma decrescente)
  const recebimentoDatasDisponiveis = useMemo(() => {
    const set = new Set<string>()
    recebimentoData.forEach(d => {
      const dt = (d.data || '').trim()
      if (dt && dt !== 'SEM DATA') set.add(dt)
    })
    return Array.from(set).sort((a, b) => {
      const [d1, m1, y1] = a.split('/').map(Number)
      const [d2, m2, y2] = b.split('/').map(Number)
      const dateA = new Date(y1 || 2026, (m1 || 1) - 1, d1 || 1).getTime()
      const dateB = new Date(y2 || 2026, (m2 || 1) - 1, d2 || 1).getTime()
      return dateB - dateA // mais recentes primeiro
    })
  }, [recebimentoData])

  // Data selecionada no filtro de recebimento (padrão: data mais recente ou 'TODOS')
  const [selectedRecebimentoData, setSelectedRecebimentoData] = useState<string>('')

  // Define a data atual (hoje) se existir nas datas disponíveis; caso contrário, a mais recente
  useEffect(() => {
    if (recebimentoDatasDisponiveis.length > 0 && !selectedRecebimentoData) {
      const today = new Date()
      const d = String(today.getDate()).padStart(2, '0')
      const m = String(today.getMonth() + 1).padStart(2, '0')
      const y = today.getFullYear()
      const todayStr = `${d}/${m}/${y}`

      if (recebimentoDatasDisponiveis.includes(todayStr)) {
        setSelectedRecebimentoData(todayStr)
      } else {
        setSelectedRecebimentoData(recebimentoDatasDisponiveis[0])
      }
    }
  }, [recebimentoDatasDisponiveis, selectedRecebimentoData])

  // Carrega e sincroniza automaticamente dados de recebimento (do Google Sheets se disponível)
  useEffect(() => {
    let isMounted = true
    const loadRecebimento = async () => {
      try {
        const res = await fetch(CSV_URL)
        if (res.ok) {
          const csvText = await res.text()
          if (!csvText.includes('<!DOCTYPE html>') && !csvText.includes('accounts.google.com')) {
            const parsedItems = parseRecebimentoRows(csvText)
            if (isMounted && parsedItems.length > 0) {
              setRecebimentoData(parsedItems)
              localStorage.setItem('magalog_pmt_recebimento_data', JSON.stringify(parsedItems))
            }
          }
        }
      } catch {
        // Usa o estado padrão/localStorage
      }
    }
    loadRecebimento()
    return () => { isMounted = false }
  }, [])

  // Métricas agregadas do PMT Recebimento filtradas pelo dia selecionado
  const pmtRecebimentoStats = useMemo(() => {
    const rawList = recebimentoData || []
    const list = selectedRecebimentoData && selectedRecebimentoData !== 'TODOS'
      ? rawList.filter(r => (r.data || '').trim() === selectedRecebimentoData)
      : rawList

    const totalAgendas = list.length
    const finalizadas = list.filter(r => (r.statusGeral || '').toUpperCase() === 'FINALIZADA').length
    const emAndamento = list.filter(r => {
      const st = (r.statusGeral || '').toUpperCase()
      return st === 'EM ANDAMENTO' || st === 'AGUARDANDO DESCARGA'
    }).length
    const diaSeguinte = list.filter(r => {
      const st = (r.statusGeral || '').toUpperCase()
      return st.includes('DIA SEGUINTE')
    }).length
    const devolvidas = list.filter(r => {
      const st = (r.statusGeral || '').toUpperCase()
      return st.includes('DEVOLVIDA')
    }).length
    const noShow = list.filter(r => (r.statusGeral || '').toUpperCase() === 'NO SHOW').length
    const outrasPendentes = Math.max(0, totalAgendas - finalizadas - emAndamento - diaSeguinte - devolvidas - noShow)

    const chegaram = list.filter(r => (r.portaria || '').toLowerCase().includes('chegou') && !(r.portaria || '').toLowerCase().includes('não')).length
    const naoChegaram = totalAgendas - chegaram
    const taxaChegada = totalAgendas > 0 ? ((chegaram / totalAgendas) * 100).toFixed(0) : '0'

    const totalVolume = list.reduce((acc, r) => acc + (Number(r.volume) || 0), 0)
    const volumeDescarregado = list
      .filter(r => (r.statusGeral || '').toUpperCase() === 'FINALIZADA')
      .reduce((acc, r) => acc + (Number(r.volume) || 0), 0)

    const totalCubagem = list.reduce((acc, r) => acc + (Number(r.cubagem) || 0), 0)
    const cubagemDescarregada = list
      .filter(r => (r.statusGeral || '').toUpperCase() === 'FINALIZADA')
      .reduce((acc, r) => acc + (Number(r.cubagem) || 0), 0)
    const cubagemEmAndamento = list
      .filter(r => {
        const st = (r.statusGeral || '').toUpperCase()
        return st === 'EM ANDAMENTO' || st === 'AGUARDANDO DESCARGA'
      })
      .reduce((acc, r) => acc + (Number(r.cubagem) || 0), 0)
    const cubagemDiaSeguinte = list
      .filter(r => (r.statusGeral || '').toUpperCase().includes('DIA SEGUINTE'))
      .reduce((acc, r) => acc + (Number(r.cubagem) || 0), 0)
    const cubagemDevolvida = list
      .filter(r => (r.statusGeral || '').toUpperCase().includes('DEVOLVIDA'))
      .reduce((acc, r) => acc + (Number(r.cubagem) || 0), 0)
    const cubagemNoShow = list
      .filter(r => (r.statusGeral || '').toUpperCase() === 'NO SHOW')
      .reduce((acc, r) => acc + (Number(r.cubagem) || 0), 0)

    // Volumes (peças) por status
    const volumeEmAndamento = list
      .filter(r => {
        const st = (r.statusGeral || '').toUpperCase()
        return st === 'EM ANDAMENTO' || st === 'AGUARDANDO DESCARGA'
      })
      .reduce((acc, r) => acc + (Number(r.volume) || 0), 0)
    const volumeDiaSeguinte = list
      .filter(r => (r.statusGeral || '').toUpperCase().includes('DIA SEGUINTE'))
      .reduce((acc, r) => acc + (Number(r.volume) || 0), 0)
    const volumeDevolvido = list
      .filter(r => (r.statusGeral || '').toUpperCase().includes('DEVOLVIDA'))
      .reduce((acc, r) => acc + (Number(r.volume) || 0), 0)
    const volumeNoShow = list
      .filter(r => (r.statusGeral || '').toUpperCase() === 'NO SHOW')
      .reduce((acc, r) => acc + (Number(r.volume) || 0), 0)

    // Reserva de Cliente / Reslog
    const totalReslog = list.reduce((acc, r) => acc + (Number(r.reslog) || 0), 0)

    const percNoShow = totalAgendas > 0 ? ((noShow / totalAgendas) * 100).toFixed(0) : '0'

    return {
      totalAgendas,
      finalizadas,
      emAndamento,
      diaSeguinte,
      devolvidas,
      noShow,
      outrasPendentes,
      chegaram,
      naoChegaram,
      taxaChegada,
      percNoShow,
      totalVolume,
      volumeDescarregado,
      volumeEmAndamento,
      volumeDiaSeguinte,
      volumeDevolvido,
      volumeNoShow,
      totalCubagem,
      cubagemDescarregada,
      cubagemEmAndamento,
      cubagemDiaSeguinte,
      cubagemDevolvida,
      cubagemNoShow,
      totalReslog
    }
  }, [recebimentoData, selectedRecebimentoData])

  const alerts = [
    { icon: <CheckCircle2 size={15} />, tone: 'bg-emerald-50 border-emerald-200 text-emerald-700', title: 'NS de Saída acima da meta', desc: '97,8% | Meta > 97%', time: 'Hoje 15:45' },
    { icon: <AlertTriangle size={15} />, tone: 'bg-amber-50 border-amber-200 text-amber-700', title: 'Ocupação do CD em atenção', desc: '97% | Monitorar capacidade', time: 'Hoje 14:50' },
    { icon: <Info size={15} />, tone: 'bg-blue-50 border-blue-200 text-blue-700', title: 'Recebimento acima do previsto', desc: '23 de 22 agendas concluídas', time: 'Hoje 13:20' },
    { icon: <Bell size={15} />, tone: 'bg-rose-50 border-rose-200 text-rose-700', title: '12 pendências críticas', desc: 'Acompanhar backlog e agendas', time: 'Hoje 12:10' }
  ]

  const fluxo = [
    { icon: <Truck size={16} />, tone: 'text-blue-600 bg-blue-50', title: 'Recebimento', value: '32', unit: 'Agendas', a: ['24', 'Recebidos'], b: ['8', 'Pendentes'] },
    { icon: <Package size={16} />, tone: 'text-amber-600 bg-amber-50', title: 'Expedição', value: '1.075 m³', unit: '', a: ['920', 'Expedidos'], b: ['135', 'Pendentes'] },
    { icon: <Warehouse size={16} />, tone: 'text-purple-600 bg-purple-50', title: 'Gestão de Estoque', value: '98,5%', unit: '', a: ['18', 'Divergências'], b: ['42', 'Itens em Inv.'] },
    { icon: <Wrench size={16} />, tone: 'text-emerald-600 bg-emerald-50', title: 'Equipamentos', value: '148', unit: '', a: ['139', 'Disponíveis'], b: ['9', 'Em Manutenção'] }
  ]

  const turnos = [
    { t: 'T1', v: 98, color: 'bg-blue-500' },
    { t: 'T2', v: 98, color: 'bg-amber-500' },
    { t: 'T3', v: 93, color: 'bg-purple-500' }
  ]

  const planos = [
    { label: 'Crítica', n: 2, color: 'bg-rose-500' },
    { label: 'Alta', n: 4, color: 'bg-amber-500' },
    { label: 'Média', n: 5, color: 'bg-blue-500' },
    { label: 'Concluído', n: 12, color: 'bg-emerald-500' }
  ]

  return (
    <div className="space-y-4 w-full">
      {/* KPIs Compactos */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2">
        <KpiNs
          icon={<Boxes size={15} />}
          tone="bg-blue-50 text-blue-600"
          title="NS Saída"
          value={(nsEclusaSaidaData || saidaData).value}
          meta="Meta: 99,2%"
          metaTiers={[
            { label: '>= 99,2%', ating: '100%', dotColor: 'bg-blue-500' },
            { label: '>= 98,7%', ating: '75%', dotColor: 'bg-amber-400' },
            { label: '>= 98,2%', ating: '50%', dotColor: 'bg-rose-500' }
          ]}
          items={[
            ['Micro', (nsEclusaSaidaData || saidaData).micro, (nsEclusaSaidaData || saidaData).dates.micro],
            ['Courier', (nsEclusaSaidaData || saidaData).courrie, (nsEclusaSaidaData || saidaData).dates.courrie],
            ['Rodo', (nsEclusaSaidaData || saidaData).rodo, (nsEclusaSaidaData || saidaData).dates.rodo]
          ]}
        />
        <KpiNs
          icon={<User size={15} />}
          tone="bg-purple-50 text-purple-600"
          title="NS Cliente"
          value={(ns1pClienteData || clienteData).value}
          meta="Meta: 97,0%"
          metaTiers={[
            { label: '>= 97,0%', ating: '100%', dotColor: 'bg-blue-500' },
            { label: '>= 96,0%', ating: '75%', dotColor: 'bg-emerald-500' },
            { label: '<= 94,5%', ating: '50%', dotColor: 'bg-rose-500' }
          ]}
          items={[
            ['Micro', (ns1pClienteData || clienteData).micro, (ns1pClienteData || clienteData).dates.micro],
            ['Courier', (ns1pClienteData || clienteData).courrie, (ns1pClienteData || clienteData).dates.courrie],
            ['Rodo', (ns1pClienteData || clienteData).rodo, (ns1pClienteData || clienteData).dates.rodo]
          ]}
        />
        <KpiNs
          icon={<Package size={15} />}
          tone="bg-sky-50 text-sky-600"
          title="NS Full"
          value={fullData.value}
          meta="Meta: 97,0%"
          metaTiers={[
            { label: '>= 97,0%', ating: '100%', dotColor: 'bg-blue-500' },
            { label: '>= 96,0%', ating: '75%', dotColor: 'bg-emerald-500' },
            { label: '<= 95,9%', ating: '50%', dotColor: 'bg-rose-500' }
          ]}
          items={[
            ['Diário', fullData.diario, fullData.dates.diario],
            ['Mensal', fullData.mensal, fullData.dates.mensal]
          ]}
        />
        <KpiNs
          icon={<Settings size={15} />}
          tone="bg-emerald-50 text-emerald-600"
          title="NS RLE"
          value={rleData.value}
          meta="Meta > 95%"
          metaTiers={[
            { label: '>= 95,0%', ating: '100%', dotColor: 'bg-emerald-500' },
            { label: '< 95,0%', ating: '50%', dotColor: 'bg-rose-500' }
          ]}
          items={[
            ['Diário', rleData.diario, rleData.dates.diario],
            ['Mensal', rleData.mensal, rleData.dates.mensal]
          ]}
        />
        <KpiAtendimento data={atendimentoData} />
        <KpiSimple
          icon={<Home size={15} />}
          tone="bg-amber-50 text-amber-600"
          title="Aderência Quadro"
          value="94%"
          badge="+1,2 p.p."
          badgeTone="bg-slate-50 text-slate-500 border-slate-200"
        />
        {/* TOTAL DE CRÉDITOS (Banco de Horas) */}
        <Card className="p-2 h-[74px] flex items-center justify-between min-w-0">
          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-bold text-slate-500 uppercase tracking-tight truncate">
              Total de Créditos
            </p>
            <div className="flex items-center gap-1">
              <span className="text-[8px] font-bold text-emerald-600 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-100">
                Entradas (+)
              </span>
              {bankHoursStats.creditoTrend === 'up' && (
                <span className="inline-flex items-center text-[7.5px] font-bold text-emerald-600 bg-emerald-50/80 px-1 py-0.2 rounded border border-emerald-200">
                  <TrendingUp size={8} className="mr-0.5" />
                  {bankHoursStats.creditoDiff}
                </span>
              )}
              {bankHoursStats.creditoTrend === 'down' && (
                <span className="inline-flex items-center text-[7.5px] font-bold text-amber-600 bg-amber-50 px-1 py-0.2 rounded border border-amber-200">
                  <TrendingDown size={8} className="mr-0.5" />
                  {bankHoursStats.creditoDiff}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 mt-1">
              <p className="text-base font-black text-slate-900 leading-none font-mono tracking-tight">
                {bankHoursStats.totalCredito}
              </p>
              {bankHoursStats.creditoTrend === 'up' ? (
                <TrendingUp size={14} className="text-emerald-500 shrink-0" title={`Aumento de créditos: ${bankHoursStats.creditoDiff}`} />
              ) : bankHoursStats.creditoTrend === 'down' ? (
                <TrendingDown size={14} className="text-amber-500 shrink-0" title={`Diminuição de créditos: ${bankHoursStats.creditoDiff}`} />
              ) : null}
            </div>
            <p className="text-[8px] text-slate-400 truncate mt-0.5">
              {bankHoursStats.colabCredito} colaboradores com saldo positivo &bull; <span className="font-semibold text-slate-500">{bankHoursStats.dataAnteriorComparada}</span>
            </p>
          </div>
          <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 ml-1.5 self-start mt-0.5">
            <ArrowUpRight size={15} />
          </div>
        </Card>

        {/* TOTAL DE DÉBITOS (Banco de Horas) */}
        <Card className="p-2 h-[74px] flex items-center justify-between min-w-0">
          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-bold text-slate-500 uppercase tracking-tight truncate">
              Total de Débitos
            </p>
            <div className="flex items-center gap-1">
              <span className="text-[8px] font-bold text-rose-600 bg-rose-50 px-1 py-0.2 rounded border border-rose-100">
                Saídas (-)
              </span>
              {bankHoursStats.debitoTrend === 'down' && (
                <span className="inline-flex items-center text-[7.5px] font-bold text-emerald-600 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200">
                  <TrendingDown size={8} className="mr-0.5" />
                  {bankHoursStats.debitoDiff}
                </span>
              )}
              {bankHoursStats.debitoTrend === 'up' && (
                <span className="inline-flex items-center text-[7.5px] font-bold text-rose-600 bg-rose-50 px-1 py-0.2 rounded border border-rose-200">
                  <TrendingUp size={8} className="mr-0.5" />
                  {bankHoursStats.debitoDiff}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 mt-1">
              <p className="text-base font-black text-rose-600 leading-none font-mono tracking-tight">
                {bankHoursStats.totalDebito}
              </p>
              {bankHoursStats.debitoTrend === 'down' ? (
                <TrendingDown size={14} className="text-emerald-500 shrink-0" title={`Redução de débito: ${bankHoursStats.debitoDiff}`} />
              ) : bankHoursStats.debitoTrend === 'up' ? (
                <TrendingUp size={14} className="text-rose-500 shrink-0" title={`Aumento de débito: ${bankHoursStats.debitoDiff}`} />
              ) : null}
            </div>
            <p className="text-[8px] text-slate-400 truncate mt-0.5">
              {bankHoursStats.colabDebito} colaboradores devendo horas &bull; <span className="font-semibold text-slate-500">{bankHoursStats.dataAnteriorComparada}</span>
            </p>
          </div>
          <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-500 flex items-center justify-center shrink-0 ml-1.5 self-start mt-0.5">
            <Clock size={15} />
          </div>
        </Card>
      </div>

      {/* Linha de gráficos e alertas */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Card className={`p-4 transition-all duration-300 ${estoqueFilterStatus === 'BLOQUEADOS' ? 'xl:col-span-4' : 'xl:col-span-5'}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <span className="text-slate-500"><BarChart3 size={16} /></span>
              Evolução da Performance Operacional
            </h3>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Filtro do Calendário */}
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-2 py-1 rounded-lg shadow-2xs">
                <CalendarDays size={13} className="text-blue-600 shrink-0" />
                <input
                  type="date"
                  value={chartStartDate}
                  onChange={e => {
                    setChartStartDate(e.target.value)
                    setChartPreset('custom')
                  }}
                  className="text-xs font-bold text-slate-700 bg-transparent outline-none cursor-pointer"
                  title="Data Inicial do Período"
                />
                <span className="text-[10px] text-slate-400 font-bold uppercase">até</span>
                <input
                  type="date"
                  value={chartEndDate}
                  onChange={e => {
                    setChartEndDate(e.target.value)
                    setChartPreset('custom')
                  }}
                  className="text-xs font-bold text-slate-700 bg-transparent outline-none cursor-pointer"
                  title="Data Final do Período"
                />
              </div>

              {/* Segmentação de Métricas */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setChartMetric('cubagem')}
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded-md transition-all ${chartMetric === 'cubagem'
                    ? 'bg-white text-blue-700 shadow-2xs font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  Cubagem
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('pecas')}
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded-md transition-all ${chartMetric === 'pecas'
                    ? 'bg-white text-blue-700 shadow-2xs font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  Peças
                </button>
                <button
                  type="button"
                  onClick={() => setChartMetric('pedidos')}
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded-md transition-all ${chartMetric === 'pedidos'
                    ? 'bg-white text-blue-700 shadow-2xs font-bold'
                    : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  Pedidos
                </button>
              </div>
            </div>
          </div>

          {/* Subtítulo com presets de período e Legenda */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-slate-700 mb-2.5 pt-1 border-t border-slate-100/80">
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400 font-semibold">
                Visão: {performanceDaysData.length} {performanceDaysData.length === 1 ? 'dia' : 'dias'}
              </span>

              {/* Botões Rápidos de Presets (7D, 15D, Mês) */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-md border border-slate-200 text-[10px]">
                <button
                  type="button"
                  onClick={() => applyChartPreset('7d')}
                  className={`px-2 py-0.2 rounded font-bold transition-all cursor-pointer ${chartPreset === '7d' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  7 Dias
                </button>
                <button
                  type="button"
                  onClick={() => applyChartPreset('15d')}
                  className={`px-2 py-0.2 rounded font-bold transition-all cursor-pointer ${chartPreset === '15d' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  15 Dias
                </button>
                <button
                  type="button"
                  onClick={() => applyChartPreset('mes')}
                  className={`px-2 py-0.2 rounded font-bold transition-all cursor-pointer ${chartPreset === 'mes' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  Mês
                </button>
              </div>
            </div>

            <div className="bg-slate-50/90 px-2.5 py-1 rounded-lg border border-slate-200/80 shadow-2xs">
              <Legend
                size="md"
                items={[
                  { label: 'Faturado', color: '#2563eb' },
                  { label: 'Liberado', color: '#16a34a' },
                  { label: 'Capacidade (Meta)', color: '#60a5fa', line: true, dashed: true },
                  { label: 'PMT Planejado', color: '#334155', line: true }
                ]}
              />
            </div>
          </div>

          <PerformanceChart data={performanceDaysData} metric={chartMetric} />
        </Card>
        <Card className={`p-4 transition-all duration-300 ${estoqueFilterStatus === 'BLOQUEADOS' ? 'xl:col-span-2' : 'xl:col-span-3'}`}>
          <CardTitle icon={<Timer size={16} />} title="Performance por Turno"
            right={<Legend items={[{ label: 'Realizado', color: '#3b82f6' }, { label: 'Meta', color: '#cbd5e1' }]} />} />
          <TurnoChart />
        </Card>
        {/* Relatório de Categorias de Estoque / Bloqueios de Qualidade (EstoqueCD.xlsx / Oracle WIS) */}
        <EstoqueCategoriasCard
          data={activeEstoqueData}
          filterStatus={estoqueFilterStatus}
          onFilterChange={setEstoqueFilterStatus}
          onFileUpload={handleEstoqueUpload}
          isProcessing={isProcessingEstoque}
          bloqueioFaixa={bloqueioFaixa}
          onBloqueioFaixaChange={setBloqueioFaixa}
          totalEstoqueGeralValor={estoqueBaseSummary.bomOnly?.totalValor}
          onSyncDatabase={handleSyncEstoqueWis}
          isSyncingDatabase={isSyncingEstoque}
        />
      </div>

      {/* Linha inferior */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* PMT Recebimento - Cockpit Executivo de Entrada */}
        <Card className="p-4 xl:col-span-5 border-blue-200/80 bg-gradient-to-b from-white to-blue-50/20">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <span className="p-1 rounded-md bg-blue-100 text-blue-700">
                <Truck size={16} />
              </span>
              <span>PMT Recebimento</span>
              <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-100/90 text-blue-800 border border-blue-200">
                Entrada & Docas
              </span>
            </h3>

            {/* Seletor de Data / Calendário */}
            <div className="flex items-center gap-1.5 bg-white border border-slate-200 px-2 py-1 rounded-lg shadow-2xs">
              <CalendarDays size={13} className="text-blue-600 shrink-0" />
              <label htmlFor="recebimento-date-select" className="text-[10px] font-bold text-slate-500 uppercase tracking-tight shrink-0">
                Data:
              </label>
              <select
                id="recebimento-date-select"
                value={selectedRecebimentoData}
                onChange={(e) => setSelectedRecebimentoData(e.target.value)}
                className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer pr-1"
                title="Filtrar recebimento por data"
              >
                {recebimentoDatasDisponiveis.map(dt => (
                  <option key={dt} value={dt}>
                    {dt}
                  </option>
                ))}
                <option value="TODOS">Todas as Datas ({recebimentoData.length})</option>
              </select>
              <span className="text-[10px] font-black text-blue-700 bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200 ml-1">
                {pmtRecebimentoStats.totalAgendas} ag
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Bloco 1: Agendamentos & Conclusão */}
            <div className="space-y-1.5 p-2 rounded-lg bg-white border border-slate-200/80 shadow-2xs">
              <div className="flex items-center gap-1.5">
                <span className="p-1.5 rounded-lg text-blue-600 bg-blue-50">
                  <CalendarDays size={14} />
                </span>
                <span className="text-xs font-bold text-slate-700">Agendas</span>
              </div>
              <p className="text-2xl font-black text-slate-900 leading-tight">
                {pmtRecebimentoStats.totalAgendas}
              </p>
              <p className="text-[10.5px] text-slate-500 -mt-1 font-medium">Programadas</p>
              <div className="text-[10.5px] pt-1.5 border-t border-slate-100 space-y-0.5">
                <p className="flex justify-between">
                  <span className="text-slate-500">Concluídas:</span>
                  <span className="font-bold text-emerald-700">{pmtRecebimentoStats.finalizadas}</span>
                </p>
                <p className="flex justify-between">
                  <span className="text-slate-500">Em curso:</span>
                  <span className="font-bold text-amber-600">{pmtRecebimentoStats.emAndamento}</span>
                </p>
                {pmtRecebimentoStats.diaSeguinte > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">Dia seguinte:</span>
                    <span className="font-bold text-indigo-600">{pmtRecebimentoStats.diaSeguinte}</span>
                  </p>
                )}
                {pmtRecebimentoStats.devolvidas > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">Devolvida:</span>
                    <span className="font-bold text-rose-600">{pmtRecebimentoStats.devolvidas}</span>
                  </p>
                )}
                {pmtRecebimentoStats.outrasPendentes > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">Outras:</span>
                    <span className="font-bold text-slate-600">{pmtRecebimentoStats.outrasPendentes}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Bloco 2: Portaria & Taxa de Chegada */}
            <div className="space-y-1.5 p-2 rounded-lg bg-white border border-slate-200/80 shadow-2xs">
              <div className="flex items-center gap-1.5">
                <span className="p-1.5 rounded-lg text-emerald-600 bg-emerald-50">
                  <ShieldCheck size={14} />
                </span>
                <span className="text-xs font-bold text-slate-700">Portaria</span>
              </div>
              <p className="text-2xl font-black text-emerald-700 leading-tight">
                {pmtRecebimentoStats.taxaChegada}%
              </p>
              <p className="text-[10.5px] text-slate-500 -mt-1 font-medium">Taxa de Chegada</p>
              <div className="text-[10.5px] pt-1.5 border-t border-slate-100 space-y-0.5">
                <p className="flex justify-between">
                  <span className="text-slate-500">No CD / Chegou:</span>
                  <span className="font-bold text-slate-800">{pmtRecebimentoStats.chegaram}</span>
                </p>
                <p className="flex justify-between">
                  <span className="text-slate-500">No Show:</span>
                  <span className={`font-bold ${pmtRecebimentoStats.noShow > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                    {pmtRecebimentoStats.noShow} <span className="text-[9.5px] font-normal text-slate-500">({pmtRecebimentoStats.percNoShow}%)</span>
                  </span>
                </p>
              </div>
            </div>

            {/* Bloco 3: Volumetria de Peças */}
            <div className="space-y-1.5 p-2 rounded-lg bg-white border border-slate-200/80 shadow-2xs">
              <div className="flex items-center gap-1.5">
                <span className="p-1.5 rounded-lg text-amber-600 bg-amber-50">
                  <Boxes size={14} />
                </span>
                <span className="text-xs font-bold text-slate-700">Volume</span>
              </div>
              <p className="text-2xl font-black text-slate-900 leading-tight">
                {pmtRecebimentoStats.totalVolume.toLocaleString('pt-BR')}
              </p>
              <p className="text-[10.5px] text-slate-500 -mt-1 font-medium">Peças Programadas</p>
              <div className="text-[10.5px] pt-1.5 border-t border-slate-100 space-y-0.5">
                <p className="flex justify-between">
                  <span className="text-slate-500">Concluído:</span>
                  <span className="font-bold text-emerald-700">
                    {pmtRecebimentoStats.volumeDescarregado.toLocaleString('pt-BR')}
                  </span>
                </p>
                {pmtRecebimentoStats.volumeEmAndamento > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">Em curso:</span>
                    <span className="font-bold text-amber-600">
                      {pmtRecebimentoStats.volumeEmAndamento.toLocaleString('pt-BR')}
                    </span>
                  </p>
                )}
                {pmtRecebimentoStats.volumeDiaSeguinte > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">Dia seguinte:</span>
                    <span className="font-bold text-indigo-600">
                      {pmtRecebimentoStats.volumeDiaSeguinte.toLocaleString('pt-BR')}
                    </span>
                  </p>
                )}
                {pmtRecebimentoStats.volumeDevolvido > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">Devolvida:</span>
                    <span className="font-bold text-rose-600">
                      {pmtRecebimentoStats.volumeDevolvido.toLocaleString('pt-BR')}
                    </span>
                  </p>
                )}
                {pmtRecebimentoStats.volumeNoShow > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">No Show:</span>
                    <span className="font-bold text-rose-500">
                      {pmtRecebimentoStats.volumeNoShow.toLocaleString('pt-BR')}
                    </span>
                  </p>
                )}
                <p className="flex justify-between">
                  <span className="text-slate-500">A Descarregar:</span>
                  <span className="font-bold text-amber-700">
                    {Math.max(0, pmtRecebimentoStats.totalVolume - pmtRecebimentoStats.volumeDescarregado).toLocaleString('pt-BR')}
                  </span>
                </p>
              </div>
            </div>

            {/* Bloco 4: Cubagem & Status */}
            <div className="space-y-1.5 p-2 rounded-lg bg-white border border-slate-200/80 shadow-2xs">
              <div className="flex items-center gap-1.5">
                <span className="p-1.5 rounded-lg text-purple-600 bg-purple-50">
                  <Layers size={14} />
                </span>
                <span className="text-xs font-bold text-slate-700">Cubagem</span>
              </div>
              <p className="text-2xl font-black text-purple-900 leading-tight">
                {pmtRecebimentoStats.totalCubagem.toFixed(1)} <span className="text-xs font-bold text-slate-500">m³</span>
              </p>
              <p className="text-[10.5px] text-slate-500 -mt-1 font-medium">Capacidade / Entrada</p>
              <div className="text-[10.5px] pt-1.5 border-t border-slate-100 space-y-0.5">
                <p className="flex justify-between">
                  <span className="text-slate-500">Concluído:</span>
                  <span className="font-bold text-emerald-700">{pmtRecebimentoStats.cubagemDescarregada.toFixed(1)} m³</span>
                </p>
                {pmtRecebimentoStats.cubagemEmAndamento > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">Em curso:</span>
                    <span className="font-bold text-amber-600">{pmtRecebimentoStats.cubagemEmAndamento.toFixed(1)} m³</span>
                  </p>
                )}
                {pmtRecebimentoStats.cubagemDiaSeguinte > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">Dia seguinte:</span>
                    <span className="font-bold text-indigo-600">{pmtRecebimentoStats.cubagemDiaSeguinte.toFixed(1)} m³</span>
                  </p>
                )}
                {pmtRecebimentoStats.cubagemDevolvida > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">Devolvida:</span>
                    <span className="font-bold text-rose-600">{pmtRecebimentoStats.cubagemDevolvida.toFixed(1)} m³</span>
                  </p>
                )}
                {pmtRecebimentoStats.cubagemNoShow > 0 && (
                  <p className="flex justify-between">
                    <span className="text-slate-500">No Show:</span>
                    <span className="font-bold text-rose-500">{pmtRecebimentoStats.cubagemNoShow.toFixed(1)} m³</span>
                  </p>
                )}
                <p className="flex justify-between">
                  <span className="text-slate-500">Res. Cliente:</span>
                  <span className={`font-bold ${pmtRecebimentoStats.totalReslog > 0 ? 'text-indigo-600' : 'text-slate-400'}`}>
                    {pmtRecebimentoStats.totalReslog} pçs
                  </span>
                </p>
              </div>
            </div>
          </div>
        </Card>

        <Card className="p-4 xl:col-span-4">
          <CardTitle icon={<Users size={16} />} title="Pessoas e Escala" />
          <div className="flex items-center gap-4">
            <div className="flex flex-col items-center">
              <Donut value={94} />
              <span className="text-[11px] text-slate-500">Aderência</span>
            </div>
            <div className="flex-1 text-xs space-y-1">
              {[['Quadro Previsto', '220', 'text-slate-800'], ['Quadro Realizado', '220', 'text-slate-800'], ['Absenteísmo', '2,7%', 'text-emerald-600'], ['HE', '1,8%', 'text-emerald-600'], ['Produtividade', '4,9 m³/pess', 'text-slate-800']].map(([k, v, c]) => (
                <div key={k} className="flex justify-between gap-2">
                  <span className="text-slate-500">{k}</span>
                  <span className={`font-bold ${c}`}>{v}</span>
                </div>
              ))}
            </div>
            <div className="w-32 pl-3 border-l border-slate-100 space-y-2">
              <p className="text-[11px] font-bold text-slate-500">Por Turno</p>
              {turnos.map(t => (
                <div key={t.t} className="flex items-center gap-1.5 text-[11px]">
                  <span className="w-5 text-slate-500">{t.t}</span>
                  <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div className={`h-full ${t.color}`} style={{ width: `${t.v}%` }} />
                  </div>
                  <span className="font-bold text-slate-700">{t.v}%</span>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card className="p-4 xl:col-span-3">
          <CardTitle icon={<DollarSign size={16} />} title="Controle e Planos" />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <p className="text-[11px] text-slate-500">Orçamento de Mão</p>
              <p className="text-xl font-black text-slate-900">R$ 27.758</p>
              <p className="text-[11px] text-slate-500">Realizado: <span className="font-bold text-slate-700">R$ 22.400</span></p>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full bg-emerald-500" style={{ width: '81%' }} />
              </div>
              <p className="text-[11px] text-slate-500">Saldo: <span className="font-bold text-emerald-600">R$ 5.358</span></p>
            </div>
            <div className="space-y-1.5 border-l border-slate-100 pl-3">
              <p className="text-[11px] font-bold text-slate-500 flex items-center gap-1"><TrendingUp size={11} /> Planos de Ação</p>
              {planos.map(p => (
                <div key={p.label} className="flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1.5 text-slate-600">
                    <span className={`w-2 h-2 rounded-full ${p.color}`} /> {p.label}
                  </span>
                  <span className="font-bold text-slate-800">{p.n}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      </div>

      {/* Visão Consolidada PMT (Planejado, Liberado, Faturado e Acompanhamento Diário) */}
      <PmtDashboardOverview />

      {/* Acompanhamento do Quadro Médio OP e C&D */}
      <QuadroOverview />

      {/* MODAL DE SINCRONIZAÇÃO DE ESTOQUE (ORACLE WIS) */}
      {isEstoqueSyncModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden flex flex-col">
            {/* Cabeçalho do Modal */}
            <div className="px-5 py-4 bg-gradient-to-r from-[#002f5c] to-[#0a4a82] text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-white/10 rounded-xl">
                  <Database size={20} className="text-white" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-white">Sincronização de Estoque WIS</h3>
                  <p className="text-[11px] text-blue-200">Oracle WIS50 (EstoqueCD.sql) &rarr; Supabase</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!isSyncingEstoque) setIsEstoqueSyncModalOpen(false)
                }}
                disabled={isSyncingEstoque}
                className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
              >
                <X size={18} />
              </button>
            </div>

            {/* Conteúdo do Modal */}
            <div className="p-5 space-y-4">
              {/* Barra de Progresso */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-600">Progresso</span>
                  <span className="text-blue-600 font-bold">{estoqueSyncStatus.progress || (isSyncingEstoque ? 15 : 0)}%</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                  <div
                    className={`h-full transition-all duration-300 ${estoqueSyncStatus.status === 'success'
                      ? 'bg-emerald-500'
                      : 'bg-gradient-to-r from-blue-500 to-indigo-600 animate-pulse'
                      }`}
                    style={{ width: `${Math.max(5, estoqueSyncStatus.progress || (isSyncingEstoque ? 15 : 0))}%` }}
                  />
                </div>
              </div>

              {/* Status do card */}
              <div
                className={`p-3.5 rounded-xl border flex items-start gap-3 transition-all ${estoqueSyncStatus.status === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : estoqueSyncStatus.status === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-blue-50 border-blue-200 text-blue-900'
                  }`}
              >
                <div className="p-1 rounded-lg bg-white/70 mt-0.5 shrink-0">
                  {estoqueSyncStatus.status === 'success' ? (
                    <CheckCircle2 size={16} className="text-emerald-600" />
                  ) : estoqueSyncStatus.status === 'error' ? (
                    <AlertCircle size={16} className="text-rose-600" />
                  ) : (
                    <RefreshCw size={16} className="text-blue-600 animate-spin" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold">
                    {estoqueSyncStatus.status === 'success'
                      ? 'Sincronização Concluída'
                      : estoqueSyncStatus.status === 'error'
                        ? 'Falha na Sincronização'
                        : 'Executando Consulta no WIS50'}
                  </p>
                  <p className="text-[11.5px] opacity-90 break-words whitespace-pre-line">
                    {estoqueSyncStatus.message || (isSyncingEstoque ? 'Aguardando resposta do banco WIS...' : 'Pronto para atualizar.')}
                  </p>
                </div>
              </div>

              {/* Etapas */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <p className="text-[11px] font-bold text-slate-700 uppercase tracking-wide">Etapas da Consulta WIS:</p>
                <div className="space-y-1.5 text-xs text-slate-600">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[10px] font-bold">1</span>
                    <span>Conexão ODBC no banco Oracle WIS50 (DSN wis)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[10px] font-bold">2</span>
                    <span>Execução da Query de Estoque (EstoqueCD.sql)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[10px] font-bold">3</span>
                    <span>Cruzamento de Custos e Categorização (BOM x Bloqueios)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-[10px] font-bold">4</span>
                    <span>Atualização Instantânea do Painel no Supabase</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Rodapé do Modal */}
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              {isSyncingEstoque ? (
                <button
                  type="button"
                  onClick={() => setIsEstoqueSyncModalOpen(false)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 rounded-lg shadow-2xs hover:bg-slate-100 cursor-pointer"
                >
                  Minimizar (continua em segundo plano)
                </button>
              ) : estoqueSyncStatus.status === 'error' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setIsEstoqueSyncModalOpen(false)}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 rounded-lg shadow-2xs hover:bg-slate-100 cursor-pointer"
                  >
                    Fechar
                  </button>
                  <button
                    type="button"
                    onClick={handleSyncEstoqueWis}
                    className="px-3.5 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-2xs cursor-pointer"
                  >
                    Tentar Novamente
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsEstoqueSyncModalOpen(false)}
                  className="px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-2xs cursor-pointer"
                >
                  Concluir
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default DashboardPage

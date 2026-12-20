import React, { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, Plus, Trash2, Save, RotateCcw, AlertTriangle, CheckCircle2, Loader2, ShieldAlert } from 'lucide-react'
import {
  DEFAULT_ABA_ATRASO_CONFIG,
  saveAbaAtrasoConfig,
  type AbaAtrasoConfig,
  type AbaAtrasoRule,
  type AbaRuleConditionType,
} from '../lib/abaAtrasoRules'

interface AbaAtrasoRulesModalProps {
  open: boolean
  onClose: () => void
  config: AbaAtrasoConfig
  onSaved: (next: AbaAtrasoConfig) => void
}

export const AbaAtrasoRulesModal: React.FC<AbaAtrasoRulesModalProps> = ({
  open,
  onClose,
  config,
  onSaved,
}) => {
  const [draft, setDraft] = useState<AbaAtrasoConfig>(config)
  const [codInputs, setCodInputs] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null)

  useEffect(() => {
    if (open) {
      setDraft({
        ...config,
        rules: config.rules.map(r => ({ ...r, codmodais: [...r.codmodais] })),
      })
      const map: Record<string, string> = {}
      config.rules.forEach(r => {
        map[r.id] = r.codmodais.join(', ')
      })
      setCodInputs(map)
      setFeedback(null)
    }
  }, [open, config])

  if (!open) return null

  const updateRule = (id: string, patch: Partial<AbaAtrasoRule>) => {
    setDraft(prev => ({
      ...prev,
      rules: prev.rules.map(r => (r.id === id ? { ...r, ...patch } : r)),
    }))
  }

  const addRule = () => {
    const newId = `rule_${Date.now()}`
    const newRule: AbaAtrasoRule = {
      id: newId,
      label: 'Nova Regra',
      codmodais: [],
      freq1Type: 'freq',
      freq1Value: 1,
      freqMultiType: 'days',
      freqMultiValue: 7,
      enabled: true,
    }
    setDraft(prev => ({ ...prev, rules: [...prev.rules, newRule] }))
    setCodInputs(prev => ({ ...prev, [newId]: '' }))
  }

  const removeRule = (id: string) => {
    setDraft(prev => ({ ...prev, rules: prev.rules.filter(r => r.id !== id) }))
    setCodInputs(prev => {
      const copy = { ...prev }
      delete copy[id]
      return copy
    })
  }

  const restoreDefaults = () => {
    const def = {
      ...DEFAULT_ABA_ATRASO_CONFIG,
      rules: DEFAULT_ABA_ATRASO_CONFIG.rules.map(r => ({ ...r, codmodais: [...r.codmodais] })),
    }
    setDraft(def)
    const map: Record<string, string> = {}
    def.rules.forEach(r => {
      map[r.id] = r.codmodais.join(', ')
    })
    setCodInputs(map)
    setFeedback({ type: 'ok', msg: 'Padrão restaurado. Clique em "Salvar Regras" para gravar.' })
  }

  const handleSave = async () => {
    setSaving(true)
    setFeedback(null)
    const normalized: AbaAtrasoConfig = {
      ...draft,
      rules: draft.rules.map(r => {
        const raw = codInputs[r.id] ?? r.codmodais.join(', ')
        const codes = Array.from(
          new Set(
            raw
              .split(/[\s,;]+/)
              .map(c => c.trim().toUpperCase())
              .filter(Boolean)
          )
        )
        return {
          ...r,
          codmodais: codes,
          label: r.label.trim() || codes.join(', ') || 'Regra ABA',
        }
      }),
    }
    const res = await saveAbaAtrasoConfig(normalized)
    setSaving(false)
    if (!res.success) {
      setFeedback({ type: 'err', msg: res.error || 'Falha ao salvar regras.' })
      return
    }
    onSaved({ ...normalized, updated_at: new Date().toISOString() })
    setFeedback({ type: 'ok', msg: 'Regras de atraso ABA/Transferência salvas com sucesso!' })
    setTimeout(() => {
      onClose()
    }, 650)
  }

  return createPortal(
    <div className="fixed inset-0 z-[9999] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white text-slate-900 rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Cabeçalho */}
        <div className="px-5 py-3.5 bg-[#0e3b66] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-rose-300">
              <ShieldAlert size={16} />
            </div>
            <div>
              <h3 className="text-sm font-black tracking-tight">
                Critérios de Identificação de Atrasos (ABA / Transferência)
              </h3>
              <p className="text-[11px] text-sky-200">
                Baseado em <strong>DTPEDIDO</strong> × frequência logística cadastrada por filial em Cadastros
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-sky-200 hover:text-white cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Corpo */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Regras Gerais */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70 space-y-1.5">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.ignoreWeekendToMonday}
                  onChange={e =>
                    setDraft(prev => ({ ...prev, ignoreWeekendToMonday: e.target.checked }))
                  }
                  className="mt-0.5 w-4 h-4 rounded border-amber-400 text-amber-600 cursor-pointer"
                />
                <div>
                  <div className="font-black text-amber-950 flex items-center gap-1">
                    <AlertTriangle size={12} className="text-amber-600 shrink-0" />
                    Exceção Sáb/Dom → Seg
                  </div>
                  <p className="text-[10.5px] text-amber-800 leading-snug">
                    Se o pedido cair no Sáb/Dom e a próxima frequência for segunda-feira, não conta como atraso.
                  </p>
                </div>
              </label>
            </div>

            <div className="p-3 rounded-xl border border-purple-200 bg-purple-50/60 space-y-1">
              <label className="block font-black text-purple-950">
                Transferência (todos os modais)
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-purple-800">Atraso após</span>
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={draft.transfMaxDays}
                  onChange={e =>
                    setDraft(prev => ({
                      ...prev,
                      transfMaxDays: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-16 px-2 py-1 rounded-lg border border-purple-300 bg-white font-black text-center text-purple-900"
                />
                <span className="text-[11px] text-purple-800">dias em carteira</span>
              </div>
            </div>

            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
              <label className="block font-black text-slate-800">
                Fallback (sem frequência)
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-600">Atraso após</span>
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={draft.fallbackMaxDays}
                  onChange={e =>
                    setDraft(prev => ({
                      ...prev,
                      fallbackMaxDays: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="w-16 px-2 py-1 rounded-lg border border-slate-300 bg-white font-black text-center text-slate-800"
                />
                <span className="text-[11px] text-slate-600">dias em carteira</span>
              </div>
            </div>
          </div>

          {/* Lista de Regras por CODMODAL */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-black text-slate-800 uppercase text-[11px] tracking-wider">
                Regras de Abastecimento por CODMODAL ({draft.rules.length})
              </h4>
              <button
                type="button"
                onClick={addRule}
                className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Plus size={12} /> Adicionar Regra
              </button>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-[11px]">
                <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] font-black border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-2.5 text-center w-12">Ativa</th>
                    <th className="py-2 px-2.5 text-left w-36">Descrição</th>
                    <th className="py-2 px-2.5 text-left">CODMODAL (vírgula/espaço)</th>
                    <th className="py-2 px-2.5 text-left w-48">Lojas c/ Frequência = 1</th>
                    <th className="py-2 px-2.5 text-left w-48">Lojas c/ Frequência &gt; 1</th>
                    <th className="py-2 px-2 text-center w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draft.rules.map(rule => (
                    <tr key={rule.id} className={rule.enabled ? 'bg-white' : 'bg-slate-50 opacity-60'}>
                      <td className="py-2 px-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={e => updateRule(rule.id, { enabled: e.target.checked })}
                          className="w-4 h-4 rounded border-slate-300 text-emerald-600 cursor-pointer"
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <input
                          type="text"
                          value={rule.label}
                          onChange={e => updateRule(rule.id, { label: e.target.value })}
                          className="w-full px-2 py-1 rounded border border-slate-200 font-bold text-slate-800 focus:outline-none focus:border-sky-500"
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <input
                          type="text"
                          value={codInputs[rule.id] ?? rule.codmodais.join(', ')}
                          onChange={e =>
                            setCodInputs(prev => ({ ...prev, [rule.id]: e.target.value.toUpperCase() }))
                          }
                          placeholder="SPO, ABR"
                          className="w-full px-2 py-1 rounded border border-slate-200 font-mono font-bold text-sky-900 focus:outline-none focus:border-sky-500"
                        />
                      </td>
                      <td className="py-2 px-2.5">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            max={90}
                            value={rule.freq1Value}
                            onChange={e =>
                              updateRule(rule.id, { freq1Value: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="w-12 px-1.5 py-1 rounded border border-slate-200 bg-white text-slate-800 font-black text-center focus:outline-none focus:border-sky-500"
                          />
                          <select
                            value={rule.freq1Type}
                            onChange={e =>
                              updateRule(rule.id, {
                                freq1Type: e.target.value as AbaRuleConditionType,
                              })
                            }
                            className="flex-1 px-1.5 py-1 rounded border border-slate-200 bg-white text-slate-800 font-semibold focus:outline-none focus:border-sky-500"
                          >
                            <option value="freq">ª freq. n/ atendida</option>
                            <option value="days">dias em carteira</option>
                          </select>
                        </div>
                      </td>
                      <td className="py-2 px-2.5">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            max={90}
                            value={rule.freqMultiValue}
                            onChange={e =>
                              updateRule(rule.id, { freqMultiValue: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="w-12 px-1.5 py-1 rounded border border-slate-200 bg-white text-slate-800 font-black text-center focus:outline-none focus:border-sky-500"
                          />
                          <select
                            value={rule.freqMultiType}
                            onChange={e =>
                              updateRule(rule.id, {
                                freqMultiType: e.target.value as AbaRuleConditionType,
                              })
                            }
                            className="flex-1 px-1.5 py-1 rounded border border-slate-200 bg-white text-slate-800 font-semibold focus:outline-none focus:border-sky-500"
                          >
                            <option value="freq">ª freq. n/ atendida</option>
                            <option value="days">dias em carteira</option>
                          </select>
                        </div>
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => removeRule(rule.id)}
                          className="p-1 rounded hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Excluir regra"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {feedback && (
            <div
              className={`px-3 py-2 rounded-lg border text-[11px] font-bold flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {feedback.type === 'ok' ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
              {feedback.msg}
            </div>
          )}
        </div>

        {/* Rodapé */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={restoreDefaults}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={13} /> Restaurar Padrão
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-bold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-1.5 rounded-lg bg-[#0e3b66] hover:bg-[#092a49] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
              Salvar Regras
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

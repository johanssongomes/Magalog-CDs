import { supabase } from './supabase'
import { DIAS_SEMANA_SIGLAS } from '../data/pcp_filial_rotas_params'

export type AbaRuleConditionType = 'days' | 'freq'

export interface AbaAtrasoRule {
  id: string
  label: string
  codmodais: string[]
  /** Regra quando a loja/rota possui Frequência = 1 dia/semana */
  freq1Type: AbaRuleConditionType
  freq1Value: number
  /** Regra quando a loja/rota possui Frequência > 1 dia/semana */
  freqMultiType: AbaRuleConditionType
  freqMultiValue: number
  enabled: boolean
}

export interface AbaAtrasoConfig {
  /** Se o pedido cair no final de semana (Sáb/Dom) e a próxima frequência for na segunda-feira, não conta como atraso */
  ignoreWeekendToMonday: boolean
  /** Transferência: mais de X dias em carteira => atraso independente do modal */
  transfMaxDays: number
  /** Fallback quando a filial não possui frequência cadastrada ou modal ABA não está nas regras */
  fallbackMaxDays: number
  rules: AbaAtrasoRule[]
  updated_at?: string
}

export const ABA_ATRASO_CONFIG_KEY = 'pcp_aba_atraso_rules'

export const DEFAULT_ABA_ATRASO_CONFIG: AbaAtrasoConfig = {
  ignoreWeekendToMonday: true,
  transfMaxDays: 7,
  fallbackMaxDays: 7,
  rules: [
    {
      id: 'spo_abr',
      label: 'SPO e ABR',
      codmodais: ['SPO', 'ABR'],
      freq1Type: 'freq',
      freq1Value: 1,
      freqMultiType: 'days',
      freqMultiValue: 7,
      enabled: true,
    },
    {
      id: 'soa_prm_dip',
      label: 'SOA, PRM e DIP',
      codmodais: ['SOA', 'PRM', 'DIP'],
      freq1Type: 'freq',
      freq1Value: 1,
      freqMultiType: 'freq',
      freqMultiValue: 1,
      enabled: true,
    },
    {
      id: 'reg_din_eal',
      label: 'REG, DIN e EAL',
      codmodais: ['REG', 'DIN', 'EAL'],
      freq1Type: 'freq',
      freq1Value: 1,
      freqMultiType: 'freq',
      freqMultiValue: 2,
      enabled: true,
    },
    {
      id: 'prf_pof',
      label: 'PRF e POF',
      codmodais: ['PRF', 'POF'],
      freq1Type: 'days',
      freq1Value: 7,
      freqMultiType: 'days',
      freqMultiValue: 7,
      enabled: true,
    },
  ],
}

export async function getAbaAtrasoConfig(): Promise<AbaAtrasoConfig> {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('value')
      .eq('cell_key', ABA_ATRASO_CONFIG_KEY)
      .maybeSingle()

    if (!error && data?.value) {
      const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value
      if (parsed && Array.isArray(parsed.rules)) {
        return {
          ignoreWeekendToMonday: parsed.ignoreWeekendToMonday !== false,
          transfMaxDays: Math.max(0, Number(parsed.transfMaxDays ?? 7)),
          fallbackMaxDays: Math.max(0, Number(parsed.fallbackMaxDays ?? 7)),
          rules: parsed.rules.map((r: any, idx: number) => ({
            id: String(r.id || `rule_${idx}`),
            label: String(r.label || (Array.isArray(r.codmodais) ? r.codmodais.join(', ') : `Regra ${idx + 1}`)),
            codmodais: Array.isArray(r.codmodais)
              ? r.codmodais.map((c: any) => String(c || '').trim().toUpperCase()).filter(Boolean)
              : [],
            freq1Type: r.freq1Type === 'days' ? 'days' : 'freq',
            freq1Value: Math.max(1, Number(r.freq1Value ?? 1)),
            freqMultiType: r.freqMultiType === 'freq' ? 'freq' : 'days',
            freqMultiValue: Math.max(1, Number(r.freqMultiValue ?? 7)),
            enabled: r.enabled !== false,
          })),
          updated_at: parsed.updated_at,
        }
      }
    }
  } catch {}
  return DEFAULT_ABA_ATRASO_CONFIG
}

export async function saveAbaAtrasoConfig(
  cfg: AbaAtrasoConfig
): Promise<{ success: boolean; error?: string }> {
  const now = new Date().toISOString()
  const payload: AbaAtrasoConfig = {
    ignoreWeekendToMonday: Boolean(cfg.ignoreWeekendToMonday),
    transfMaxDays: Math.max(0, Math.round(Number(cfg.transfMaxDays) || 0)),
    fallbackMaxDays: Math.max(0, Math.round(Number(cfg.fallbackMaxDays) || 0)),
    rules: cfg.rules.map((r, idx) => ({
      ...r,
      id: r.id || `rule_${Date.now()}_${idx}`,
      label: r.label.trim() || r.codmodais.join(', ') || `Regra ${idx + 1}`,
      codmodais: Array.from(
        new Set(r.codmodais.map(c => c.trim().toUpperCase()).filter(Boolean))
      ),
      freq1Value: Math.max(1, Math.round(Number(r.freq1Value) || 1)),
      freqMultiValue: Math.max(1, Math.round(Number(r.freqMultiValue) || 1)),
    })),
    updated_at: now,
  }
  try {
    const { error } = await supabase
      .from('performance_metrics')
      .upsert(
        {
          cell_key: ABA_ATRASO_CONFIG_KEY,
          value: JSON.stringify(payload),
          updated_at: now,
        },
        { onConflict: 'cell_key' }
      )
    if (error) return { success: false, error: error.message }
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro ao salvar regras de atraso ABA.' }
  }
}

const SIGLA_TO_JS_DAY: Record<string, number> = {
  DOM: 0,
  SEG: 1,
  TER: 2,
  QUA: 3,
  QUI: 4,
  SEX: 5,
  SAB: 6,
}

function normalizeDateOnly(raw: any): Date | null {
  if (!raw) return null
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return new Date(raw.getFullYear(), raw.getMonth(), raw.getDate())
  }
  const s = String(raw).trim()
  if (!s) return null
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) {
    return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
  }
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
  if (br) {
    return new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1]))
  }
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return null
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

export interface AbaAtrasoEvalResult {
  isAtraso: boolean
  category: 'TRANSFERENCIA' | 'ABA' | 'OUTRO'
  ruleLabel: string
  reason: string
  daysInCarteira: number
  missedFreqs: number
}

const TRANSF_CODMODALS = new Set(['TRF', 'TRANSF', 'DIF', 'MUL', 'RTY', 'RYR', 'BAL'])
const ABA_VENDAS_CODMODALS = new Set(['RET', 'LEN', 'RLE'])

function formatCondLabel(type: AbaRuleConditionType, value: number): string {
  return type === 'days'
    ? `> ${value} dias em carteira`
    : `${value}ª freq. não atendida`
}

export function evaluateAbaAtraso(params: {
  dtPedido: any
  codmodal?: string
  descricaomodal?: string
  modalidade?: string
  isAbaFlag?: boolean
  frequencia?: string[]
  refDate: Date
  config: AbaAtrasoConfig
}): AbaAtrasoEvalResult {
  const { dtPedido, refDate, config } = params
  const cod = String(params.codmodal || '').trim().toUpperCase()
  const desc = String(params.descricaomodal || '').trim().toUpperCase()
  const mod = String(params.modalidade || '').trim().toUpperCase()

  const isAbaVendas = ABA_VENDAS_CODMODALS.has(cod)
  if (isAbaVendas) {
    return {
      isAtraso: false,
      category: 'OUTRO',
      ruleLabel: '',
      reason: '',
      daysInCarteira: 0,
      missedFreqs: 0,
    }
  }

  const isTransf =
    mod.includes('TRANSF') ||
    desc.includes('TRANSF') ||
    TRANSF_CODMODALS.has(cod)

  const matchingRule = config.rules.find(
    r => r.enabled && r.codmodais.includes(cod)
  )

  const isAba =
    !isTransf &&
    (Boolean(params.isAbaFlag) || mod === 'ABA' || Boolean(matchingRule))

  if (!isTransf && !isAba) {
    return {
      isAtraso: false,
      category: 'OUTRO',
      ruleLabel: '',
      reason: '',
      daysInCarteira: 0,
      missedFreqs: 0,
    }
  }

  const pedDay = normalizeDateOnly(dtPedido)
  if (!pedDay) {
    return {
      isAtraso: false,
      category: isTransf ? 'TRANSFERENCIA' : 'ABA',
      ruleLabel: isTransf ? 'Transferência' : matchingRule?.label || cod || 'ABA',
      reason: 'Sem DTPEDIDO',
      daysInCarteira: 0,
      missedFreqs: 0,
    }
  }

  const refDay = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate())
  const daysInCarteira = Math.max(
    0,
    Math.round((refDay.getTime() - pedDay.getTime()) / 86400000)
  )

  // 1) Critério de Transferência (> transfMaxDays dias em carteira, independente do modal)
  if (isTransf) {
    const delayed = daysInCarteira > config.transfMaxDays
    return {
      isAtraso: delayed,
      category: 'TRANSFERENCIA',
      ruleLabel: 'Transferência',
      reason: delayed
        ? `Transferência: ${daysInCarteira}d em carteira (> ${config.transfMaxDays}d)`
        : `Transferência: ${daysInCarteira}d / ${config.transfMaxDays}d`,
      daysInCarteira,
      missedFreqs: 0,
    }
  }

  // 2) Critério de Abastecimento
  const validSiglas = Array.from(
    new Set(
      (params.frequencia || [])
        .map(f => String(f || '').trim().toUpperCase())
        .filter(f => (DIAS_SEMANA_SIGLAS as readonly string[]).includes(f))
    )
  )
  const freqDays = new Set<number>(validSiglas.map(s => SIGLA_TO_JS_DAY[s]))
  const freqCount = freqDays.size

  const pedDow = pedDay.getDay()
  const isWeekendOrder = pedDow === 0 || pedDow === 6

  // Calcula quantas frequências da loja já passaram (pedDay < d < refDay)
  let missedFreqs = 0
  let skippedWeekendMonday = false
  if (freqCount > 0 && refDay.getTime() > pedDay.getTime()) {
    // Descobre se a primeira frequência após um pedido de fim de semana cai na segunda-feira
    let firstFreqChecked = false
    const cursor = new Date(pedDay.getTime() + 86400000)
    while (cursor.getTime() < refDay.getTime()) {
      const dow = cursor.getDay()
      if (freqDays.has(dow)) {
        if (!firstFreqChecked) {
          firstFreqChecked = true
          if (config.ignoreWeekendToMonday && isWeekendOrder && dow === 1) {
            skippedWeekendMonday = true
            cursor.setDate(cursor.getDate() + 1)
            continue
          }
        }
        missedFreqs++
      }
      cursor.setDate(cursor.getDate() + 1)
    }
  }

  // Regra quando a filial não tem frequência cadastrada -> fallback em dias
  if (freqCount === 0) {
    const maxDays =
      matchingRule && matchingRule.freqMultiType === 'days'
        ? matchingRule.freqMultiValue
        : config.fallbackMaxDays
    const delayed = daysInCarteira > maxDays
    return {
      isAtraso: delayed,
      category: 'ABA',
      ruleLabel: matchingRule?.label || cod || 'ABA',
      reason: delayed
        ? `${cod || 'ABA'} (sem freq.): ${daysInCarteira}d (> ${maxDays}d)`
        : `${cod || 'ABA'} (sem freq.): ${daysInCarteira}d / ${maxDays}d`,
      daysInCarteira,
      missedFreqs: 0,
    }
  }

  // Regra não cadastrada explicitamente para esse codmodal -> fallback em dias
  if (!matchingRule) {
    const delayed = daysInCarteira > config.fallbackMaxDays
    return {
      isAtraso: delayed,
      category: 'ABA',
      ruleLabel: 'Padrão ABA',
      reason: delayed
        ? `${cod || 'ABA'}: ${daysInCarteira}d (> ${config.fallbackMaxDays}d)`
        : `${cod || 'ABA'}: ${daysInCarteira}d / ${config.fallbackMaxDays}d`,
      daysInCarteira,
      missedFreqs,
    }
  }

  const isFreq1 = freqCount === 1
  const condType = isFreq1 ? matchingRule.freq1Type : matchingRule.freqMultiType
  const condVal = isFreq1 ? matchingRule.freq1Value : matchingRule.freqMultiValue
  const freqTag = isFreq1 ? 'Freq=1' : `Freq=${freqCount}`

  if (condType === 'days') {
    const delayed = daysInCarteira > condVal
    return {
      isAtraso: delayed,
      category: 'ABA',
      ruleLabel: matchingRule.label,
      reason: delayed
        ? `${matchingRule.label} (${freqTag}): ${daysInCarteira}d (> ${condVal}d)`
        : `${matchingRule.label} (${freqTag}): ${daysInCarteira}d / ${condVal}d`,
      daysInCarteira,
      missedFreqs,
    }
  }

  const delayed = missedFreqs >= condVal
  const skipNote = skippedWeekendMonday ? ' • Sáb/Dom→Seg ignorado' : ''
  return {
    isAtraso: delayed,
    category: 'ABA',
    ruleLabel: matchingRule.label,
    reason: delayed
      ? `${matchingRule.label} (${freqTag}): ${missedFreqs} freq. não atendida(s) (${formatCondLabel(condType, condVal)})${skipNote}`
      : `${matchingRule.label} (${freqTag}): ${missedFreqs}/${condVal} freq.${skipNote}`,
    daysInCarteira,
    missedFreqs,
  }
}

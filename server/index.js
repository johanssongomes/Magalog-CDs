import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createClient } from '@supabase/supabase-js'
import { DatabaseSync } from 'node:sqlite'
import { exec, execFile, spawn } from 'child_process'

dotenv.config()

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const DATA_FILE = path.join(__dirname, '../data.json')

// Supabase Client no Server Node
const supabaseUrl = process.env.VITE_SUPABASE_URL || 'https://lihxhfcduoaftsvxhsio.supabase.co'
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_5nov7U2W5WelFQnB_c8vJQ_4D8gI4Sh'

// Desativa verificação SSL restritiva do Node local se houver proxy corporativo/VPN
if (process.env.NODE_ENV !== 'production') {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false }
})

// Helper local de fallback (caso Supabase fique indisponível temporariamente)
function readLocalData() {
  if (!fs.existsSync(DATA_FILE)) return {}
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8') || '{}')
  } catch {
    return {}
  }
}

function saveLocalData(data) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8')
  } catch (err) {
    console.error('Erro ao salvar localmente:', err)
  }
}

const app = express()
const PORT = process.env.PORT || 3001

app.use(cors())
app.use(express.json({ limit: '50mb' }))
app.use(express.urlencoded({ limit: '50mb', extended: true }))

app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    database: 'Supabase (PostgreSQL)',
    stack: ['React', 'Vite', 'TypeScript', 'Tailwind', 'Node/Express', 'Supabase DB']
  })
})

// Obter todas as métricas salvas no Supabase
app.get('/api/performance', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('performance_metrics')
      .select('cell_key, value')

    if (error) {
      console.warn('⚠️ Supabase offline/erro, buscando local:', error.message)
      return res.json(readLocalData())
    }

    // Converte o array de linhas [{cell_key: 'x', value: 'y'}] de volta no formato Objeto chave-valor
    const dataMap = {}
    data.forEach(item => {
      dataMap[item.cell_key] = item.value
    })

    res.json(dataMap)
  } catch (err) {
    console.error('Erro /api/performance:', err)
    res.json(readLocalData())
  }
})

// Salvar / atualizar uma métrica individual no Supabase
app.post('/api/performance', async (req, res) => {
  const { cellKey, value } = req.body
  if (!cellKey) {
    return res.status(400).json({ error: 'cellKey é obrigatório' })
  }

  // Atualiza localmente como backup
  const local = readLocalData()
  local[cellKey] = value
  saveLocalData(local)

  try {
    const { error } = await supabase
      .from('performance_metrics')
      .upsert({ cell_key: cellKey, value: String(value) }, { onConflict: 'cell_key' })

    if (error) {
      console.error('Erro ao salvar no Supabase:', error.message)
      return res.status(500).json({ error: error.message, savedLocally: true })
    }

    res.json({ success: true, cellKey, value })
  } catch (err) {
    console.error('Erro post /api/performance:', err)
    res.json({ success: true, cellKey, value, savedLocally: true })
  }
})

// Salvar todas as métricas em lote (bulk) no Supabase
app.post('/api/performance/bulk', async (req, res) => {
  const dataMap = req.body || {}
  
  // Salva localmente como backup
  const local = readLocalData()
  Object.assign(local, dataMap)
  saveLocalData(local)

  const records = Object.keys(dataMap).map(key => ({
    cell_key: key,
    value: String(dataMap[key])
  }))

  if (records.length === 0) {
    return res.json({ success: true, count: 0 })
  }

  try {
    const { error } = await supabase
      .from('performance_metrics')
      .upsert(records, { onConflict: 'cell_key' })

    if (error) {
      console.error('Erro bulk no Supabase:', error.message)
      return res.status(500).json({ error: error.message, savedLocally: true })
    }

    res.json({ success: true, count: records.length })
  } catch (err) {
    console.error('Erro bulk:', err)
    res.json({ success: true, count: records.length, savedLocally: true })
  }
})

// =========================================================================
// ENDPOINTS DE PMTs (Plano de Metas de Transporte)
// Suporte a Ano, Mês, CD 994, Modais e Importação com substituição de versão
// =========================================================================

const DB_PATH = path.join(__dirname, '../prisma/dev.db')

function getSqliteDb() {
  if (!fs.existsSync(DB_PATH)) return null
  try {
    const db = new DatabaseSync(DB_PATH)
    // Inicializa a tabela de colaboradores caso ainda não exista
    db.exec(`
      CREATE TABLE IF NOT EXISTS colaboradores (
        id TEXT PRIMARY KEY,
        contratado TEXT NOT NULL,
        cargo TEXT NOT NULL,
        centro_de_custo TEXT NOT NULL,
        cd TEXT DEFAULT '994',
        login TEXT,
        cpf TEXT,
        rg TEXT,
        sexo TEXT,
        cargo_anterior TEXT,
        data_admissao TEXT,
        data_nascimento TEXT,
        situacao_sistema TEXT DEFAULT 'Em Atividade Normal',
        status TEXT,
        possui_medidas TEXT,
        possui_feedback TEXT,
        id_lider TEXT,
        nome_lider TEXT,
        setor TEXT,
        turno TEXT,
        ferias TEXT,
        cod_centro_custo TEXT,
        gerencia TEXT,
        periodo_45_dias TEXT,
        periodo_90_dias TEXT,
        dia_niver TEXT,
        mes_niver TEXT,
        aniversario TEXT,
        nova_idade TEXT,
        tempo_de_empresa TEXT,
        mes_adm TEXT,
        dia_adm TEXT,
        ano_adm TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_colab_cargo ON colaboradores(cargo);
      CREATE INDEX IF NOT EXISTS idx_colab_cc ON colaboradores(centro_de_custo);
      CREATE INDEX IF NOT EXISTS idx_colab_gerencia ON colaboradores(gerencia);
      CREATE INDEX IF NOT EXISTS idx_colab_situacao ON colaboradores(situacao_sistema);
    `)
    return db
  } catch (err) {
    console.error('Erro ao abrir SQLite dev.db:', err)
    return null
  }
}

// Lista arquivos disponíveis na pasta PMTs/ para seleção no modal de importação
app.get('/api/pmt/files', (req, res) => {
  const pmtsDir = path.join(__dirname, '../PMTs')
  try {
    if (!fs.existsSync(pmtsDir)) {
      return res.json([])
    }
    const files = fs.readdirSync(pmtsDir)
      .filter(f => /\.(xlsx|xlsb|xls)$/i.test(f))
      .map(f => {
        const filePath = path.join(pmtsDir, f)
        const stat = fs.statSync(filePath)
        return {
          name: f,
          sizeMb: (stat.size / 1024 / 1024).toFixed(1),
          sizeBytes: stat.size,
          lastModified: stat.mtime.toISOString()
        }
      })
      .sort((a, b) => b.lastModified.localeCompare(a.lastModified)) // mais recentes primeiro
    res.json(files)
  } catch (err) {
    console.error('Erro /api/pmt/files:', err)
    res.json([])
  }
})

// Lista de Anos disponíveis
app.get('/api/pmt/years', (req, res) => {
  try {
    const db = getSqliteDb()
    if (!db) return res.json([2024, 2025, 2026, 2027])
    const rows = db.prepare('SELECT DISTINCT ano FROM pmt_records ORDER BY ano DESC').all()
    const years = rows.map(r => r.ano)
    if (!years.includes(2026)) years.unshift(2026)
    res.json(years)
  } catch (e) {
    res.json([2024, 2025, 2026, 2027])
  }
})

// Lista de Meses com dados cadastrados para o ano
app.get('/api/pmt/months', (req, res) => {
  const ano = parseInt(req.query.ano || '2026', 10)
  try {
    const db = getSqliteDb()
    if (!db) return res.json([])
    const rows = db.prepare(`
      SELECT 
        mes, 
        COUNT(*) as total_linhas,
        MAX(versao) as versao,
        MAX(created_at) as updated_at
      FROM pmt_records 
      WHERE ano = ? 
      GROUP BY mes 
      ORDER BY mes ASC
    `).all(ano)
    res.json(rows)
  } catch (e) {
    res.json([])
  }
})

// Resumo consolidado do PMT (CD 994, Ano, Mês)
app.get('/api/pmt/summary', (req, res) => {
  const ano = parseInt(req.query.ano || '2026', 10)
  const mes = parseInt(req.query.mes || '10', 10)
  const cd = String(req.query.cd || '994').trim()

  try {
    const db = getSqliteDb()
    if (!db) return res.status(404).json({ error: 'Banco SQLite dev.db ainda não inicializado.' })

    const summary = db.prepare(`
      SELECT 
        COUNT(*) as total_linhas,
        ROUND(SUM(valor_plan_diario_cd), 2) as total_valor,
        ROUND(SUM(pecas_plan_diario_cd), 2) as total_pecas,
        ROUND(SUM(pedido_plan_diario_cd), 2) as total_pedidos,
        ROUND(SUM(cub_plan_diario_cd), 2) as total_cub,
        MAX(versao) as versao,
        MAX(arquivo_origem) as arquivo_origem
      FROM pmt_records 
      WHERE cd = ? AND ano = ? AND mes = ?
    `).get(cd, ano, mes)

    const modals = db.prepare(`
      SELECT 
        modal_agrupado,
        COUNT(*) as linhas,
        ROUND(SUM(valor_plan_diario_cd), 2) as valor,
        ROUND(SUM(pecas_plan_diario_cd), 2) as pecas,
        ROUND(SUM(pedido_plan_diario_cd), 2) as pedidos,
        ROUND(SUM(cub_plan_diario_cd), 2) as cub
      FROM pmt_records 
      WHERE cd = ? AND ano = ? AND mes = ?
      GROUP BY modal_agrupado
      ORDER BY valor DESC
    `).all(cd, ano, mes)

    const daily = db.prepare(`
      SELECT 
        dia,
        COUNT(*) as linhas,
        ROUND(SUM(valor_plan_diario_cd), 2) as valor,
        ROUND(SUM(pecas_plan_diario_cd), 2) as pecas,
        ROUND(SUM(pedido_plan_diario_cd), 2) as pedidos
      FROM pmt_records 
      WHERE cd = ? AND ano = ? AND mes = ? AND dia IS NOT NULL
      GROUP BY dia
      ORDER BY dia ASC
    `).all(cd, ano, mes)

    const totalBase = db.prepare(`
      SELECT COUNT(*) as total_geral FROM pmt_records WHERE ano = ? AND mes = ?
    `).get(ano, mes)

    res.json({
      ano,
      mes,
      cd,
      summary: summary || {},
      modals: modals || [],
      daily: daily || [],
      totalGeralLinhas: totalBase ? totalBase.total_geral : 0
    })
  } catch (err) {
    console.error('Erro /api/pmt/summary:', err)
    res.status(500).json({ error: err.message })
  }
})

// Importação / Atualização da base do PMT (substituindo o mês com a nova versão)
app.post('/api/pmt/import', (req, res) => {
  const { ano = 2026, mes = 10, versao = 'v14', replace = true, filename = 'PMT_out_2026.xlsx' } = req.body || {}
  const filePath = path.join(__dirname, '../PMTs', filename)

  if (!fs.existsSync(filePath)) {
    return res.status(400).json({ error: `Arquivo ${filename} não encontrado na pasta PMTs/` })
  }

  const scriptPath = path.join(__dirname, '../scripts/import_pmt.py')
  const cmd = `python "${scriptPath}" --file "${filePath}" --ano ${ano} --mes ${mes} --versao "${versao}" ${replace ? '--replace' : ''}`

  exec(cmd, { cwd: path.join(__dirname, '..') }, (error, stdout, stderr) => {
    if (error) {
      console.error('Erro executando import_pmt.py:', stderr || error)
      return res.status(500).json({ error: stderr || error.message })
    }
    try {
      const result = JSON.parse(stdout)
      res.json(result)
    } catch {
      res.json({ success: true, message: stdout })
    }
  })
})

// Histórico de importações
app.get('/api/pmt/history', (req, res) => {
  try {
    const db = getSqliteDb()
    if (!db) return res.json([])
    const imports = db.prepare(`
      SELECT * FROM pmt_imports ORDER BY id DESC LIMIT 20
    `).all()
    res.json(imports)
  } catch (e) {
    res.json([])
  }
})

// Matriz diária por Modal ou por Categoria de Produtividade para o indicador (Pedidos TT, Peças TT, Cubagem TT)
app.get('/api/pmt/daily-matrix', (req, res) => {
  const ano = parseInt(req.query.ano || '2026', 10)
  const mes = parseInt(req.query.mes || '10', 10)
  const cd = String(req.query.cd || '994').trim()
  const groupBy = String(req.query.groupBy || 'modal').trim() // 'modal' ou 'categoria_produtividade'

  try {
    const db = getSqliteDb()
    if (!db) return res.status(404).json({ error: 'Banco SQLite dev.db não disponível.' })

    const daysInMonth = new Date(ano, mes, 0).getDate()
    const weekdayLetters = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S']
    
    const days = []
    for (let d = 1; d <= daysInMonth; d++) {
      const dateObj = new Date(ano, mes - 1, d)
      const dayStr = String(d).padStart(2, '0')
      days.push({
        day: d,
        dayStr: dayStr,
        weekdayLetter: weekdayLetters[dateObj.getDay()]
      })
    }

    const isCategoria = groupBy === 'categoria_produtividade' || groupBy === 'categoria'
    const groupCol = isCategoria ? 'categoria_produtividade' : 'modal'

    const expectedModals = [
      '1. Courier',
      '10. Ecom Fulfillment',
      '12. Roteiro Y',
      '13. Abastecimento',
      '14. Transferência 1P',
      '16. Transferência HUB',
      '2. Rodo',
      '3. Retira Loja 1P',
      '6. Retira Loja 3P',
      '9. Ecom 1P'
    ]

    const expectedCategorias = [
      'ATACADO',
      'BENS DE CONSUMO (MERCADO)',
      'COFRE',
      'COLCHAO / ESTOFADO',
      'CROSS LEVE',
      'CROSS PESADO',
      'DIVERSOS',
      'ELETRO PESADO',
      'MADEIRA',
      'PNEUS',
      'TV'
    ]

    const targetList = isCategoria ? expectedCategorias : expectedModals

    const rows = db.prepare(`
      SELECT 
        ${groupCol} as group_name,
        SUBSTR(dia, 9, 2) as dia_mes,
        SUM(pedido_plan_diario_cd) as pedidos,
        SUM(pecas_plan_diario_cd) as pecas,
        SUM(cub_plan_diario_cd) as cub
      FROM pmt_records
      WHERE cd = ? AND ano = ? AND mes = ? AND dia IS NOT NULL AND ${groupCol} IS NOT NULL AND ${groupCol} != '' AND ${groupCol} != '-'
      GROUP BY ${groupCol}, dia_mes
    `).all(cd, ano, mes)

    const data = {
      pedidos: {},
      pecas: {},
      cubagem: {}
    }

    targetList.forEach(m => {
      data.pedidos[m] = { total: 0 }
      data.pecas[m] = { total: 0 }
      data.cubagem[m] = { total: 0 }
      days.forEach(d => {
        data.pedidos[m][d.dayStr] = 0
        data.pecas[m][d.dayStr] = 0
        data.cubagem[m][d.dayStr] = 0
      })
    })

    rows.forEach(r => {
      const m = r.group_name
      const d = r.dia_mes
      if (data.pedidos[m]) {
        const ped = Number(r.pedidos || 0)
        const pec = Number(r.pecas || 0)
        const cub = Number(r.cub || 0)

        data.pedidos[m][d] = Math.round(ped)
        data.pedidos[m].total += ped

        data.pecas[m][d] = Math.round(pec)
        data.pecas[m].total += pec

        data.cubagem[m][d] = Math.round(cub)
        data.cubagem[m].total += cub
      }
    })

    // Arredonda os totais gerais
    targetList.forEach(m => {
      data.pedidos[m].total = Math.round(data.pedidos[m].total)
      data.pecas[m].total = Math.round(data.pecas[m].total)
      data.cubagem[m].total = Math.round(data.cubagem[m].total)
    })

    // Totais diários e gerais por seção (Pedidos TT, Peças TT, Cubagem TT)
    const totals = {
      pedidos: { total: 0 },
      pecas: { total: 0 },
      cubagem: { total: 0 }
    }

    days.forEach(d => {
      let sumPed = 0
      let sumPec = 0
      let sumCub = 0
      targetList.forEach(m => {
        sumPed += data.pedidos[m][d.dayStr] || 0
        sumPec += data.pecas[m][d.dayStr] || 0
        sumCub += data.cubagem[m][d.dayStr] || 0
      })
      totals.pedidos[d.dayStr] = sumPed
      totals.pedidos.total += sumPed

      totals.pecas[d.dayStr] = sumPec
      totals.pecas.total += sumPec

      totals.cubagem[d.dayStr] = sumCub
      totals.cubagem.total += sumCub
    })

    // Totais finais arredondados correspondentes aos somatórios brutos
    let rawTotalPed = 0, rawTotalPec = 0, rawTotalCub = 0
    rows.forEach(r => {
      rawTotalPed += Number(r.pedidos || 0)
      rawTotalPec += Number(r.pecas || 0)
      rawTotalCub += Number(r.cub || 0)
    })
    totals.pedidos.total = Math.round(rawTotalPed)
    totals.pecas.total = Math.round(rawTotalPec)
    totals.cubagem.total = Math.round(rawTotalCub)

    res.json({
      ano,
      mes,
      cd,
      groupBy: isCategoria ? 'categoria_produtividade' : 'modal',
      days,
      modals: targetList,
      data,
      totals
    })
  } catch (err) {
    console.error('Erro /api/pmt/daily-matrix:', err)
    res.status(500).json({ error: err.message })
  }
})

// =========================================================================
// ENDPOINTS DE COLABORADORES (Quadro TT / Modelo Pessoas)
// Persistência com Supabase (PostgreSQL) + Fallback automático em SQLite dev.db
// =========================================================================

// Função auxiliar para mapear item camelCase <-> snake_case
function mapToDbRow(item) {
  return {
    id: String(item.id || '').trim(),
    contratado: String(item.contratado || '').trim(),
    cargo: String(item.cargo || '').trim(),
    centro_de_custo: String(item.centroDeCusto || item.centro_de_custo || '').trim(),
    cd: String(item.cd || '994').trim(),
    login: item.login || null,
    cpf: item.cpf || null,
    rg: item.rg || null,
    sexo: item.sexo || null,
    cargo_anterior: item.cargoAnterior || item.cargo_anterior || null,
    data_admissao: item.dataAdmissao || item.data_admissao || null,
    data_nascimento: item.dataNascimento || item.data_nascimento || null,
    situacao_sistema: item.situacaoSistema || item.situacao_sistema || 'Em Atividade Normal',
    status: item.status || null,
    possui_medidas: item.possuiMedidas || item.possui_medidas || null,
    possui_feedback: item.possuiFeedback || item.possui_feedback || null,
    id_lider: item.idLider || item.id_lider || null,
    nome_lider: item.nomeLider || item.nome_lider || null,
    setor: item.setor || null,
    turno: item.turno || null,
    ferias: item.ferias || null,
    cod_centro_custo: item.codCentroCusto || item.cod_centro_custo || null,
    gerencia: item.gerencia || null,
    periodo_45_dias: item.periodo45Dias || item.periodo_45_dias || null,
    periodo_90_dias: item.periodo90Dias || item.periodo_90_dias || null,
    dia_niver: item.diaNiver || item.dia_niver || null,
    mes_niver: item.mesNiver || item.mes_niver || null,
    aniversario: item.aniversario || null,
    nova_idade: item.novaIdade || item.nova_idade || null,
    tempo_de_empresa: item.tempoDeEmpresa || item.tempo_de_empresa || null,
    mes_adm: item.mesAdm || item.mes_adm || null,
    dia_adm: item.diaAdm || item.dia_adm || null,
    ano_adm: item.anoAdm || item.ano_adm || null,
    updated_at: new Date().toISOString()
  }
}

function mapFromDbRow(row) {
  return {
    id: row.id,
    contratado: row.contratado,
    cargo: row.cargo,
    centroDeCusto: row.centro_de_custo,
    cd: row.cd || '994',
    login: row.login || '',
    cpf: row.cpf || '',
    rg: row.rg || '',
    sexo: row.sexo || '',
    cargoAnterior: row.cargo_anterior || '',
    dataAdmissao: row.data_admissao || '',
    dataNascimento: row.data_nascimento || '',
    situacaoSistema: row.situacao_sistema || 'Em Atividade Normal',
    status: row.status || '',
    possuiMedidas: row.possui_medidas || '',
    possuiFeedback: row.possui_feedback || '',
    idLider: row.id_lider || '',
    nomeLider: row.nome_lider || '',
    setor: row.setor || '',
    turno: row.turno || '',
    ferias: row.ferias || '',
    codCentroCusto: row.cod_centro_custo || '',
    gerencia: row.gerencia || '',
    periodo45Dias: row.periodo_45_dias || '',
    periodo90Dias: row.periodo_90_dias || '',
    diaNiver: row.dia_niver || '',
    mesNiver: row.mes_niver || '',
    aniversario: row.aniversario || '',
    novaIdade: row.nova_idade || '',
    tempoDeEmpresa: row.tempo_de_empresa || '',
    mesAdm: row.mes_adm || '',
    diaAdm: row.dia_adm || '',
    anoAdm: row.ano_adm || '',
    createdAt: row.created_at
  }
}

// 1. LISTAR TODOS OS COLABORADORES
app.get('/api/colaboradores', async (req, res) => {
  try {
    // Tenta carregar do Supabase primeiro
    const { data: supaData, error } = await supabase
      .from('colaboradores')
      .select('*')
      .order('contratado', { ascending: true })

    if (!error && Array.isArray(supaData) && supaData.length > 0) {
      return res.json({ success: true, source: 'supabase', count: supaData.length, data: supaData.map(mapFromDbRow) })
    }

    // Fallback: consulta tabela no SQLite local
    const db = getSqliteDb()
    if (db) {
      const rows = db.prepare('SELECT * FROM colaboradores ORDER BY contratado ASC').all()
      if (rows && rows.length > 0) {
        return res.json({ success: true, source: 'sqlite', count: rows.length, data: rows.map(mapFromDbRow) })
      }
    }

    // Se ainda vazio, retorna array vazio
    res.json({ success: true, source: 'empty', count: 0, data: [] })
  } catch (err) {
    console.error('Erro get /api/colaboradores:', err)
    // Tenta fallback sqlite
    const db = getSqliteDb()
    if (db) {
      try {
        const rows = db.prepare('SELECT * FROM colaboradores ORDER BY contratado ASC').all()
        return res.json({ success: true, source: 'sqlite-fallback', count: rows.length, data: rows.map(mapFromDbRow) })
      } catch (e) {
        console.error('Erro fallback sqlite:', e)
      }
    }
    res.status(500).json({ error: err.message, data: [] })
  }
})

// 2. SALVAR/CADASTRAR INDIVIDUAL (UPSERT)
app.post('/api/colaboradores', async (req, res) => {
  const item = req.body
  if (!item || !item.id || !item.contratado) {
    return res.status(400).json({ error: 'ID e Contratado são campos obrigatórios.' })
  }

  const row = mapToDbRow(item)

  // Salva no SQLite local
  const db = getSqliteDb()
  if (db) {
    try {
      const stmt = db.prepare(`
        INSERT INTO colaboradores (
          id, contratado, cargo, centro_de_custo, cd, login, cpf, rg, sexo,
          cargo_anterior, data_admissao, data_nascimento, situacao_sistema, status,
          possui_medidas, possui_feedback, id_lider, nome_lider, setor, turno, ferias,
          cod_centro_custo, gerencia, periodo_45_dias, periodo_90_dias, dia_niver,
          mes_niver, aniversario, nova_idade, tempo_de_empresa, mes_adm, dia_adm, ano_adm, updated_at
        ) VALUES (
          @id, @contratado, @cargo, @centro_de_custo, @cd, @login, @cpf, @rg, @sexo,
          @cargo_anterior, @data_admissao, @data_nascimento, @situacao_sistema, @status,
          @possui_medidas, @possui_feedback, @id_lider, @nome_lider, @setor, @turno, @ferias,
          @cod_centro_custo, @gerencia, @periodo_45_dias, @periodo_90_dias, @dia_niver,
          @mes_niver, @aniversario, @nova_idade, @tempo_de_empresa, @mes_adm, @dia_adm, @ano_adm, @updated_at
        ) ON CONFLICT(id) DO UPDATE SET
          contratado=excluded.contratado,
          cargo=excluded.cargo,
          centro_de_custo=excluded.centro_de_custo,
          cd=excluded.cd,
          login=excluded.login,
          cpf=excluded.cpf,
          rg=excluded.rg,
          sexo=excluded.sexo,
          cargo_anterior=excluded.cargo_anterior,
          data_admissao=excluded.data_admissao,
          data_nascimento=excluded.data_nascimento,
          situacao_sistema=excluded.situacao_sistema,
          status=excluded.status,
          possui_medidas=excluded.possui_medidas,
          possui_feedback=excluded.possui_feedback,
          id_lider=excluded.id_lider,
          nome_lider=excluded.nome_lider,
          setor=excluded.setor,
          turno=excluded.turno,
          ferias=excluded.ferias,
          cod_centro_custo=excluded.cod_centro_custo,
          gerencia=excluded.gerencia,
          periodo_45_dias=excluded.periodo_45_dias,
          periodo_90_dias=excluded.periodo_90_dias,
          dia_niver=excluded.dia_niver,
          mes_niver=excluded.mes_niver,
          aniversario=excluded.aniversario,
          nova_idade=excluded.nova_idade,
          tempo_de_empresa=excluded.tempo_de_empresa,
          mes_adm=excluded.mes_adm,
          dia_adm=excluded.dia_adm,
          ano_adm=excluded.ano_adm,
          updated_at=excluded.updated_at
      `)
      stmt.run(row)
    } catch (e) {
      console.error('Erro ao salvar colaborador no SQLite:', e)
    }
  }

  // Tenta salvar também no Supabase
  try {
    await supabase
      .from('colaboradores')
      .upsert(row, { onConflict: 'id' })
  } catch (err) {
    console.error('Aviso ao sincronizar colaborador no Supabase:', err.message)
  }

  res.json({ success: true, item: mapFromDbRow(row) })
})

// 3. SALVAR EM LOTE (IMPORTAÇÃO EM MASSA / SINCRONIZAÇÃO)
app.post('/api/colaboradores/bulk', async (req, res) => {
  const { items, replaceAll } = req.body
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'Nenhum colaborador informado para importação.' })
  }

  const rows = items.map(mapToDbRow)

  // Salva no SQLite local com transação
  const db = getSqliteDb()
  if (db) {
    try {
      db.exec('BEGIN TRANSACTION;')
      if (replaceAll) {
        db.exec('DELETE FROM colaboradores;')
      }

      const stmt = db.prepare(`
        INSERT INTO colaboradores (
          id, contratado, cargo, centro_de_custo, cd, login, cpf, rg, sexo,
          cargo_anterior, data_admissao, data_nascimento, situacao_sistema, status,
          possui_medidas, possui_feedback, id_lider, nome_lider, setor, turno, ferias,
          cod_centro_custo, gerencia, periodo_45_dias, periodo_90_dias, dia_niver,
          mes_niver, aniversario, nova_idade, tempo_de_empresa, mes_adm, dia_adm, ano_adm, updated_at
        ) VALUES (
          @id, @contratado, @cargo, @centro_de_custo, @cd, @login, @cpf, @rg, @sexo,
          @cargo_anterior, @data_admissao, @data_nascimento, @situacao_sistema, @status,
          @possui_medidas, @possui_feedback, @id_lider, @nome_lider, @setor, @turno, @ferias,
          @cod_centro_custo, @gerencia, @periodo_45_dias, @periodo_90_dias, @dia_niver,
          @mes_niver, @aniversario, @nova_idade, @tempo_de_empresa, @mes_adm, @dia_adm, @ano_adm, @updated_at
        ) ON CONFLICT(id) DO UPDATE SET
          contratado=excluded.contratado,
          cargo=excluded.cargo,
          centro_de_custo=excluded.centro_de_custo,
          cd=excluded.cd,
          login=excluded.login,
          cpf=excluded.cpf,
          rg=excluded.rg,
          sexo=excluded.sexo,
          cargo_anterior=excluded.cargo_anterior,
          data_admissao=excluded.data_admissao,
          data_nascimento=excluded.data_nascimento,
          situacao_sistema=excluded.situacao_sistema,
          status=excluded.status,
          possui_medidas=excluded.possui_medidas,
          possui_feedback=excluded.possui_feedback,
          id_lider=excluded.id_lider,
          nome_lider=excluded.nome_lider,
          setor=excluded.setor,
          turno=excluded.turno,
          ferias=excluded.ferias,
          cod_centro_custo=excluded.cod_centro_custo,
          gerencia=excluded.gerencia,
          periodo_45_dias=excluded.periodo_45_dias,
          periodo_90_dias=excluded.periodo_90_dias,
          dia_niver=excluded.dia_niver,
          mes_niver=excluded.mes_niver,
          aniversario=excluded.aniversario,
          nova_idade=excluded.nova_idade,
          tempo_de_empresa=excluded.tempo_de_empresa,
          mes_adm=excluded.mes_adm,
          dia_adm=excluded.dia_adm,
          ano_adm=excluded.ano_adm,
          updated_at=excluded.updated_at
      `)

      for (const r of rows) {
        stmt.run(r)
      }
      db.exec('COMMIT;')
    } catch (e) {
      try { db.exec('ROLLBACK;') } catch {}
      console.error('Erro bulk no SQLite:', e)
    }
  }

  // Tenta salvar também no Supabase (se a tabela estiver criada lá)
  try {
    if (replaceAll) {
      await supabase.from('colaboradores').delete().neq('id', '___non_existent___')
    }
    // Grava em lotes de 100
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100)
      await supabase.from('colaboradores').upsert(chunk, { onConflict: 'id' })
    }
  } catch (err) {
    console.error('Aviso ao sincronizar lote no Supabase:', err.message)
  }

  res.json({ success: true, count: rows.length })
})

// 4. DELETAR INDIVIDUAL
app.delete('/api/colaboradores/:id', async (req, res) => {
  const { id } = req.params
  if (!id) return res.status(400).json({ error: 'ID obrigatório' })

  // SQLite
  const db = getSqliteDb()
  if (db) {
    try {
      db.prepare('DELETE FROM colaboradores WHERE id = ?').run(id)
    } catch (e) {
      console.error('Erro ao deletar no SQLite:', e)
    }
  }

  // Supabase
  try {
    await supabase.from('colaboradores').delete().eq('id', id)
  } catch (err) {
    console.error('Aviso ao deletar no Supabase:', err.message)
  }

  res.json({ success: true, deletedId: id })
})

// 5. DELETAR TODOS
app.delete('/api/colaboradores', async (req, res) => {
  // SQLite
  const db = getSqliteDb()
  if (db) {
    try {
      db.exec('DELETE FROM colaboradores;')
    } catch (e) {
      console.error('Erro ao limpar SQLite:', e)
    }
  }

  // Supabase
  try {
    await supabase.from('colaboradores').delete().neq('id', '___non_existent___')
  } catch (err) {
    console.error('Aviso ao limpar Supabase:', err.message)
  }

  res.json({ success: true, message: 'Todos os colaboradores foram removidos.' })
})

// =========================================================================
// SINCRONIZADOR ORACLE MLPDW -> SUPABASE (CARTEIRA PCP J'S MARTINS)
// =========================================================================

let pcpSyncProcess = null

// Disparar sincronização
app.post('/api/pcp/sync-oracle', (req, res) => {
  const statusFile = path.join(__dirname, '../scripts/sync_pcp_status.json')
  
  if (pcpSyncProcess) {
    return res.status(409).json({ 
      error: 'Uma sincronização já está em andamento.',
      status: 'running' 
    })
  }

  const scriptPath = path.join(__dirname, '../scripts/sync_pcp_oracle.py')
  
  try {
    fs.writeFileSync(statusFile, JSON.stringify({
      status: 'running',
      step: 'starting',
      progress: 5,
      message: 'Iniciando sincronizador Python...',
      updated_at: new Date().toISOString()
    }, null, 2), 'utf-8')
  } catch (e) {
    console.error('Erro ao escrever status inicial:', e)
  }

  pcpSyncProcess = exec(`python "${scriptPath}"`, { windowsHide: true }, (error, stdout, stderr) => {
    pcpSyncProcess = null
    if (error) {
      console.error('Erro no sync PCP Oracle:', stderr || error.message)
      try {
        fs.writeFileSync(statusFile, JSON.stringify({
          status: 'error',
          step: 'failed',
          progress: 0,
          message: stderr || error.message,
          updated_at: new Date().toISOString()
        }, null, 2), 'utf-8')
      } catch {}
    } else {
      console.log('Sync PCP Oracle concluído com sucesso!')
    }
  })

  return res.json({ 
    success: true, 
    message: 'Sincronização iniciada com sucesso.',
    status: 'running'
  })
})

// Consultar status da sincronização
app.get('/api/pcp/sync-status', (req, res) => {
  const statusFile = path.join(__dirname, '../scripts/sync_pcp_status.json')
  if (!fs.existsSync(statusFile)) {
    return res.json({ status: 'idle', message: 'Nenhuma sincronização recente.' })
  }

  try {
    const content = JSON.parse(fs.readFileSync(statusFile, 'utf-8') || '{}')
    return res.json(content)
  } catch (err) {
    return res.json({ status: 'unknown', error: err.message })
  }
})

let estoqueSyncProcess = null

// Disparar sincronização do Estoque WIS (EstoqueCD.sql)
app.post('/api/estoque/sync-wis', (req, res) => {
  if (estoqueSyncProcess) {
    return res.status(409).json({ 
      error: 'Uma sincronização de estoque já está em andamento.',
      status: 'running' 
    })
  }

  const scriptPath = path.join(__dirname, '../scripts/sync_estoque_wis.py')
  estoqueSyncProcess = exec(`python "${scriptPath}"`, { windowsHide: true }, (error, stdout, stderr) => {
    estoqueSyncProcess = null
    if (error) {
      console.error('Erro no sync Estoque WIS:', stderr || error.message)
    } else {
      console.log('Sync Estoque WIS concluído com sucesso!')
    }
  })

  return res.json({ 
    success: true, 
    message: 'Sincronização de Estoque WIS iniciada com sucesso.',
    status: 'running'
  })
})

// Enviar imagem do Painel Operacional PCP para o Google Chat via Webhook
app.post('/api/gchat/send', async (req, res) => {
  try {
    const {
      webhookUrl: reqWebhookUrl,
      imageBase64,
      imageUrl: reqImageUrl,
      title = 'Painel Operacional por Modalidade - CD 994',
      subtitle,
      summaryText,
      origin = 'Manual',
      slotKey = ''
    } = req.body || {}

    let webhookUrl = String(reqWebhookUrl || '').trim()
    if (!webhookUrl) {
      const { data: cfgRow } = await supabase
        .from('performance_metrics')
        .select('value')
        .eq('cell_key', 'pcp_gchat_config')
        .maybeSingle()
      if (cfgRow?.value) {
        try {
          const parsed = typeof cfgRow.value === 'string' ? JSON.parse(cfgRow.value) : cfgRow.value
          webhookUrl = String(parsed.webhookUrl || '').trim()
        } catch {}
      }
    }

    if (!webhookUrl || !webhookUrl.startsWith('https://chat.googleapis.com/')) {
      return res.status(400).json({ error: 'URL do Webhook do Google Chat inválida ou não configurada.' })
    }

    let publicImageUrl = String(reqImageUrl || '').trim()

    if (!publicImageUrl && imageBase64) {
      const cleaned = String(imageBase64).replace(/^data:image\/\w+;base64,/, '')
      const buffer = Buffer.from(cleaned, 'base64')
      const fileName = `painel_operacional_${Date.now()}.png`

      const { error: uploadError } = await supabase.storage
        .from('pcp-gchat-prints')
        .upload(fileName, buffer, {
          contentType: 'image/png',
          upsert: true
        })

      if (uploadError) {
        return res.status(500).json({
          error: `Falha ao salvar imagem no Supabase Storage: ${uploadError.message}`,
          fallbackToSentinel: true
        })
      }

      publicImageUrl = `${supabaseUrl}/storage/v1/object/public/pcp-gchat-prints/${fileName}`
    }

    if (!publicImageUrl) {
      return res.status(400).json({ error: 'Imagem do painel não fornecida.' })
    }

    const nowBR = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    const finalSubtitle = subtitle || `Atualizado em ${nowBR} • Envio ${origin}`

    const widgets = [
      {
        image: {
          imageUrl: publicImageUrl,
          altText: title,
          onClick: {
            openLink: { url: publicImageUrl }
          }
        }
      }
    ]

    if (summaryText) {
      widgets.push({
        decoratedText: {
          topLabel: 'Resumo Consolidado',
          text: summaryText,
          wrapText: true
        }
      })
    }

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

    const payload = {
      cardsV2: [
        {
          cardId: `pcp-painel-${Date.now()}`,
          card: {
            header: {
              title,
              subtitle: finalSubtitle
            },
            sections: [{ widgets }]
          }
        }
      ]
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

    const lastSendInfo = {
      sent_at: nowBR,
      sent_iso: new Date().toISOString(),
      origin,
      status: 'success',
      image_url: publicImageUrl,
      slot_key: slotKey || '',
      message: `Enviado com sucesso (${origin}) em ${nowBR}`
    }

    try {
      await supabase
        .from('performance_metrics')
        .upsert({ cell_key: 'pcp_gchat_last_send', value: JSON.stringify(lastSendInfo) }, { onConflict: 'cell_key' })
    } catch {}

    return res.json({
      success: true,
      imageUrl: publicImageUrl,
      lastSend: lastSendInfo
    })
  } catch (err) {
    console.error('Erro /api/gchat/send:', err)
    return res.status(500).json({ error: err?.message || 'Erro interno ao enviar para o GChat.' })
  }
})

// Envio de mensagem / relatório / gráfico para o Google Chat (Canal exclusivo Muse AI / Central Operacional -> muse_gchat_config)
app.post('/api/gchat/muse', async (req, res) => {
  try {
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
        widgets.push({ textParagraph: { text } })
      }
      widgets.push({
        image: {
          imageUrl: publicImageUrl,
          altText: title || 'Relatório / Gráfico CD 994',
          onClick: { openLink: { url: publicImageUrl } }
        }
      })
      widgets.push({
        buttonList: {
          buttons: [
            {
              text: 'Ampliar Imagem (Alta Resolução)',
              onClick: { openLink: { url: publicImageUrl } }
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
})

// Consulta ao vivo na API PCP Magalu (executa scripts/sync_pcp_api.py --live-query localmente)
app.post('/api/pcp-api/live-query', (req, res) => {
  const filters = req.body || {}
  const scriptPath = path.join(__dirname, '../scripts/sync_pcp_api.py')
  execFile(
    'python',
    [scriptPath, '--live-query', JSON.stringify(filters)],
    { cwd: path.join(__dirname, '..'), maxBuffer: 25 * 1024 * 1024, timeout: 90000 },
    (err, stdout, stderr) => {
      if (err) {
        console.error('Erro /api/pcp-api/live-query:', stderr || err.message)
        return res.status(500).json({ success: false, error: stderr || err.message })
      }
      try {
        const parsed = JSON.parse(stdout.trim())
        return res.json(parsed)
      } catch (e) {
        return res.status(500).json({ success: false, error: 'Resposta inválida do script Python', raw: stdout.slice(0, 500) })
      }
    }
  )
})

// Dispara sincronização em segundo plano da API PCP Magalu -> Supabase Storage
app.post('/api/pcp-api/sync', (req, res) => {
  const days = Number(req.body?.days || 90)
  const force = Boolean(req.body?.force)
  const fast = Boolean(req.body?.fast)
  const scriptPath = path.join(__dirname, '../scripts/sync_pcp_api.py')
  const args = [scriptPath, '--days', String(days), '--once']
  if (force) args.push('--force')
  if (fast) args.push('--fast')
  try {
    const child = spawn('python', args, {
      cwd: path.join(__dirname, '..'),
      detached: true,
      windowsHide: true,
      stdio: 'ignore'
    })
    child.unref()
    return res.json({ success: true, message: `Sincronização API PCP (${days} dias) iniciada em segundo plano.` })
  } catch (err) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao iniciar sincronização.' })
  }
})

// Cache em memória das abas descobertas por spreadsheetId (evita baixar /htmlview a cada clique)
const GRADE_TABS_CACHE = new Map()

// Consulta os IDs de lote já lançados na planilha da Grade (Google Sheets: GRADE_V1 + LOTES)
app.all('/api/pcp-carga/grade-lotes', async (req, res) => {
  const fetchWithTimeout = async (url, timeoutMs = 12000) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'Mozilla/5.0' } })
    } finally {
      clearTimeout(timer)
    }
  }
  const extractLotes = (csvText, targetSet) => {
    for (const line of csvText.split(/\r?\n/)) {
      const cleaned = line.replace(/"/g, '').trim()
      if (!cleaned) continue
      const normalized = cleaned.replace(/(\d)\.(\d{3})(?=\.|\b)/g, '$1$2')
      const tokens = normalized.match(/\b\d{4,12}\b/g)
      if (tokens) {
        for (const t of tokens) targetSet.add(t)
      }
    }
  }
  try {
    const DEFAULT_GRADE_URL = 'https://docs.google.com/spreadsheets/d/1ZyYr_e4ylQ0w-3daE3Ji8BGm524mXd7VzzW1nJkX0II/edit?usp=sharing'
    const DEFAULT_GRADE_GID = '429711062'
    const GRADE_EXPORT_MAX_ROW = 20000
    let sheetUrl = String(req.body?.sheetUrl || req.query?.sheetUrl || '').trim()
    let loteColumn = String(req.body?.loteColumn || req.query?.loteColumn || '').trim().toUpperCase()
    let reqGid = String(req.body?.gid || req.query?.gid || '').trim()
    let tabName = String(req.body?.tabName || req.query?.tabName || '').trim()

    let prevCacheLotes = []
    let prevCacheSpreadsheetId = ''
    let prevCacheTabs = null
    try {
      const { data: rows } = await supabase
        .from('performance_metrics')
        .select('cell_key, value')
        .in('cell_key', ['pcp_carga_grade_config', 'pcp_carga_grade_cache'])
      for (const row of rows || []) {
        if (row.cell_key === 'pcp_carga_grade_config' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (!sheetUrl && parsed.sheetUrl) sheetUrl = String(parsed.sheetUrl).trim()
          if (!loteColumn && parsed.loteColumn) loteColumn = String(parsed.loteColumn).trim().toUpperCase()
        }
        if (row.cell_key === 'pcp_carga_grade_cache' && row.value) {
          const parsed = typeof row.value === 'string' ? JSON.parse(row.value) : row.value
          if (Array.isArray(parsed.lotes)) prevCacheLotes = parsed.lotes
          if (parsed.spreadsheetId) prevCacheSpreadsheetId = String(parsed.spreadsheetId)
          if (parsed.tabs && parsed.tabs.gradeGid) prevCacheTabs = parsed.tabs
        }
      }
    } catch {}

    if (!sheetUrl) sheetUrl = DEFAULT_GRADE_URL
    if (!/^[A-Z]{1,2}$/.test(loteColumn)) loteColumn = 'M'

    const idMatch = sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)
    const gidMatch = sheetUrl.match(/[?#&]gid=(\d+)/)
    const spreadsheetId = idMatch ? idMatch[1] : ''
    if (!spreadsheetId) {
      return res.status(400).json({ success: false, error: 'URL da planilha Google Sheets inválida.' })
    }

    let tabs = GRADE_TABS_CACHE.get(spreadsheetId)
    if (!tabs && prevCacheSpreadsheetId === spreadsheetId && prevCacheTabs?.gradeGid) {
      tabs = prevCacheTabs
      GRADE_TABS_CACHE.set(spreadsheetId, tabs)
    }
    if (!tabs) {
      if (spreadsheetId === '1ZyYr_e4ylQ0w-3daE3Ji8BGm524mXd7VzzW1nJkX0II') {
        tabs = { gradeGid: DEFAULT_GRADE_GID, gradeTabName: 'GRADE_V1', lotesGid: '636666666' }
      } else {
        tabs = { gradeGid: DEFAULT_GRADE_GID, gradeTabName: 'GRADE_V1', lotesGid: '' }
        try {
          const htmlRes = await fetchWithTimeout(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/htmlview`, 8000)
          if (htmlRes.ok) {
            const html = await htmlRes.text()
            const matches = [...html.matchAll(/name:\s*"([^"]+)",\s*pageUrl:\s*"[^"]+",\s*gid:\s*"(\d+)"/g)]
            const gradeTab = matches.find(m => /grade/i.test(m[1])) || matches[0]
            const lotesTab = matches.find(m => /^lotes$/i.test(m[1].trim()))
            if (gradeTab) {
              tabs.gradeTabName = gradeTab[1]
              tabs.gradeGid = gradeTab[2]
            }
            if (lotesTab) tabs.lotesGid = lotesTab[2]
            GRADE_TABS_CACHE.set(spreadsheetId, tabs)
          }
        } catch {}
      }
    }

    const gid = reqGid || (gidMatch ? gidMatch[1] : '') || tabs.gradeGid
    if (!tabName) tabName = tabs.gradeTabName || (gid ? `gid=${gid}` : 'Padrão')

    const cacheBuster = Date.now()
    const colRange = `${loteColumn}1:${loteColumn}${GRADE_EXPORT_MAX_ROW}`
    // /export?format=csv com range limitado inclui TODAS as linhas ocultas/recolhidas por agrupamento!
    const exportGradeUrl = gid
      ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}&range=${colRange}&_=${cacheBuster}`
      : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&range=${colRange}&_=${cacheBuster}`

    const tq = encodeURIComponent(`select ${loteColumn} where ${loteColumn} is not null`)
    const gvizUrl = gid
      ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&gid=${gid}&tq=${tq}&_=${cacheBuster}`
      : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&tq=${tq}&_=${cacheBuster}`

    const tasks = [
      fetchWithTimeout(exportGradeUrl, 35000).then(async r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return await r.text()
      }),
      fetchWithTimeout(gvizUrl, 15000).then(async r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return await r.text()
      })
    ]
    const hasLotesTab = Boolean(tabs.lotesGid && tabs.lotesGid !== gid)
    if (hasLotesTab) {
      const lotesUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${tabs.lotesGid}&_=${cacheBuster}`
      tasks.push(
        fetchWithTimeout(lotesUrl, 12000).then(async r => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`)
          return await r.text()
        })
      )
    }

    const settled = await Promise.allSettled(tasks)
    const exportOk = settled[0]?.status === 'fulfilled' && Boolean(settled[0].value)
    const lotesTabOk = hasLotesTab && settled[2]?.status === 'fulfilled' && Boolean(settled[2].value)

    const lotesSet = new Set()
    let okCount = 0
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) {
        okCount++
        extractLotes(s.value, lotesSet)
      }
    }
    if (okCount > 0 && (!exportOk || (hasLotesTab && !lotesTabOk)) && prevCacheSpreadsheetId === spreadsheetId) {
      for (const l of prevCacheLotes) lotesSet.add(l)
    }
    if (okCount === 0) {
      const firstErr = settled.find(s => s.status === 'rejected')
      throw firstErr?.reason || new Error('Não foi possível ler a planilha da Grade.')
    }

    const lotes = Array.from(lotesSet)
    const checkedAt = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
    const labelTab = lotesTabOk ? `${tabName} + LOTES` : tabName

    try {
      await supabase
        .from('performance_metrics')
        .upsert(
          {
            cell_key: 'pcp_carga_grade_cache',
            value: JSON.stringify({ spreadsheetId, lotes, count: lotes.length, tabName: labelTab, checked_at: checkedAt, tabs }),
            updated_at: new Date().toISOString()
          },
          { onConflict: 'cell_key' }
        )
    } catch {}

    return res.json({
      success: true,
      lotes,
      count: lotes.length,
      sheetUrl,
      gid: gid || '',
      tabName: labelTab,
      loteColumn,
      checked_at: checkedAt,
      includedHiddenRows: exportOk
    })
  } catch (err) {
    const isAbort = err?.name === 'AbortError'
    console.error('Erro /api/pcp-carga/grade-lotes:', err)
    return res.status(isAbort ? 504 : 500).json({
      success: false,
      error: isAbort
        ? 'Google Sheets demorou mais de 35s para responder (planilha recalculando fórmulas). Clique em "Verificar Grade" novamente.'
        : (err?.message || 'Erro ao consultar a Grade.')
    })
  }
})

// Consulta o Painel do Cronograma diretamente da aba GRADE_V1 da planilha da Grade
app.all('/api/pcp-carga/grade-cronograma', async (req, res) => {
  try {
    const mod = await import('../api/pcp-carga/grade-cronograma.js')
    return await mod.default(req, res)
  } catch (err) {
    console.error('Erro /api/pcp-carga/grade-cronograma:', err)
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao consultar Cronograma.' })
  }
})

// Consulta ao vivo no Controle de Carga (executa scripts/sync_pcp_api.py --cargas-live-query localmente)
app.post('/api/pcp-carga/live-query', (req, res) => {
  const filters = req.body || {}
  const scriptPath = path.join(__dirname, '../scripts/sync_pcp_api.py')
  execFile(
    'python',
    [scriptPath, '--cargas-live-query', JSON.stringify(filters)],
    { cwd: path.join(__dirname, '..'), maxBuffer: 25 * 1024 * 1024, timeout: 90000 },
    (err, stdout, stderr) => {
      if (err) {
        console.error('Erro /api/pcp-carga/live-query:', stderr || err.message)
        return res.status(500).json({ success: false, error: stderr || err.message })
      }
      try {
        const parsed = JSON.parse(stdout.trim())
        return res.json(parsed)
      } catch (e) {
        return res.status(500).json({ success: false, error: 'Resposta inválida do script Python', raw: stdout.slice(0, 500) })
      }
    }
  )
})

// Dispara sincronização em segundo plano do Controle de Carga -> Supabase Storage
app.post('/api/pcp-carga/sync', (req, res) => {
  const days = Number(req.body?.days || 90)
  const force = Boolean(req.body?.force)
  const scriptPath = path.join(__dirname, '../scripts/sync_pcp_api.py')
  const args = [scriptPath, '--cargas', '--days', String(days), '--once']
  if (force) args.push('--force')
  try {
    const child = spawn('python', args, {
      cwd: path.join(__dirname, '..'),
      detached: true,
      windowsHide: true,
      stdio: 'ignore'
    })
    child.unref()
    return res.json({ success: true, message: `Sincronização Controle de Carga (${days} dias) iniciada em segundo plano.` })
  } catch (err) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao iniciar sincronização.' })
  }
})

// Consulta ao vivo no Mobile Entregas (executa scripts/sync_pcp_api.py --entregas-live-query localmente)
app.post('/api/pcp-entregas/live-query', (req, res) => {
  const filters = req.body || {}
  const scriptPath = path.join(__dirname, '../scripts/sync_pcp_api.py')
  execFile(
    'python',
    [scriptPath, '--entregas-live-query', JSON.stringify(filters)],
    { cwd: path.join(__dirname, '..'), maxBuffer: 25 * 1024 * 1024, timeout: 90000 },
    (err, stdout, stderr) => {
      if (err) {
        console.error('Erro /api/pcp-entregas/live-query:', stderr || err.message)
        return res.status(500).json({ success: false, error: stderr || err.message })
      }
      try {
        const parsed = JSON.parse(stdout.trim())
        return res.json(parsed)
      } catch (e) {
        return res.status(500).json({ success: false, error: 'Resposta inválida do script Python', raw: stdout.slice(0, 500) })
      }
    }
  )
})

// Dispara sincronização em segundo plano do Mobile Entregas -> Supabase Storage
app.post('/api/pcp-entregas/sync', (req, res) => {
  const days = Number(req.body?.days || 2)
  const scriptPath = path.join(__dirname, '../scripts/sync_pcp_api.py')
  const args = [scriptPath, '--entregas', '--days', String(days), '--once']
  try {
    const child = spawn('python', args, {
      cwd: path.join(__dirname, '..'),
      detached: true,
      windowsHide: true,
      stdio: 'ignore'
    })
    child.unref()
    return res.json({ success: true, message: `Sincronização Mobile Entregas (${days}d) iniciada em segundo plano.` })
  } catch (err) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao iniciar sincronização.' })
  }
})

// Proxy local de leitura do Cloudflare R2 (espelho do Edge Function api/r2-read.js)
app.get('/api/r2-read', async (req, res) => {
  const rawKey = String(req.query?.key || '').trim().replace(/^\/+/, '')
  const allowed = ['ns-eclusa-base/', 'ns-1p-tableau/', 'ns-base/', 'pcp-api-orders/', 'pcp-controle-carga/', 'pcp-mobile-entregas/', 'pcp-estoque/', 'pcp-checkin-expedicao/', 'pcp-comandas/', 'rpp-estoque/']
  if (!rawKey || rawKey.includes('..') || !allowed.some(p => rawKey.startsWith(p))) {
    return res.status(400).json({ error: 'Invalid key' })
  }
  const r2Base = (process.env.VITE_R2_PUBLIC_URL || 'https://pub-53871ee50c0e40e1b7ddb8d3777b792b.r2.dev').replace(/\/+$/, '')
  try {
    const r = await fetch(`${r2Base}/${rawKey}`)
    if (!r.ok) return res.status(r.status).json({ error: `R2 HTTP ${r.status}` })
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json; charset=utf-8')
    const buf = Buffer.from(await r.arrayBuffer())
    return res.status(200).send(buf)
  } catch (err) {
    return res.status(502).json({ error: err?.message || 'Erro proxy R2' })
  }
})

// Consulta ao vivo no San Diego (executa scripts/sync_pcp_api.py --san-live-query localmente)
app.post('/api/pcp-san/live-query', (req, res) => {
  const filters = req.body || {}
  const scriptPath = path.join(__dirname, '../scripts/sync_pcp_api.py')
  execFile(
    'python',
    [scriptPath, '--san-live-query', JSON.stringify(filters)],
    { cwd: path.join(__dirname, '..'), maxBuffer: 25 * 1024 * 1024, timeout: 60000 },
    (err, stdout, stderr) => {
      if (err) {
        console.error('Erro /api/pcp-san/live-query:', stderr || err.message)
        return res.status(500).json({ success: false, error: stderr || err.message })
      }
      try {
        const parsed = JSON.parse(stdout.trim())
        return res.json(parsed)
      } catch (e) {
        return res.status(500).json({ success: false, error: 'Resposta inválida do script Python', raw: stdout.slice(0, 500) })
      }
    }
  )
})

app.listen(PORT, () => {
  console.log(`Backend API rodando com Supabase em http://localhost:${PORT}`)
})

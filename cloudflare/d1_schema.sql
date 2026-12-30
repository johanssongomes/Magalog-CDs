-- =========================================================================
-- CLOUDFLARE D1 SCHEMA (SQLite) — MAGALOG CDs (100% GRATUITO / EGRESS ILIMITADO)
-- Substitui o Supabase para todas as tabelas do sistema!
-- Como aplicar no painel da Cloudflare:
--   Workers & Pages -> D1 SQL Database -> Create -> nome: magalog-db
--   Console -> cole este arquivo inteiro e clique em Execute.
-- =========================================================================

CREATE TABLE IF NOT EXISTS performance_metrics (
  cell_key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_users (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  colaborador_id TEXT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  name TEXT NOT NULL,
  cargo TEXT,
  role TEXT NOT NULL DEFAULT 'colaborador',
  allowed_pages TEXT DEFAULT '["dashboard","performance","catalog","pmts","inventory"]',
  allowed_subpages TEXT DEFAULT '[]',
  avatar_url TEXT,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pmt_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ano INTEGER NOT NULL,
  mes INTEGER NOT NULL,
  cd TEXT NOT NULL,
  dia TEXT,
  modal_agrupado TEXT,
  sigla TEXT,
  div_moveis TEXT,
  canal_venda TEXT,
  tipo_saida TEXT,
  modal TEXT,
  valor_plan_diario_cd REAL DEFAULT 0,
  pedido_plan_diario_cd REAL DEFAULT 0,
  cub_plan_diario_cd REAL DEFAULT 0,
  pecas_plan_diario_cd REAL DEFAULT 0,
  pedido_unico_plan_diario_cd REAL DEFAULT 0,
  modal_saida TEXT,
  categoria TEXT,
  categoria_produtividade TEXT,
  plataforma_venda TEXT,
  versao TEXT DEFAULT 'v1',
  arquivo_origem TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_pmt_ano_mes ON pmt_records(ano, mes);
CREATE INDEX IF NOT EXISTS idx_pmt_cd_ano_mes ON pmt_records(cd, ano, mes);
CREATE INDEX IF NOT EXISTS idx_pmt_dia ON pmt_records(dia);

CREATE TABLE IF NOT EXISTS pmt_imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ano INTEGER NOT NULL,
  mes INTEGER NOT NULL,
  versao TEXT DEFAULT 'v1',
  arquivo_nome TEXT NOT NULL,
  total_linhas INTEGER DEFAULT 0,
  cd_filtro TEXT DEFAULT '994',
  status TEXT DEFAULT 'concluido',
  substituiu_base INTEGER DEFAULT 1,
  imported_at TEXT DEFAULT (datetime('now'))
);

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
  area TEXT,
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
  selos TEXT DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_colaboradores_cargo ON colaboradores(cargo);
CREATE INDEX IF NOT EXISTS idx_colaboradores_situacao ON colaboradores(situacao_sistema);

CREATE TABLE IF NOT EXISTS base_valores (
  codigo TEXT PRIMARY KEY,
  ibm TEXT,
  custo_inv REAL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_base_valores_ibm ON base_valores(ibm);

CREATE TABLE IF NOT EXISTS useful_links (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'Sistemas Internos',
  icon_color TEXT DEFAULT 'bg-blue-600',
  is_favorite INTEGER DEFAULT 0,
  target_roles TEXT DEFAULT '["admin","gerente","coordenador","supervisor","lider","bp","colaborador"]',
  created_by TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS supply_lojas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codfil INTEGER DEFAULT 994,
  codigo_produto TEXT,
  codproddf TEXT,
  descricao TEXT,
  fisico_994 REAL DEFAULT 0,
  tecnico_994 REAL DEFAULT 0,
  resfis_994 REAL DEFAULT 0,
  reslog_994 REAL DEFAULT 0,
  logico_994 REAL DEFAULT 0,
  transito_994 REAL DEFAULT 0,
  estoque_994 REAL DEFAULT 0,
  filial INTEGER,
  fisico REAL DEFAULT 0,
  tecnico REAL DEFAULT 0,
  resfis REAL DEFAULT 0,
  reslog REAL DEFAULT 0,
  logico REAL DEFAULT 0,
  transito REAL DEFAULT 0,
  estoque_loja REAL DEFAULT 0,
  cmup REAL DEFAULT 0,
  valor_estoque_994 REAL DEFAULT 0,
  status_estoque TEXT,
  desclinha TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_supply_filial ON supply_lojas(filial);
CREATE INDEX IF NOT EXISTS idx_supply_codigo_produto ON supply_lojas(codigo_produto);

CREATE TABLE IF NOT EXISTS pcp_modal_params (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codmodal TEXT UNIQUE NOT NULL,
  modalidade TEXT NOT NULL,
  descricao TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS corporate_meetings (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  meeting_type TEXT NOT NULL DEFAULT 'Reunião de Alinhamento',
  meeting_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  location TEXT,
  organizer TEXT NOT NULL,
  organizer_id TEXT,
  participants TEXT DEFAULT '[]',
  agenda TEXT,
  status TEXT NOT NULL DEFAULT 'Agendada',
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS corporate_meeting_minutes (
  id TEXT PRIMARY KEY,
  meeting_id TEXT,
  title TEXT NOT NULL,
  meeting_date TEXT NOT NULL,
  start_time TEXT,
  end_time TEXT,
  present_participants TEXT DEFAULT '[]',
  absent_participants TEXT DEFAULT '[]',
  objective TEXT,
  agenda_discussed TEXT,
  main_topics TEXT,
  decisions TEXT,
  pending_issues TEXT,
  notes TEXT,
  recorder_name TEXT NOT NULL,
  recorder_id TEXT,
  status TEXT NOT NULL DEFAULT 'Rascunho',
  published_at TEXT,
  version INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS corporate_action_plans (
  id TEXT PRIMARY KEY,
  meeting_id TEXT,
  minute_id TEXT,
  description TEXT NOT NULL,
  assignee TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'Operação',
  start_date TEXT,
  due_date TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'Média',
  status TEXT NOT NULL DEFAULT 'Não iniciada',
  progress INTEGER DEFAULT 0,
  completion_date TEXT,
  comments TEXT,
  history TEXT DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS corporate_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Ritos operacionais',
  description TEXT,
  event_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  location TEXT,
  organizer TEXT NOT NULL,
  target_audience TEXT,
  responsible TEXT,
  status TEXT NOT NULL DEFAULT 'Confirmado',
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

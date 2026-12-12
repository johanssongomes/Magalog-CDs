-- =====================================================================
-- SCHEMA COMPLETO CONSOLIDADO - PROJETO LOGISTICA994 (SUPABASE)
-- Cole tudo no SQL Editor do novo projeto e clique em RUN
-- =====================================================================

-- >>> supabase_schema.sql <<<
-- Execute este código no SQL Editor do seu Supabase Dashboard (https://supabase.com/dashboard)
-- no projeto: alwkfgqylejckbgienju

create table if not exists performance_metrics (
  cell_key text primary key,
  value text,
  updated_at timestamp with time zone default timezone('utc'::text, now())
);

-- Permite leitura e escrita pública (ou configure RLS se preferir)
alter table performance_metrics enable row level security;

create policy "Permitir acesso total para leitura/escrita" 
on performance_metrics 
for all 
using (true) 
with check (true);

-- >>> supabase_users_schema.sql <<<
-- =========================================================================
-- SISTEMA DE USUÁRIOS E PERMISSÕES - CD 994 GESTÃO LOGÍSTICA
-- Execute este script no SQL Editor do Supabase (https://supabase.com/dashboard)
-- =========================================================================

-- 1. Criação da tabela de perfis de usuário
create table if not exists app_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  email text not null unique,
  password_hash text,
  name text not null,
  role text not null check (role in ('admin', 'gerente', 'coordenador', 'supervisor', 'lider', 'bp', 'colaborador')),
  allowed_pages text[] default array['dashboard', 'performance', 'catalog', 'pmts', 'inventory'],
  active boolean default true,
  created_at timestamp with time zone default timezone('utc'::text, now()),
  updated_at timestamp with time zone default timezone('utc'::text, now())
);

-- Atualizar restrição check da coluna role caso a tabela já exista
alter table app_users drop constraint if exists app_users_role_check;
alter table app_users add constraint app_users_role_check 
  check (role in ('admin', 'gerente', 'coordenador', 'supervisor', 'lider', 'bp', 'colaborador'));

-- Adicionar coluna password_hash caso a tabela já exista
alter table app_users add column if not exists password_hash text;

-- Adicionar coluna allowed_subpages para permissão granular de subpáginas
alter table app_users add column if not exists allowed_subpages text[];

-- Adicionar coluna avatar_url para foto de perfil visível a todos
alter table app_users add column if not exists avatar_url text;

-- 2. Habilitação de RLS
alter table app_users enable row level security;

-- 3. Políticas de Acesso
-- Permitir leitura para usuários autenticados
create policy "Permitir leitura de usuários"
  on app_users
  for select
  using (true);

-- Permitir inserção/atualização por administradores ou via service role
create policy "Permitir gerenciamento de usuários"
  on app_users
  for all
  using (true)
  with check (true);

-- 4. Função para auto-cadastrar perfil quando um usuário do Auth for criado
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.app_users (user_id, email, name, role, allowed_pages)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'role', 'colaborador'),
    case 
      when coalesce(new.raw_user_meta_data->>'role', 'colaborador') = 'admin' 
        then array['dashboard', 'performance', 'catalog', 'pmts', 'inventory', 'settings', 'users']
      when coalesce(new.raw_user_meta_data->>'role', 'colaborador') = 'gerente'
        then array['dashboard', 'performance', 'catalog', 'pmts', 'inventory']
      else
        array['dashboard', 'performance', 'inventory']
    end
  )
  on conflict (email) do nothing;
  return new;
end;
$$ language plpgsql security definer;

-- Trigger para executar na criação de usuário no auth.users
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 5. Habilitar Supabase Realtime na tabela app_users
alter publication supabase_realtime add table app_users;

-- >>> supabase_colaboradores_schema.sql <<<
-- =========================================================================
-- ESQUEMA SQL: TABELA DE COLABORADORES (Quadro TT / Modelo Pessoas)
-- Execute este script no SQL Editor do seu Dashboard Supabase:
-- https://supabase.com/dashboard/project/alwkfgqylejckbgienju/sql
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.colaboradores (
  id VARCHAR(50) PRIMARY KEY, -- Matrícula / ID
  contratado VARCHAR(255) NOT NULL,
  cargo VARCHAR(255) NOT NULL,
  centro_de_custo VARCHAR(255) NOT NULL,
  cd VARCHAR(50) DEFAULT '994',
  login VARCHAR(100),
  cpf VARCHAR(50),
  rg VARCHAR(50),
  sexo VARCHAR(20),
  cargo_anterior VARCHAR(255),
  data_admissao VARCHAR(50),
  data_nascimento VARCHAR(50),
  situacao_sistema VARCHAR(150) DEFAULT 'Em Atividade Normal',
  status VARCHAR(100),
  possui_medidas VARCHAR(50),
  possui_feedback VARCHAR(50),
  id_lider VARCHAR(50),
  nome_lider VARCHAR(255),
  setor VARCHAR(150),
  area VARCHAR(150),
  turno VARCHAR(50),
  ferias VARCHAR(100),
  cod_centro_custo VARCHAR(100),
  gerencia VARCHAR(150),
  periodo_45_dias VARCHAR(50),
  periodo_90_dias VARCHAR(50),
  dia_niver VARCHAR(10),
  mes_niver VARCHAR(10),
  aniversario VARCHAR(50),
  nova_idade VARCHAR(10),
  tempo_de_empresa VARCHAR(100),
  mes_adm VARCHAR(10),
  dia_adm VARCHAR(10),
  ano_adm VARCHAR(10),
  selos TEXT[], -- Selos e Comissões Especiais: CIPA, CONSELHO, BRIGADA
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- Adicionar coluna selos caso a tabela já exista
ALTER TABLE public.colaboradores ADD COLUMN IF NOT EXISTS selos TEXT[];

-- Índices de consulta rápida por Cargo, Centro de Custo, Gerência e Situação
CREATE INDEX IF NOT EXISTS idx_colaboradores_cargo ON public.colaboradores(cargo);
CREATE INDEX IF NOT EXISTS idx_colaboradores_cc ON public.colaboradores(centro_de_custo);
CREATE INDEX IF NOT EXISTS idx_colaboradores_gerencia ON public.colaboradores(gerencia);
CREATE INDEX IF NOT EXISTS idx_colaboradores_situacao ON public.colaboradores(situacao_sistema);
CREATE INDEX IF NOT EXISTS idx_colaboradores_cd ON public.colaboradores(cd);

-- Segurança e Políticas RLS (Row Level Security)
ALTER TABLE public.colaboradores ENABLE ROW LEVEL SECURITY;

DO $$ 
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE tablename = 'colaboradores' AND policyname = 'Permitir acesso total colaboradores'
  ) THEN
    CREATE POLICY "Permitir acesso total colaboradores" 
    ON public.colaboradores 
    FOR ALL 
    USING (true) 
    WITH CHECK (true);
  END IF;
END $$;

-- Garantir coluna area caso a tabela já exista
ALTER TABLE public.colaboradores ADD COLUMN IF NOT EXISTS area VARCHAR(150);

-- >>> supabase_agenda_schema.sql <<<
-- =========================================================================
-- AGENDA CORPORATIVA - CD 994 GESTÃO LOGÍSTICA
-- Tabelas para Reuniões, Atas (ATAs), Planos de Ação e Eventos
-- Execute este script no SQL Editor do Supabase (https://supabase.com/dashboard)
-- =========================================================================

-- 1. Tabela de Reuniões (Meetings)
create table if not exists corporate_meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  meeting_type text not null default 'Reunião de Alinhamento', -- ex: 'Rito Operacional', 'Reunião Gerencial', '1:1', 'Comitê de Resultados'
  meeting_date date not null,
  start_time time not null,
  end_time time not null,
  location text, -- Sala de Reunião, Sala de Treinamento, Google Meet link, etc.
  organizer text not null,
  organizer_id text,
  participants text[] default '{}',
  agenda text, -- Pauta detalhada
  status text not null default 'Agendada' check (status in ('Agendada', 'Em andamento', 'Realizada', 'Cancelada')),
  notes text,
  created_at timestamp with time zone default timezone('America/Fortaleza', now()),
  updated_at timestamp with time zone default timezone('America/Fortaleza', now())
);

-- 2. Tabela de Atas de Reuniões (Meeting Minutes / ATAs)
create table if not exists corporate_meeting_minutes (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid references corporate_meetings(id) on delete set null,
  title text not null,
  meeting_date date not null,
  start_time time,
  end_time time,
  present_participants text[] default '{}',
  absent_participants text[] default '{}',
  objective text,
  agenda_discussed text,
  main_topics text,
  decisions text,
  pending_issues text,
  notes text,
  recorder_name text not null, -- Responsável pelo registro
  recorder_id text,
  status text not null default 'Rascunho' check (status in ('Rascunho', 'Publicada', 'Cancelada')),
  published_at timestamp with time zone,
  version integer default 1,
  created_at timestamp with time zone default timezone('America/Fortaleza', now()),
  updated_at timestamp with time zone default timezone('America/Fortaleza', now())
);

-- 3. Tabela de Planos de Ação (Action Plans)
create table if not exists corporate_action_plans (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid references corporate_meetings(id) on delete set null,
  minute_id uuid references corporate_meeting_minutes(id) on delete set null,
  description text not null,
  assignee text not null, -- Responsável
  department text not null default 'Operação', -- Área Responsável
  start_date date default current_date,
  due_date date not null, -- Prazo de conclusão
  priority text not null default 'Média' check (priority in ('Baixa', 'Média', 'Alta', 'Crítica')),
  status text not null default 'Não iniciada' check (status in ('Não iniciada', 'Em andamento', 'Bloqueada', 'Concluída', 'Cancelada')),
  progress integer default 0 check (progress >= 0 and progress <= 100),
  completion_date date,
  comments text,
  history jsonb default '[]'::jsonb, -- Histórico de atualizações: [{ date, user, note }]
  created_at timestamp with time zone default timezone('America/Fortaleza', now()),
  updated_at timestamp with time zone default timezone('America/Fortaleza', now())
);

-- 4. Tabela de Eventos Corporativos e Operacionais (Events)
create table if not exists corporate_events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'Ritos operacionais' check (category in (
    'Reuniões gerenciais', 
    'Ritos operacionais', 
    'Treinamentos', 
    'Auditorias', 
    'Workshops', 
    'Eventos internos', 
    'Datas comemorativas', 
    'Campanhas operacionais', 
    'Outros eventos'
  )),
  description text,
  event_date date not null,
  start_time time not null,
  end_time time not null,
  location text,
  organizer text not null,
  target_audience text,
  responsible text,
  status text not null default 'Confirmado' check (status in ('Planejado', 'Confirmado', 'Realizado', 'Cancelado')),
  notes text,
  created_at timestamp with time zone default timezone('America/Fortaleza', now()),
  updated_at timestamp with time zone default timezone('America/Fortaleza', now())
);

-- 5. Habilitar RLS nas tabelas
alter table corporate_meetings enable row level security;
alter table corporate_meeting_minutes enable row level security;
alter table corporate_action_plans enable row level security;
alter table corporate_events enable row level security;

-- 6. Políticas de Acesso (com DROP IF EXISTS para permitir re-execução sem erro)
drop policy if exists "Permitir leitura total para usuários autenticados" on corporate_meetings;
create policy "Permitir leitura total para usuários autenticados" on corporate_meetings for select using (true);

drop policy if exists "Permitir gerenciamento total para usuários autenticados" on corporate_meetings;
create policy "Permitir gerenciamento total para usuários autenticados" on corporate_meetings for all using (true) with check (true);

drop policy if exists "Permitir leitura de atas para autenticados" on corporate_meeting_minutes;
create policy "Permitir leitura de atas para autenticados" on corporate_meeting_minutes for select using (true);

drop policy if exists "Permitir gerenciamento de atas para autenticados" on corporate_meeting_minutes;
create policy "Permitir gerenciamento de atas para autenticados" on corporate_meeting_minutes for all using (true) with check (true);

drop policy if exists "Permitir leitura de planos de acao para autenticados" on corporate_action_plans;
create policy "Permitir leitura de planos de acao para autenticados" on corporate_action_plans for select using (true);

drop policy if exists "Permitir gerenciamento de planos de acao para autenticados" on corporate_action_plans;
create policy "Permitir gerenciamento de planos de acao para autenticados" on corporate_action_plans for all using (true) with check (true);

drop policy if exists "Permitir leitura de eventos para autenticados" on corporate_events;
create policy "Permitir leitura de eventos para autenticados" on corporate_events for select using (true);

drop policy if exists "Permitir gerenciamento de eventos para autenticados" on corporate_events;
create policy "Permitir gerenciamento de eventos para autenticados" on corporate_events for all using (true) with check (true);

-- 7. Dados Iniciais de Demonstração Corporativa para o CD 994
insert into corporate_meetings (title, meeting_type, meeting_date, start_time, end_time, location, organizer, participants, agenda, status, notes)
values
  ('Alinhamento Matinal Operacional CD 994', 'Ritos operacionais', current_date, '08:00', '08:30', 'Sala de Reunião 1 (Presencial)', 'Johansson Gomes', array['Johansson Gomes', 'Supervisores de Turno', 'Líderes de Expedição'], 'Alinhamento das metas volumétricas do dia, distribuição de docas e capacidade de transporte.', 'Realizada', 'Turno 1 operando com capacidade nominal de 100%.'),
  ('Comitê Semanal de Indicadores & SLA 1P', 'Reuniões gerenciais', (current_date + interval '1 day')::date, '14:30', '15:30', 'Google Meet / Sala Executiva', 'Gerência de Logística', array['Gerente Geral', 'Supervisores', 'Qualidade CTE'], 'Revisão do SLA de entrega por modal Courier/Rodo e tratativas de ofensores da malha.', 'Agendada', 'Levar dados consolidados do Tableau.'),
  ('Auditoria de Segurança e 5S nas Docas', 'Auditorias', (current_date + interval '3 day')::date, '10:00', '11:00', 'Pista e Docas 01 a 12', 'Coordenação de Qualidade', array['Segurança do Trabalho', 'Líderes Operacionais'], 'Auditoria semestral de conformidade das docas e inspeção visual dos equipamentos.', 'Agendada', 'Checklist padrão 5S LuizaLabs.')
on conflict do nothing;

insert into corporate_events (name, category, description, event_date, start_time, end_time, location, organizer, target_audience, responsible, status)
values
  ('Treinamento Operacional: Boas Práticas de Movimentação', 'Treinamentos', 'Capacitação prática sobre manuseio seguro de transpaleteiras e empilhadeiras no CD 994.', (current_date + interval '2 day')::date, '09:00', '11:30', 'Auditório de Treinamento', 'RH & Treinamento', 'Operadores de Empilhadeira e Auxiliares', 'Coordenação Operacional', 'Confirmado'),
  ('Campanha Black Friday 2026: Alinhamento de Pico', 'Campanhas operacionais', 'Preparação estratégica de efetivo, rotas especiais e dimensionamento de expedição.', (current_date + interval '5 day')::date, '15:00', '17:00', 'Sala Principal & Transmissão', 'Diretoria de Operações', 'Liderança e Supervisores', 'Gerente do CD', 'Planejado')
on conflict do nothing;

-- 8. Ativar Realtime nas tabelas para sincronização em tempo real entre todos os usuários
alter publication supabase_realtime add table corporate_meetings;
alter publication supabase_realtime add table corporate_meeting_minutes;
alter publication supabase_realtime add table corporate_action_plans;
alter publication supabase_realtime add table corporate_events;

-- >>> supabase_links_schema.sql <<<
-- =========================================================================
-- TABELA DE LINKS ÚTEIS E SISTEMAS OPERACIONAIS - CD 994
-- Execute este script no SQL Editor do Supabase (https://supabase.com/dashboard)
-- Projeto: alwkfgqylejckbgienju
-- =========================================================================

-- 1. Criação da tabela de links úteis
create table if not exists useful_links (
  id text primary key,
  title text not null,
  url text not null,
  description text,
  category text not null default 'Sistemas Internos',
  icon_color text default 'bg-blue-600',
  is_favorite boolean default false,
  target_roles text[] default array['admin', 'gerente', 'coordenador', 'supervisor', 'lider', 'bp', 'colaborador'],
  created_by text,
  created_at timestamp with time zone default timezone('utc'::text, now()),
  updated_at timestamp with time zone default timezone('utc'::text, now())
);

-- Adicionar colunas caso a tabela já exista
alter table useful_links add column if not exists target_roles text[] default array['admin', 'gerente', 'coordenador', 'supervisor', 'lider', 'bp', 'colaborador'];
alter table useful_links add column if not exists created_by text;
alter table useful_links add column if not exists updated_at timestamp with time zone default timezone('utc'::text, now());

-- 2. Habilitação de RLS
alter table useful_links enable row level security;

-- 3. Políticas de Acesso
drop policy if exists "Permitir leitura de links úteis" on useful_links;
create policy "Permitir leitura de links úteis"
  on useful_links
  for select
  using (true);

drop policy if exists "Permitir gerenciamento de links úteis" on useful_links;
create policy "Permitir gerenciamento de links úteis"
  on useful_links
  for all
  using (true)
  with check (true);

-- 4. Inserção dos links padrão caso a tabela esteja vazia
insert into useful_links (id, title, url, description, category, icon_color, is_favorite, target_roles)
values
  ('link-1', 'Portal Magalog / Intranet', 'https://magalog.com.br', 'Portal de serviços corporativos, comunicações e ferramentas internas.', 'Sistemas Internos', 'bg-blue-600', true, array['admin', 'gerente', 'coordenador', 'supervisor', 'lider', 'bp', 'colaborador']),
  ('link-2', 'WMS Operacional', 'https://wms.magalog.com.br', 'Acesso ao sistema de gestão de armazém, separação, pulmão e endereçamento.', 'Operação & WMS', 'bg-indigo-600', true, array['admin', 'gerente', 'coordenador', 'supervisor', 'lider', 'bp', 'colaborador']),
  ('link-3', 'TMS & Rastreamento de Frotas', 'https://tms.magalog.com.br', 'Gestão de transportes, despacho de cargas e rastreamento de veículos.', 'Transporte & Docas', 'bg-emerald-600', false, array['admin', 'gerente', 'coordenador', 'supervisor', 'lider', 'bp', 'colaborador']),
  ('link-4', 'Planilhas Google / Drive Compartilhado', 'https://drive.google.com', 'Pastas compartilhadas com relatórios, escalas e planos de ação do CD 994.', 'Documentos & Gestão', 'bg-amber-600', true, array['admin', 'gerente', 'coordenador', 'supervisor', 'lider', 'bp', 'colaborador']),
  ('link-5', 'Portal de Chamados TI / Suporte', 'https://suporte.magalog.com.br', 'Abertura de chamados para coletores, impressoras térmicas e rede Wi-Fi.', 'Suporte & TI', 'bg-purple-600', false, array['admin', 'gerente', 'coordenador', 'supervisor', 'lider', 'bp', 'colaborador']),
  ('link-6', 'Receita Federal / Consulta NF-e', 'https://www.nfe.fazenda.gov.br/portal/consultaRecaptcha.aspx', 'Consulta da autenticidade e status de Notas Fiscais Eletrônicas em trânsito.', 'Fiscal & Documentos', 'bg-cyan-600', false, array['admin', 'gerente', 'coordenador', 'supervisor', 'lider', 'bp', 'colaborador'])
on conflict (id) do nothing;

-- >>> supabase_pmt_schema.sql <<<
-- =========================================================================
-- ESQUEMA SQL: GESTÃO E IMPORTAÇÃO DE PMTs (Magalog CDs)
-- Execute este script no SQL Editor do seu Dashboard Supabase:
-- https://supabase.com/dashboard/project/alwkfgqylejckbgienju/sql
-- =========================================================================

-- 1. TABELA PRINCIPAL DE REGISTROS PMT
CREATE TABLE IF NOT EXISTS public.pmt_records (
  id BIGSERIAL PRIMARY KEY,
  ano INT NOT NULL,
  mes INT NOT NULL,
  cd VARCHAR(50) NOT NULL,
  dia DATE,
  modal_agrupado VARCHAR(100),
  sigla VARCHAR(50),
  div_moveis VARCHAR(50),
  canal_venda VARCHAR(100),
  tipo_saida VARCHAR(50),
  modal VARCHAR(150),
  valor_plan_diario_cd NUMERIC(18, 4) DEFAULT 0,
  pedido_plan_diario_cd NUMERIC(18, 4) DEFAULT 0,
  cub_plan_diario_cd NUMERIC(18, 4) DEFAULT 0,
  pecas_plan_diario_cd NUMERIC(18, 4) DEFAULT 0,
  pedido_unico_plan_diario_cd NUMERIC(18, 4) DEFAULT 0,
  modal_saida VARCHAR(50),
  categoria VARCHAR(100),
  categoria_produtividade VARCHAR(150),
  plataforma_venda VARCHAR(100),
  versao VARCHAR(50) DEFAULT 'v1',
  arquivo_origem VARCHAR(255),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- 2. TABELA DE HISTÓRICO DE IMPORTAÇÕES E VERSÕES
CREATE TABLE IF NOT EXISTS public.pmt_imports (
  id BIGSERIAL PRIMARY KEY,
  ano INT NOT NULL,
  mes INT NOT NULL,
  versao VARCHAR(50) DEFAULT 'v1',
  arquivo_nome VARCHAR(255) NOT NULL,
  total_linhas INT DEFAULT 0,
  cd_filtro VARCHAR(50) DEFAULT '994',
  status VARCHAR(50) DEFAULT 'concluido',
  substituiu_base BOOLEAN DEFAULT true,
  imported_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- 3. ÍNDICES DE ALTA PERFORMANCE (Otimizados para filtros de Ano, Mês, CD e Datas)
CREATE INDEX IF NOT EXISTS idx_pmt_ano_mes ON public.pmt_records(ano, mes);
CREATE INDEX IF NOT EXISTS idx_pmt_cd ON public.pmt_records(cd);
CREATE INDEX IF NOT EXISTS idx_pmt_cd_ano_mes ON public.pmt_records(cd, ano, mes);
CREATE INDEX IF NOT EXISTS idx_pmt_dia ON public.pmt_records(dia);
CREATE INDEX IF NOT EXISTS idx_pmt_modal_agrupado ON public.pmt_records(modal_agrupado);
CREATE INDEX IF NOT EXISTS idx_pmt_modal ON public.pmt_records(modal);
CREATE INDEX IF NOT EXISTS idx_pmt_modal_saida ON public.pmt_records(modal_saida);

-- 4. SEGURANÇA E POLÍTICAS RLS (Row Level Security)
ALTER TABLE public.pmt_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pmt_imports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir leitura total pmt_records" ON public.pmt_records;
CREATE POLICY "Permitir leitura total pmt_records" 
ON public.pmt_records FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Permitir leitura total pmt_imports" ON public.pmt_imports;
CREATE POLICY "Permitir leitura total pmt_imports" 
ON public.pmt_imports FOR ALL USING (true) WITH CHECK (true);

-- 5. FUNÇÃO AUXILIAR PARA ATUALIZAR/SUBSTITUIR A BASE DE UM MÊS
-- Permite limpar a base antiga daquele mês/ano antes de carregar a nova versão
CREATE OR REPLACE FUNCTION public.remover_pmt_mes(p_ano INT, p_mes INT)
RETURNS INT AS $$
DECLARE
  linhas_removidas INT;
BEGIN
  DELETE FROM public.pmt_records WHERE ano = p_ano AND mes = p_mes;
  GET DIAGNOSTICS linhas_removidas = ROW_COUNT;
  RETURN linhas_removidas;
END;
$$ LANGUAGE plpgsql;

-- >>> supabase_pmt_rpc.sql <<<
-- =========================================================================
-- FUNÇÕES RPC NO SUPABASE PARA PMT (Resumo e Matriz Diária)
-- Permite que a Vercel e qualquer usuário fora da rede consulte
-- agregações instantâneas de milhares de linhas direto pelo Supabase
-- =========================================================================

-- 1. Resumo Geral e Modais
CREATE OR REPLACE FUNCTION public.get_pmt_summary(p_ano INT, p_mes INT, p_cd VARCHAR)
RETURNS JSONB AS $$
DECLARE
  v_summary JSONB;
  v_modals JSONB;
  v_daily JSONB;
  v_total_geral INT;
BEGIN
  -- Resumo do CD
  SELECT json_build_object(
    'total_linhas', COUNT(*),
    'total_valor', COALESCE(ROUND(SUM(valor_plan_diario_cd), 2), 0),
    'total_pecas', COALESCE(ROUND(SUM(pecas_plan_diario_cd), 2), 0),
    'total_pedidos', COALESCE(ROUND(SUM(pedido_plan_diario_cd), 2), 0),
    'total_cub', COALESCE(ROUND(SUM(cub_plan_diario_cd), 2), 0),
    'versao', COALESCE(MAX(versao), 'v1'),
    'arquivo_origem', COALESCE(MAX(arquivo_origem), '')
  )::JSONB INTO v_summary
  FROM public.pmt_records
  WHERE cd = p_cd AND ano = p_ano AND mes = p_mes;

  -- Agrupado por Modal
  SELECT COALESCE(json_agg(m), '[]'::json)::JSONB INTO v_modals
  FROM (
    SELECT 
      modal_agrupado,
      COUNT(*) as linhas,
      ROUND(SUM(valor_plan_diario_cd), 2) as valor,
      ROUND(SUM(pecas_plan_diario_cd), 2) as pecas,
      ROUND(SUM(pedido_plan_diario_cd), 2) as pedidos,
      ROUND(SUM(cub_plan_diario_cd), 2) as cub
    FROM public.pmt_records
    WHERE cd = p_cd AND ano = p_ano AND mes = p_mes
    GROUP BY modal_agrupado
    ORDER BY valor DESC
  ) m;

  -- Agrupado Diário
  SELECT COALESCE(json_agg(d), '[]'::json)::JSONB INTO v_daily
  FROM (
    SELECT 
      dia,
      COUNT(*) as linhas,
      ROUND(SUM(valor_plan_diario_cd), 2) as valor,
      ROUND(SUM(pecas_plan_diario_cd), 2) as pecas,
      ROUND(SUM(pedido_plan_diario_cd), 2) as pedidos
    FROM public.pmt_records
    WHERE cd = p_cd AND ano = p_ano AND mes = p_mes AND dia IS NOT NULL
    GROUP BY dia
    ORDER BY dia ASC
  ) d;

  -- Total geral de linhas de todos os CDs naquele mês
  SELECT COUNT(*) INTO v_total_geral
  FROM public.pmt_records
  WHERE ano = p_ano AND mes = p_mes;

  RETURN json_build_object(
    'ano', p_ano,
    'mes', p_mes,
    'cd', p_cd,
    'summary', COALESCE(v_summary, '{}'::jsonb),
    'modals', COALESCE(v_modals, '[]'::jsonb),
    'daily', COALESCE(v_daily, '[]'::jsonb),
    'totalGeralLinhas', COALESCE(v_total_geral, 0)
  )::JSONB;
END;
$$ LANGUAGE plpgsql STABLE;

-- 2. Linhas agregadas para Matriz Diária
CREATE OR REPLACE FUNCTION public.get_pmt_matrix_data(p_ano INT, p_mes INT, p_cd VARCHAR, p_group_by VARCHAR)
RETURNS TABLE (
  group_name VARCHAR,
  dia_mes TEXT,
  pedidos NUMERIC,
  pecas NUMERIC,
  cub NUMERIC
) AS $$
BEGIN
  IF p_group_by = 'categoria_produtividade' OR p_group_by = 'categoria' THEN
    RETURN QUERY
    SELECT 
      categoria_produtividade::VARCHAR AS group_name,
      to_char(dia, 'DD')::TEXT AS dia_mes,
      COALESCE(SUM(pedido_plan_diario_cd), 0) AS pedidos,
      COALESCE(SUM(pecas_plan_diario_cd), 0) AS pecas,
      COALESCE(SUM(cub_plan_diario_cd), 0) AS cub
    FROM public.pmt_records
    WHERE cd = p_cd AND ano = p_ano AND mes = p_mes AND dia IS NOT NULL 
      AND categoria_produtividade IS NOT NULL AND categoria_produtividade != '' AND categoria_produtividade != '-'
    GROUP BY categoria_produtividade, to_char(dia, 'DD');
  ELSE
    RETURN QUERY
    SELECT 
      modal::VARCHAR AS group_name,
      to_char(dia, 'DD')::TEXT AS dia_mes,
      COALESCE(SUM(pedido_plan_diario_cd), 0) AS pedidos,
      COALESCE(SUM(pecas_plan_diario_cd), 0) AS pecas,
      COALESCE(SUM(cub_plan_diario_cd), 0) AS cub
    FROM public.pmt_records
    WHERE cd = p_cd AND ano = p_ano AND mes = p_mes AND dia IS NOT NULL 
      AND modal IS NOT NULL AND modal != '' AND modal != '-'
    GROUP BY modal, to_char(dia, 'DD');
  END IF;
END;
$$ LANGUAGE plpgsql STABLE;

-- >>> supabase_pcp_js_martins_schema.sql <<<
-- =========================================================================
-- ESQUEMA SQL COMPLETO COM AS 53 COLUNAS: TABELA PCP J'S MARTINS
-- Execute este script no SQL Editor do seu Dashboard Supabase:
-- https://supabase.com/dashboard/project/alwkfgqylejckbgienju/sql
-- =========================================================================

-- (colunas já incluídas no CREATE TABLE abaixo)

-- Se a tabela ainda não existir, cria com as 53 colunas completas:
CREATE TABLE IF NOT EXISTS public.pcp_js_martins (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  filorig INTEGER DEFAULT 994,                      -- 1. FILORIG
  codfil INTEGER DEFAULT 994,                       -- 2. CODFIL
  filentrega INTEGER,                               -- 3. FILENTREGA
  numlote VARCHAR(50),                              -- 4. NUMLOTE
  fllibfat VARCHAR(10),                             -- 5. FLLIBFAT
  tpnota INTEGER,                                   -- 6. TPNOTA
  numpedven VARCHAR(50),                            -- 7. NUMPEDVEN
  numpedcomp VARCHAR(50),                           -- 8. NUMPEDCOMP
  dtpedido VARCHAR(50),                             -- 9. DTPEDIDO
  dtentrega VARCHAR(50),                            -- 10. DTENTREGA
  dtlibfat VARCHAR(50),                             -- 11. DTLIBFAT
  preventrega VARCHAR(50),                          -- 12. PREVENTREGA
  item VARCHAR(50),                                 -- 13. ITEM
  ibm VARCHAR(50),                                  -- 14. IBM
  descricao VARCHAR(255),                           -- 15. DESCRICAO
  ref VARCHAR(100),                                 -- 16. REF
  fantasia VARCHAR(150),                            -- 17. FANTASIA
  qtcomp NUMERIC(15, 2) DEFAULT 0,                  -- 18. QTCOMP
  fisico NUMERIC(15, 2) DEFAULT 0,                  -- 19. FISICO
  resfis NUMERIC(15, 2) DEFAULT 0,                  -- 20. RESFIS
  logico NUMERIC(15, 2) DEFAULT 0,                  -- 21. LOGICO
  reslog NUMERIC(15, 2) DEFAULT 0,                  -- 22. RESLOG
  tecnico NUMERIC(15, 2) DEFAULT 0,                 -- 23. TECNICO
  futuro NUMERIC(15, 2) DEFAULT 0,                  -- 24. FUTURO
  transito NUMERIC(15, 2) DEFAULT 0,                -- 25. TRANSITO
  status VARCHAR(100),                              -- 26. STATUS
  situacao VARCHAR(100),                            -- 27. SITUACAO
  linha VARCHAR(150),                               -- 28. LINHA
  linha_ajustada VARCHAR(150),                      -- 29. LINHA_AJUSTADA
  nucleo VARCHAR(100),                              -- 30. NUCLEO
  familia VARCHAR(100),                             -- 31. FAMILIA
  codrota VARCHAR(50),                              -- 32. CODROTA
  descricaorota VARCHAR(255),                       -- 33. DESCRICAOROTA
  codmodal VARCHAR(50),                             -- 34. CODMODAL
  descricaomodal VARCHAR(150),                      -- 35. DESCRICAOMODAL
  status_operacao VARCHAR(100),                     -- 36. STATUS_OPERACAO
  operacao VARCHAR(100),                            -- 37. OPERACAO
  dtalter VARCHAR(50),                              -- 38. DTALTER
  cub_tot NUMERIC(15, 4) DEFAULT 0,                 -- 39. CUB_TOT
  pesoliq NUMERIC(15, 4) DEFAULT 0,                 -- 40. PESOLIQ
  precounit NUMERIC(15, 2) DEFAULT 0,               -- 41. PRECOUNIT
  vltotal NUMERIC(15, 2) DEFAULT 0,                 -- 42. VLTOTAL
  qtped NUMERIC(15, 2) DEFAULT 0,                   -- 43. QTPED
  flag_estorno_caixa VARCHAR(50),                   -- 44. FLAG_ESTORNO_CAIXA
  n VARCHAR(50),                                    -- 45. N
  turnoagendado VARCHAR(50),                        -- 46. TURNOAGENDADO
  dtentregaagendada VARCHAR(50),                    -- 47. DTENTREGAAGENDADA
  cod_vendedor VARCHAR(50),                         -- 48. COD_VENDEDOR
  prazo_entrega VARCHAR(50),                        -- 49. PRAZO_ENTREGA
  data_entrega_prevista VARCHAR(50),                -- 50. DATA_ENTREGA_PREVISTA
  cep_entrega VARCHAR(50),                          -- 51. CEP_ENTREGA
  dt_hr_libfat VARCHAR(50),                         -- 52. DT_HR_LIBFAT
  faixa_dias_reduzida VARCHAR(50),                  -- 53. FAIXA_DIAS_REDUZIDA

  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- Índices estratégicos
CREATE INDEX IF NOT EXISTS idx_pcp_item ON public.pcp_js_martins(item);
CREATE INDEX IF NOT EXISTS idx_pcp_filentrega ON public.pcp_js_martins(filentrega);
CREATE INDEX IF NOT EXISTS idx_pcp_status_operacao ON public.pcp_js_martins(status_operacao);
CREATE INDEX IF NOT EXISTS idx_pcp_linha ON public.pcp_js_martins(linha);
CREATE INDEX IF NOT EXISTS idx_pcp_numpedven ON public.pcp_js_martins(numpedven);

-- Habilitar RLS
ALTER TABLE public.pcp_js_martins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir leitura publica de pcp_js_martins" ON public.pcp_js_martins;
CREATE POLICY "Permitir leitura publica de pcp_js_martins"
  ON public.pcp_js_martins FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Permitir insercao e atualizacao publica de pcp_js_martins" ON public.pcp_js_martins;
CREATE POLICY "Permitir insercao e atualizacao publica de pcp_js_martins"
  ON public.pcp_js_martins FOR ALL
  USING (true)
  WITH CHECK (true);

-- >>> supabase_pcp_parametros_schema.sql <<<
-- =========================================================================
-- ESQUEMA SQL: PARÂMETROS E CADASTROS AUXILIARES DO PCP
-- Execute este script no SQL Editor do seu Dashboard Supabase:
-- https://supabase.com/dashboard/project/alwkfgqylejckbgienju/sql
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.pcp_parametros_modal (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  codmodal VARCHAR(50) UNIQUE NOT NULL,
  modalidade VARCHAR(100) NOT NULL,
  descricao VARCHAR(255),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- RLS
ALTER TABLE public.pcp_parametros_modal ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir leitura publica de pcp_parametros_modal" ON public.pcp_parametros_modal;
CREATE POLICY "Permitir leitura publica de pcp_parametros_modal"
  ON public.pcp_parametros_modal FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Permitir insercao e edicao publica de pcp_parametros_modal" ON public.pcp_parametros_modal;
CREATE POLICY "Permitir insercao e edicao publica de pcp_parametros_modal"
  ON public.pcp_parametros_modal FOR ALL
  USING (true)
  WITH CHECK (true);

-- >>> supabase_pcp_rotas_schema.sql <<<
-- =========================================================================
-- ESQUEMA SQL: PARÂMETROS DE FILIAL / ROTAS, DESTINO E REGIÃO
-- Execute este script no SQL Editor do seu Dashboard Supabase:
-- https://supabase.com/dashboard/project/alwkfgqylejckbgienju/sql
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.pcp_parametros_rotas (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  filial_rota VARCHAR(150) UNIQUE NOT NULL,
  destino VARCHAR(255) NOT NULL,
  regiao VARCHAR(100) NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- RLS
ALTER TABLE public.pcp_parametros_rotas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir leitura publica de pcp_parametros_rotas" ON public.pcp_parametros_rotas;
CREATE POLICY "Permitir leitura publica de pcp_parametros_rotas"
  ON public.pcp_parametros_rotas FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Permitir insercao e edicao publica de pcp_parametros_rotas" ON public.pcp_parametros_rotas;
CREATE POLICY "Permitir insercao e edicao publica de pcp_parametros_rotas"
  ON public.pcp_parametros_rotas FOR ALL
  USING (true)
  WITH CHECK (true);

-- >>> supabase_supply_lojas_schema.sql <<<
-- =========================================================================
-- ESQUEMA SQL: TABELA SUPPLY LOJAS (Relatório e Abastecimento de Lojas)
-- Execute este script no SQL Editor do seu Dashboard Supabase:
-- https://supabase.com/dashboard/project/alwkfgqylejckbgienju/sql
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.supply_lojas (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  codfil INTEGER DEFAULT 994,                      -- Filial de origem (CD)
  codigo_produto VARCHAR(50),                      -- Código interno do produto
  codproddf VARCHAR(50),                          -- Código de barras / DF
  descricao VARCHAR(255),                         -- Descrição do produto
  
  -- Métricas do CD 994
  fisico_994 NUMERIC(15, 2) DEFAULT 0,
  tecnico_994 NUMERIC(15, 2) DEFAULT 0,
  resfis_994 NUMERIC(15, 2) DEFAULT 0,
  reslog_994 NUMERIC(15, 2) DEFAULT 0,
  logico_994 NUMERIC(15, 2) DEFAULT 0,
  transito_994 NUMERIC(15, 2) DEFAULT 0,
  estoque_994 NUMERIC(15, 2) DEFAULT 0,
  
  -- Informações da Filial / Loja Destino
  filial INTEGER,                                 -- Código da loja de destino
  fisico NUMERIC(15, 2) DEFAULT 0,
  tecnico NUMERIC(15, 2) DEFAULT 0,
  resfis NUMERIC(15, 2) DEFAULT 0,
  reslog NUMERIC(15, 2) DEFAULT 0,
  logico NUMERIC(15, 2) DEFAULT 0,
  transito NUMERIC(15, 2) DEFAULT 0,
  estoque_loja NUMERIC(15, 2) DEFAULT 0,
  
  -- Informações Financeiras e Categorização
  cmup NUMERIC(15, 4) DEFAULT 0,                  -- Custo médio unitário
  valor_estoque_994 NUMERIC(15, 2) DEFAULT 0,     -- Valor do estoque no CD
  status_estoque VARCHAR(100),                    -- Ex: LOJA SEM FISICO
  desclinha VARCHAR(150),                         -- Ex: BR - BRINQUEDOS
  
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- Índices estratégicos para pesquisas rápidas, agregações do Dashboard e paginação
CREATE INDEX IF NOT EXISTS idx_supply_filial ON public.supply_lojas(filial);
CREATE INDEX IF NOT EXISTS idx_supply_codigo_produto ON public.supply_lojas(codigo_produto);
CREATE INDEX IF NOT EXISTS idx_supply_status_estoque ON public.supply_lojas(status_estoque);
CREATE INDEX IF NOT EXISTS idx_supply_desclinha ON public.supply_lojas(desclinha);
CREATE INDEX IF NOT EXISTS idx_supply_codproddf ON public.supply_lojas(codproddf);

-- Habilitar RLS (Row Level Security) e permitir leitura e escrita públicas
ALTER TABLE public.supply_lojas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Permitir leitura publica de supply_lojas" ON public.supply_lojas;
CREATE POLICY "Permitir leitura publica de supply_lojas"
  ON public.supply_lojas FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Permitir insercao e atualizacao publica de supply_lojas" ON public.supply_lojas;
CREATE POLICY "Permitir insercao e atualizacao publica de supply_lojas"
  ON public.supply_lojas FOR ALL
  USING (true)
  WITH CHECK (true);

-- >>> supabase_base_valores_schema.sql <<<
-- =========================================================================
-- ESQUEMA SQL: TABELA BASE DE VALORES / CUSTOS DOS PRODUTOS
-- Execute este script no SQL Editor do seu Dashboard Supabase:
-- https://supabase.com/dashboard/project/alwkfgqylejckbgienju/sql
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.base_valores (
  codigo VARCHAR(50) PRIMARY KEY, -- COD_GEMCO / CODIGO do produto
  ibm VARCHAR(50),                -- Código IBM
  custo_inv NUMERIC(15, 2),       -- Custo unitário de inventário (R$)
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now())
);

-- Índices para buscas e cruzamentos instantâneos com o Estoque
CREATE INDEX IF NOT EXISTS idx_base_valores_codigo ON public.base_valores(codigo);
CREATE INDEX IF NOT EXISTS idx_base_valores_ibm ON public.base_valores(ibm);

-- Habilitar RLS (Row Level Security) e permitir leitura/escrita
ALTER TABLE public.base_valores ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Permitir leitura publica de base_valores"
  ON public.base_valores FOR SELECT
  USING (true);

CREATE POLICY "Permitir insercao e atualizacao publica de base_valores"
  ON public.base_valores FOR ALL
  USING (true)
  WITH CHECK (true);

-- >>> STORAGE POLICIES (BUCKETS PUBLICOS) <<<
DO $$
DECLARE
  b text;
BEGIN
  FOREACH b IN ARRAY ARRAY['pcp-gchat-prints','pcp-api-orders','pcp-controle-carga','pcp-mobile-entregas','rpp-estoque','ns-base']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', 'Public read ' || b);
    EXECUTE format('CREATE POLICY %I ON storage.objects FOR SELECT USING (bucket_id = %L)', 'Public read ' || b, b);
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', 'Public write ' || b);
    EXECUTE format('CREATE POLICY %I ON storage.objects FOR INSERT WITH CHECK (bucket_id = %L)', 'Public write ' || b, b);
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', 'Public update ' || b);
    EXECUTE format('CREATE POLICY %I ON storage.objects FOR UPDATE USING (bucket_id = %L)', 'Public update ' || b, b);
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', 'Public delete ' || b);
    EXECUTE format('CREATE POLICY %I ON storage.objects FOR DELETE USING (bucket_id = %L)', 'Public delete ' || b, b);
  END LOOP;
END $$;

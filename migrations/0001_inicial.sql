-- BRAWIX · Sistema Oficina Mecânica — estrutura inicial (Cloudflare D1 / SQLite)
-- Valores monetários sempre em CENTAVOS (INTEGER).
-- Quantidade de peças em milésimos (1 un = 1000) e horas em centésimos (1 h = 100).

CREATE TABLE usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT UNIQUE COLLATE NOCASE,
  perfil TEXT NOT NULL CHECK (perfil IN ('admin', 'oficina')),
  senha_hash TEXT NOT NULL,
  senha_salt TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- token guardado apenas como hash SHA-256
CREATE TABLE sessoes (
  token_hash TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_em TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_sessoes_usuario ON sessoes(usuario_id);

-- limitação de tentativas de login (por IP e por usuário)
CREATE TABLE tentativas_login (
  chave TEXT PRIMARY KEY,
  falhas INTEGER NOT NULL DEFAULT 0,
  bloqueado_ate TEXT,
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE config (
  chave TEXT PRIMARY KEY,
  valor TEXT
);

CREATE TABLE clientes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  nome_busca TEXT NOT NULL,          -- minúsculo e sem acento, para pesquisa/duplicidade
  telefone TEXT NOT NULL,            -- somente dígitos, com DDD (10 ou 11)
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_clientes_nome ON clientes(nome_busca);
CREATE INDEX idx_clientes_telefone ON clientes(telefone);

CREATE TABLE veiculos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  modelo TEXT NOT NULL,
  placa TEXT NOT NULL,               -- normalizada: AAA9999 ou AAA9A99
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_veiculos_cliente ON veiculos(cliente_id);
CREATE INDEX idx_veiculos_placa ON veiculos(placa);

-- peças e serviços reutilizáveis (não é estoque)
CREATE TABLE catalogo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL CHECK (tipo IN ('peca', 'servico')),
  descricao TEXT NOT NULL,
  valor_centavos INTEGER CHECK (valor_centavos IS NULL OR valor_centavos >= 0),
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_catalogo_tipo ON catalogo(tipo, ativo, descricao);

CREATE TABLE orcamentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero INTEGER NOT NULL UNIQUE,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id),
  status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'emitido', 'cancelado')),
  observacoes TEXT,
  total_pecas INTEGER NOT NULL DEFAULT 0,
  total_mao_obra INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  snapshot TEXT,                     -- JSON congelado na emissão (oficina, cliente, veículo)
  versao INTEGER NOT NULL DEFAULT 1, -- controle de concorrência otimista
  trava TEXT,                        -- marca aleatória da última gravação (garante atomicidade do lote)
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now')),
  emitido_em TEXT,
  cancelado_em TEXT
);
CREATE INDEX idx_orc_status ON orcamentos(status, atualizado_em);
CREATE INDEX idx_orc_criado ON orcamentos(criado_em);
CREATE INDEX idx_orc_cliente ON orcamentos(cliente_id);
CREATE INDEX idx_orc_veiculo ON orcamentos(veiculo_id);

CREATE TABLE orcamento_itens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  orcamento_id INTEGER NOT NULL REFERENCES orcamentos(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('peca', 'mao_obra')),
  modo TEXT CHECK (modo IS NULL OR modo IN ('fixo', 'hora')),
  catalogo_id INTEGER,               -- só referência; descrição/valor são copiados
  descricao TEXT NOT NULL,
  quantidade_mil INTEGER NOT NULL DEFAULT 1000,
  horas_cent INTEGER,
  valor_unit_centavos INTEGER NOT NULL CHECK (valor_unit_centavos >= 0),
  total_centavos INTEGER NOT NULL CHECK (total_centavos >= 0),
  ordem INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_orc_itens ON orcamento_itens(orcamento_id, ordem);

CREATE TABLE ordens_servico (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero INTEGER NOT NULL UNIQUE,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id),
  orcamento_id INTEGER UNIQUE REFERENCES orcamentos(id), -- origem; UNIQUE impede conversão duplicada
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'finalizada')),
  observacoes TEXT,
  total_pecas INTEGER NOT NULL DEFAULT 0,
  total_mao_obra INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  snapshot TEXT,                     -- JSON congelado na finalização
  versao INTEGER NOT NULL DEFAULT 1,
  trava TEXT,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now')),
  finalizada_em TEXT
);
CREATE INDEX idx_os_status ON ordens_servico(status, atualizado_em);
CREATE INDEX idx_os_criado ON ordens_servico(criado_em);
CREATE INDEX idx_os_cliente ON ordens_servico(cliente_id);
CREATE INDEX idx_os_veiculo ON ordens_servico(veiculo_id);

-- lançamentos da OS (peças e mão de obra). Remoção é lógica (removido_em) para preservar histórico.
CREATE TABLE os_itens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  os_id INTEGER NOT NULL REFERENCES ordens_servico(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('peca', 'mao_obra')),
  modo TEXT CHECK (modo IS NULL OR modo IN ('fixo', 'hora')),
  catalogo_id INTEGER,
  descricao TEXT NOT NULL,
  quantidade_mil INTEGER NOT NULL DEFAULT 1000,
  horas_cent INTEGER,
  valor_unit_centavos INTEGER NOT NULL CHECK (valor_unit_centavos >= 0),
  total_centavos INTEGER NOT NULL CHECK (total_centavos >= 0),
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now')),
  removido_em TEXT
);
CREATE INDEX idx_os_itens ON os_itens(os_id, removido_em);

-- histórico de alterações relevantes (auditoria)
CREATE TABLE historico (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entidade TEXT NOT NULL,            -- orcamento | os | os_item | usuario | config
  entidade_id INTEGER,
  acao TEXT NOT NULL,
  usuario_id INTEGER REFERENCES usuarios(id),
  detalhes TEXT,                     -- JSON
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_hist_entidade ON historico(entidade, entidade_id);
CREATE INDEX idx_hist_data ON historico(criado_em);

INSERT INTO config (chave, valor) VALUES ('valor_hora_centavos', '10000');

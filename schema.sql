-- Sistema Oficina Mecânica - schema D1
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  login TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  senha_salt TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_em TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS config (
  chave TEXT PRIMARY KEY,
  valor TEXT
);

CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  telefone TEXT,
  documento TEXT,          -- CPF ou CNPJ
  email TEXT,
  endereco TEXT,
  observacoes TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_clientes_nome ON clientes(nome);

CREATE TABLE IF NOT EXISTS veiculos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  placa TEXT,
  marca TEXT,
  modelo TEXT NOT NULL,
  ano TEXT,
  cor TEXT,
  km INTEGER,
  observacoes TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_veiculos_cliente ON veiculos(cliente_id);
CREATE INDEX IF NOT EXISTS idx_veiculos_placa ON veiculos(placa);

-- Orçamentos e Ordens de Serviço ficam na mesma tabela (tipo)
CREATE TABLE IF NOT EXISTS documentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tipo TEXT NOT NULL CHECK (tipo IN ('orcamento','os')),
  numero INTEGER NOT NULL,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  veiculo_id INTEGER REFERENCES veiculos(id),
  status TEXT NOT NULL,     -- orcamento: aberto|aprovado|recusado ; os: aberta|fechada|cancelada
  km INTEGER,
  problema TEXT,            -- relato do cliente / defeito
  observacoes TEXT,
  desconto REAL NOT NULL DEFAULT 0,
  forma_pagamento TEXT,
  validade_dias INTEGER,    -- só orçamento
  origem_id INTEGER REFERENCES documentos(id), -- OS gerada a partir de orçamento
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  fechado_em TEXT,
  UNIQUE (tipo, numero)
);
CREATE INDEX IF NOT EXISTS idx_doc_status ON documentos(tipo, status);
CREATE INDEX IF NOT EXISTS idx_doc_cliente ON documentos(cliente_id);

CREATE TABLE IF NOT EXISTS itens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  documento_id INTEGER NOT NULL REFERENCES documentos(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('peca','servico')),
  descricao TEXT NOT NULL,
  quantidade REAL NOT NULL DEFAULT 1,
  valor_unitario REAL NOT NULL DEFAULT 0,
  ordem INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_itens_doc ON itens(documento_id);

-- Etapa 2: separação serviço × pagamento, OS cancelada, e-mail do cliente e registro de envios.
-- Não apaga dados: ordens_servico é recriada (o SQLite não altera CHECK) copiando todas as linhas.
-- os_itens (única tabela que aponta para ordens_servico) é copiada para uma tabela temporária e recriada
-- em seguida, para que nenhuma chave estrangeira fique inválida em momento algum.
PRAGMA defer_foreign_keys = true;

CREATE TABLE ordens_servico_nova (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero INTEGER NOT NULL UNIQUE,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  veiculo_id INTEGER NOT NULL REFERENCES veiculos(id),
  orcamento_id INTEGER UNIQUE REFERENCES orcamentos(id),
  status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'finalizada', 'cancelada')),
  pagamento_status TEXT NOT NULL DEFAULT 'pendente' CHECK (pagamento_status IN ('pendente', 'recebido')),
  recebido_em TEXT,                  -- data do recebimento (AAAA-MM-DD, horário de Brasília)
  observacoes TEXT,
  total_pecas INTEGER NOT NULL DEFAULT 0,
  total_mao_obra INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  snapshot TEXT,
  versao INTEGER NOT NULL DEFAULT 1,
  trava TEXT,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now')),
  finalizada_em TEXT,
  cancelada_em TEXT
);

INSERT INTO ordens_servico_nova (id, numero, cliente_id, veiculo_id, orcamento_id, status, observacoes, total_pecas, total_mao_obra, total,
  snapshot, versao, trava, usuario_id, criado_em, atualizado_em, finalizada_em)
SELECT id, numero, cliente_id, veiculo_id, orcamento_id, status, observacoes, total_pecas, total_mao_obra, total,
  snapshot, versao, trava, usuario_id, criado_em, atualizado_em, finalizada_em
FROM ordens_servico;

CREATE TABLE os_itens_tmp AS SELECT * FROM os_itens;
DROP TABLE os_itens;
DROP TABLE ordens_servico;
ALTER TABLE ordens_servico_nova RENAME TO ordens_servico;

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
INSERT INTO os_itens (id, os_id, tipo, modo, catalogo_id, descricao, quantidade_mil, horas_cent, valor_unit_centavos, total_centavos,
  usuario_id, criado_em, atualizado_em, removido_em)
SELECT id, os_id, tipo, modo, catalogo_id, descricao, quantidade_mil, horas_cent, valor_unit_centavos, total_centavos,
  usuario_id, criado_em, atualizado_em, removido_em FROM os_itens_tmp;
DROP TABLE os_itens_tmp;
CREATE INDEX idx_os_itens ON os_itens(os_id, removido_em);

CREATE INDEX idx_os_status ON ordens_servico(status, atualizado_em);
CREATE INDEX idx_os_criado ON ordens_servico(criado_em);
CREATE INDEX idx_os_cliente ON ordens_servico(cliente_id);
CREATE INDEX idx_os_veiculo ON ordens_servico(veiculo_id);
-- relatórios: filtram por OS finalizada e data de finalização
CREATE INDEX idx_os_finalizada ON ordens_servico(status, finalizada_em);
CREATE INDEX idx_os_pagamento ON ordens_servico(cliente_id, status, pagamento_status);

-- e-mail opcional do cliente
ALTER TABLE clientes ADD COLUMN email TEXT;

-- registro de cada envio de relatório por e-mail (o PDF NÃO é guardado)
CREATE TABLE envios_email (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER REFERENCES clientes(id),
  destinatario TEXT NOT NULL,
  assunto TEXT NOT NULL,
  periodo_de TEXT,
  periodo_ate TEXT,
  os_ids TEXT,                       -- JSON com as OS incluídas
  tamanho_pdf INTEGER,
  resultado TEXT NOT NULL CHECK (resultado IN ('enviado', 'falha')),
  provedor_id TEXT,                  -- id devolvido pelo provedor (prova de aceitação)
  erro TEXT,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_envios_cliente ON envios_email(cliente_id, criado_em);
CREATE INDEX idx_envios_data ON envios_email(criado_em);

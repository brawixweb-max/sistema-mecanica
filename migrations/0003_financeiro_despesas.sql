-- Etapa 3: recebimentos parciais, adiantamentos (crédito do cliente) e despesas da oficina.
-- Migração ADITIVA: só cria tabelas/colunas e copia os recebimentos já registrados. Nada é apagado.

-- ------------------------------------------------------------------
-- Movimentações financeiras do cliente (livro imutável)
--   recebimento : dinheiro que entrou e foi aplicado em OS (via alocacoes)
--   adiantamento: dinheiro que entrou como CRÉDITO do cliente (sem OS)
--   uso_credito : aplicação de crédito em OS — NÃO é dinheiro novo
--   estorno     : anula uma movimentação anterior (estorna_id), preservando o histórico
-- ------------------------------------------------------------------
CREATE TABLE movimentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cliente_id INTEGER NOT NULL REFERENCES clientes(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('recebimento', 'adiantamento', 'uso_credito', 'estorno')),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),  -- guardas da API forçam -1 quando a regra falha → lote inteiro desfeito
  data TEXT NOT NULL,                          -- AAAA-MM-DD (horário de Brasília)
  forma TEXT CHECK (forma IS NULL OR forma IN ('dinheiro', 'pix', 'transferencia', 'cartao', 'outro')),
  descricao TEXT,
  estorna_id INTEGER UNIQUE REFERENCES movimentos(id),          -- UNIQUE: uma movimentação só pode ser estornada uma vez
  origem_id INTEGER REFERENCES movimentos(id),                  -- sobra de um recebimento que virou crédito
  chave TEXT NOT NULL UNIQUE,                  -- chave de idempotência: o mesmo envio nunca é gravado duas vezes
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_mov_cliente ON movimentos(cliente_id, data, id);
CREATE INDEX idx_mov_data ON movimentos(data, tipo);
CREATE INDEX idx_mov_origem ON movimentos(origem_id);

-- Quanto de cada movimentação (recebimento ou uso de crédito) foi aplicado em cada OS
CREATE TABLE alocacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  movimento_id INTEGER NOT NULL REFERENCES movimentos(id),
  os_id INTEGER NOT NULL REFERENCES ordens_servico(id),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  UNIQUE (movimento_id, os_id)
);
CREATE INDEX idx_aloc_os ON alocacoes(os_id);

-- total já pago de cada OS (cache recalculado na mesma transação de cada movimentação)
ALTER TABLE ordens_servico ADD COLUMN pago_centavos INTEGER NOT NULL DEFAULT 0;

-- ------------------------------------------------------------------
-- Recebimentos já marcados na etapa 2 viram movimentações de pagamento integral
-- ------------------------------------------------------------------
INSERT INTO movimentos (cliente_id, tipo, valor_centavos, data, forma, descricao, chave, criado_em)
SELECT cliente_id, 'recebimento', total, COALESCE(recebido_em, date(finalizada_em, '-3 hours')), 'outro',
       'Recebimento registrado antes da atualização', 'migracao-0003-os-' || id, datetime('now')
FROM ordens_servico WHERE pagamento_status = 'recebido' AND total > 0;

INSERT INTO alocacoes (movimento_id, os_id, valor_centavos)
SELECT m.id, o.id, o.total
FROM ordens_servico o JOIN movimentos m ON m.chave = 'migracao-0003-os-' || o.id
WHERE o.pagamento_status = 'recebido' AND o.total > 0;

UPDATE ordens_servico SET pago_centavos = total WHERE pagamento_status = 'recebido';

-- ------------------------------------------------------------------
-- Despesas da oficina
-- ------------------------------------------------------------------
CREATE TABLE despesa_categorias (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL UNIQUE COLLATE NOCASE,
  ordem INTEGER NOT NULL DEFAULT 100,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO despesa_categorias (nome, ordem) VALUES
  ('Combustível', 1), ('Alimentação', 2), ('Materiais e ferramentas', 3),
  ('Manutenção da oficina', 4), ('Transporte e estacionamento', 5), ('Outros', 99);

CREATE TABLE despesas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  descricao TEXT NOT NULL,
  categoria_id INTEGER NOT NULL REFERENCES despesa_categorias(id),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  data TEXT NOT NULL,                          -- AAAA-MM-DD
  forma TEXT CHECK (forma IS NULL OR forma IN ('dinheiro', 'pix', 'transferencia', 'cartao', 'outro')),
  observacao TEXT,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now')),
  excluida_em TEXT                             -- exclusão lógica (fica no histórico)
);
CREATE INDEX idx_despesas_data ON despesas(excluida_em, data);
CREATE INDEX idx_despesas_cat ON despesas(categoria_id, data);

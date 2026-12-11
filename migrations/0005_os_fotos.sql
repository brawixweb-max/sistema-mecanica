-- Fotos da OS (estado do veículo, peça trocada etc.). Guardadas no próprio D1, já reduzidas no aparelho
-- (JPEG de até ~1600 px, normalmente 150 a 400 KB), para não depender de outro serviço pago.
CREATE TABLE os_fotos (
  id INTEGER PRIMARY KEY,
  os_id INTEGER NOT NULL REFERENCES ordens_servico(id),
  dados BLOB NOT NULL,
  tamanho INTEGER NOT NULL,
  largura INTEGER,
  altura INTEGER,
  usuario_id INTEGER REFERENCES usuarios(id),
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_os_fotos_os ON os_fotos(os_id);

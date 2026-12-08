-- Veículo vendido ou que não volta mais: sai da lista do cliente, mas orçamentos e OS antigos continuam
-- apontando para ele (por isso não é apagado quando tem histórico).
ALTER TABLE veiculos ADD COLUMN ativo INTEGER NOT NULL DEFAULT 1;

import { Ctx, Env, HttpError, corpo, email, id, json, paginacao, registrar, texto } from './http';
import {
  normalizarChavePix, normalizarPlaca, normalizarTelefone, paraCentavos, placaValida, textoBusca, textoPix,
  cpfValido, cnpjValido,
} from '../public/js/comum.js';

// ---------------- configurações ----------------
const CHAVES_CONFIG = [
  'oficina_nome', 'oficina_responsavel', 'oficina_endereco', 'oficina_telefone', 'oficina_documento',
  'valor_hora_centavos', 'pix_tipo', 'pix_chave', 'pix_nome', 'pix_cidade',
] as const;
export type Config = Partial<Record<(typeof CHAVES_CONFIG)[number], string | null>>;

export async function lerConfig(env: Env): Promise<Config> {
  const r = await env.DB.prepare(`SELECT chave, valor FROM config`).all<{ chave: string; valor: string | null }>();
  const c: Config = {};
  for (const row of r.results) (c as Record<string, string | null>)[row.chave] = row.valor;
  return c;
}

export function oficinaDe(c: Config) {
  return {
    nome: c.oficina_nome || 'Oficina',
    responsavel: c.oficina_responsavel || null,
    endereco: c.oficina_endereco || null,
    telefone: c.oficina_telefone || null,
    documento: c.oficina_documento || null,
  };
}
export function pixDe(c: Config) {
  if (!c.pix_tipo || !c.pix_chave || !c.pix_nome || !c.pix_cidade) return null;
  return { tipo: c.pix_tipo, chave: c.pix_chave, nome: c.pix_nome, cidade: c.pix_cidade };
}

export async function getConfig(c: Ctx) {
  return json(await lerConfig(c.env));
}

export async function putConfig(c: Ctx) {
  const b = await corpo<Record<string, unknown>>(c.req);
  const atual = await lerConfig(c.env);
  const novo: Config = {
    oficina_nome: texto(b.oficina_nome, 80, true, 'Nome da oficina'),
    oficina_responsavel: texto(b.oficina_responsavel, 80),
    oficina_endereco: texto(b.oficina_endereco, 160),
    oficina_telefone: null,
    oficina_documento: null,
    valor_hora_centavos: null,
    pix_tipo: null, pix_chave: null, pix_nome: null, pix_cidade: null,
  };
  const tel = texto(b.oficina_telefone, 30);
  if (tel) {
    const t = normalizarTelefone(tel);
    if (!t) throw new HttpError(400, 'Telefone da oficina inválido (informe DDD + número)');
    novo.oficina_telefone = t;
  }
  const doc = texto(b.oficina_documento, 20);
  if (doc) {
    const d = doc.replace(/\D/g, '');
    if (!(d.length === 11 ? cpfValido(d) : d.length === 14 ? cnpjValido(d) : false)) throw new HttpError(400, 'CPF/CNPJ da oficina inválido');
    novo.oficina_documento = d;
  }
  const vh = paraCentavos(b.valor_hora as string);
  if (vh === null || vh < 0 || vh > 100_000_00) throw new HttpError(400, 'Valor da hora inválido');
  novo.valor_hora_centavos = String(vh);

  const pixChave = texto(b.pix_chave, 100);
  if (pixChave) {
    const r = normalizarChavePix(String(b.pix_tipo || ''), pixChave);
    if (r.erro) throw new HttpError(400, `Chave Pix: ${r.erro}`);
    const nome = textoPix(b.pix_nome, 25);
    const cidade = textoPix(b.pix_cidade, 15);
    if (!nome) throw new HttpError(400, 'Informe o nome do titular do Pix');
    if (!cidade) throw new HttpError(400, 'Informe a cidade do titular do Pix');
    Object.assign(novo, { pix_tipo: String(b.pix_tipo), pix_chave: r.chave, pix_nome: nome, pix_cidade: cidade });
  }

  const mudancas: Record<string, [unknown, unknown]> = {};
  for (const k of CHAVES_CONFIG) if ((atual[k] ?? null) !== (novo[k] ?? null)) mudancas[k] = [atual[k] ?? null, novo[k] ?? null];
  if (!Object.keys(mudancas).length) return json({ ok: true, config: novo });
  await c.env.DB.batch([
    ...Object.keys(mudancas).map((k) =>
      c.env.DB.prepare(`INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor`)
        .bind(k, (novo as Record<string, string | null>)[k] ?? null)),
    registrar(c.env, 'config', null, 'alterada', c.user.id, mudancas),
  ]);
  return json({ ok: true, config: novo });
}

// ---------------- tela inicial ----------------
export async function inicio(c: Ctx) {
  const [cfg, abertas, pend] = await Promise.all([
    c.env.DB.prepare(`SELECT valor FROM config WHERE chave = 'oficina_nome'`).first<{ valor: string }>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ordens_servico WHERE status = 'aberta'`).first<{ n: number }>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total - pago_centavos), 0) AS total FROM ordens_servico WHERE status = 'finalizada' AND total > pago_centavos`)
      .first<{ n: number; total: number }>(),
  ]);
  return json({
    oficina_nome: cfg?.valor || 'Oficina', os_abertas: abertas?.n ?? 0,
    a_receber: { quantidade: pend?.n ?? 0, total: pend?.total ?? 0 }, usuario: c.user,
  });
}

// ---------------- clientes ----------------
function dadosCliente(b: Record<string, unknown>) {
  const nome = texto(b.nome, 120, true, 'Nome do cliente')!.replace(/\s+/g, ' ');
  const tel = normalizarTelefone(b.telefone as string);
  if (!tel) throw new HttpError(400, 'Telefone/WhatsApp inválido. Informe DDD + número, ex.: (51) 99999-1234');
  return { nome, nome_busca: textoBusca(nome), telefone: tel, email: email(b.email, 'E-mail do cliente') };
}

async function checarDuplicadoCliente(env: Env, d: { nome_busca: string; telefone: string }, ignorarId = 0) {
  const r = await env.DB.prepare(
    `SELECT id, nome, telefone FROM clientes WHERE (telefone = ? OR nome_busca = ?) AND id <> ? LIMIT 5`,
  ).bind(d.telefone, d.nome_busca, ignorarId).all();
  return r.results;
}

export async function listarClientes(c: Ctx) {
  const { limite, offset } = paginacao(c.url);
  const q = (c.url.searchParams.get('q') || '').trim().slice(0, 60);
  let r;
  const campos = `c.id, c.nome, c.telefone, c.email,
    (SELECT GROUP_CONCAT(v.modelo || ' ' || v.placa, ' · ') FROM veiculos v WHERE v.cliente_id = c.id AND v.ativo = 1) AS veiculos`;
  if (q) {
    const like = `%${textoBusca(q)}%`;
    const dig = q.replace(/\D/g, '');
    const placa = normalizarPlaca(q);
    r = await c.env.DB.prepare(
      `SELECT ${campos} FROM clientes c
       WHERE c.nome_busca LIKE ?1
          OR (?2 <> '' AND c.telefone LIKE '%' || ?2 || '%')
          OR EXISTS (SELECT 1 FROM veiculos v WHERE v.cliente_id = c.id AND (lower(v.modelo) LIKE ?1 OR (?3 <> '' AND v.placa LIKE '%' || ?3 || '%')))
       ORDER BY c.nome_busca LIMIT ?4 OFFSET ?5`,
    ).bind(like, dig.length >= 3 ? dig : '', placa.length >= 3 ? placa : '', limite + 1, offset).all();
  } else {
    r = await c.env.DB.prepare(`SELECT ${campos} FROM clientes c ORDER BY c.nome_busca LIMIT ? OFFSET ?`)
      .bind(limite + 1, offset).all();
  }
  return json({ itens: r.results.slice(0, limite), mais: r.results.length > limite });
}

export async function criarCliente(c: Ctx) {
  const b = await corpo(c.req);
  const d = dadosCliente(b);
  if (!b.confirmar) {
    const dup = await checarDuplicadoCliente(c.env, d);
    if (dup.length) throw new HttpError(409, 'Já existe cliente com este nome ou telefone.', { codigo: 'duplicado', duplicados: dup });
  }
  const r = await c.env.DB.prepare(`INSERT INTO clientes (nome, nome_busca, telefone, email) VALUES (?, ?, ?, ?) RETURNING id`)
    .bind(d.nome, d.nome_busca, d.telefone, d.email).first<{ id: number }>();
  return json({ id: r!.id }, 201);
}

export async function editarCliente(c: Ctx) {
  const cid = id(c.params.id);
  const b = await corpo(c.req);
  const d = dadosCliente(b);
  if (!b.confirmar) {
    const dup = await checarDuplicadoCliente(c.env, d, cid);
    if (dup.length) throw new HttpError(409, 'Já existe outro cliente com este nome ou telefone.', { codigo: 'duplicado', duplicados: dup });
  }
  const r = await c.env.DB.prepare(`UPDATE clientes SET nome = ?, nome_busca = ?, telefone = ?, email = ?, atualizado_em = datetime('now') WHERE id = ?`)
    .bind(d.nome, d.nome_busca, d.telefone, d.email, cid).run();
  if (!r.meta.changes) throw new HttpError(404, 'Cliente não encontrado');
  return json({ ok: true });
}

export async function verCliente(c: Ctx) {
  const cid = id(c.params.id);
  const cli = await c.env.DB.prepare(`SELECT id, nome, telefone, email, criado_em FROM clientes WHERE id = ?`).bind(cid).first();
  if (!cli) throw new HttpError(404, 'Cliente não encontrado');
  const [veic, orc, os] = await Promise.all([
    c.env.DB.prepare(`SELECT id, modelo, placa FROM veiculos WHERE cliente_id = ? AND ativo = 1 ORDER BY id`).bind(cid).all(),
    c.env.DB.prepare(
      `SELECT o.id, o.numero, o.status, o.total, o.criado_em, v.modelo, v.placa FROM orcamentos o JOIN veiculos v ON v.id = o.veiculo_id
       WHERE o.cliente_id = ? ORDER BY o.id DESC LIMIT 20`,
    ).bind(cid).all(),
    c.env.DB.prepare(
      `SELECT o.id, o.numero, o.status, o.pagamento_status, o.pago_centavos, o.total, o.criado_em, o.finalizada_em, v.modelo, v.placa FROM ordens_servico o JOIN veiculos v ON v.id = o.veiculo_id
       WHERE o.cliente_id = ? ORDER BY o.id DESC LIMIT 20`,
    ).bind(cid).all(),
  ]);
  return json({ ...cli, veiculos: veic.results, orcamentos: orc.results, ordens: os.results });
}

// ---------------- veículos ----------------
function dadosVeiculo(b: Record<string, unknown>) {
  const modelo = texto(b.modelo, 80, true, 'Modelo do veículo')!.replace(/\s+/g, ' ');
  const placa = normalizarPlaca(b.placa as string);
  if (!placaValida(placa)) throw new HttpError(400, 'Placa inválida. Use o formato ABC1234 ou ABC1D23.');
  return { modelo, placa };
}

async function checarPlaca(env: Env, placa: string, ignorarId = 0) {
  const r = await env.DB.prepare(
    `SELECT v.id, v.modelo, v.placa, c.id AS cliente_id, c.nome AS cliente FROM veiculos v JOIN clientes c ON c.id = v.cliente_id
     WHERE v.placa = ? AND v.id <> ? AND v.ativo = 1 LIMIT 3`,
  ).bind(placa, ignorarId).all();
  return r.results;
}

export async function criarVeiculo(c: Ctx) {
  const cid = id(c.params.id);
  const b = await corpo(c.req);
  const d = dadosVeiculo(b);
  const cli = await c.env.DB.prepare(`SELECT id FROM clientes WHERE id = ?`).bind(cid).first();
  if (!cli) throw new HttpError(404, 'Cliente não encontrado');
  if (!b.confirmar) {
    const dup = await checarPlaca(c.env, d.placa);
    if (dup.length) throw new HttpError(409, 'Esta placa já está cadastrada.', { codigo: 'duplicado', duplicados: dup });
  }
  const r = await c.env.DB.prepare(`INSERT INTO veiculos (cliente_id, modelo, placa) VALUES (?, ?, ?) RETURNING id`)
    .bind(cid, d.modelo, d.placa).first<{ id: number }>();
  return json({ id: r!.id }, 201);
}

export async function editarVeiculo(c: Ctx) {
  const vid = id(c.params.id);
  const b = await corpo(c.req);
  const d = dadosVeiculo(b);
  if (!b.confirmar) {
    const dup = await checarPlaca(c.env, d.placa, vid);
    if (dup.length) throw new HttpError(409, 'Esta placa já está cadastrada em outro veículo.', { codigo: 'duplicado', duplicados: dup });
  }
  const r = await c.env.DB.prepare(`UPDATE veiculos SET modelo = ?, placa = ?, atualizado_em = datetime('now') WHERE id = ?`)
    .bind(d.modelo, d.placa, vid).run();
  if (!r.meta.changes) throw new HttpError(404, 'Veículo não encontrado');
  return json({ ok: true });
}

export async function verVeiculo(c: Ctx) {
  const vid = id(c.params.id);
  const v = await c.env.DB.prepare(
    `SELECT v.id, v.modelo, v.placa, v.ativo, v.cliente_id, c.nome AS cliente, c.telefone FROM veiculos v JOIN clientes c ON c.id = v.cliente_id WHERE v.id = ?`,
  ).bind(vid).first();
  if (!v) throw new HttpError(404, 'Veículo não encontrado');
  const [orc, os] = await Promise.all([
    c.env.DB.prepare(`SELECT id, numero, status, total, criado_em FROM orcamentos WHERE veiculo_id = ? ORDER BY id DESC LIMIT 50`).bind(vid).all(),
    c.env.DB.prepare(`SELECT id, numero, status, pagamento_status, pago_centavos, total, criado_em, finalizada_em FROM ordens_servico WHERE veiculo_id = ? ORDER BY id DESC LIMIT 50`).bind(vid).all(),
  ]);
  return json({ ...v, orcamentos: orc.results, ordens: os.results });
}

// ---------------- catálogo de peças e serviços ----------------
function dadosCatalogo(b: Record<string, unknown>) {
  const tipo = b.tipo === 'servico' ? 'servico' : b.tipo === 'peca' ? 'peca' : null;
  if (!tipo) throw new HttpError(400, 'Tipo inválido');
  const descricao = texto(b.descricao, 200, true, 'Descrição')!.replace(/\s+/g, ' ');
  let valor: number | null = null;
  if (b.valor !== undefined && b.valor !== null && String(b.valor).trim() !== '') {
    valor = paraCentavos(b.valor as string);
    if (valor === null || valor < 0 || valor > 100_000_000) throw new HttpError(400, 'Valor inválido');
  }
  if (tipo === 'peca' && valor === null) throw new HttpError(400, 'Informe o valor padrão da peça');
  return { tipo, descricao, valor };
}

export async function listarCatalogo(c: Ctx) {
  const tipo = c.url.searchParams.get('tipo');
  const q = (c.url.searchParams.get('q') || '').trim().slice(0, 60);
  const w = ['ativo = 1'];
  const p: unknown[] = [];
  if (tipo === 'peca' || tipo === 'servico') { w.push('tipo = ?'); p.push(tipo); }
  if (q) { w.push('descricao LIKE ?'); p.push(`%${q}%`); }
  const r = await c.env.DB.prepare(
    `SELECT id, tipo, descricao, valor_centavos FROM catalogo WHERE ${w.join(' AND ')} ORDER BY descricao COLLATE NOCASE LIMIT 500`,
  ).bind(...p).all();
  return json(r.results);
}

export async function criarCatalogo(c: Ctx) {
  const d = dadosCatalogo(await corpo(c.req));
  const dup = await c.env.DB.prepare(`SELECT id FROM catalogo WHERE tipo = ? AND lower(descricao) = lower(?) AND ativo = 1`)
    .bind(d.tipo, d.descricao).first();
  if (dup) throw new HttpError(409, 'Já existe um item com esta descrição.');
  const r = await c.env.DB.prepare(`INSERT INTO catalogo (tipo, descricao, valor_centavos) VALUES (?, ?, ?) RETURNING id`)
    .bind(d.tipo, d.descricao, d.valor).first<{ id: number }>();
  return json({ id: r!.id }, 201);
}

export async function editarCatalogo(c: Ctx) {
  const cid = id(c.params.id);
  const d = dadosCatalogo(await corpo(c.req));
  const dup = await c.env.DB.prepare(`SELECT id FROM catalogo WHERE tipo = ? AND lower(descricao) = lower(?) AND ativo = 1 AND id <> ?`)
    .bind(d.tipo, d.descricao, cid).first();
  if (dup) throw new HttpError(409, 'Já existe um item com esta descrição.');
  // Alterar o catálogo não altera orçamentos/OS: eles guardam cópia da descrição e do valor.
  const r = await c.env.DB.prepare(`UPDATE catalogo SET tipo = ?, descricao = ?, valor_centavos = ?, atualizado_em = datetime('now') WHERE id = ? AND ativo = 1`)
    .bind(d.tipo, d.descricao, d.valor, cid).run();
  if (!r.meta.changes) throw new HttpError(404, 'Item não encontrado');
  return json({ ok: true });
}

export async function removerCatalogo(c: Ctx) {
  const cid = id(c.params.id);
  await c.env.DB.prepare(`UPDATE catalogo SET ativo = 0, atualizado_em = datetime('now') WHERE id = ?`).bind(cid).run();
  return json({ ok: true });
}

// ---------------- exclusão de cadastros ----------------
// Só sai do sistema o cadastro sem nenhum documento ou pagamento ligado (feito por engano ou duplicado).
// Com histórico, ele fica, porque orçamentos, OS e recebimentos apontam para ele.
export async function excluirVeiculo(c: Ctx) {
  const vid = id(c.params.id);
  const v = await c.env.DB.prepare(`SELECT id, modelo, placa, cliente_id FROM veiculos WHERE id = ?`).bind(vid).first<Record<string, any>>();
  if (!v) throw new HttpError(404, 'Veículo não encontrado');
  const usado = await c.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM orcamentos WHERE veiculo_id = ?) + (SELECT COUNT(*) FROM ordens_servico WHERE veiculo_id = ?) AS n`,
  ).bind(vid, vid).first<{ n: number }>();
  if (usado?.n) {
    // com orçamentos ou OS: sai da lista do cliente (vendido, não volta mais), e o histórico fica intacto
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE veiculos SET ativo = 0, atualizado_em = datetime('now') WHERE id = ?`).bind(vid),
      registrar(c.env, 'veiculo', vid, 'removido_da_lista', c.user.id, { modelo: v.modelo, placa: v.placa, cliente_id: v.cliente_id }),
    ]);
    return json({ ok: true, arquivado: true, cliente_id: v.cliente_id });
  }
  const livre = `NOT EXISTS (SELECT 1 FROM orcamentos WHERE veiculo_id = ?) AND NOT EXISTS (SELECT 1 FROM ordens_servico WHERE veiculo_id = ?)`;
  const r = await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM veiculos WHERE id = ? AND ${livre}`).bind(vid, vid, vid),
    registrar(c.env, 'veiculo', vid, 'excluido', c.user.id, { modelo: v.modelo, placa: v.placa, cliente_id: v.cliente_id }),
  ]);
  if (!r[0].meta.changes) throw new HttpError(409, 'O veículo foi usado enquanto era excluído. Abra de novo e confira.');
  return json({ ok: true, cliente_id: v.cliente_id });
}

export async function excluirCliente(c: Ctx) {
  const cid = id(c.params.id);
  const cli = await c.env.DB.prepare(`SELECT id, nome, telefone FROM clientes WHERE id = ?`).bind(cid).first<Record<string, any>>();
  if (!cli) throw new HttpError(404, 'Cliente não encontrado');
  const usado = await c.env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM orcamentos WHERE cliente_id = ?) + (SELECT COUNT(*) FROM ordens_servico WHERE cliente_id = ?)
          + (SELECT COUNT(*) FROM movimentos WHERE cliente_id = ?) AS n`,
  ).bind(cid, cid, cid).first<{ n: number }>();
  if (usado?.n) throw new HttpError(400, 'Este cliente tem orçamentos, ordens de serviço ou pagamentos e não pode ser excluído');
  const livre = `NOT EXISTS (SELECT 1 FROM orcamentos WHERE cliente_id = ?) AND NOT EXISTS (SELECT 1 FROM ordens_servico WHERE cliente_id = ?)
    AND NOT EXISTS (SELECT 1 FROM movimentos WHERE cliente_id = ?)`;
  const r = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE envios_email SET cliente_id = NULL WHERE cliente_id = ? AND ${livre}`).bind(cid, cid, cid, cid),
    c.env.DB.prepare(`DELETE FROM veiculos WHERE cliente_id = ? AND ${livre}`).bind(cid, cid, cid, cid),
    c.env.DB.prepare(`DELETE FROM clientes WHERE id = ? AND ${livre}`).bind(cid, cid, cid, cid),
    registrar(c.env, 'cliente', cid, 'excluido', c.user.id, { nome: cli.nome, telefone: cli.telefone }),
  ]);
  if (!r[2].meta.changes) throw new HttpError(409, 'O cliente foi usado enquanto era excluído. Abra de novo e confira.');
  return json({ ok: true });
}

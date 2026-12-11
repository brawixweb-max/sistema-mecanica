import { Ctx, Env, HttpError, conflito, corpo, id, inteiro, json, paginacao, periodo, randomToken, registrar, texto } from './http';
import { lerConfig, oficinaDe, pixDe } from './cadastros';
import { PAGO_OS, financeiroOS, forma as lerForma, novaChave, registrarMovimento, recalcularOS, hojeBR, valorCentavos } from './financeiro';
import { listarFotos } from './fotos';
import { calcularItem, normalizarPlaca, textoBusca, totalizar, LIMITES, type ItemCalc } from '../public/js/comum.js';

type Item = ItemCalc;

function itensDe(lista: unknown): Item[] {
  if (!Array.isArray(lista)) return [];
  if (lista.length > LIMITES.itensMax) throw new HttpError(400, `Máximo de ${LIMITES.itensMax} itens`);
  return lista.map((it) => {
    const r = calcularItem(it as Record<string, unknown>);
    if (r.erro) throw new HttpError(400, r.erro);
    return r.item!;
  });
}

async function validarClienteVeiculo(env: Env, clienteId: number, veiculoId: number) {
  const v = await env.DB.prepare(`SELECT id FROM veiculos WHERE id = ? AND cliente_id = ?`).bind(veiculoId, clienteId).first();
  if (!v) throw new HttpError(400, 'Selecione um veículo deste cliente');
}

/** Dados congelados no momento da emissão/finalização. */
async function montarSnapshot(env: Env, clienteId: number, veiculoId: number, incluirPix: boolean) {
  const [cfg, cli, vei] = await Promise.all([
    lerConfig(env),
    env.DB.prepare(`SELECT nome, telefone FROM clientes WHERE id = ?`).bind(clienteId).first(),
    env.DB.prepare(`SELECT modelo, placa FROM veiculos WHERE id = ?`).bind(veiculoId).first(),
  ]);
  return { oficina: oficinaDe(cfg), cliente: cli, veiculo: vei, pix: incluirPix ? pixDe(cfg) : null, gerado_em: new Date().toISOString() };
}

/** Dados "ao vivo" para documentos ainda não emitidos. */
async function dadosAoVivo(env: Env, clienteId: number, veiculoId: number) {
  return montarSnapshot(env, clienteId, veiculoId, false);
}

/** Filtro de pesquisa comum a orçamentos e OS (número, cliente, telefone, veículo, placa). */
function filtroBusca(q: string, alias: string) {
  if (!q) return { w: [] as string[], p: [] as unknown[] };
  const num = /^#?\d+$/.test(q) ? Number(q.replace('#', '')) : -1;
  const like = `%${textoBusca(q)}%`;
  const dig = q.replace(/\D/g, '');
  const placa = normalizarPlaca(q);
  return {
    w: [`(${alias}.numero = ? OR c.nome_busca LIKE ? OR (? <> '' AND c.telefone LIKE '%' || ? || '%') OR lower(v.modelo) LIKE ? OR (? <> '' AND v.placa LIKE '%' || ? || '%'))`],
    p: [num, like, dig.length >= 4 ? dig : '', dig, like, placa.length >= 3 ? placa : '', placa],
  };
}

// ===================================================================
// ORÇAMENTOS
// ===================================================================
const COLS_ITEM = 'tipo, modo, catalogo_id, descricao, quantidade_mil, horas_cent, valor_unit_centavos, total_centavos';

function insertsItensOrc(env: Env, orcId: number, itens: Item[], trava?: string) {
  return itens.map((it, i) =>
    env.DB.prepare(
      `INSERT INTO orcamento_itens (orcamento_id, ${COLS_ITEM}, ordem)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? ${trava ? 'WHERE (SELECT trava FROM orcamentos WHERE id = ?) = ?' : ''}`,
    ).bind(orcId, it.tipo, it.modo, it.catalogo_id, it.descricao, it.quantidade_mil, it.horas_cent, it.valor_unit_centavos, it.total_centavos, i,
      ...(trava ? [orcId, trava] : [])),
  );
}

export async function listarOrcamentos(c: Ctx) {
  const { limite, offset } = paginacao(c.url);
  const w: string[] = [];
  const p: unknown[] = [];
  const st = c.url.searchParams.get('status');
  if (st && ['rascunho', 'emitido', 'cancelado'].includes(st)) { w.push('o.status = ?'); p.push(st); }
  const per = periodo(c.url, 'o.criado_em');
  const busca = filtroBusca((c.url.searchParams.get('q') || '').trim().slice(0, 60), 'o');
  w.push(...per.w, ...busca.w); p.push(...per.p, ...busca.p);
  const r = await c.env.DB.prepare(
    `SELECT o.id, o.numero, o.status, o.total, o.criado_em, o.emitido_em, c.nome AS cliente, v.modelo, v.placa
     FROM orcamentos o JOIN clientes c ON c.id = o.cliente_id JOIN veiculos v ON v.id = o.veiculo_id
     ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY o.id DESC LIMIT ? OFFSET ?`,
  ).bind(...p, limite + 1, offset).all();
  return json({ itens: r.results.slice(0, limite), mais: r.results.length > limite });
}

async function carregarOrcamento(env: Env, oid: number) {
  const o = await env.DB.prepare(`SELECT * FROM orcamentos WHERE id = ?`).bind(oid).first<Record<string, any>>();
  if (!o) throw new HttpError(404, 'Orçamento não encontrado');
  return o;
}

export async function verOrcamento(c: Ctx) {
  const oid = id(c.params.id);
  const o = await carregarOrcamento(c.env, oid);
  const [itens, os, dados] = await Promise.all([
    c.env.DB.prepare(`SELECT id, ${COLS_ITEM} FROM orcamento_itens WHERE orcamento_id = ? ORDER BY ordem, id`).bind(oid).all(),
    c.env.DB.prepare(`SELECT id, numero, status FROM ordens_servico WHERE orcamento_id = ?`).bind(oid).first(),
    o.snapshot ? Promise.resolve(JSON.parse(o.snapshot)) : dadosAoVivo(c.env, o.cliente_id, o.veiculo_id),
  ]);
  delete o.trava;
  return json({ ...o, snapshot: undefined, dados, itens: itens.results, os });
}

export async function criarOrcamento(c: Ctx) {
  const b = await corpo(c.req);
  const clienteId = id(b.cliente_id, 'Cliente');
  const veiculoId = id(b.veiculo_id, 'Veículo');
  await validarClienteVeiculo(c.env, clienteId, veiculoId);
  const itens = itensDe(b.itens);
  const t = totalizar(itens);
  const obs = texto(b.observacoes, 1000);
  const r = await c.env.DB.prepare(
    `INSERT INTO orcamentos (numero, cliente_id, veiculo_id, observacoes, total_pecas, total_mao_obra, total, usuario_id)
     VALUES ((SELECT COALESCE(MAX(numero), 0) + 1 FROM orcamentos), ?, ?, ?, ?, ?, ?, ?) RETURNING id, numero, versao`,
  ).bind(clienteId, veiculoId, obs, t.total_pecas, t.total_mao_obra, t.total, c.user.id).first<{ id: number; numero: number; versao: number }>();
  if (itens.length) await c.env.DB.batch(insertsItensOrc(c.env, r!.id, itens));
  return json(r, 201);
}

export async function editarOrcamento(c: Ctx) {
  const oid = id(c.params.id);
  const b = await corpo(c.req);
  const versao = inteiro(b.versao, 'Versão');
  const clienteId = id(b.cliente_id, 'Cliente');
  const veiculoId = id(b.veiculo_id, 'Veículo');
  await validarClienteVeiculo(c.env, clienteId, veiculoId);
  const itens = itensDe(b.itens);
  const t = totalizar(itens);
  const trava = randomToken(8);
  const res = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE orcamentos SET cliente_id = ?, veiculo_id = ?, observacoes = ?, total_pecas = ?, total_mao_obra = ?, total = ?,
         versao = versao + 1, trava = ?, atualizado_em = datetime('now')
       WHERE id = ? AND versao = ? AND status = 'rascunho'`,
    ).bind(clienteId, veiculoId, texto(b.observacoes, 1000), t.total_pecas, t.total_mao_obra, t.total, trava, oid, versao),
    c.env.DB.prepare(`DELETE FROM orcamento_itens WHERE orcamento_id = ? AND (SELECT trava FROM orcamentos WHERE id = ?) = ?`).bind(oid, oid, trava),
    ...insertsItensOrc(c.env, oid, itens, trava),
  ]);
  if (!res[0].meta.changes) {
    const o = await carregarOrcamento(c.env, oid);
    if (o.status !== 'rascunho') throw new HttpError(400, 'Somente rascunhos podem ser editados. Use "Duplicar" para criar um novo a partir deste.');
    throw conflito();
  }
  return json({ ok: true, versao: versao + 1 });
}

export async function emitirOrcamento(c: Ctx) {
  const oid = id(c.params.id);
  const b = await corpo(c.req);
  const versao = inteiro(b.versao, 'Versão');
  const o = await carregarOrcamento(c.env, oid);
  if (o.status !== 'rascunho') throw new HttpError(400, 'Este orçamento já foi emitido ou cancelado');
  const n = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM orcamento_itens WHERE orcamento_id = ?`).bind(oid).first<{ n: number }>();
  if (!n?.n) throw new HttpError(400, 'Adicione pelo menos um item antes de emitir');
  const snap = await montarSnapshot(c.env, o.cliente_id, o.veiculo_id, false);
  const res = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE orcamentos SET status = 'emitido', snapshot = ?, emitido_em = datetime('now'), versao = versao + 1, atualizado_em = datetime('now')
       WHERE id = ? AND versao = ? AND status = 'rascunho'`,
    ).bind(JSON.stringify(snap), oid, versao),
    registrar(c.env, 'orcamento', oid, 'emitido', c.user.id, { total: o.total }),
  ]);
  if (!res[0].meta.changes) throw conflito();
  return json({ ok: true, versao: versao + 1 });
}

export async function cancelarOrcamento(c: Ctx) {
  const oid = id(c.params.id);
  const o = await carregarOrcamento(c.env, oid);
  if (o.status === 'cancelado') throw new HttpError(400, 'Orçamento já cancelado');
  const os = await c.env.DB.prepare(`SELECT id FROM ordens_servico WHERE orcamento_id = ?`).bind(oid).first();
  if (os) throw new HttpError(400, 'Este orçamento já foi convertido em OS e não pode ser cancelado');
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE orcamentos SET status = 'cancelado', cancelado_em = datetime('now'), versao = versao + 1, atualizado_em = datetime('now') WHERE id = ?`).bind(oid),
    registrar(c.env, 'orcamento', oid, 'cancelado', c.user.id, { status_anterior: o.status }),
  ]);
  return json({ ok: true });
}

export async function excluirOrcamento(c: Ctx) {
  const oid = id(c.params.id);
  const o = await carregarOrcamento(c.env, oid);
  // Rascunho, emitido ou cancelado podem ser excluídos. O que já virou OS fica, porque a OS guarda a origem.
  const os = await c.env.DB.prepare(`SELECT numero FROM ordens_servico WHERE orcamento_id = ?`).bind(oid).first<{ numero: number }>();
  if (os) throw new HttpError(400, `Este orçamento já virou a OS nº ${String(os.numero).padStart(4, '0')} e não pode ser excluído`);
  const semOS = `NOT EXISTS (SELECT 1 FROM ordens_servico WHERE orcamento_id = ?)`;
  const r = await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM orcamento_itens WHERE orcamento_id = ? AND ${semOS}`).bind(oid, oid),
    c.env.DB.prepare(`DELETE FROM orcamentos WHERE id = ? AND ${semOS}`).bind(oid, oid),
    registrar(c.env, 'orcamento', oid, o.status === 'rascunho' ? 'rascunho_excluido' : 'excluido', c.user.id,
      { numero: o.numero, total: o.total, status_anterior: o.status }),
  ]);
  if (!r[1].meta.changes) throw new HttpError(409, 'O orçamento mudou enquanto era excluído. Abra de novo e confira.');
  return json({ ok: true });
}

export async function duplicarOrcamento(c: Ctx) {
  const oid = id(c.params.id);
  const o = await carregarOrcamento(c.env, oid);
  const novo = await c.env.DB.prepare(
    `INSERT INTO orcamentos (numero, cliente_id, veiculo_id, observacoes, total_pecas, total_mao_obra, total, usuario_id)
     VALUES ((SELECT COALESCE(MAX(numero), 0) + 1 FROM orcamentos), ?, ?, ?, ?, ?, ?, ?) RETURNING id, numero`,
  ).bind(o.cliente_id, o.veiculo_id, o.observacoes, o.total_pecas, o.total_mao_obra, o.total, c.user.id).first<{ id: number; numero: number }>();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO orcamento_itens (orcamento_id, ${COLS_ITEM}, ordem) SELECT ?, ${COLS_ITEM}, ordem FROM orcamento_itens WHERE orcamento_id = ?`,
    ).bind(novo!.id, oid),
    registrar(c.env, 'orcamento', novo!.id, 'duplicado', c.user.id, { origem: oid }),
  ]);
  return json(novo, 201);
}

export async function converterOrcamento(c: Ctx) {
  const oid = id(c.params.id);
  const b = await corpo(c.req);
  const o = await carregarOrcamento(c.env, oid);
  if (o.status === 'cancelado') throw new HttpError(400, 'Orçamento cancelado não pode ser convertido');
  const existente = await c.env.DB.prepare(`SELECT id, numero FROM ordens_servico WHERE orcamento_id = ?`).bind(oid).first();
  if (existente) return json({ ...existente, ja_existia: true });
  if (o.status === 'rascunho') {
    // converter um rascunho também o emite (congela os dados da proposta)
    const versao = inteiro(b.versao, 'Versão');
    const snap = await montarSnapshot(c.env, o.cliente_id, o.veiculo_id, false);
    const r = await c.env.DB.prepare(
      `UPDATE orcamentos SET status = 'emitido', snapshot = ?, emitido_em = datetime('now'), versao = versao + 1, atualizado_em = datetime('now')
       WHERE id = ? AND versao = ? AND status = 'rascunho'`,
    ).bind(JSON.stringify(snap), oid, versao).run();
    if (!r.meta.changes) throw conflito();
  }
  let nova: { id: number; numero: number } | null;
  try {
    nova = await c.env.DB.prepare(
      `INSERT INTO ordens_servico (numero, cliente_id, veiculo_id, orcamento_id, observacoes, total_pecas, total_mao_obra, total, usuario_id)
       VALUES ((SELECT COALESCE(MAX(numero), 0) + 1 FROM ordens_servico), ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id, numero`,
    ).bind(o.cliente_id, o.veiculo_id, oid, o.observacoes, o.total_pecas, o.total_mao_obra, o.total, c.user.id).first();
  } catch (e) {
    // UNIQUE(orcamento_id): outra conversão simultânea venceu
    const ex = await c.env.DB.prepare(`SELECT id, numero FROM ordens_servico WHERE orcamento_id = ?`).bind(oid).first();
    if (ex) return json({ ...ex, ja_existia: true });
    throw e;
  }
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO os_itens (os_id, ${COLS_ITEM}, usuario_id) SELECT ?, ${COLS_ITEM}, ? FROM orcamento_itens WHERE orcamento_id = ? ORDER BY ordem, id`,
    ).bind(nova!.id, c.user.id, oid),
    registrar(c.env, 'os', nova!.id, 'criada_de_orcamento', c.user.id, { orcamento_id: oid, orcamento_numero: o.numero }),
    registrar(c.env, 'orcamento', oid, 'convertido_em_os', c.user.id, { os_id: nova!.id }),
  ]);
  return json(nova, 201);
}

// ===================================================================
// ORDENS DE SERVIÇO
// ===================================================================
export async function listarOS(c: Ctx) {
  const { limite, offset } = paginacao(c.url);
  const w: string[] = [];
  const p: unknown[] = [];
  const st = c.url.searchParams.get('status');
  if (st === 'aberta' || st === 'finalizada' || st === 'cancelada') { w.push('o.status = ?'); p.push(st); }
  const pg = c.url.searchParams.get('pagamento');
  if (pg === 'pendente' || pg === 'recebido') { w.push("o.status = 'finalizada' AND o.pagamento_status = ?"); p.push(pg); }
  const per = periodo(c.url, 'o.criado_em');
  const busca = filtroBusca((c.url.searchParams.get('q') || '').trim().slice(0, 60), 'o');
  w.push(...per.w, ...busca.w); p.push(...per.p, ...busca.p);
  const ordem = st === 'aberta' ? 'o.atualizado_em DESC, o.id DESC' : 'o.id DESC';
  const r = await c.env.DB.prepare(
    `SELECT o.id, o.numero, o.status, o.pagamento_status, o.recebido_em, o.total, o.pago_centavos, o.criado_em, o.atualizado_em, o.finalizada_em,
       c.nome AS cliente, c.telefone, v.modelo, v.placa
     FROM ordens_servico o JOIN clientes c ON c.id = o.cliente_id JOIN veiculos v ON v.id = o.veiculo_id
     ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY ${ordem} LIMIT ? OFFSET ?`,
  ).bind(...p, limite + 1, offset).all();
  return json({ itens: r.results.slice(0, limite), mais: r.results.length > limite });
}

async function carregarOS(env: Env, oid: number) {
  const o = await env.DB.prepare(`SELECT * FROM ordens_servico WHERE id = ?`).bind(oid).first<Record<string, any>>();
  if (!o) throw new HttpError(404, 'Ordem de serviço não encontrada');
  return o;
}

export async function verOS(c: Ctx) {
  const oid = id(c.params.id);
  const o = await carregarOS(c.env, oid);
  const [itens, orc, dados, pag, fotos] = await Promise.all([
    c.env.DB.prepare(`SELECT id, ${COLS_ITEM}, criado_em, atualizado_em FROM os_itens WHERE os_id = ? AND removido_em IS NULL ORDER BY id`).bind(oid).all(),
    o.orcamento_id ? c.env.DB.prepare(`SELECT id, numero FROM orcamentos WHERE id = ?`).bind(o.orcamento_id).first() : null,
    o.snapshot ? Promise.resolve(JSON.parse(o.snapshot)) : dadosAoVivo(c.env, o.cliente_id, o.veiculo_id),
    c.env.DB.prepare(`SELECT COUNT(*) AS n FROM alocacoes WHERE os_id = ?`).bind(oid).first<{ n: number }>(),
    listarFotos(c, oid),
  ]);
  delete o.trava;
  const financeiro = o.status === 'finalizada' ? await financeiroOS(c.env, o as never) : null;
  return json({ ...o, snapshot: undefined, dados, itens: itens.results, orcamento: orc, financeiro, fotos, pode_excluir: !pag?.n && !o.pago_centavos });
}

export async function criarOS(c: Ctx) {
  const b = await corpo(c.req);
  const clienteId = id(b.cliente_id, 'Cliente');
  const veiculoId = id(b.veiculo_id, 'Veículo');
  await validarClienteVeiculo(c.env, clienteId, veiculoId);
  const r = await c.env.DB.prepare(
    `INSERT INTO ordens_servico (numero, cliente_id, veiculo_id, observacoes, usuario_id)
     VALUES ((SELECT COALESCE(MAX(numero), 0) + 1 FROM ordens_servico), ?, ?, ?, ?) RETURNING id, numero, versao`,
  ).bind(clienteId, veiculoId, texto(b.observacoes, 1000), c.user.id).first<{ id: number; numero: number }>();
  await registrar(c.env, 'os', r!.id, 'criada', c.user.id).run();
  return json(r, 201);
}

/** Executa uma alteração na OS aberta com controle de versão. Retorna a nova versão. */
async function alterarOS(c: Ctx, oid: number, versao: number, stmts: (trava: string) => D1PreparedStatement[]) {
  const trava = randomToken(8);
  const guard = `(SELECT trava FROM ordens_servico WHERE id = ${oid}) = '${trava}'`; // trava = hex aleatório gerado aqui
  const totais = (campo: string, filtro: string) =>
    `${campo} = (SELECT COALESCE(SUM(total_centavos), 0) FROM os_itens WHERE os_id = ${oid} AND removido_em IS NULL ${filtro})`;
  const res = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE ordens_servico SET versao = versao + 1, trava = ?, atualizado_em = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ? AND versao = ? AND status = 'aberta'`,
    ).bind(trava, oid, versao),
    ...stmts(guard),
    c.env.DB.prepare(
      `UPDATE ordens_servico SET ${totais('total_pecas', "AND tipo = 'peca'")}, ${totais('total_mao_obra', "AND tipo = 'mao_obra'")},
         ${totais('total', '')} WHERE id = ? AND ${guard}`,
    ).bind(oid),
  ]);
  if (!res[0].meta.changes) {
    const o = await carregarOS(c.env, oid);
    if (o.status !== 'aberta') throw new HttpError(400, 'Esta OS já foi finalizada e não pode ser alterada');
    throw conflito();
  }
  return versao + 1;
}

export async function editarOS(c: Ctx) {
  const oid = id(c.params.id);
  const b = await corpo(c.req);
  const versao = inteiro(b.versao, 'Versão');
  const obs = texto(b.observacoes, 1000);
  const nova = await alterarOS(c, oid, versao, (guard) => [
    c.env.DB.prepare(`UPDATE ordens_servico SET observacoes = ? WHERE id = ? AND ${guard}`).bind(obs, oid),
  ]);
  return json({ ok: true, versao: nova });
}

export async function adicionarItemOS(c: Ctx) {
  const oid = id(c.params.id);
  const b = await corpo<{ versao: number; item: Record<string, unknown> }>(c.req);
  const versao = inteiro(b.versao, 'Versão');
  const r = calcularItem(b.item || {});
  if (r.erro) throw new HttpError(400, r.erro);
  const it = r.item!;
  const qtd = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM os_itens WHERE os_id = ? AND removido_em IS NULL`).bind(oid).first<{ n: number }>();
  if ((qtd?.n ?? 0) >= LIMITES.itensMax) throw new HttpError(400, `Máximo de ${LIMITES.itensMax} lançamentos por OS`);
  const nova = await alterarOS(c, oid, versao, (guard) => [
    c.env.DB.prepare(
      `INSERT INTO os_itens (os_id, ${COLS_ITEM}, usuario_id) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
    ).bind(oid, it.tipo, it.modo, it.catalogo_id, it.descricao, it.quantidade_mil, it.horas_cent, it.valor_unit_centavos, it.total_centavos, c.user.id),
  ]);
  return json({ ok: true, versao: nova }, 201);
}

export async function editarItemOS(c: Ctx) {
  const oid = id(c.params.id);
  const iid = id(c.params.item);
  const b = await corpo<{ versao: number; item: Record<string, unknown> }>(c.req);
  const versao = inteiro(b.versao, 'Versão');
  const r = calcularItem(b.item || {});
  if (r.erro) throw new HttpError(400, r.erro);
  const it = r.item!;
  const antigo = await c.env.DB.prepare(`SELECT ${COLS_ITEM} FROM os_itens WHERE id = ? AND os_id = ? AND removido_em IS NULL`).bind(iid, oid).first();
  if (!antigo) throw new HttpError(404, 'Lançamento não encontrado');
  const nova = await alterarOS(c, oid, versao, (guard) => [
    c.env.DB.prepare(
      `UPDATE os_itens SET tipo = ?, modo = ?, catalogo_id = ?, descricao = ?, quantidade_mil = ?, horas_cent = ?, valor_unit_centavos = ?,
         total_centavos = ?, atualizado_em = datetime('now') WHERE id = ? AND os_id = ? AND ${guard}`,
    ).bind(it.tipo, it.modo, it.catalogo_id, it.descricao, it.quantidade_mil, it.horas_cent, it.valor_unit_centavos, it.total_centavos, iid, oid),
    c.env.DB.prepare(
      `INSERT INTO historico (entidade, entidade_id, acao, usuario_id, detalhes) SELECT 'os_item', ?, 'alterado', ?, ? WHERE ${guard}`,
    ).bind(iid, c.user.id, JSON.stringify({ os_id: oid, antes: antigo, depois: it })),
  ]);
  return json({ ok: true, versao: nova });
}

export async function removerItemOS(c: Ctx) {
  const oid = id(c.params.id);
  const iid = id(c.params.item);
  const versao = inteiro(c.url.searchParams.get('versao'), 'Versão');
  const antigo = await c.env.DB.prepare(`SELECT ${COLS_ITEM} FROM os_itens WHERE id = ? AND os_id = ? AND removido_em IS NULL`).bind(iid, oid).first();
  if (!antigo) throw new HttpError(404, 'Lançamento não encontrado');
  const nova = await alterarOS(c, oid, versao, (guard) => [
    c.env.DB.prepare(`UPDATE os_itens SET removido_em = datetime('now') WHERE id = ? AND os_id = ? AND ${guard}`).bind(iid, oid),
    c.env.DB.prepare(
      `INSERT INTO historico (entidade, entidade_id, acao, usuario_id, detalhes) SELECT 'os_item', ?, 'removido', ?, ? WHERE ${guard}`,
    ).bind(iid, c.user.id, JSON.stringify({ os_id: oid, item: antigo })),
  ]);
  return json({ ok: true, versao: nova });
}

export async function finalizarOS(c: Ctx) {
  const oid = id(c.params.id);
  const b = await corpo(c.req);
  const versao = inteiro(b.versao, 'Versão');
  const o = await carregarOS(c.env, oid);
  if (o.status !== 'aberta') throw new HttpError(400, 'Esta OS já está finalizada');
  const n = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM os_itens WHERE os_id = ? AND removido_em IS NULL`).bind(oid).first<{ n: number }>();
  if (!n?.n) throw new HttpError(400, 'Adicione pelo menos um lançamento antes de finalizar');
  const snap = await montarSnapshot(c.env, o.cliente_id, o.veiculo_id, true);
  const res = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE ordens_servico SET status = 'finalizada', finalizada_em = datetime('now'), snapshot = ?, versao = versao + 1, atualizado_em = datetime('now')
       WHERE id = ? AND versao = ? AND status = 'aberta'`,
    ).bind(JSON.stringify(snap), oid, versao),
    registrar(c.env, 'os', oid, 'finalizada', c.user.id, { total: o.total }),
  ]);
  if (!res[0].meta.changes) throw conflito();
  return json({ ok: true });
}

export async function excluirOS(c: Ctx) {
  const oid = id(c.params.id);
  const o = await carregarOS(c.env, oid);
  // Qualquer OS sem pagamento pode ser excluída (aberta, finalizada ou cancelada). Com pagamento registrado,
  // mesmo estornado, ela fica: os recebimentos apontam para ela.
  const semPag = `NOT EXISTS (SELECT 1 FROM alocacoes WHERE os_id = ?) AND pago_centavos = 0`;
  const pag = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM alocacoes WHERE os_id = ?`).bind(oid).first<{ n: number }>();
  if (pag?.n || o.pago_centavos) throw new HttpError(400, 'Esta OS tem pagamento registrado e não pode ser excluída. Se o serviço não foi feito, use Cancelar OS.');
  const r = await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM os_itens WHERE os_id = ? AND EXISTS (SELECT 1 FROM ordens_servico WHERE id = ? AND ${semPag})`).bind(oid, oid, oid),
    c.env.DB.prepare(`DELETE FROM os_fotos WHERE os_id = ? AND EXISTS (SELECT 1 FROM ordens_servico WHERE id = ? AND ${semPag})`).bind(oid, oid, oid),
    c.env.DB.prepare(`DELETE FROM ordens_servico WHERE id = ? AND ${semPag}`).bind(oid, oid),
    registrar(c.env, 'os', oid, 'excluida', c.user.id, { numero: o.numero, status_anterior: o.status, total: o.total, cliente_id: o.cliente_id }),
  ]);
  if (!r[2].meta.changes) throw new HttpError(409, 'A OS recebeu um pagamento enquanto era excluída. Abra de novo e confira.');
  return json({ ok: true });
}

/** Correção excepcional (somente administrador BRAWIX): reabre OS finalizada preservando o histórico. */
export async function reabrirOS(c: Ctx) {
  const oid = id(c.params.id);
  const b = await corpo(c.req);
  const motivo = texto(b.motivo, 500, true, 'Motivo');
  const o = await carregarOS(c.env, oid);
  if (o.status !== 'finalizada') throw new HttpError(400, 'A OS não está finalizada');
  if (o.pago_centavos > 0) throw new HttpError(400, 'Esta OS já tem pagamentos registrados. Estorne os recebimentos antes de reabrir.');
  const itens = await c.env.DB.prepare(`SELECT ${COLS_ITEM} FROM os_itens WHERE os_id = ? AND removido_em IS NULL`).bind(oid).all();
  await c.env.DB.batch([
    registrar(c.env, 'os', oid, 'reaberta_admin', c.user.id, {
      motivo, finalizada_em: o.finalizada_em, total: o.total, snapshot: o.snapshot ? JSON.parse(o.snapshot) : null, itens: itens.results,
    }),
    c.env.DB.prepare(
      `UPDATE ordens_servico SET status = 'aberta', finalizada_em = NULL, snapshot = NULL, versao = versao + 1, atualizado_em = datetime('now') WHERE id = ?`,
    ).bind(oid),
  ]);
  return json({ ok: true });
}

function dataRecebimento(v: unknown): string {
  const hoje = hojeBR();
  if (v === undefined || v === null || v === '') return hoje;
  const s = String(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s + 'T12:00:00Z'))) throw new HttpError(400, 'Data do recebimento inválida');
  if (s > hoje) throw new HttpError(400, 'A data do recebimento não pode ser futura');
  if (s < '2020-01-01') throw new HttpError(400, 'Data do recebimento inválida');
  return s;
}

// ===================================================================
// PAGAMENTO (independente do estado do serviço) — atalhos da etapa 2,
// agora gravados como movimentações (ver financeiro.ts)
// ===================================================================
/** Recebimento de UMA OS: valor informado (parcial) ou o saldo inteiro. */
export async function registrarRecebimento(c: Ctx) {
  const oid = id(c.params.id);
  const b = await corpo(c.req);
  const o = await carregarOS(c.env, oid);
  if (o.status !== 'finalizada') throw new HttpError(400, 'Só é possível registrar recebimento de OS finalizada');
  const pago = (await c.env.DB.prepare(`SELECT ${PAGO_OS('?')} AS p`).bind(oid).first<{ p: number }>())!.p;
  const saldo = o.total - pago;
  if (saldo <= 0) throw new HttpError(400, 'Esta OS já está paga');
  const valor = b.valor === undefined || b.valor === null || b.valor === '' ? saldo : valorCentavos(b.valor);
  const r = await registrarMovimento(c.env, c.user, {
    cliente_id: o.cliente_id, tipo: 'recebimento', valor, data: dataRecebimento(b.data),
    forma: lerForma(b.forma ?? 'outro', true), descricao: texto(b.descricao, 300),
    alocacoes: [{ os_id: oid, valor }], sobra_credito: false, chave: typeof b.chave === 'string' && b.chave.length >= 16 ? b.chave : novaChave(),
  });
  return json({ ok: true, ...r });
}

/** Desfaz (estorna) os recebimentos desta OS — só os que pertencem exclusivamente a ela. */
export async function desfazerRecebimento(c: Ctx) {
  const oid = id(c.params.id);
  const o = await carregarOS(c.env, oid);
  const movs = (await c.env.DB.prepare(
    `SELECT m.id, m.tipo, m.valor_centavos, m.cliente_id, (SELECT COUNT(*) FROM alocacoes a2 WHERE a2.movimento_id = m.id) AS qtd
     FROM alocacoes a JOIN movimentos m ON m.id = a.movimento_id
     WHERE a.os_id = ? AND NOT EXISTS (SELECT 1 FROM movimentos e WHERE e.estorna_id = m.id)`,
  ).bind(oid).all<{ id: number; tipo: string; valor_centavos: number; cliente_id: number; qtd: number }>()).results;
  if (!movs.length) throw new HttpError(400, 'Esta OS não tem recebimentos registrados');
  if (movs.some((m) => m.qtd > 1)) throw new HttpError(400, 'Um dos recebimentos desta OS também pagou outras OS. Estorne pela área Movimentações do cliente.');
  if (await c.env.DB.prepare(`SELECT 1 FROM movimentos WHERE origem_id IN (${movs.map(() => '?').join(',')})`).bind(...movs.map((m) => m.id)).first()) {
    throw new HttpError(400, 'Um recebimento desta OS gerou crédito para o cliente. Estorne pela área Movimentações do cliente.');
  }
  await c.env.DB.batch([
    ...movs.map((m) => c.env.DB.prepare(
      `INSERT INTO movimentos (cliente_id, tipo, valor_centavos, data, descricao, estorna_id, chave, usuario_id) VALUES (?, 'estorno', ?, ?, ?, ?, ?, ?)`,
    ).bind(m.cliente_id, m.valor_centavos, hojeBR(), 'Recebimento desfeito na OS', m.id, `estorno-${m.id}-${novaChave().slice(0, 12)}`, c.user.id)),
    ...recalcularOS(c.env, [oid]),
    registrar(c.env, 'os', oid, 'recebimento_desfeito', c.user.id, { movimentos: movs.map((m) => m.id), total: o.total }),
  ]);
  return json({ ok: true });
}

/** Recebimento conjunto: quita o saldo de várias OS do mesmo cliente em uma única movimentação. */
export async function recebimentoConjunto(c: Ctx) {
  const b = await corpo<{ cliente_id: number; os_ids: number[]; data?: string; forma?: string; chave?: string }>(c.req);
  const clienteId = id(b.cliente_id, 'Cliente');
  const ids = [...new Set((Array.isArray(b.os_ids) ? b.os_ids : []).map((x) => id(x, 'OS')))];
  if (!ids.length) throw new HttpError(400, 'Selecione pelo menos uma OS');
  if (ids.length > 200) throw new HttpError(400, 'Selecione no máximo 200 OS por vez');
  const r = await c.env.DB.prepare(
    `SELECT id, numero, cliente_id, status, total, ${PAGO_OS('ordens_servico.id')} AS pago FROM ordens_servico WHERE id IN (${ids.map(() => '?').join(',')})`,
  ).bind(...ids).all<{ id: number; numero: number; cliente_id: number; status: string; total: number; pago: number }>();
  if (r.results.length !== ids.length) throw new HttpError(400, 'Alguma OS selecionada não existe');
  const invalidas = r.results.filter((o) => o.cliente_id !== clienteId || o.status !== 'finalizada' || o.total - o.pago <= 0);
  if (invalidas.length) {
    throw new HttpError(400, `Estas OS não podem ser recebidas (outro cliente, não finalizada ou já paga): ${invalidas.map((o) => '#' + o.numero).join(', ')}`);
  }
  const alocacoes = r.results.map((o) => ({ os_id: o.id, valor: o.total - o.pago }));
  const total = alocacoes.reduce((s, a) => s + a.valor, 0);
  const mv = await registrarMovimento(c.env, c.user, {
    cliente_id: clienteId, tipo: 'recebimento', valor: total, data: dataRecebimento(b.data),
    forma: lerForma(b.forma ?? 'outro', true), descricao: 'Recebimento conjunto', alocacoes, sobra_credito: false,
    chave: typeof b.chave === 'string' && b.chave.length >= 16 ? b.chave : novaChave(),
  });
  await registrar(c.env, 'cliente', clienteId, 'recebimento_conjunto', c.user.id, { os: r.results.map((o) => o.numero), total, movimento: mv.id }).run();
  return json({ ok: true, quantidade: ids.length, total, movimento_id: mv.id });
}

/** Cancela OS em andamento (serviço não será realizado). Fica no histórico, fora dos relatórios. */
export async function cancelarOS(c: Ctx) {
  const oid = id(c.params.id);
  const b = await corpo(c.req);
  const versao = inteiro(b.versao, 'Versão');
  const motivo = texto(b.motivo, 500, true, 'Motivo do cancelamento');
  const o = await carregarOS(c.env, oid);
  if (o.status !== 'aberta') throw new HttpError(400, 'Só é possível cancelar OS em andamento');
  const res = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE ordens_servico SET status = 'cancelada', cancelada_em = datetime('now'), versao = versao + 1, atualizado_em = strftime('%Y-%m-%d %H:%M:%f', 'now')
       WHERE id = ? AND versao = ? AND status = 'aberta'`,
    ).bind(oid, versao),
    registrar(c.env, 'os', oid, 'cancelada', c.user.id, { motivo, total_parcial: o.total }),
  ]);
  if (!res[0].meta.changes) throw conflito();
  return json({ ok: true });
}

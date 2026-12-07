// Despesas da oficina: registro rápido, categorias, filtros e totais. Sem contas a pagar, sem fluxo de caixa.
import { Ctx, Env, HttpError, corpo, id, json, paginacao, registrar, texto } from './http';
import { dataValida, forma, valorCentavos } from './financeiro';

const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

function dados(b: Record<string, unknown>) {
  return {
    descricao: texto(b.descricao, 150, true, 'Descrição')!.replace(/\s+/g, ' '),
    categoria_id: id(b.categoria_id, 'Categoria'),
    valor: valorCentavos(b.valor),
    data: dataValida(b.data, 'Data da despesa'),
    forma: forma(b.forma, false),
    observacao: texto(b.observacao, 500),
  };
}

async function checarCategoria(env: Env, cid: number, atual: number | null = null) {
  // Uma categoria removida continua valendo para a despesa que já era dela (editar a despesa não obriga a trocar).
  const c = await env.DB.prepare(`SELECT id FROM despesa_categorias WHERE id = ? AND (ativo = 1 OR id = ?)`).bind(cid, atual ?? 0).first();
  if (!c) throw new HttpError(400, 'Categoria inválida');
}

export async function listarCategorias(c: Ctx) {
  const r = await c.env.DB.prepare(`SELECT id, nome FROM despesa_categorias WHERE ativo = 1 ORDER BY ordem, nome COLLATE NOCASE`).all();
  return json(r.results);
}

export async function criarCategoria(c: Ctx) {
  const b = await corpo(c.req);
  const nome = texto(b.nome, 40, true, 'Nome da categoria')!.replace(/\s+/g, ' ');
  const ja = await c.env.DB.prepare(`SELECT id, ativo FROM despesa_categorias WHERE nome = ?`).bind(nome).first<{ id: number; ativo: number }>();
  if (ja) {
    if (!ja.ativo) await c.env.DB.prepare(`UPDATE despesa_categorias SET ativo = 1 WHERE id = ?`).bind(ja.id).run();
    return json({ id: ja.id, ja_existia: true });
  }
  const qtd = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM despesa_categorias WHERE ativo = 1`).first<{ n: number }>();
  if ((qtd?.n ?? 0) >= 30) throw new HttpError(400, 'Limite de 30 categorias');
  const r = await c.env.DB.prepare(`INSERT INTO despesa_categorias (nome, ordem) VALUES (?, 50) RETURNING id`).bind(nome).first<{ id: number }>();
  await registrar(c.env, 'despesa_categoria', r!.id, 'criada', c.user.id, { nome }).run();
  return json({ id: r!.id }, 201);
}

function periodo(url: URL) {
  const de = url.searchParams.get('de') || '', ate = url.searchParams.get('ate') || '';
  if (!DATA_RE.test(de) || !DATA_RE.test(ate)) throw new HttpError(400, 'Informe o período');
  if (de > ate) throw new HttpError(400, 'A data inicial é maior que a final');
  return { de, ate };
}

/** Totais de despesas no período (usado também pelos relatórios). */
export async function totaisDespesas(env: Env, de: string, ate: string, categoriaId: number | null = null) {
  const extra = categoriaId ? 'AND d.categoria_id = ?' : '';
  const pc = categoriaId ? [categoriaId] : [];
  const [tot, cat] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS quantidade, COALESCE(SUM(valor_centavos), 0) AS total FROM despesas d WHERE excluida_em IS NULL AND data BETWEEN ? AND ? ${extra}`)
      .bind(de, ate, ...pc).first<{ quantidade: number; total: number }>(),
    env.DB.prepare(
      `SELECT c.id AS categoria_id, c.nome AS categoria, COUNT(*) AS quantidade, SUM(d.valor_centavos) AS total
       FROM despesas d JOIN despesa_categorias c ON c.id = d.categoria_id
       WHERE d.excluida_em IS NULL AND d.data BETWEEN ? AND ? ${extra} GROUP BY c.id ORDER BY total DESC`,
    ).bind(de, ate, ...pc).all(),
  ]);
  return { quantidade: tot!.quantidade, total: tot!.total, por_categoria: cat.results };
}

export async function listarDespesas(c: Ctx) {
  const { de, ate } = periodo(c.url);
  const { limite, offset } = paginacao(c.url, 50);
  const cat = c.url.searchParams.get('categoria_id');
  const categoriaId = cat ? id(cat, 'Categoria') : null;
  const [itens, totais, ref] = await Promise.all([
    c.env.DB.prepare(
      `SELECT d.id, d.descricao, d.categoria_id, c.nome AS categoria, d.valor_centavos, d.data, d.forma, d.observacao
       FROM despesas d JOIN despesa_categorias c ON c.id = d.categoria_id
       WHERE d.excluida_em IS NULL AND d.data BETWEEN ? AND ? ${categoriaId ? 'AND d.categoria_id = ?' : ''}
       ORDER BY d.data DESC, d.id DESC LIMIT ? OFFSET ?`,
    ).bind(de, ate, ...(categoriaId ? [categoriaId] : []), limite + 1, offset).all(),
    totaisDespesas(c.env, de, ate, categoriaId),
    // referência rápida: dia, semana (seg–hoje) e mês corrente, no horário de Brasília
    c.env.DB.prepare(
      `WITH h AS (SELECT date('now', '-3 hours') AS hoje)
       SELECT
         COALESCE(SUM(CASE WHEN d.data = h.hoje THEN d.valor_centavos END), 0) AS hoje,
         COALESCE(SUM(CASE WHEN d.data BETWEEN date(h.hoje, '-6 days', 'weekday 1') AND h.hoje THEN d.valor_centavos END), 0) AS semana,
         COALESCE(SUM(CASE WHEN d.data BETWEEN date(h.hoje, 'start of month') AND h.hoje THEN d.valor_centavos END), 0) AS mes
       FROM despesas d, h WHERE d.excluida_em IS NULL AND d.data >= date(h.hoje, '-40 days')`,
    ).first(),
  ]);
  return json({ periodo: { de, ate }, itens: itens.results.slice(0, limite), mais: itens.results.length > limite, ...totais, referencia: ref });
}

export async function criarDespesa(c: Ctx) {
  const d = dados(await corpo(c.req));
  await checarCategoria(c.env, d.categoria_id);
  const r = await c.env.DB.prepare(
    `INSERT INTO despesas (descricao, categoria_id, valor_centavos, data, forma, observacao, usuario_id) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  ).bind(d.descricao, d.categoria_id, d.valor, d.data, d.forma, d.observacao, c.user.id).first<{ id: number }>();
  return json({ id: r!.id }, 201);
}

export async function editarDespesa(c: Ctx) {
  const did = id(c.params.id);
  const d = dados(await corpo(c.req));
  const antes = await c.env.DB.prepare(`SELECT descricao, categoria_id, valor_centavos, data, forma, observacao FROM despesas WHERE id = ? AND excluida_em IS NULL`).bind(did).first<Record<string, any>>();
  if (!antes) throw new HttpError(404, 'Despesa não encontrada');
  await checarCategoria(c.env, d.categoria_id, antes.categoria_id);
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE despesas SET descricao = ?, categoria_id = ?, valor_centavos = ?, data = ?, forma = ?, observacao = ?, atualizado_em = datetime('now')
       WHERE id = ? AND excluida_em IS NULL`,
    ).bind(d.descricao, d.categoria_id, d.valor, d.data, d.forma, d.observacao, did),
    registrar(c.env, 'despesa', did, 'alterada', c.user.id, { antes, depois: { ...d, valor_centavos: d.valor } }),
  ]);
  return json({ ok: true });
}

export async function excluirDespesa(c: Ctx) {
  const did = id(c.params.id);
  const antes = await c.env.DB.prepare(`SELECT descricao, categoria_id, valor_centavos, data, forma, observacao FROM despesas WHERE id = ? AND excluida_em IS NULL`).bind(did).first();
  if (!antes) throw new HttpError(404, 'Despesa não encontrada');
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE despesas SET excluida_em = datetime('now') WHERE id = ? AND excluida_em IS NULL`).bind(did),
    registrar(c.env, 'despesa', did, 'excluida', c.user.id, antes),
  ]);
  return json({ ok: true });
}

export async function renomearCategoria(c: Ctx) {
  const cid = id(c.params.id);
  const b = await corpo(c.req);
  const nome = texto(b.nome, 40, true, 'Nome da categoria')!.replace(/\s+/g, ' ');
  const cat = await c.env.DB.prepare(`SELECT id, nome FROM despesa_categorias WHERE id = ? AND ativo = 1`).bind(cid).first<{ id: number; nome: string }>();
  if (!cat) throw new HttpError(404, 'Categoria não encontrada');
  const outra = await c.env.DB.prepare(`SELECT id, ativo FROM despesa_categorias WHERE nome = ? AND id <> ?`).bind(nome, cid).first<{ id: number; ativo: number }>();
  if (outra) throw new HttpError(400, outra.ativo ? 'Já existe uma categoria com esse nome' : 'Esse nome é de uma categoria removida. Crie a categoria com esse nome para usá-la de novo.');
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE despesa_categorias SET nome = ? WHERE id = ?`).bind(nome, cid),
    registrar(c.env, 'despesa_categoria', cid, 'renomeada', c.user.id, { de: cat.nome, para: nome }),
  ]);
  return json({ ok: true });
}

export async function removerCategoria(c: Ctx) {
  const cid = id(c.params.id);
  const cat = await c.env.DB.prepare(`SELECT id, nome FROM despesa_categorias WHERE id = ? AND ativo = 1`).bind(cid).first<{ id: number; nome: string }>();
  if (!cat) throw new HttpError(404, 'Categoria não encontrada');
  const qtd = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM despesa_categorias WHERE ativo = 1`).first<{ n: number }>();
  if ((qtd?.n ?? 0) <= 1) throw new HttpError(400, 'É preciso manter pelo menos uma categoria');
  // Sai da lista de escolha; as despesas que já usam a categoria continuam com o nome dela nos totais e relatórios.
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE despesa_categorias SET ativo = 0 WHERE id = ?`).bind(cid),
    registrar(c.env, 'despesa_categoria', cid, 'removida', c.user.id, { nome: cat.nome }),
  ]);
  return json({ ok: true });
}

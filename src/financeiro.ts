// Recebimentos (integrais e parciais), adiantamentos (crédito do cliente), uso de crédito e estornos.
// Regras:
//  - movimentações nunca são apagadas nem alteradas; correção = estorno + novo lançamento
//  - saldo da OS = total − (recebimentos + créditos aplicados, não estornados)
//  - crédito do cliente = adiantamentos − créditos utilizados (não estornados)
//  - uso de crédito NÃO é dinheiro novo: não entra como recebimento
//  - cada lote é uma transação (D1 batch). As guardas transformam violações em erro de CHECK,
//    o que desfaz o lote inteiro (nada fica pela metade).
import { Ctx, Env, HttpError, Usuario, corpo, id, json, paginacao, randomToken, registrar, texto } from './http';

export const FORMAS = ['dinheiro', 'pix', 'transferencia', 'cartao', 'outro'] as const;
const ATIVO = (m: string) => `NOT EXISTS (SELECT 1 FROM movimentos e WHERE e.estorna_id = ${m}.id)`;
export const PAGO_OS = (os: string) =>
  `(SELECT COALESCE(SUM(a.valor_centavos), 0) FROM alocacoes a JOIN movimentos m ON m.id = a.movimento_id WHERE a.os_id = ${os} AND ${ATIVO('m')})`;
export const CREDITO = (cli: string) =>
  `(SELECT COALESCE(SUM(CASE m.tipo WHEN 'adiantamento' THEN m.valor_centavos ELSE -m.valor_centavos END), 0)
    FROM movimentos m WHERE m.cliente_id = ${cli} AND m.tipo IN ('adiantamento', 'uso_credito') AND ${ATIVO('m')})`;

export function hojeBR() { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); }
export function dataValida(v: unknown, nome = 'Data'): string {
  const hoje = hojeBR();
  if (v === undefined || v === null || v === '') return hoje;
  const s = String(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s + 'T12:00:00Z')) || s < '2020-01-01') throw new HttpError(400, `${nome} inválida`);
  if (s > hoje) throw new HttpError(400, `${nome} não pode ser futura`);
  return s;
}
export function valorCentavos(v: unknown, nome = 'Valor'): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `${nome} deve ser maior que zero`);
  if (n > 100_000_000) throw new HttpError(400, `${nome} muito alto`);
  return n;
}
export function forma(v: unknown, obrigatoria: boolean): string | null {
  if (v === undefined || v === null || v === '') {
    if (obrigatoria) throw new HttpError(400, 'Informe a forma de pagamento');
    return null;
  }
  if (!FORMAS.includes(String(v) as (typeof FORMAS)[number])) throw new HttpError(400, 'Forma de pagamento inválida');
  return String(v);
}

/** Recalcula o cache de pagamento das OS afetadas (mesma transação). */
export function recalcularOS(env: Env, osIds: number[]) {
  if (!osIds.length) return [];
  const m = osIds.map(() => '?').join(',');
  return [
    env.DB.prepare(`UPDATE ordens_servico SET pago_centavos = ${PAGO_OS('ordens_servico.id')} WHERE id IN (${m})`).bind(...osIds),
    env.DB.prepare(
      `UPDATE ordens_servico SET
         pagamento_status = CASE WHEN pago_centavos >= total THEN 'recebido' ELSE 'pendente' END,
         recebido_em = CASE WHEN pago_centavos >= total AND pago_centavos > 0 THEN
           (SELECT MAX(mv.data) FROM alocacoes a JOIN movimentos mv ON mv.id = a.movimento_id
            WHERE a.os_id = ordens_servico.id AND NOT EXISTS (SELECT 1 FROM movimentos e WHERE e.estorna_id = mv.id)) ELSE NULL END,
         versao = versao + 1, atualizado_em = strftime('%Y-%m-%d %H:%M:%f', 'now')
       WHERE id IN (${m})`,
    ).bind(...osIds),
  ];
}

export const situacaoFinanceira = (total: number, pago: number) => (pago <= 0 && total > 0 ? 'pendente' : pago < total ? 'parcial' : 'pago');

type Alocacao = { os_id: number; valor: number };
export interface NovoMovimento {
  cliente_id: number;
  tipo: 'recebimento' | 'adiantamento' | 'uso_credito';
  valor: number;
  data: string;
  forma: string | null;
  descricao: string | null;
  alocacoes: Alocacao[];
  sobra_credito: boolean;
  chave: string;
}

export function lerMovimento(b: Record<string, unknown>): NovoMovimento {
  const tipo = String(b.tipo || '');
  if (!['recebimento', 'adiantamento', 'uso_credito'].includes(tipo)) throw new HttpError(400, 'Tipo de movimentação inválido');
  const chave = String(b.chave || '');
  if (!/^[A-Za-z0-9-]{16,64}$/.test(chave)) throw new HttpError(400, 'Chave de envio inválida (recarregue a tela)');
  const aloc = Array.isArray(b.alocacoes) ? b.alocacoes : [];
  if (aloc.length > 200) throw new HttpError(400, 'Máximo de 200 OS por movimentação');
  const alocacoes = aloc.map((a: Record<string, unknown>) => ({ os_id: id(a.os_id, 'OS'), valor: valorCentavos(a.valor, 'Valor aplicado na OS') }));
  if (new Set(alocacoes.map((a) => a.os_id)).size !== alocacoes.length) throw new HttpError(400, 'A mesma OS foi informada mais de uma vez');
  return {
    cliente_id: id(b.cliente_id, 'Cliente'),
    tipo: tipo as NovoMovimento['tipo'],
    valor: valorCentavos(b.valor),
    data: dataValida(b.data, 'Data do recebimento'),
    forma: forma(b.forma, tipo !== 'uso_credito'),
    descricao: texto(b.descricao, 300),
    alocacoes,
    sobra_credito: b.sobra_credito === true,
    chave,
  };
}

/** Registra uma movimentação com todas as verificações. Idempotente pela chave. */
export async function registrarMovimento(env: Env, user: Usuario, mv: NovoMovimento) {
  const ja = await env.DB.prepare(`SELECT id FROM movimentos WHERE chave = ?`).bind(mv.chave).first<{ id: number }>();
  if (ja) return { id: ja.id, ja_registrado: true };

  const cli = await env.DB.prepare(`SELECT id, nome FROM clientes WHERE id = ?`).bind(mv.cliente_id).first();
  if (!cli) throw new HttpError(404, 'Cliente não encontrado');
  if (mv.forma && mv.tipo === 'uso_credito') mv.forma = null;

  const soma = mv.alocacoes.reduce((s, a) => s + a.valor, 0);
  let sobra = 0;
  if (mv.tipo === 'adiantamento') {
    if (mv.alocacoes.length) throw new HttpError(400, 'Adiantamento não é vinculado a OS. Para pagar OS, use "Pagamento de OS".');
  } else {
    if (!mv.alocacoes.length) throw new HttpError(400, 'Selecione pelo menos uma OS');
    if (soma > mv.valor) throw new HttpError(400, 'A soma aplicada nas OS é maior que o valor');
    if (mv.tipo === 'uso_credito' && soma !== mv.valor) throw new HttpError(400, 'Distribua todo o crédito entre as OS selecionadas');
    sobra = mv.valor - soma;
    if (sobra > 0 && !mv.sobra_credito) throw new HttpError(400, 'Distribua todo o valor entre as OS ou marque para guardar a sobra como crédito do cliente');
  }

  // conferência antecipada (mensagens claras). A garantia real está nas guardas dentro da transação.
  if (mv.alocacoes.length) {
    const ids = mv.alocacoes.map((a) => a.os_id);
    const r = await env.DB.prepare(
      `SELECT id, numero, cliente_id, status, total, ${PAGO_OS('ordens_servico.id')} AS pago FROM ordens_servico WHERE id IN (${ids.map(() => '?').join(',')})`,
    ).bind(...ids).all<{ id: number; numero: number; cliente_id: number; status: string; total: number; pago: number }>();
    if (r.results.length !== ids.length) throw new HttpError(400, 'Alguma OS informada não existe');
    for (const a of mv.alocacoes) {
      const o = r.results.find((x) => x.id === a.os_id)!;
      if (o.cliente_id !== mv.cliente_id) throw new HttpError(400, `A OS #${o.numero} é de outro cliente`);
      if (o.status !== 'finalizada') throw new HttpError(400, `A OS #${o.numero} não está finalizada`);
      const saldo = o.total - o.pago;
      if (a.valor > saldo) throw new HttpError(400, `Valor maior que o saldo da OS #${o.numero} (saldo ${(saldo / 100).toFixed(2).replace('.', ',')})`);
    }
  }
  if (mv.tipo === 'uso_credito') {
    const c = await env.DB.prepare(`SELECT ${CREDITO('?')} AS credito`).bind(mv.cliente_id).first<{ credito: number }>();
    if ((c?.credito ?? 0) < mv.valor) throw new HttpError(400, 'Crédito disponível insuficiente');
  }

  const valorPrincipal = mv.tipo === 'recebimento' ? soma : mv.valor;
  const guardaValor = mv.tipo === 'uso_credito' ? `CASE WHEN ${CREDITO('?')} >= ? THEN ? ELSE -1 END` : '?';
  const bindValor = mv.tipo === 'uso_credito' ? [mv.cliente_id, valorPrincipal, valorPrincipal] : [valorPrincipal];
  const stmts: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO movimentos (cliente_id, tipo, valor_centavos, data, forma, descricao, chave, usuario_id)
       VALUES (?, ?, ${guardaValor}, ?, ?, ?, ?, ?)`,
    ).bind(mv.cliente_id, mv.tipo, ...bindValor, mv.data, mv.forma, mv.descricao, mv.chave, user.id),
  ];
  for (const a of mv.alocacoes) {
    stmts.push(env.DB.prepare(
      `INSERT INTO alocacoes (movimento_id, os_id, valor_centavos)
       SELECT (SELECT id FROM movimentos WHERE chave = ?), ?,
         CASE WHEN (SELECT o.total - ${PAGO_OS('o.id')} FROM ordens_servico o WHERE o.id = ? AND o.cliente_id = ? AND o.status = 'finalizada') >= ? THEN ? ELSE -1 END`,
    ).bind(mv.chave, a.os_id, a.os_id, mv.cliente_id, a.valor, a.valor));
  }
  if (sobra > 0) {
    stmts.push(env.DB.prepare(
      `INSERT INTO movimentos (cliente_id, tipo, valor_centavos, data, forma, descricao, origem_id, chave, usuario_id)
       VALUES (?, 'adiantamento', ?, ?, ?, ?, (SELECT id FROM movimentos WHERE chave = ?), ?, ?)`,
    ).bind(mv.cliente_id, sobra, mv.data, mv.forma, 'Sobra de recebimento guardada como crédito', mv.chave, mv.chave + '-sobra', user.id));
  }
  stmts.push(...recalcularOS(env, mv.alocacoes.map((a) => a.os_id)));
  // histórico também na OS (consulta pela própria OS)
  for (const a of mv.alocacoes) {
    stmts.push(env.DB.prepare(
      `INSERT INTO historico (entidade, entidade_id, acao, usuario_id, detalhes) SELECT 'os', ?, ?, ?, json_object('movimento_id', id, 'valor', ?, 'data', ?) FROM movimentos WHERE chave = ?`,
    ).bind(a.os_id, mv.tipo === 'uso_credito' ? 'credito_aplicado' : 'pagamento_recebido', user.id, a.valor, mv.data, mv.chave));
  }
  stmts.push(env.DB.prepare(
    `INSERT INTO historico (entidade, entidade_id, acao, usuario_id, detalhes)
     SELECT 'movimento', id, ?, ?, ? FROM movimentos WHERE chave = ?`,
  ).bind(mv.tipo, user.id, JSON.stringify({ cliente_id: mv.cliente_id, valor: mv.valor, alocacoes: mv.alocacoes, sobra }), mv.chave));

  try {
    await env.DB.batch(stmts);
  } catch (e) {
    const existe = await env.DB.prepare(`SELECT id FROM movimentos WHERE chave = ?`).bind(mv.chave).first<{ id: number }>();
    if (existe) return { id: existe.id, ja_registrado: true }; // envio repetido (duplo toque, rede instável)
    if (/CHECK constraint/i.test(String((e as Error).message))) {
      throw new HttpError(409, 'O saldo da OS ou o crédito do cliente mudou (outro aparelho?). Nada foi gravado. Recarregue e confira.', { codigo: 'conflito' });
    }
    throw e;
  }
  const r = await env.DB.prepare(`SELECT id FROM movimentos WHERE chave = ?`).bind(mv.chave).first<{ id: number }>();
  return { id: r!.id, sobra_credito: sobra };
}

export async function criarMovimento(c: Ctx) {
  const mv = lerMovimento(await corpo(c.req));
  const r = await registrarMovimento(c.env, c.user, mv);
  return json(r, r.ja_registrado ? 200 : 201);
}

/** Estorno: anula uma movimentação (e a sobra-crédito ligada a ela), preservando tudo no histórico. */
export async function estornarMovimento(c: Ctx) {
  const mid = id(c.params.id);
  const b = await corpo(c.req);
  const motivo = texto(b.motivo, 300, true, 'Motivo do estorno')!;
  const m = await c.env.DB.prepare(`SELECT * FROM movimentos WHERE id = ?`).bind(mid).first<Record<string, any>>();
  if (!m) throw new HttpError(404, 'Movimentação não encontrada');
  if (m.tipo === 'estorno') throw new HttpError(400, 'Um estorno não pode ser estornado. Faça um novo lançamento.');
  if (await c.env.DB.prepare(`SELECT 1 FROM movimentos WHERE estorna_id = ?`).bind(mid).first()) throw new HttpError(400, 'Esta movimentação já foi estornada');
  const filhos = (await c.env.DB.prepare(`SELECT * FROM movimentos mv WHERE origem_id = ? AND ${ATIVO('mv')}`).bind(mid).all<Record<string, any>>()).results;
  const alvos = [...filhos, m];
  const credito = (await c.env.DB.prepare(`SELECT ${CREDITO('?')} AS c`).bind(m.cliente_id).first<{ c: number }>())!.c;
  const retiraCredito = alvos.filter((x) => x.tipo === 'adiantamento').reduce((s, x) => s + x.valor_centavos, 0);
  if (credito - retiraCredito < 0) {
    throw new HttpError(400, 'Este crédito já foi utilizado em OS. Estorne primeiro a utilização do crédito.');
  }
  const osIds = (await c.env.DB.prepare(`SELECT os_id FROM alocacoes WHERE movimento_id = ?`).bind(mid).all<{ os_id: number }>()).results.map((x) => x.os_id);
  const stmts: D1PreparedStatement[] = alvos.map((x) =>
    c.env.DB.prepare(
      `INSERT INTO movimentos (cliente_id, tipo, valor_centavos, data, descricao, estorna_id, chave, usuario_id)
       VALUES (?, 'estorno', ${x.tipo === 'adiantamento' ? `CASE WHEN ${CREDITO('?')} - ? >= 0 THEN ? ELSE -1 END` : '?'}, ?, ?, ?, ?, ?)`,
    ).bind(x.cliente_id, ...(x.tipo === 'adiantamento' ? [x.cliente_id, x.valor_centavos, x.valor_centavos] : [x.valor_centavos]),
      hojeBR(), motivo, x.id, `estorno-${x.id}-${randomToken(6)}`, c.user.id));
  stmts.push(...recalcularOS(c.env, osIds));
  stmts.push(registrar(c.env, 'movimento', mid, 'estornado', c.user.id, { motivo, tipo: m.tipo, valor: m.valor_centavos, os: osIds, sobra_estornada: filhos.map((f) => f.id) }));
  try {
    await c.env.DB.batch(stmts);
  } catch (e) {
    const msg = String((e as Error).message);
    if (/UNIQUE/i.test(msg)) throw new HttpError(409, 'Esta movimentação já foi estornada', { codigo: 'conflito' });
    if (/CHECK constraint/i.test(msg)) throw new HttpError(409, 'O crédito do cliente mudou. Nada foi alterado. Recarregue e confira.', { codigo: 'conflito' });
    throw e;
  }
  return json({ ok: true });
}

/** Lista de movimentações com OS relacionadas (para cliente, OS ou tela de recebimentos). */
async function movimentosCom(env: Env, where: string, params: unknown[], ordem: string, limite: number, offset = 0) {
  const r = await env.DB.prepare(
    `SELECT mv.id, mv.cliente_id, c.nome AS cliente, mv.tipo, mv.valor_centavos, mv.data, mv.forma, mv.descricao, mv.estorna_id, mv.origem_id, mv.criado_em,
       (SELECT e.data || '|' || COALESCE(e.descricao, '') FROM movimentos e WHERE e.estorna_id = mv.id) AS estorno,
       (SELECT json_group_array(json_object('os_id', a.os_id, 'numero', o.numero, 'valor', a.valor_centavos))
          FROM alocacoes a JOIN ordens_servico o ON o.id = a.os_id WHERE a.movimento_id = mv.id) AS alocacoes
     FROM movimentos mv JOIN clientes c ON c.id = mv.cliente_id
     WHERE ${where} ORDER BY ${ordem} LIMIT ? OFFSET ?`,
  ).bind(...params, limite + 1, offset).all<Record<string, any>>();
  const itens = r.results.slice(0, limite).map((x) => {
    const [dEst, mEst] = x.estorno ? String(x.estorno).split('|') : [null, null];
    return { ...x, estorno: undefined, estornado: !!x.estorno, estorno_data: dEst, estorno_motivo: mEst, alocacoes: JSON.parse(x.alocacoes || '[]') };
  });
  return { itens, mais: r.results.length > limite };
}

export async function financeiroCliente(c: Ctx) {
  const cid = id(c.params.id);
  const cli = await c.env.DB.prepare(`SELECT id, nome FROM clientes WHERE id = ?`).bind(cid).first();
  if (!cli) throw new HttpError(404, 'Cliente não encontrado');
  const [cred, pend, andamento, abertas, movs] = await Promise.all([
    c.env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN tipo = 'adiantamento' THEN valor_centavos END), 0) AS recebido,
              COALESCE(SUM(CASE WHEN tipo = 'uso_credito' THEN valor_centavos END), 0) AS utilizado
       FROM movimentos m WHERE cliente_id = ? AND tipo IN ('adiantamento', 'uso_credito') AND ${ATIVO('m')}`,
    ).bind(cid).first<{ recebido: number; utilizado: number }>(),
    c.env.DB.prepare(`SELECT COUNT(*) AS quantidade, COALESCE(SUM(total - pago_centavos), 0) AS total FROM ordens_servico WHERE cliente_id = ? AND status = 'finalizada' AND total > pago_centavos`)
      .bind(cid).first(),
    c.env.DB.prepare(
      `SELECT o.id, o.numero, o.total, o.criado_em, v.modelo, v.placa FROM ordens_servico o JOIN veiculos v ON v.id = o.veiculo_id
       WHERE o.cliente_id = ? AND o.status = 'aberta' ORDER BY o.criado_em`,
    ).bind(cid).all(),
    c.env.DB.prepare(
      `SELECT o.id, o.numero, o.total, o.pago_centavos, o.total - o.pago_centavos AS saldo, o.finalizada_em, v.modelo, v.placa
       FROM ordens_servico o JOIN veiculos v ON v.id = o.veiculo_id
       WHERE o.cliente_id = ? AND o.status = 'finalizada' AND o.total > o.pago_centavos ORDER BY o.finalizada_em, o.numero`,
    ).bind(cid).all(),
    movimentosCom(c.env, 'mv.cliente_id = ?', [cid], 'mv.data ASC, mv.id ASC', 500),
  ]);
  return json({
    cliente: cli,
    credito: { recebido: cred!.recebido, utilizado: cred!.utilizado, disponivel: cred!.recebido - cred!.utilizado },
    pendente: pend,
    em_andamento: andamento.results,
    a_receber: abertas.results,
    movimentos: movs.itens,
  });
}

export async function financeiroOS(env: Env, os: { id: number; cliente_id: number; total: number; pago_centavos: number }) {
  const [movs, cred] = await Promise.all([
    env.DB.prepare(
      `SELECT mv.id, mv.tipo, mv.data, mv.forma, mv.descricao, mv.valor_centavos AS valor_movimento, a.valor_centavos AS valor_aplicado,
         EXISTS (SELECT 1 FROM movimentos e WHERE e.estorna_id = mv.id) AS estornado,
         (SELECT COUNT(*) FROM alocacoes a2 WHERE a2.movimento_id = mv.id) AS qtd_os
       FROM alocacoes a JOIN movimentos mv ON mv.id = a.movimento_id WHERE a.os_id = ? ORDER BY mv.data, mv.id`,
    ).bind(os.id).all(),
    env.DB.prepare(`SELECT ${CREDITO('?')} AS c`).bind(os.cliente_id).first<{ c: number }>(),
  ]);
  return {
    pago: os.pago_centavos, saldo: Math.max(0, os.total - os.pago_centavos),
    situacao: situacaoFinanceira(os.total, os.pago_centavos),
    credito_cliente: cred?.c ?? 0,
    movimentos: movs.results,
  };
}

export async function listarMovimentos(c: Ctx) {
  const { limite, offset } = paginacao(c.url, 30);
  const w = ['1 = 1'];
  const p: unknown[] = [];
  const cid = c.url.searchParams.get('cliente_id');
  if (cid) { w.push('mv.cliente_id = ?'); p.push(id(cid)); }
  const de = c.url.searchParams.get('de'), ate = c.url.searchParams.get('ate');
  if (de && /^\d{4}-\d{2}-\d{2}$/.test(de)) { w.push('mv.data >= ?'); p.push(de); }
  if (ate && /^\d{4}-\d{2}-\d{2}$/.test(ate)) { w.push('mv.data <= ?'); p.push(ate); }
  return json(await movimentosCom(c.env, w.join(' AND '), p, 'mv.id DESC', limite, offset));
}

/** Totais de movimentações no período (para os relatórios). */
export async function totaisMovimentos(env: Env, de: string, ate: string, clienteId: number | null) {
  const r = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN tipo = 'recebimento' THEN valor_centavos END), 0) AS recebimentos_os,
       COALESCE(SUM(CASE WHEN tipo = 'adiantamento' THEN valor_centavos END), 0) AS adiantamentos,
       COALESCE(SUM(CASE WHEN tipo = 'uso_credito' THEN valor_centavos END), 0) AS creditos_utilizados
     FROM movimentos m WHERE data BETWEEN ? AND ? AND tipo IN ('recebimento', 'adiantamento', 'uso_credito') AND ${ATIVO('m')}
     ${clienteId ? 'AND cliente_id = ?' : ''}`,
  ).bind(de, ate, ...(clienteId ? [clienteId] : [])).first<{ recebimentos_os: number; adiantamentos: number; creditos_utilizados: number }>();
  return { ...r!, total_recebido: r!.recebimentos_os + r!.adiantamentos };
}

export async function creditosDisponiveis(env: Env, clienteId: number | null) {
  const r = await env.DB.prepare(
    `SELECT c.id AS cliente_id, c.nome, ${CREDITO('c.id')} AS credito FROM clientes c
     WHERE EXISTS (SELECT 1 FROM movimentos m WHERE m.cliente_id = c.id AND m.tipo = 'adiantamento') ${clienteId ? 'AND c.id = ?' : ''}`,
  ).bind(...(clienteId ? [clienteId] : [])).all<{ cliente_id: number; nome: string; credito: number }>();
  const lista = r.results.filter((x) => x.credito > 0);
  return { total: lista.reduce((s, x) => s + x.credito, 0), clientes: lista };
}

export const novaChave = () => randomToken(16);

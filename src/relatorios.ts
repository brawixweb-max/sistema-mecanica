// Relatórios de serviços executados, fechamento por cliente e envio por e-mail.
// Somente leitura sobre as OS existentes: nada aqui altera, apaga ou duplica ordens de serviço.
import { Ctx, Env, EMAIL_RE, HttpError, corpo, id, json, texto } from './http';
import { lerConfig, oficinaDe } from './cadastros';
import { creditosDisponiveis, situacaoFinanceira, totaisMovimentos } from './financeiro';
import { totaisDespesas } from './despesas';

const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_OS = 1000;

function lerPeriodo(de: unknown, ate: unknown) {
  const d = String(de ?? ''), a = String(ate ?? '');
  if (!DATA_RE.test(d) || !DATA_RE.test(a)) throw new HttpError(400, 'Informe o período (data inicial e final)');
  if (d > a) throw new HttpError(400, 'A data inicial é maior que a final');
  return { de: d, ate: a };
}

/** Data local de Brasília (UTC-3, sem horário de verão desde 2019) de uma coluna UTC. */
const DIA_BR = (col: string) => `date(${col}, '-3 hours')`;

type Linha = {
  id: number; numero: number; cliente_id: number; cliente: string; email: string | null; telefone: string;
  modelo: string; placa: string; total_pecas: number; total_mao_obra: number; total: number;
  pagamento_status: 'pendente' | 'recebido'; recebido_em: string | null; finalizada_em: string;
  pago_centavos: number; saldo: number; situacao: string;
};

/** recebido/pendente = pagamentos e créditos APLICADOS nestas OS (saldo de cada OS), não o dinheiro do período. */
function resumo(ordens: { total_pecas: number; total_mao_obra: number; total: number; pago_centavos: number }[]) {
  const r = { quantidade: 0, total_pecas: 0, total_mao_obra: 0, total: 0, recebido: 0, pendente: 0 };
  for (const o of ordens) {
    const pago = Math.min(o.pago_centavos, o.total);
    r.quantidade++; r.total_pecas += o.total_pecas; r.total_mao_obra += o.total_mao_obra; r.total += o.total;
    r.recebido += pago; r.pendente += o.total - pago;
  }
  return r;
}

async function buscarFinalizadas(env: Env, clienteId: number | null, de: string, ate: string, osIds?: number[]) {
  const w = [`o.status = 'finalizada'`, `${DIA_BR('o.finalizada_em')} BETWEEN ? AND ?`];
  const p: unknown[] = [de, ate];
  if (clienteId) { w.push('o.cliente_id = ?'); p.push(clienteId); }
  if (osIds) { w.push(`o.id IN (${osIds.map(() => '?').join(',')})`); p.push(...osIds); }
  // veículo vem do snapshot da finalização (dados preservados); cliente pelo cadastro atual
  const r = await env.DB.prepare(
    `SELECT o.id, o.numero, o.cliente_id, c.nome AS cliente, c.email, c.telefone,
       COALESCE(json_extract(o.snapshot, '$.veiculo.modelo'), v.modelo) AS modelo,
       COALESCE(json_extract(o.snapshot, '$.veiculo.placa'), v.placa) AS placa,
       o.total_pecas, o.total_mao_obra, o.total, o.pagamento_status, o.recebido_em, o.finalizada_em, o.pago_centavos
     FROM ordens_servico o JOIN clientes c ON c.id = o.cliente_id JOIN veiculos v ON v.id = o.veiculo_id
     WHERE ${w.join(' AND ')}
     ORDER BY c.nome_busca, o.finalizada_em, o.numero LIMIT ${MAX_OS + 1}`,
  ).bind(...p).all<Linha>();
  return r.results.map((o) => ({ ...o, saldo: Math.max(0, o.total - o.pago_centavos), situacao: situacaoFinanceira(o.total, o.pago_centavos) }));
}

function agrupar(linhas: Linha[]) {
  const mapa = new Map<number, { cliente_id: number; nome: string; email: string | null; telefone: string; ordens: Linha[] }>();
  for (const l of linhas) {
    if (!mapa.has(l.cliente_id)) mapa.set(l.cliente_id, { cliente_id: l.cliente_id, nome: l.cliente, email: l.email, telefone: l.telefone, ordens: [] });
    mapa.get(l.cliente_id)!.ordens.push(l);
  }
  return [...mapa.values()].map((g) => ({ ...g, resumo: resumo(g.ordens) }));
}

export async function relatorio(c: Ctx) {
  const { de, ate } = lerPeriodo(c.url.searchParams.get('de'), c.url.searchParams.get('ate'));
  const cid = c.url.searchParams.get('cliente_id');
  const clienteId = cid ? id(cid, 'Cliente') : null;
  let cliente = null;
  if (clienteId) {
    cliente = await c.env.DB.prepare(`SELECT id, nome, telefone, email FROM clientes WHERE id = ?`).bind(clienteId).first();
    if (!cliente) throw new HttpError(404, 'Cliente não encontrado');
  }
  const linhas = await buscarFinalizadas(c.env, clienteId, de, ate);
  const truncado = linhas.length > MAX_OS;
  const ordens = linhas.slice(0, MAX_OS);

  // Serviços ainda em andamento (situação atual, NÃO somados como concluídos)
  const wA = [`o.status = 'aberta'`];
  const pA: unknown[] = [];
  if (clienteId) { wA.push('o.cliente_id = ?'); pA.push(clienteId); }
  const [andamento, pendGeral, cfg, receb, creditos, pendLista, desp] = await Promise.all([
    c.env.DB.prepare(
      `SELECT o.id, o.numero, o.total, o.criado_em, c.nome AS cliente, v.modelo, v.placa
       FROM ordens_servico o JOIN clientes c ON c.id = o.cliente_id JOIN veiculos v ON v.id = o.veiculo_id
       WHERE ${wA.join(' AND ')} ORDER BY o.criado_em LIMIT 200`,
    ).bind(...pA).all(),
    // tudo que está finalizado e não pago, de qualquer data (para saber quanto ainda há a receber)
    c.env.DB.prepare(
      `SELECT COUNT(*) AS quantidade, COALESCE(SUM(total - pago_centavos), 0) AS total FROM ordens_servico
       WHERE status = 'finalizada' AND total > pago_centavos ${clienteId ? 'AND cliente_id = ?' : ''}`,
    ).bind(...(clienteId ? [clienteId] : [])).first(),
    lerConfig(c.env),
    totaisMovimentos(c.env, de, ate, clienteId),
    creditosDisponiveis(c.env, clienteId),
    // relação de OS com pagamento pendente ou parcial (todas as datas)
    c.env.DB.prepare(
      `SELECT o.id, o.numero, o.cliente_id, o.total, o.pago_centavos, o.total - o.pago_centavos AS saldo, o.finalizada_em, c.nome AS cliente, v.modelo, v.placa
       FROM ordens_servico o JOIN clientes c ON c.id = o.cliente_id JOIN veiculos v ON v.id = o.veiculo_id
       WHERE o.status = 'finalizada' AND o.total > o.pago_centavos ${clienteId ? 'AND o.cliente_id = ?' : ''}
       ORDER BY o.finalizada_em LIMIT 200`,
    ).bind(...(clienteId ? [clienteId] : [])).all(),
    clienteId ? Promise.resolve(null) : totaisDespesas(c.env, de, ate),
  ]);
  return json({
    periodo: { de, ate },
    cliente,
    oficina: oficinaDe(cfg),
    grupos: agrupar(ordens),
    resumo: resumo(ordens),
    truncado,
    em_andamento: { quantidade: andamento.results.length, total_parcial: andamento.results.reduce((s, o) => s + (o.total as number), 0), ordens: andamento.results },
    pendente_todas_as_datas: pendGeral,
    // dinheiro que entrou no período (pela data do recebimento). Uso de crédito NÃO é dinheiro novo.
    recebimentos: receb,
    pendentes: { ordens: pendLista.results.map((o) => ({ ...o, situacao: situacaoFinanceira(o.total as number, o.pago_centavos as number) })) },
    creditos,
    despesas: desp,
    // resultado operacional simplificado = entradas de dinheiro − despesas (NÃO é lucro contábil)
    resultado_operacional: desp ? receb.total_recebido - desp.total : null,
    email_configurado: !!(c.env.RESEND_API_KEY && c.env.EMAIL_REMETENTE),
  });
}

// ------------------------------------------------------------------
// Envio do relatório por e-mail (Resend ou API compatível), pelo backend
// ------------------------------------------------------------------
const LIMITE_DIARIO = 50; // protege a cota gratuita do provedor
const MAX_PDF = 3 * 1024 * 1024;

export async function enviarRelatorio(c: Ctx) {
  const b = await corpo<Record<string, unknown>>(c.req, 6_000_000);
  const clienteId = id(b.cliente_id, 'Cliente');
  const { de, ate } = lerPeriodo(b.de, b.ate);
  const ids = [...new Set((Array.isArray(b.os_ids) ? b.os_ids : []).map((x) => id(x, 'OS')))];
  if (!ids.length) throw new HttpError(400, 'Selecione pelo menos uma OS para o relatório');
  if (ids.length > 500) throw new HttpError(400, 'Selecione no máximo 500 OS');

  const cli = await c.env.DB.prepare(`SELECT id, nome, email FROM clientes WHERE id = ?`).bind(clienteId).first<{ id: number; nome: string; email: string | null }>();
  if (!cli) throw new HttpError(404, 'Cliente não encontrado');
  if (!cli.email) throw new HttpError(400, 'Este cliente não tem e-mail cadastrado. Cadastre um endereço antes do envio.', { codigo: 'sem_email' });
  const dest = String(b.destinatario ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(dest)) throw new HttpError(400, 'Endereço de e-mail do destinatário inválido');
  if (dest !== cli.email.toLowerCase()) throw new HttpError(400, 'O destinatário deve ser o e-mail cadastrado do cliente. Atualize o cadastro se ele mudou.');

  // as OS precisam ser do cliente, finalizadas e dentro do período
  const validas = await buscarFinalizadas(c.env, clienteId, de, ate, ids);
  if (validas.length !== ids.length) throw new HttpError(400, 'Alguma OS selecionada não pertence a este cliente ou ao período');

  const pdf = lerPdf(b, 'relatorio.pdf');
  exigirConfiguracao(c.env);
  await checarLimite(c.env);

  const oficina = oficinaDe(await lerConfig(c.env));
  const assunto = `Relatório de serviços executados — ${cli.nome}`;
  const corpoTexto = [
    'Olá!', '',
    'Segue em anexo o relatório dos serviços executados em seus veículos no período selecionado.', '',
    'O documento apresenta a relação das ordens de serviço e os respectivos valores.', '',
    'Agradecemos pela preferência!', '',
    oficina.nome,
  ].join('\n');
  const { resultado, provedorId, erro } = await enviarPeloProvedor(c.env, dest, assunto, corpoTexto, pdf);
  await c.env.DB.prepare(
    `INSERT INTO envios_email (cliente_id, destinatario, assunto, periodo_de, periodo_ate, os_ids, tamanho_pdf, resultado, provedor_id, erro, usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(clienteId, dest, assunto, de, ate, JSON.stringify(ids), pdf.tamanho, resultado, provedorId, erro, c.user.id).run();

  if (resultado !== 'enviado') throw new HttpError(502, 'O e-mail NÃO foi enviado. ' + (erro || ''), { codigo: 'falha_envio' });
  return json({ ok: true, id: provedorId, destinatario: dest });
}

type Pdf = { base64: string; tamanho: number; nome: string };

/** PDF gerado no navegador: validado e repassado ao provedor, nunca armazenado. */
function lerPdf(b: Record<string, unknown>, padrao: string): Pdf {
  const base64 = String(b.pdf_base64 ?? '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new HttpError(400, 'PDF inválido');
  const tamanho = Math.floor((base64.length * 3) / 4);
  if (tamanho > MAX_PDF) throw new HttpError(413, 'PDF muito grande para envio');
  if (!atob(base64.slice(0, 12)).startsWith('%PDF-')) throw new HttpError(400, 'O anexo não é um PDF');
  const nome = (texto(b.nome_arquivo, 100) || padrao).replace(/[^A-Za-z0-9._-]/g, '-');
  return { base64, tamanho, nome };
}

function exigirConfiguracao(env: Env) {
  if (!env.RESEND_API_KEY || !env.EMAIL_REMETENTE) {
    throw new HttpError(503, 'O envio de e-mail ainda não foi configurado pela BRAWIX (chave do provedor e remetente).', { codigo: 'email_nao_configurado' });
  }
}

async function checarLimite(env: Env) {
  const hoje = await env.DB.prepare(`SELECT COUNT(*) AS n FROM envios_email WHERE criado_em >= datetime('now', '-1 day')`).first<{ n: number }>();
  if ((hoje?.n ?? 0) >= LIMITE_DIARIO) throw new HttpError(429, 'Limite diário de envios de e-mail atingido. Tente amanhã.');
}

/** Envia pelo Resend (ou API compatível). Sucesso SOMENTE com aceitação do provedor (HTTP 2xx + id). */
async function enviarPeloProvedor(env: Env, dest: string, assunto: string, corpoTexto: string, pdf: Pdf) {
  const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
  const corpoHtml = corpoTexto.split('\n\n').map((par) => `<p>${esc(par).replace(/\n/g, '<br>')}</p>`).join('');
  let resultado: 'enviado' | 'falha' = 'falha';
  let provedorId: string | null = null;
  let erro: string | null = null;
  try {
    const r = await fetch(env.EMAIL_API_URL || 'https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: env.EMAIL_REMETENTE, to: [dest], subject: assunto, text: corpoTexto, html: corpoHtml,
        attachments: [{ filename: pdf.nome, content: pdf.base64 }],
      }),
    });
    const resp = (await r.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (r.ok && resp.id) { resultado = 'enviado'; provedorId = String(resp.id).slice(0, 100); }
    else erro = `HTTP ${r.status}: ${String(resp.message || resp.name || 'sem detalhes').slice(0, 300)}`;
  } catch (e) {
    erro = 'Falha de conexão com o provedor: ' + String((e as Error).message || e).slice(0, 200);
  }
  return { resultado, provedorId, erro };
}

/**
 * Orçamento ou OS por e-mail, para o e-mail cadastrado do cliente, com o PDF anexado.
 * Orçamento: só emitido. OS: em andamento ou finalizada (cancelada não).
 */
async function enviarDocumento(c: Ctx, tipo: 'orcamento' | 'os') {
  const did = id(c.params.id);
  const b = await corpo<Record<string, unknown>>(c.req, 6_000_000);
  const tabela = tipo === 'os' ? 'ordens_servico' : 'orcamentos';
  const doc = await c.env.DB.prepare(`SELECT id, numero, status, cliente_id, veiculo_id, total FROM ${tabela} WHERE id = ?`).bind(did)
    .first<{ id: number; numero: number; status: string; cliente_id: number; veiculo_id: number; total: number }>();
  if (!doc) throw new HttpError(404, tipo === 'os' ? 'OS não encontrada' : 'Orçamento não encontrado');
  if (tipo === 'orcamento' && doc.status !== 'emitido') throw new HttpError(400, 'Só orçamento emitido pode ser enviado');
  if (tipo === 'os' && doc.status === 'cancelada') throw new HttpError(400, 'OS cancelada não pode ser enviada');

  const [cli, vei] = await Promise.all([
    c.env.DB.prepare(`SELECT id, nome, email FROM clientes WHERE id = ?`).bind(doc.cliente_id).first<{ id: number; nome: string; email: string | null }>(),
    c.env.DB.prepare(`SELECT modelo, placa FROM veiculos WHERE id = ?`).bind(doc.veiculo_id).first<{ modelo: string; placa: string }>(),
  ]);
  if (!cli) throw new HttpError(404, 'Cliente não encontrado');
  if (!cli.email) throw new HttpError(400, 'Este cliente não tem e-mail cadastrado. Cadastre um endereço antes do envio.', { codigo: 'sem_email' });
  const dest = String(b.destinatario ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(dest)) throw new HttpError(400, 'Endereço de e-mail do destinatário inválido');
  if (dest !== cli.email.toLowerCase()) throw new HttpError(400, 'O destinatário deve ser o e-mail cadastrado do cliente. Atualize o cadastro se ele mudou.');

  const pdf = lerPdf(b, tipo === 'os' ? 'OS.pdf' : 'Orcamento.pdf');
  exigirConfiguracao(c.env);
  await checarLimite(c.env);

  const oficina = oficinaDe(await lerConfig(c.env));
  const numero = String(doc.numero).padStart(4, '0');
  const nomeDoc = tipo === 'os' ? `ordem de serviço nº ${numero}` : `orçamento nº ${numero}`;
  const assunto = `${tipo === 'os' ? 'Ordem de serviço' : 'Orçamento'} nº ${numero} — ${oficina.nome}`;
  const veiculo = vei ? ` (${vei.modelo})` : '';
  const valor = (doc.total / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const linhas = ['Olá!', '', `Segue em anexo o ${nomeDoc} referente ao seu veículo${veiculo}.`];
  if (tipo === 'os' && doc.status === 'finalizada') linhas.push('', `Valor total: ${valor}.`);
  if (tipo === 'orcamento') linhas.push('', `Valor total: ${valor}.`);
  linhas.push('', 'Qualquer dúvida, estamos à disposição.', '', oficina.nome);
  const corpoTexto = linhas.join('\n');

  const { resultado, provedorId, erro } = await enviarPeloProvedor(c.env, dest, assunto, corpoTexto, pdf);
  await c.env.DB.prepare(
    `INSERT INTO envios_email (cliente_id, destinatario, assunto, os_ids, tamanho_pdf, resultado, provedor_id, erro, usuario_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(cli.id, dest, assunto, tipo === 'os' ? JSON.stringify([doc.id]) : null, pdf.tamanho, resultado, provedorId, erro, c.user.id).run();
  if (resultado !== 'enviado') throw new HttpError(502, 'O e-mail NÃO foi enviado. ' + (erro || ''), { codigo: 'falha_envio' });
  return json({ ok: true, id: provedorId, destinatario: dest });
}
export const enviarOrcamento = (c: Ctx) => enviarDocumento(c, 'orcamento');
export const enviarOS = (c: Ctx) => enviarDocumento(c, 'os');

export async function listarEnvios(c: Ctx) {
  const cid = c.url.searchParams.get('cliente_id');
  const r = await c.env.DB.prepare(
    `SELECT e.id, e.destinatario, e.periodo_de, e.periodo_ate, e.resultado, e.erro, e.criado_em, c.nome AS cliente
     FROM envios_email e LEFT JOIN clientes c ON c.id = e.cliente_id
     ${cid ? 'WHERE e.cliente_id = ?' : ''} ORDER BY e.id DESC LIMIT 20`,
  ).bind(...(cid ? [id(cid)] : [])).all();
  return json(r.results);
}

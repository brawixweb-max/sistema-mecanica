// Testes da etapa 2: pagamento separado do serviço, recebimentos, relatórios, fechamento e e-mail.
// Roda DEPOIS de tests/api.test.mjs (usa os dados criados por ele). Ver tests/rodar.sh.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const MOCK = 'http://127.0.0.1:8799';
let ok = 0, falhas = 0;
const out = [];
async function teste(nome, fn) {
  try { await fn(); ok++; out.push('✔ ' + nome); } catch (e) { falhas++; out.push('✘ ' + nome + ' → ' + e.message); }
}
function cliente() {
  let cookie = '';
  const req = async (m, c, body) => {
    const r = await fetch(BASE + '/api' + c, {
      method: m,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(m !== 'GET' ? { 'x-app': 'oficina' } : {}), ...(cookie ? { cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    let dados = null; try { dados = await r.json(); } catch { /* */ }
    return { status: r.status, dados };
  };
  return { get: (c) => req('GET', c), post: (c, b = {}) => req('POST', c, b), put: (c, b) => req('PUT', c, b), del: (c) => req('DELETE', c) };
}
const sql = (q) => execFileSync('npx', ['wrangler', 'd1', 'execute', 'sistema-mecanica', '--local', '--command', q], { stdio: 'pipe' });
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const dia = (n) => { const d = new Date(hoje + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const rel = async (q) => (await mec.get('/relatorios?' + new URLSearchParams(q))).dados;

const mec = cliente(), adm = cliente();
await mec.post('/login', { login: 'mecanico', senha: 'Oficina@2026' });
await adm.post('/login', { login: 'brawix', senha: 'Brawix@2026' });

const busca = async (nome) => (await mec.get('/clientes?q=' + encodeURIComponent(nome))).dados.itens[0];
const br = await busca('BR Veículos');
const joao = await busca('João Pereira');
const cBr = (await mec.get(`/clientes/${br.id}`)).dados;
const [voyage, corsa, uno] = cBr.veiculos;
const gol = (await mec.get(`/clientes/${joao.id}`)).dados.veiculos[0];
const lista = (await mec.get('/os?pagina=1')).dados.itens;
const os1 = lista.find((o) => o.numero === 1).id; // BR, Voyage, aberta
const os2 = lista.find((o) => o.numero === 2).id; // João, Gol, aberta
const os3 = lista.find((o) => o.numero === 3).id; // BR, Corsa, finalizada (R$ 500,00)

async function novaOSFinalizada(clienteId, veiculoId, valor) {
  const r = await mec.post('/os', { cliente_id: clienteId, veiculo_id: veiculoId });
  const a = await mec.post(`/os/${r.dados.id}/itens`, { versao: r.dados.versao, item: { tipo: 'mao_obra', modo: 'fixo', descricao: 'Serviço de teste', valor_unit_centavos: valor } });
  const f = await mec.post(`/os/${r.dados.id}/finalizar`, { versao: a.dados.versao });
  assert.equal(f.status, 200);
  return r.dados.id;
}

// ---------------- e-mail do cliente ----------------
await teste('cadastro de e-mail do cliente (opcional, validado)', async () => {
  assert.equal((await mec.put(`/clientes/${br.id}`, { nome: br.nome, telefone: br.telefone, email: 'invalido@', confirmar: true })).status, 400);
  assert.equal((await mec.put(`/clientes/${br.id}`, { nome: br.nome, telefone: br.telefone, email: ' Financeiro@BRVeiculos.com.br ', confirmar: true })).status, 200);
  assert.equal((await mec.get(`/clientes/${br.id}`)).dados.email, 'financeiro@brveiculos.com.br');
  assert.equal((await mec.post('/clientes', { nome: 'Sem Email Ltda', telefone: '51955554444' })).status, 201, 'e-mail continua opcional');
  assert.equal((await mec.post('/clientes', { nome: 'Sem Telefone', email: 'a@b.com' })).status, 400, 'telefone continua obrigatório');
});

// ---------------- serviço × pagamento ----------------
let os4, os5, os6, versaoOs1;
await teste('finalizar OS NÃO marca pagamento como recebido', async () => {
  const o = (await mec.get(`/os/${os1}`)).dados;
  assert.equal((await mec.post(`/os/${os1}/finalizar`, { versao: o.versao })).status, 200);
  const f = (await mec.get(`/os/${os1}`)).dados;
  assert.equal(f.status, 'finalizada'); assert.equal(f.pagamento_status, 'pendente'); assert.equal(f.recebido_em, null);
  versaoOs1 = f.versao;
  os4 = await novaOSFinalizada(br.id, uno.id, 20000);
  os5 = await novaOSFinalizada(br.id, corsa.id, 35000);
  os6 = await novaOSFinalizada(joao.id, gol.id, 10000);
  // data de finalização no passado para testar os períodos
  sql(`UPDATE ordens_servico SET finalizada_em = datetime('now', '-10 days') WHERE id = ${os5}`);
  sql(`UPDATE ordens_servico SET finalizada_em = datetime('now', '-40 days') WHERE id = ${os4}`);
});
await teste('OS em andamento não pode ser marcada como recebida', async () => {
  assert.equal((await mec.post(`/os/${os2}/recebimento`, {})).status, 400);
});
await teste('marcar OS individual como recebida (data, sem data futura, sem duplicar)', async () => {
  assert.equal((await mec.post(`/os/${os3}/recebimento`, { data: dia(1) })).status, 400, 'data futura');
  assert.equal((await mec.post(`/os/${os3}/recebimento`, { data: 'ontem' })).status, 400, 'data inválida');
  const r = await mec.post(`/os/${os3}/recebimento`, { data: dia(-1) });
  assert.equal(r.status, 200);
  const o = (await mec.get(`/os/${os3}`)).dados;
  assert.equal(o.pagamento_status, 'recebido'); assert.equal(o.recebido_em, dia(-1)); assert.equal(o.status, 'finalizada');
  assert.equal((await mec.post(`/os/${os3}/recebimento`, {})).status, 400, 'já recebida');
});
await teste('desfazer recebimento (registrado no histórico)', async () => {
  assert.equal((await mec.post(`/os/${os3}/desfazer-recebimento`)).status, 200);
  assert.equal((await mec.get(`/os/${os3}`)).dados.pagamento_status, 'pendente');
  assert.equal((await mec.post(`/os/${os3}/recebimento`, {})).status, 200);
  const h = (await adm.get(`/admin/historico?entidade=os&entidade_id=${os3}`)).dados.itens.map((x) => x.acao);
  assert.ok(h.includes('pagamento_recebido') && h.includes('recebimento_desfeito'));
});
await teste('administrador não reabre OS já recebida', async () => {
  assert.equal((await adm.post(`/admin/os/${os3}/reabrir`, { motivo: 'teste' })).status, 400);
});

// ---------------- cancelamento ----------------
let os7, os8;
await teste('OS cancelada: estado próprio, fora dos relatórios e cobranças', async () => {
  const r = await mec.post('/os', { cliente_id: br.id, veiculo_id: voyage.id });
  os8 = r.dados.id;
  const a = await mec.post(`/os/${os8}/itens`, { versao: r.dados.versao, item: { tipo: 'peca', descricao: 'Peça', quantidade_mil: 1000, valor_unit_centavos: 99900 } });
  assert.equal((await mec.post(`/os/${os8}/cancelar`, { versao: a.dados.versao })).status, 400, 'motivo obrigatório');
  assert.equal((await mec.post(`/os/${os8}/cancelar`, { versao: a.dados.versao, motivo: 'Cliente desistiu' })).status, 200);
  const o = (await mec.get(`/os/${os8}`)).dados;
  assert.equal(o.status, 'cancelada'); assert.ok(o.cancelada_em);
  assert.equal((await mec.post(`/os/${os8}/finalizar`, { versao: o.versao })).status, 400);
  assert.equal((await mec.post(`/os/${os8}/recebimento`, {})).status, 400);
  assert.equal((await mec.get('/os?status=cancelada')).dados.itens[0].id, os8);
  // uma OS em andamento do BR (não deve ser somada)
  const n = await mec.post('/os', { cliente_id: br.id, veiculo_id: uno.id });
  os7 = n.dados.id;
  await mec.post(`/os/${os7}/itens`, { versao: n.dados.versao, item: { tipo: 'peca', descricao: 'Peça', quantidade_mil: 1000, valor_unit_centavos: 7000 } });
});

// ---------------- relatórios ----------------
const tot = async (id) => (await mec.get(`/os/${id}`)).dados.total;
await teste('relatório de um cliente por semana (últimos 7 dias): só finalizadas no período', async () => {
  const r = await rel({ cliente_id: br.id, de: dia(-6), ate: hoje });
  const ids = r.grupos.flatMap((g) => g.ordens.map((o) => o.id)).sort();
  assert.deepEqual(ids, [os1, os3].sort());
  assert.equal(r.resumo.quantidade, 2);
  assert.equal(r.resumo.total, (await tot(os1)) + 50000);
  assert.equal(r.resumo.recebido, 50000);
  assert.equal(r.resumo.pendente, await tot(os1));
  assert.equal(r.resumo.total_pecas + r.resumo.total_mao_obra, r.resumo.total);
  const o3 = r.grupos[0].ordens.find((o) => o.id === os3);
  assert.equal(o3.modelo, 'Chevrolet Corsa'); assert.equal(o3.placa, 'DEF4G56'); assert.equal(o3.pagamento_status, 'recebido');
});
await teste('em andamento aparece separado e NÃO é somado; cancelada não aparece', async () => {
  const r = await rel({ cliente_id: br.id, de: dia(-6), ate: hoje });
  assert.equal(r.em_andamento.quantidade, 1); assert.equal(r.em_andamento.ordens[0].id, os7);
  assert.equal(r.em_andamento.total_parcial, 7000);
  const ids = r.grupos.flatMap((g) => g.ordens.map((o) => o.id));
  assert.ok(!ids.includes(os7) && !ids.includes(os8));
});
await teste('relatório de 30 dias e período personalizado (data de finalização)', async () => {
  const r30 = await rel({ cliente_id: br.id, de: dia(-29), ate: hoje });
  assert.equal(r30.resumo.quantidade, 3, 'inclui a OS finalizada há 10 dias');
  const rp = await rel({ cliente_id: br.id, de: dia(-45), ate: dia(-35) });
  assert.equal(rp.resumo.quantidade, 1); assert.equal(rp.grupos[0].ordens[0].id, os4); assert.equal(rp.resumo.total, 20000);
  const vazio = await rel({ cliente_id: br.id, de: dia(-5), ate: dia(-2) });
  assert.equal(vazio.resumo.quantidade, 0); assert.equal(vazio.resumo.total, 0);
  assert.equal((await mec.get(`/relatorios?de=${hoje}&ate=${dia(-1)}`)).status, 400, 'período invertido');
  assert.equal((await mec.get('/relatorios?de=2026-01-01')).status, 400, 'período incompleto');
});
await teste('relatório mensal de todos os clientes: agrupado com totais por cliente e geral', async () => {
  const r = await rel({ de: dia(-29), ate: hoje });
  const gBr = r.grupos.find((g) => g.cliente_id === br.id), gJo = r.grupos.find((g) => g.cliente_id === joao.id);
  assert.equal(gBr.resumo.quantidade, 3); assert.equal(gJo.resumo.quantidade, 1);
  assert.equal(gJo.resumo.total, 10000);
  assert.equal(r.resumo.total, gBr.resumo.total + gJo.resumo.total);
  assert.equal(r.resumo.recebido + r.resumo.pendente, r.resumo.total);
  assert.equal(r.em_andamento.quantidade, 2, 'OS 2 (João) e a nova do BR');
});
await teste('pendente de todas as datas (quanto ainda há a receber)', async () => {
  const r = await rel({ cliente_id: br.id, de: hoje, ate: hoje });
  assert.equal(r.pendente_todas_as_datas.total, (await tot(os1)) + 20000 + 35000);
});

// ---------------- recebimento conjunto ----------------
await teste('recebimento conjunto: recusa OS de outro cliente sem alterar nada', async () => {
  const r = await mec.post('/recebimentos', { cliente_id: br.id, os_ids: [os1, os6] });
  assert.equal(r.status, 400);
  assert.equal((await mec.get(`/os/${os1}`)).dados.pagamento_status, 'pendente');
  assert.equal((await mec.get(`/os/${os6}`)).dados.pagamento_status, 'pendente');
});
await teste('recebimento conjunto: recusa OS já recebida ou não finalizada', async () => {
  assert.equal((await mec.post('/recebimentos', { cliente_id: br.id, os_ids: [os1, os3] })).status, 400);
  assert.equal((await mec.post('/recebimentos', { cliente_id: br.id, os_ids: [os1, os7] })).status, 400);
  assert.equal((await mec.post('/recebimentos', { cliente_id: br.id, os_ids: [] })).status, 400);
});
await teste('recebimento conjunto de várias OS do mesmo cliente', async () => {
  const r = await mec.post('/recebimentos', { cliente_id: br.id, os_ids: [os1, os5, os4], data: hoje });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.equal(r.dados.quantidade, 3); assert.equal(r.dados.total, (await tot(os1)) + 35000 + 20000);
  for (const i of [os1, os4, os5]) assert.equal((await mec.get(`/os/${i}`)).dados.pagamento_status, 'recebido');
  const r30 = await rel({ cliente_id: br.id, de: dia(-29), ate: hoje });
  assert.equal(r30.resumo.pendente, 0); assert.equal(r30.resumo.recebido, r30.resumo.total);
  const h = (await adm.get(`/admin/historico?entidade=cliente&entidade_id=${br.id}`)).dados.itens;
  assert.equal(h[0].acao, 'recebimento_conjunto');
});
await teste('relatório e recebimentos preservam itens e snapshot das OS', async () => {
  const antes = (await mec.get(`/os/${os3}`)).dados;
  await rel({ de: dia(-29), ate: hoje });
  const depois = (await mec.get(`/os/${os3}`)).dados;
  assert.deepEqual(depois.itens, antes.itens);
  assert.deepEqual(depois.dados, antes.dados);
  assert.equal(depois.total, antes.total);
  assert.equal(depois.numero, 3);
  const e = (await adm.get('/admin/estatisticas')).dados;
  assert.ok(e.ordens_servico >= 8, 'nenhuma OS apagada ou duplicada');
});

// ---------------- e-mail ----------------
const pdfFalso = Buffer.from('%PDF-1.4\n% relatorio de teste\n%%EOF').toString('base64');
const envio = (extra) => mec.post('/relatorios/email', {
  cliente_id: br.id, de: dia(-29), ate: hoje, os_ids: [os1, os3], destinatario: 'financeiro@brveiculos.com.br',
  pdf_base64: pdfFalso, nome_arquivo: 'Relatorio-BR.pdf', ...extra,
});
await teste('envio exige e-mail cadastrado do cliente', async () => {
  const r = await mec.post('/relatorios/email', { cliente_id: joao.id, de: dia(-29), ate: hoje, os_ids: [os6], destinatario: 'x@y.com', pdf_base64: pdfFalso });
  assert.equal(r.status, 400); assert.equal(r.dados.codigo, 'sem_email');
});
await teste('envio valida destinatário, OS e anexo', async () => {
  assert.equal((await envio({ destinatario: 'outro@email.com' })).status, 400, 'destinatário diferente do cadastro');
  assert.equal((await envio({ destinatario: 'nao-e-email' })).status, 400);
  assert.equal((await envio({ os_ids: [os6] })).status, 400, 'OS de outro cliente');
  assert.equal((await envio({ os_ids: [os4] })).status, 400, 'OS fora do período');
  assert.equal((await envio({ pdf_base64: Buffer.from('não é pdf').toString('base64') })).status, 400);
});
await teste('envio do PDF por e-mail pelo backend (sucesso só com aceitação do provedor)', async () => {
  const r = await envio();
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.match(r.dados.id, /^msg_teste_/);
  const u = (await (await fetch(MOCK + '/ultimo')).json()).ultimo;
  assert.deepEqual(u.to, ['financeiro@brveiculos.com.br']);
  assert.equal(u.subject, 'Relatório de serviços executados — BR Veículos');
  assert.ok(u.text.startsWith('Olá!') && u.text.includes('Agradecemos pela preferência!') && u.text.trim().endsWith('MS Mecânica'));
  assert.equal(u.auth, 'Bearer re_teste_local');
  assert.equal(u.anexo_inicio, '%PDF-');
  const env = (await mec.get(`/relatorios/envios?cliente_id=${br.id}`)).dados[0];
  assert.equal(env.resultado, 'enviado'); assert.equal(env.destinatario, 'financeiro@brveiculos.com.br');
});
await teste('OS por e-mail: só para o e-mail cadastrado, com o PDF anexado', async () => {
  const corpoOS = { destinatario: 'financeiro@brveiculos.com.br', pdf_base64: pdfFalso, nome_arquivo: 'OS.pdf' };
  assert.equal((await mec.post(`/os/${os1}/email`, { ...corpoOS, destinatario: 'outro@email.com' })).status, 400, 'destinatário diferente');
  assert.equal((await mec.post('/orcamentos/999999/email', corpoOS)).status, 404);
  const r = await mec.post(`/os/${os1}/email`, corpoOS);
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  const u = (await (await fetch(MOCK + '/ultimo')).json()).ultimo;
  assert.deepEqual(u.to, ['financeiro@brveiculos.com.br']);
  assert.match(u.subject, /^Ordem de serviço nº \d{4} — MS Mecânica$/);
  assert.equal(u.anexo_inicio, '%PDF-');
});
await teste('falha do provedor: informa erro e registra o resultado', async () => {
  await mec.put(`/clientes/${br.id}`, { nome: br.nome, telefone: br.telefone, email: 'falha@brveiculos.com.br', confirmar: true });
  const r = await envio({ destinatario: 'falha@brveiculos.com.br' });
  assert.equal(r.status, 502); assert.equal(r.dados.codigo, 'falha_envio');
  const env = (await mec.get(`/relatorios/envios?cliente_id=${br.id}`)).dados[0];
  assert.equal(env.resultado, 'falha'); assert.match(env.erro, /422/);
  await mec.put(`/clientes/${br.id}`, { nome: br.nome, telefone: br.telefone, email: 'financeiro@brveiculos.com.br', confirmar: true });
});
await teste('nenhum PDF guardado no banco (só o registro do envio)', async () => {
  const e = (await adm.get('/admin/estatisticas')).dados;
  assert.equal(e.envios_email, 3);
});
await teste('tela inicial mostra o total a receber', async () => {
  const i = (await mec.get('/inicio')).dados;
  assert.equal(i.a_receber.quantidade, 1); assert.equal(i.a_receber.total, 10000);
});

// prepara dados de demonstração para a interface: uma OS do BR finalizada e pendente
const demo = await novaOSFinalizada(br.id, voyage.id, 45000);
out.push(`(dados de demonstração: OS id ${demo} finalizada e a receber)`);

console.log(out.join('\n'));
console.log(`\n${ok} testes da etapa 2 passaram, ${falhas} falharam.`);
process.exit(falhas ? 1 : 0);

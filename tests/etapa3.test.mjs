// Testes da etapa 3: recebimentos parciais, vários OS num pagamento, adiantamentos, uso de crédito, estornos e despesas.
// Roda DEPOIS de api.test.mjs e etapa2.test.mjs (ver tests/rodar.sh).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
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
  const bruto = async (m, c, corpoBin, tipo) => {
    const r = await fetch(BASE + '/api' + c, { method: m, headers: { 'content-type': tipo, 'x-app': 'oficina', ...(cookie ? { cookie } : {}) }, body: corpoBin });
    let dados = null; try { dados = await r.clone().json(); } catch { /* */ }
    return { status: r.status, dados, r };
  };
  return { get: (c) => req('GET', c), post: (c, b = {}) => req('POST', c, b), put: (c, b) => req('PUT', c, b), del: (c) => req('DELETE', c),
    bin: (c, corpoBin, tipo = 'image/jpeg') => bruto('POST', c, corpoBin, tipo),
    raw: (c) => fetch(BASE + '/api' + c, { headers: cookie ? { cookie } : {} }) };
}
const mec = cliente(), adm = cliente();
await mec.post('/login', { login: 'mecanico', senha: 'Oficina@2026' });
await adm.post('/login', { login: 'brawix', senha: 'Brawix@2026' });
const hoje = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const dia = (n) => { const d = new Date(hoje + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

let placaN = 100;
async function novoCliente(nome, tel) {
  const c = await mec.post('/clientes', { nome, telefone: tel, confirmar: true });
  assert.equal(c.status, 201, JSON.stringify(c.dados));
  const v = await mec.post(`/clientes/${c.dados.id}/veiculos`, { modelo: 'Veículo ' + nome, placa: `TST${placaN % 10}A${String(placaN++).slice(-2)}`, confirmar: true });
  assert.equal(v.status, 201, JSON.stringify(v.dados));
  return { id: c.dados.id, veiculo: v.dados.id };
}
async function osFinalizada(cli, valor) {
  const r = await mec.post('/os', { cliente_id: cli.id, veiculo_id: cli.veiculo });
  const a = await mec.post(`/os/${r.dados.id}/itens`, { versao: r.dados.versao, item: { tipo: 'mao_obra', modo: 'fixo', descricao: 'Serviço', valor_unit_centavos: valor } });
  assert.equal((await mec.post(`/os/${r.dados.id}/finalizar`, { versao: a.dados.versao })).status, 200);
  return r.dados.id;
}
const os = async (id) => (await mec.get(`/os/${id}`)).dados;
const fin = async (cid) => (await mec.get(`/clientes/${cid}/financeiro`)).dados;
const mov = (corpo) => mec.post('/movimentos', { data: hoje, forma: 'pix', chave: randomUUID(), ...corpo });

const oficinaA = await novoCliente('Auto Peças Silva', '51981110001');
const brk = await novoCliente('BRK Transportes', '51981110002');
const lima = await novoCliente('Transportes Lima', '51981110003');
const joaoNovo = await novoCliente('Carlos Souza', '51981110004');

// 1 ---------------------------------------------------------------
await teste('1. pagamento integral de uma OS', async () => {
  const id = await osFinalizada(oficinaA, 80000);
  assert.equal((await os(id)).financeiro.situacao, 'pendente');
  const r = await mov({ cliente_id: oficinaA.id, tipo: 'recebimento', valor: 80000, forma: 'dinheiro', alocacoes: [{ os_id: id, valor: 80000 }] });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  const o = await os(id);
  assert.equal(o.financeiro.situacao, 'pago'); assert.equal(o.financeiro.saldo, 0); assert.equal(o.pago_centavos, 80000);
  assert.equal(o.status, 'finalizada', 'status do serviço não muda');
});

// 2 ---------------------------------------------------------------
let osParcial;
await teste('2. pagamento parcial (R$ 800 → paga 300 → saldo 500 → paga 500 → quitada)', async () => {
  osParcial = await osFinalizada(oficinaA, 80000);
  assert.equal((await mov({ cliente_id: oficinaA.id, tipo: 'recebimento', valor: 30000, alocacoes: [{ os_id: osParcial, valor: 30000 }] })).status, 201);
  let o = await os(osParcial);
  assert.equal(o.financeiro.situacao, 'parcial'); assert.equal(o.financeiro.saldo, 50000); assert.equal(o.financeiro.pago, 30000);
  assert.equal((await mov({ cliente_id: oficinaA.id, tipo: 'recebimento', valor: 50001, alocacoes: [{ os_id: osParcial, valor: 50001 }] })).status, 400, 'acima do saldo');
  assert.equal((await mov({ cliente_id: oficinaA.id, tipo: 'recebimento', valor: 50000, forma: 'transferencia', alocacoes: [{ os_id: osParcial, valor: 50000 }] })).status, 201);
  o = await os(osParcial);
  assert.equal(o.financeiro.situacao, 'pago'); assert.equal(o.financeiro.saldo, 0);
  assert.equal(o.financeiro.movimentos.length, 2, 'os dois recebimentos continuam no histórico');
});

// 3 ---------------------------------------------------------------
let tres;
await teste('3. um recebimento distribuído entre três OS (R$ 1.000 em OS, cliente paga R$ 700)', async () => {
  tres = [await osFinalizada(lima, 45000), await osFinalizada(lima, 35000), await osFinalizada(lima, 20000)];
  const r = await mov({ cliente_id: lima.id, tipo: 'recebimento', valor: 70000, alocacoes: [{ os_id: tres[0], valor: 45000 }, { os_id: tres[1], valor: 15000 }, { os_id: tres[2], valor: 10000 }] });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  const [a, b, c] = await Promise.all(tres.map(os));
  assert.equal(a.financeiro.situacao, 'pago'); assert.equal(b.financeiro.saldo, 20000); assert.equal(c.financeiro.saldo, 10000);
  const f = await fin(lima.id);
  assert.equal(f.pendente.total, 30000, 'total 1.000 − recebido 700 = 300');
  const m = f.movimentos.filter((x) => x.tipo === 'recebimento');
  assert.equal(m.length, 1); assert.equal(m[0].valor_centavos, 70000); assert.equal(m[0].alocacoes.length, 3);
});

await teste('validações do recebimento (backend)', async () => {
  const outra = await osFinalizada(oficinaA, 1000);
  assert.equal((await mov({ cliente_id: lima.id, tipo: 'recebimento', valor: 1000, alocacoes: [{ os_id: outra, valor: 1000 }] })).status, 400, 'OS de outro cliente');
  const r = await mec.post('/os', { cliente_id: lima.id, veiculo_id: lima.veiculo });
  assert.equal((await mov({ cliente_id: lima.id, tipo: 'recebimento', valor: 1000, alocacoes: [{ os_id: r.dados.id, valor: 1000 }] })).status, 400, 'OS em andamento');
  assert.equal((await mov({ cliente_id: lima.id, tipo: 'recebimento', valor: 1000, data: dia(1), alocacoes: [{ os_id: tres[2], valor: 1000 }] })).status, 400, 'data futura');
  assert.equal((await mov({ cliente_id: lima.id, tipo: 'recebimento', valor: 1000, forma: null, alocacoes: [{ os_id: tres[2], valor: 1000 }] })).status, 400, 'forma obrigatória');
  assert.equal((await mov({ cliente_id: lima.id, tipo: 'recebimento', valor: 10.5, alocacoes: [{ os_id: tres[2], valor: 10.5 }] })).status, 400, 'centavos inteiros');
  assert.equal((await mov({ cliente_id: lima.id, tipo: 'recebimento', valor: 0, alocacoes: [] })).status, 400);
  assert.equal((await mov({ cliente_id: lima.id, tipo: 'recebimento', valor: 5000, alocacoes: [{ os_id: tres[2], valor: 1000 }] })).status, 400, 'sobra sem autorização');
  assert.equal((await mov({ cliente_id: lima.id, tipo: 'adiantamento', valor: 5000, alocacoes: [{ os_id: tres[2], valor: 1000 }] })).status, 400, 'adiantamento não vincula OS');
  assert.equal((await mov({ cliente_id: lima.id, tipo: 'recebimento', valor: 2000, alocacoes: [{ os_id: tres[2], valor: 1000 }, { os_id: tres[2], valor: 1000 }] })).status, 400, 'OS repetida');
  assert.equal((await mec.post('/movimentos', { cliente_id: lima.id, tipo: 'adiantamento', valor: 100, forma: 'pix', chave: 'curta' })).status, 400, 'chave inválida');
});

await teste('sobra de recebimento vira crédito (com autorização)', async () => {
  const id = await osFinalizada(joaoNovo, 30000);
  const r = await mov({ cliente_id: joaoNovo.id, tipo: 'recebimento', valor: 40000, sobra_credito: true, alocacoes: [{ os_id: id, valor: 30000 }] });
  assert.equal(r.status, 201); assert.equal(r.dados.sobra_credito, 10000);
  const f = await fin(joaoNovo.id);
  assert.equal(f.credito.disponivel, 10000); assert.equal(f.pendente.total, 0);
});

// 4 ---------------------------------------------------------------
await teste('4. adiantamento de R$ 1.000 para cliente sem OS', async () => {
  const r = await mov({ cliente_id: brk.id, tipo: 'adiantamento', valor: 100000, forma: 'transferencia', descricao: 'Adiantamento recebido' });
  assert.equal(r.status, 201);
  const f = await fin(brk.id);
  assert.deepEqual(f.credito, { recebido: 100000, utilizado: 0, disponivel: 100000 });
  assert.equal(f.pendente.total, 0); assert.equal(f.a_receber.length, 0);
  assert.equal(f.movimentos[0].tipo, 'adiantamento'); assert.equal(f.movimentos[0].descricao, 'Adiantamento recebido');
});

// 5 ---------------------------------------------------------------
let os600;
await teste('5. usa R$ 600 do adiantamento numa OS de R$ 600 → restam R$ 400 de crédito', async () => {
  os600 = await osFinalizada(brk, 60000);
  const r = await mov({ cliente_id: brk.id, tipo: 'uso_credito', valor: 60000, forma: null, alocacoes: [{ os_id: os600, valor: 60000 }] });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  const f = await fin(brk.id);
  assert.deepEqual(f.credito, { recebido: 100000, utilizado: 60000, disponivel: 40000 });
  const o = await os(os600);
  assert.equal(o.financeiro.saldo, 0); assert.equal(o.financeiro.situacao, 'pago');
  assert.equal(o.financeiro.movimentos[0].tipo, 'uso_credito', 'uso vinculado à OS');
});

// 6 ---------------------------------------------------------------
await teste('6. crédito de R$ 1.000 numa OS de R$ 1.200 → R$ 200 pendentes', async () => {
  const cli = await novoCliente('Mercado Central', '51981110005');
  await mov({ cliente_id: cli.id, tipo: 'adiantamento', valor: 100000 });
  const id = await osFinalizada(cli, 120000);
  assert.equal((await mov({ cliente_id: cli.id, tipo: 'uso_credito', valor: 100001, alocacoes: [{ os_id: id, valor: 100001 }] })).status, 400, 'acima do crédito');
  const r = await mov({ cliente_id: cli.id, tipo: 'uso_credito', valor: 100000, alocacoes: [{ os_id: id, valor: 100000 }] });
  assert.equal(r.status, 201);
  const o = await os(id);
  assert.equal(o.financeiro.saldo, 20000); assert.equal(o.financeiro.situacao, 'parcial');
  assert.equal((await fin(cli.id)).credito.disponivel, 0);
});

// 7 ---------------------------------------------------------------
await teste('7. impede uso duplicado do mesmo crédito', async () => {
  const a = await osFinalizada(brk, 40000), b = await osFinalizada(brk, 40000);
  // mesmo envio repetido (duplo toque): a chave impede gravar duas vezes
  const chave = randomUUID();
  const r1 = await mov({ cliente_id: brk.id, tipo: 'uso_credito', valor: 40000, chave, alocacoes: [{ os_id: a, valor: 40000 }] });
  const r2 = await mov({ cliente_id: brk.id, tipo: 'uso_credito', valor: 40000, chave, alocacoes: [{ os_id: a, valor: 40000 }] });
  assert.equal(r1.status, 201); assert.equal(r2.status, 200); assert.equal(r2.dados.ja_registrado, true); assert.equal(r2.dados.id, r1.dados.id);
  let f = await fin(brk.id);
  assert.equal(f.credito.disponivel, 0, 'debitado uma vez só');
  // o crédito já acabou: nova tentativa em outra OS é recusada
  const r3 = await mov({ cliente_id: brk.id, tipo: 'uso_credito', valor: 40000, alocacoes: [{ os_id: b, valor: 40000 }] });
  assert.equal(r3.status, 400);
  assert.equal((await os(b)).financeiro.saldo, 40000);
  // corrida: dois aparelhos usando o mesmo crédito ao mesmo tempo
  await mov({ cliente_id: brk.id, tipo: 'adiantamento', valor: 40000 });
  const c = await osFinalizada(brk, 40000);
  const [x, y] = await Promise.all([
    mov({ cliente_id: brk.id, tipo: 'uso_credito', valor: 40000, alocacoes: [{ os_id: b, valor: 40000 }] }),
    mov({ cliente_id: brk.id, tipo: 'uso_credito', valor: 40000, alocacoes: [{ os_id: c, valor: 40000 }] }),
  ]);
  const st = [x.status, y.status].sort();
  assert.equal(st[0], 201); assert.ok([400, 409].includes(st[1]), 'um dos dois é recusado: ' + st);
  f = await fin(brk.id);
  assert.equal(f.credito.disponivel, 0); assert.ok(f.credito.disponivel >= 0);
});

// 8 ---------------------------------------------------------------
await teste('8. uso de adiantamento NÃO aparece como novo recebimento', async () => {
  const r = (await mec.get(`/relatorios?cliente_id=${brk.id}&de=${hoje}&ate=${hoje}`)).dados;
  assert.equal(r.recebimentos.adiantamentos, 140000);
  assert.equal(r.recebimentos.recebimentos_os, 0);
  assert.equal(r.recebimentos.creditos_utilizados, 140000);
  assert.equal(r.recebimentos.total_recebido, 140000, 'dinheiro que entrou = só os adiantamentos');
  const lista = (await mec.get(`/movimentos?cliente_id=${brk.id}`)).dados.itens;
  assert.ok(lista.filter((m) => m.tipo === 'uso_credito').every((m) => m.alocacoes.length));
  // e o serviço executado é outra coisa: soma das OS finalizadas
  assert.equal(r.resumo.total, 60000 + 40000 * 3);
});

await teste('estorno: preserva histórico, devolve saldo/crédito e não estorna duas vezes', async () => {
  const f0 = await fin(oficinaA.id);
  const pag = f0.movimentos.find((m) => m.tipo === 'recebimento' && m.valor_centavos === 30000);
  assert.equal((await mec.post(`/movimentos/${pag.id}/estornar`, {})).status, 400, 'motivo obrigatório');
  assert.equal((await mec.post(`/movimentos/${pag.id}/estornar`, { motivo: 'Valor lançado em duplicidade' })).status, 200);
  assert.equal((await mec.post(`/movimentos/${pag.id}/estornar`, { motivo: 'de novo' })).status, 400);
  const o = await os(osParcial);
  assert.equal(o.financeiro.saldo, 30000); assert.equal(o.financeiro.situacao, 'parcial');
  const f1 = await fin(oficinaA.id);
  const orig = f1.movimentos.find((m) => m.id === pag.id);
  assert.equal(orig.estornado, true, 'o lançamento original continua, marcado como estornado');
  assert.ok(f1.movimentos.some((m) => m.tipo === 'estorno' && m.estorna_id === pag.id));
  const est = f1.movimentos.find((m) => m.tipo === 'estorno');
  assert.equal((await mec.post(`/movimentos/${est.id}/estornar`, { motivo: 'x' })).status, 400, 'estorno não se estorna');
  // novo lançamento correto
  assert.equal((await mov({ cliente_id: oficinaA.id, tipo: 'recebimento', valor: 30000, alocacoes: [{ os_id: osParcial, valor: 30000 }] })).status, 201);
  assert.equal((await os(osParcial)).financeiro.situacao, 'pago');
});
await teste('estorno de adiantamento já utilizado é bloqueado; estornar o uso devolve o crédito', async () => {
  const f = await fin(brk.id);
  const adi = f.movimentos.find((m) => m.tipo === 'adiantamento' && m.valor_centavos === 100000);
  assert.equal((await mec.post(`/movimentos/${adi.id}/estornar`, { motivo: 'teste' })).status, 400);
  const uso = f.movimentos.find((m) => m.tipo === 'uso_credito' && !m.estornado && m.alocacoes[0].os_id === os600);
  assert.equal((await mec.post(`/movimentos/${uso.id}/estornar`, { motivo: 'aplicado na OS errada' })).status, 200);
  const f2 = await fin(brk.id);
  assert.equal(f2.credito.disponivel, 60000);
  assert.equal((await os(os600)).financeiro.saldo, 60000);
  assert.equal((await mov({ cliente_id: brk.id, tipo: 'uso_credito', valor: 60000, alocacoes: [{ os_id: os600, valor: 60000 }] })).status, 201);
  assert.equal((await fin(brk.id)).credito.disponivel, 0);
});
await teste('estornar recebimento com sobra também estorna o crédito gerado', async () => {
  const f = await fin(joaoNovo.id);
  const rec = f.movimentos.find((m) => m.tipo === 'recebimento');
  assert.equal((await mec.post(`/movimentos/${rec.id}/estornar`, { motivo: 'cheque devolvido' })).status, 200);
  const f2 = await fin(joaoNovo.id);
  assert.equal(f2.credito.disponivel, 0); assert.equal(f2.pendente.total, 30000);
  assert.ok(f2.movimentos.filter((m) => m.tipo !== 'estorno').every((m) => m.estornado));
});
await teste('OS com pagamento não pode ser reaberta; atalhos da etapa 2 continuam funcionando', async () => {
  assert.equal((await adm.post(`/admin/os/${os600}/reabrir`, { motivo: 'teste' })).status, 400);
  const id = await osFinalizada(oficinaA, 12345);
  assert.equal((await mec.post(`/os/${id}/recebimento`, { data: hoje, forma: 'pix' })).status, 200);
  assert.equal((await os(id)).financeiro.situacao, 'pago');
  assert.equal((await mec.post(`/os/${id}/desfazer-recebimento`)).status, 200);
  assert.equal((await os(id)).financeiro.situacao, 'pendente');
  const id2 = await osFinalizada(oficinaA, 1000);
  const r = await mec.post('/recebimentos', { cliente_id: oficinaA.id, os_ids: [id, id2], forma: 'dinheiro' });
  assert.equal(r.status, 200); assert.equal(r.dados.total, 13345);
});

// 9 ---------------------------------------------------------------
let cats;
await teste('9. despesas de várias categorias e totais por período', async () => {
  cats = Object.fromEntries((await mec.get('/despesas/categorias')).dados.map((c) => [c.nome, c.id]));
  assert.deepEqual(Object.keys(cats), ['Combustível', 'Alimentação', 'Materiais e ferramentas', 'Manutenção da oficina', 'Transporte e estacionamento', 'Outros']);
  const nova = async (descricao, cat, valor, data, extra = {}) => {
    const r = await mec.post('/despesas', { descricao, categoria_id: cats[cat], valor, data, ...extra });
    assert.equal(r.status, 201, JSON.stringify(r.dados)); return r.dados.id;
  };
  await nova('Gasolina', 'Combustível', 5000, hoje, { forma: 'pix' });
  await nova('Almoço', 'Alimentação', 5000, hoje);
  await nova('Compra de material', 'Materiais e ferramentas', 12000, dia(-3));
  await nova('Estacionamento', 'Transporte e estacionamento', 1500, dia(-10));
  await nova('Ferramentas', 'Materiais e ferramentas', 20000, dia(-40));
  await nova('Taxa do lixo', 'Outros', 3333, dia(-1), { observacao: 'prefeitura' });
  const q = async (de, ate, cat) => (await mec.get(`/despesas?de=${de}&ate=${ate}${cat ? '&categoria_id=' + cats[cat] : ''}`)).dados;
  assert.equal((await q(hoje, hoje)).total, 10000, 'hoje');
  assert.equal((await q(dia(-6), hoje)).total, 10000 + 12000 + 3333, '7 dias');
  assert.equal((await q(dia(-29), hoje)).total, 10000 + 12000 + 3333 + 1500, '30 dias');
  assert.equal((await q(dia(-60), hoje)).total, 46833, 'personalizado');
  const m = await q(dia(-60), hoje, 'Materiais e ferramentas');
  assert.equal(m.total, 32000); assert.equal(m.quantidade, 2);
  const pc = (await q(dia(-60), hoje)).por_categoria;
  assert.equal(pc.find((x) => x.categoria === 'Materiais e ferramentas').total, 32000);
  assert.equal(pc.reduce((s, x) => s + x.total, 0), 46833);
  const ref = (await q(hoje, hoje)).referencia;
  assert.equal(ref.hoje, 10000);
});
await teste('despesas: validação, categoria nova, edição com histórico, exclusão registrada', async () => {
  assert.equal((await mec.post('/despesas', { descricao: 'X', categoria_id: cats.Outros, valor: 0, data: hoje })).status, 400);
  assert.equal((await mec.post('/despesas', { descricao: 'X', categoria_id: cats.Outros, valor: 100, data: dia(2) })).status, 400, 'data futura');
  assert.equal((await mec.post('/despesas', { descricao: 'X', categoria_id: 9999, valor: 100, data: hoje })).status, 400);
  assert.equal((await mec.post('/despesas', { descricao: '', categoria_id: cats.Outros, valor: 100, data: hoje })).status, 400);
  const c = await mec.post('/despesas/categorias', { nome: 'Internet e telefone' });
  assert.equal(c.status, 201);
  assert.equal((await mec.post('/despesas/categorias', { nome: 'internet e telefone' })).dados.ja_existia, true);
  const d = await mec.post('/despesas', { descricao: 'Internet', categoria_id: c.dados.id, valor: 9990, data: hoje });
  assert.equal((await mec.put(`/despesas/${d.dados.id}`, { descricao: 'Internet fibra', categoria_id: c.dados.id, valor: 10990, data: hoje, forma: 'cartao' })).status, 200);
  let l = (await mec.get(`/despesas?de=${hoje}&ate=${hoje}`)).dados;
  assert.equal(l.total, 10000 + 10990);
  assert.equal((await mec.del(`/despesas/${d.dados.id}`)).status, 200);
  assert.equal((await mec.del(`/despesas/${d.dados.id}`)).status, 404, 'não exclui duas vezes');
  l = (await mec.get(`/despesas?de=${hoje}&ate=${hoje}`)).dados;
  assert.equal(l.total, 10000, 'excluída não soma');
  const h = (await adm.get(`/admin/historico?entidade=despesa&entidade_id=${d.dados.id}`)).dados.itens.map((x) => x.acao).sort();
  assert.deepEqual(h, ['alterada', 'excluida']);
  const alt = (await adm.get(`/admin/historico?entidade=despesa&entidade_id=${d.dados.id}`)).dados.itens.find((x) => x.acao === 'alterada');
  assert.equal(JSON.parse(alt.detalhes).antes.valor_centavos, 9990);
});

await teste('categorias: renomear, nome repetido recusado, remover sem perder despesas antigas', async () => {
  const c = await mec.post('/despesas/categorias', { nome: 'Lanche' });
  const d = await mec.post('/despesas', { descricao: 'Pastel', categoria_id: c.dados.id, valor: 800, data: hoje });
  assert.equal((await mec.put(`/despesas/categorias/${c.dados.id}`, { nome: 'Lanches' })).status, 200);
  assert.equal((await mec.put(`/despesas/categorias/${c.dados.id}`, { nome: 'combustível' })).status, 400, 'nome de outra categoria');
  assert.equal((await mec.del(`/despesas/categorias/${c.dados.id}`)).status, 200);
  const lista = (await mec.get('/despesas/categorias')).dados;
  assert.ok(!(lista.itens || lista).some((x) => x.id === c.dados.id), 'some da lista');
  const l = (await mec.get(`/despesas?de=${hoje}&ate=${hoje}`)).dados;
  assert.equal(l.itens.find((x) => x.id === d.dados.id).categoria, 'Lanches', 'despesa antiga mantém o nome');
  assert.equal((await mec.put(`/despesas/${d.dados.id}`, { descricao: 'Pastel', categoria_id: c.dados.id, valor: 900, data: hoje })).status, 200, 'editar sem trocar a categoria removida');
  assert.equal((await mec.post('/despesas', { descricao: 'Outro', categoria_id: c.dados.id, valor: 100, data: hoje })).status, 400, 'nova despesa não usa removida');
  await mec.del(`/despesas/${d.dados.id}`);
});
await teste('excluir veículo e cliente só quando não há documentos nem pagamentos', async () => {
  const vazio = await novoCliente('Cadastro Duplicado', '51981119999');
  assert.equal((await mec.del(`/clientes/${oficinaA.id}`)).status, 400, 'cliente com OS fica');
  assert.equal((await mec.del(`/veiculos/${vazio.veiculo}`)).status, 200);
  assert.equal((await mec.get(`/veiculos/${vazio.veiculo}`)).status, 404);
  await mec.post(`/clientes/${vazio.id}/veiculos`, { modelo: 'Outro carro', placa: 'TST9Z99', confirmar: true });
  assert.equal((await mec.del(`/clientes/${vazio.id}`)).status, 200, 'cliente sem histórico sai com os veículos');
  assert.equal((await mec.get(`/clientes/${vazio.id}`)).status, 404);
  const h = (await adm.get(`/admin/historico?entidade=cliente&entidade_id=${vazio.id}`)).dados.itens.map((x) => x.acao);
  assert.ok(h.includes('excluido'));
});

await teste('excluir OS: sem pagamento sai (até finalizada); com pagamento fica', async () => {
  const cli = await novoCliente('Cliente Excluir OS', '51981118888');
  const semPag = await osFinalizada(cli, 5000);
  assert.equal((await mec.get(`/os/${semPag}`)).dados.pode_excluir, true);
  assert.equal((await mec.del(`/os/${semPag}`)).status, 200);
  assert.equal((await mec.get(`/os/${semPag}`)).status, 404);
  const comPag = await osFinalizada(cli, 5000);
  assert.equal((await mov({ cliente_id: cli.id, tipo: 'recebimento', valor: 2000, alocacoes: [{ os_id: comPag, valor: 2000 }] })).status, 201);
  assert.equal((await mec.get(`/os/${comPag}`)).dados.pode_excluir, false);
  assert.equal((await mec.del(`/os/${comPag}`)).status, 400, 'com pagamento não sai');
});

await teste('remover veículo com histórico: sai da lista, documentos ficam', async () => {
  const cli = await novoCliente('Revenda Teste', '51981117777');
  const osId = await osFinalizada(cli, 3000);
  const r = await mec.del(`/veiculos/${cli.veiculo}`);
  assert.equal(r.status, 200); assert.equal(r.dados.arquivado, true);
  assert.equal((await mec.get(`/clientes/${cli.id}`)).dados.veiculos.length, 0, 'some da lista');
  assert.equal((await mec.get(`/os/${osId}`)).status, 200, 'OS continua');
  assert.equal((await mec.get(`/veiculos/${cli.veiculo}`)).dados.ativo, 0);
});

await teste('fotos da OS: adicionar JPEG, ver, recusar não-JPEG, excluir', async () => {
  const cli = await novoCliente('Cliente Fotos', '51981116666');
  const osId = await osFinalizada(cli, 2000);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(500).fill(7), 0xff, 0xd9]);
  assert.equal((await mec.bin(`/os/${osId}/fotos`, new Uint8Array([1, 2, 3, 4]))).status, 400, 'não é JPEG');
  assert.equal((await mec.bin(`/os/${osId}/fotos`, jpeg, 'image/png')).status, 415);
  const r = await mec.bin(`/os/${osId}/fotos?w=800&h=600`, jpeg);
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  const os = (await mec.get(`/os/${osId}`)).dados;
  assert.equal(os.fotos.length, 1);
  const img = await mec.raw(`/fotos/${r.dados.id}`);
  assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal((await img.arrayBuffer()).byteLength, jpeg.length, 'mesmos bytes');
  assert.equal((await fetch(BASE + `/api/fotos/${r.dados.id}`)).status, 401, 'sem login não vê');
  assert.equal((await mec.del(`/fotos/${r.dados.id}`)).status, 200);
  assert.equal((await mec.get(`/os/${osId}`)).dados.fotos.length, 0);
  await mec.bin(`/os/${osId}/fotos`, jpeg);
  assert.equal((await mec.del(`/os/${osId}`)).status, 200, 'OS com foto pode ser excluída');
});

// 10 --------------------------------------------------------------
await teste('10. relatórios existentes continuam corretos + recebimentos, pendências, créditos e despesas', async () => {
  const r = (await mec.get(`/relatorios?de=${dia(-29)}&ate=${hoje}`)).dados;
  const todas = r.grupos.flatMap((g) => g.ordens);
  assert.equal(r.resumo.quantidade, todas.length);
  assert.equal(r.resumo.total, todas.reduce((s, o) => s + o.total, 0));
  assert.equal(r.resumo.recebido + r.resumo.pendente, r.resumo.total);
  for (const g of r.grupos) assert.equal(g.resumo.recebido + g.resumo.pendente, g.resumo.total);
  assert.equal(r.resumo.pendente, todas.reduce((s, o) => s + o.saldo, 0));
  const l = (await mec.get(`/relatorios?cliente_id=${lima.id}&de=${hoje}&ate=${hoje}`)).dados;
  assert.equal(l.resumo.total, 100000); assert.equal(l.resumo.recebido, 70000); assert.equal(l.resumo.pendente, 30000);
  assert.equal(l.despesas, null, 'despesas só no relatório geral');
  // despesas e resultado operacional simplificado
  assert.equal(r.despesas.total, 10000 + 12000 + 3333 + 1500);
  assert.equal(r.resultado_operacional, r.recebimentos.total_recebido - r.despesas.total);
  assert.ok(r.pendentes.ordens.every((o) => o.saldo > 0));
  assert.equal(r.pendente_todas_as_datas.total, r.pendentes.ordens.reduce((s, o) => s + o.saldo, 0));
  assert.equal(r.creditos.total, (await fin(brk.id)).credito.disponivel + (await fin(joaoNovo.id)).credito.disponivel);
  const inicio = (await mec.get('/inicio')).dados;
  assert.equal(inicio.a_receber.total, r.pendente_todas_as_datas.total);
});

// 11 --------------------------------------------------------------
await teste('11. dados anteriores preservados (OS e recebimentos das etapas 1 e 2)', async () => {
  const o3 = await os((await mec.get('/os?q=3&status=finalizada')).dados.itens.find((x) => x.numero === 3).id);
  assert.equal(o3.total, 50000); assert.equal(o3.itens.length, 3);
  assert.equal(o3.financeiro.situacao, 'pago', 'OS recebida na etapa 2 continua paga');
  assert.equal(o3.financeiro.movimentos.length >= 1, true);
  const e = (await adm.get('/admin/estatisticas')).dados;
  assert.ok(e.movimentos > 0 && e.alocacoes > 0 && e.despesas === 7);
});

console.log(out.join('\n'));
console.log(`\n${ok} testes da etapa 3 passaram, ${falhas} falharam.`);
process.exit(falhas ? 1 : 0);

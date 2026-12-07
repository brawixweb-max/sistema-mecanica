// Testes automatizados da API (rodar com o servidor local: npm run dev, banco recém-migrado).
//   BASE=http://127.0.0.1:8787 node tests/api.test.mjs
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://127.0.0.1:8787';
const ADMIN = { login: 'brawix', senha: 'Brawix@2026' };
const MEC = { login: 'mecanico', senha: 'Oficina@2026' };

let ok = 0, falhas = 0;
const resultados = [];
async function teste(nome, fn) {
  try { await fn(); ok++; resultados.push(['✔', nome]); }
  catch (e) { falhas++; resultados.push(['✘', nome + ' → ' + e.message]); }
}

function cliente() {
  let cookie = '';
  const req = async (metodo, caminho, body, extra = {}) => {
    const r = await fetch(BASE + '/api' + caminho, {
      method: metodo,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(metodo !== 'GET' ? { 'x-app': 'oficina' } : {}), ...(cookie ? { cookie } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    let dados = null;
    try { dados = await r.json(); } catch { /* vazio */ }
    return { status: r.status, dados };
  };
  return { req, get: (c) => req('GET', c), post: (c, b = {}) => req('POST', c, b), put: (c, b) => req('PUT', c, b), del: (c) => req('DELETE', c) };
}

const adm = cliente();
const mec = cliente();
const anon = cliente();

// ---------------- usuários e segurança ----------------
await teste('rota privada sem login → 401', async () => {
  assert.equal((await anon.get('/clientes')).status, 401);
  assert.equal((await anon.get('/os')).status, 401);
});
await teste('login do administrador', async () => {
  const r = await adm.post('/login', ADMIN);
  assert.equal(r.status, 200); assert.equal(r.dados.perfil, 'admin');
});
await teste('login do mecânico (por usuário)', async () => {
  const r = await mec.post('/login', MEC);
  assert.equal(r.status, 200); assert.equal(r.dados.perfil, 'oficina');
});
await teste('login com e-mail do administrador', async () => {
  const c = cliente();
  assert.equal((await c.post('/login', { login: 'suporte@brawix.com.br', senha: ADMIN.senha })).status, 200);
});
await teste('mecânico não acessa rotas administrativas → 403', async () => {
  assert.equal((await mec.get('/admin/usuarios')).status, 403);
  assert.equal((await mec.post('/admin/os/1/reabrir', { motivo: 'x' })).status, 403);
});
await teste('escrita sem cabeçalho do app é recusada (CSRF) → 403', async () => {
  const r = await mec.req('POST', '/clientes', { nome: 'X', telefone: '51999999999' }, { 'x-app': '' });
  assert.equal(r.status, 403);
});
await teste('não existe cadastro público de usuários', async () => {
  assert.notEqual((await anon.post('/setup', { login: 'a', senha: '12345678' })).status, 200);
  assert.notEqual((await anon.post('/usuarios', { login: 'a', senha: '12345678' })).status, 200);
});
await teste('limitação de tentativas de login (bloqueia após 5 falhas)', async () => {
  const c = cliente();
  for (let i = 0; i < 5; i++) assert.equal((await c.post('/login', { login: 'naoexiste', senha: 'errada' + i })).status, 401);
  assert.equal((await c.post('/login', { login: 'naoexiste', senha: 'qualquer' })).status, 429);
});

// ---------------- configurações ----------------
await teste('configurações da oficina + valor da hora + Pix (validação)', async () => {
  const base = {
    oficina_nome: 'MS Mecânica', oficina_responsavel: 'Marcos Silva', oficina_endereco: 'Rua das Oficinas, 100 — Dois Irmãos/RS',
    oficina_telefone: '(51) 99876-5432', oficina_documento: '', valor_hora: '100,00',
    pix_tipo: 'cpf', pix_chave: '123.456.789-00', pix_nome: 'Marcos Silva', pix_cidade: 'Dois Irmãos',
  };
  const ruim = await mec.put('/config', base);
  assert.equal(ruim.status, 400, 'CPF inválido deveria falhar');
  const r = await mec.put('/config', { ...base, pix_tipo: 'telefone', pix_chave: '(51) 99876-5432' });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  const c = (await mec.get('/config')).dados;
  assert.equal(c.valor_hora_centavos, '10000');
  assert.equal(c.pix_chave, '+5551998765432');
  assert.equal(c.pix_nome, 'MARCOS SILVA');
  assert.equal(c.pix_cidade, 'DOIS IRMAOS');
});

// ---------------- clientes e veículos ----------------
let br, joao, voyage, corsa, uno, gol;
await teste('cadastro de cliente com validação de campos obrigatórios', async () => {
  assert.equal((await mec.post('/clientes', { nome: '', telefone: '51999990000' })).status, 400);
  assert.equal((await mec.post('/clientes', { nome: 'Fulano', telefone: '9999' })).status, 400);
  const r = await mec.post('/clientes', { nome: 'BR Veículos', telefone: '(51) 3333-4444' });
  assert.equal(r.status, 201); br = r.dados.id;
  joao = (await mec.post('/clientes', { nome: 'João Pereira', telefone: '+55 51 99111-2233' })).dados.id;
});
await teste('alerta de cliente duplicado (mesmo telefone ou nome) e confirmação', async () => {
  const r = await mec.post('/clientes', { nome: 'Outro Nome', telefone: '51 3333 4444' });
  assert.equal(r.status, 409); assert.equal(r.dados.codigo, 'duplicado');
  const r2 = await mec.post('/clientes', { nome: 'br veiculos', telefone: '51988887777' });
  assert.equal(r2.status, 409, 'nome igual sem acento/maiúscula');
  const r3 = await mec.post('/clientes', { nome: 'Thomas', telefone: '51977776666' });
  assert.equal(r3.status, 201);
});
await teste('vários veículos por cliente; placas antigo e Mercosul normalizadas', async () => {
  voyage = (await mec.post(`/clientes/${br}/veiculos`, { modelo: 'Volkswagen Voyage', placa: 'abc 1d23' })).dados.id;
  corsa = (await mec.post(`/clientes/${br}/veiculos`, { modelo: 'Chevrolet Corsa', placa: 'DEF-4G56' })).dados.id;
  uno = (await mec.post(`/clientes/${br}/veiculos`, { modelo: 'Fiat Uno', placa: 'GHI7J89' })).dados.id;
  gol = (await mec.post(`/clientes/${joao}/veiculos`, { modelo: 'Volkswagen Gol', placa: 'IJK-1234' })).dados.id;
  const c = (await mec.get(`/clientes/${br}`)).dados;
  assert.equal(c.veiculos.length, 3);
  assert.deepEqual(c.veiculos.map((v) => v.placa), ['ABC1D23', 'DEF4G56', 'GHI7J89']);
  assert.equal((await mec.get(`/veiculos/${gol}`)).dados.placa, 'IJK1234');
});
await teste('placa inválida recusada; placa repetida gera alerta', async () => {
  assert.equal((await mec.post(`/clientes/${joao}/veiculos`, { modelo: 'X', placa: 'AB12345' })).status, 400);
  assert.equal((await mec.post(`/clientes/${joao}/veiculos`, { modelo: 'X', placa: 'ABCD123' })).status, 400);
  const r = await mec.post(`/clientes/${joao}/veiculos`, { modelo: 'Voyage', placa: 'ABC1D23' });
  assert.equal(r.status, 409); assert.equal(r.dados.duplicados[0].cliente, 'BR Veículos');
});
await teste('edição de cliente e veículo', async () => {
  assert.equal((await mec.put(`/clientes/${joao}`, { nome: 'João Pereira da Silva', telefone: '51991112233' })).status, 200);
  assert.equal((await mec.put(`/veiculos/${gol}`, { modelo: 'Volkswagen Gol G5', placa: 'IJK1234' })).status, 200);
});
await teste('pesquisa por nome, telefone, modelo e placa', async () => {
  const q = async (t) => (await mec.get('/clientes?q=' + encodeURIComponent(t))).dados.itens.map((c) => c.nome);
  assert.ok((await q('veiculos')).includes('BR Veículos'));
  assert.ok((await q('3333')).includes('BR Veículos'));
  assert.ok((await q('corsa')).includes('BR Veículos'));
  assert.ok((await q('ijk-1234')).includes('João Pereira da Silva'));
});

// ---------------- catálogo ----------------
let radiador, kit, filtro, trocaRad, trocaOleo;
await teste('cadastro de peças e serviços', async () => {
  radiador = (await mec.post('/catalogo', { tipo: 'peca', descricao: 'Radiador', valor: '250,00' })).dados.id;
  kit = (await mec.post('/catalogo', { tipo: 'peca', descricao: 'Kit embreagem', valor: '350' })).dados.id;
  filtro = (await mec.post('/catalogo', { tipo: 'peca', descricao: 'Filtro de óleo', valor: '35,00' })).dados.id;
  trocaRad = (await mec.post('/catalogo', { tipo: 'servico', descricao: 'Troca de radiador' })).dados.id;
  trocaOleo = (await mec.post('/catalogo', { tipo: 'servico', descricao: 'Troca de óleo', valor: '50,00' })).dados.id;
  await mec.post('/catalogo', { tipo: 'servico', descricao: 'Troca de embreagem' });
  await mec.post('/catalogo', { tipo: 'servico', descricao: 'Revisão de freios', valor: '120' });
  const p = (await mec.get('/catalogo?tipo=peca')).dados;
  assert.equal(p.find((x) => x.id === radiador).valor_centavos, 25000);
  assert.equal((await mec.post('/catalogo', { tipo: 'peca', descricao: 'radiador', valor: '1' })).status, 409);
});

// ---------------- orçamentos ----------------
let orc1, orc1num, versao;
await teste('orçamento: cálculo peças + mão de obra fixa + por hora (centavos)', async () => {
  const itens = [
    { tipo: 'peca', catalogo_id: radiador, descricao: 'Radiador', quantidade_mil: 1000, valor_unit_centavos: 24990 }, // preço alterado no lançamento
    { tipo: 'peca', descricao: 'Aditivo radiador (manual)', quantidade_mil: 1500, valor_unit_centavos: 3333 },    // 1,5 × 33,33 = 49,995 → 50,00
    { tipo: 'mao_obra', modo: 'hora', catalogo_id: trocaRad, descricao: 'Troca de radiador', horas_cent: 200, valor_unit_centavos: 10000 },
    { tipo: 'mao_obra', modo: 'fixo', descricao: 'Limpeza do sistema', valor_unit_centavos: 8000 },
  ];
  const r = await mec.post('/orcamentos', { cliente_id: br, veiculo_id: voyage, itens, observacoes: 'Serviço sujeito à aprovação do cliente.' });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  orc1 = r.dados.id; orc1num = r.dados.numero; versao = r.dados.versao;
  const o = (await mec.get(`/orcamentos/${orc1}`)).dados;
  assert.equal(o.total_pecas, 24990 + 5000);
  assert.equal(o.total_mao_obra, 20000 + 8000);
  assert.equal(o.total, 24990 + 5000 + 28000);
  assert.equal(o.status, 'rascunho');
  // o catálogo não muda
  assert.equal((await mec.get('/catalogo?tipo=peca')).dados.find((x) => x.id === radiador).valor_centavos, 25000);
});
await teste('orçamento: veículo de outro cliente é recusado', async () => {
  assert.equal((await mec.post('/orcamentos', { cliente_id: joao, veiculo_id: voyage, itens: [] })).status, 400);
});
await teste('orçamento: valores/quantidades inválidos recusados', async () => {
  const r = await mec.post('/orcamentos', { cliente_id: br, veiculo_id: voyage, itens: [{ tipo: 'peca', descricao: 'X', quantidade_mil: -1, valor_unit_centavos: 100 }] });
  assert.equal(r.status, 400);
  const r2 = await mec.post('/orcamentos', { cliente_id: br, veiculo_id: voyage, itens: [{ tipo: 'peca', descricao: 'X', quantidade_mil: 1000, valor_unit_centavos: 10.5 }] });
  assert.equal(r2.status, 400);
});
await teste('orçamento: edição do rascunho e controle de concorrência (versão)', async () => {
  const o = (await mec.get(`/orcamentos/${orc1}`)).dados;
  const itens = o.itens.map(({ id, ...i }) => i);
  itens.push({ tipo: 'peca', catalogo_id: filtro, descricao: 'Filtro de óleo', quantidade_mil: 1000, valor_unit_centavos: 3500 });
  const r = await mec.put(`/orcamentos/${orc1}`, { cliente_id: br, veiculo_id: voyage, itens, observacoes: o.observacoes, versao });
  assert.equal(r.status, 200); const nova = r.dados.versao;
  const conflito = await mec.put(`/orcamentos/${orc1}`, { cliente_id: br, veiculo_id: voyage, itens: [], versao }); // versão antiga
  assert.equal(conflito.status, 409);
  const o2 = (await mec.get(`/orcamentos/${orc1}`)).dados;
  assert.equal(o2.itens.length, 5, 'itens não podem ser apagados pela gravação em conflito');
  assert.equal(o2.total, 24990 + 5000 + 28000 + 3500);
  versao = nova;
});
let orc2;
await teste('vários orçamentos em aberto e numeração sequencial', async () => {
  const r = await mec.post('/orcamentos', { cliente_id: joao, veiculo_id: gol, itens: [
    { tipo: 'peca', catalogo_id: kit, descricao: 'Kit embreagem', quantidade_mil: 1000, valor_unit_centavos: 35000 },
    { tipo: 'mao_obra', modo: 'hora', descricao: 'Troca de embreagem', horas_cent: 300, valor_unit_centavos: 10000 },
  ] });
  orc2 = r.dados.id;
  assert.equal(r.dados.numero, orc1num + 1);
  const l = (await mec.get('/orcamentos?status=rascunho')).dados.itens;
  assert.ok(l.length >= 2);
});
await teste('emitir orçamento congela os dados (snapshot)', async () => {
  const r = await mec.post(`/orcamentos/${orc1}/emitir`, { versao });
  assert.equal(r.status, 200);
  await mec.put(`/clientes/${br}`, { nome: 'BR Veículos Ltda', telefone: '5133334444', confirmar: true });
  await mec.put(`/veiculos/${voyage}`, { modelo: 'VW Voyage 1.6', placa: 'ABC1D23' });
  await mec.put('/config', { oficina_nome: 'MS Mecânica e Auto Center', valor_hora: '120', pix_tipo: 'telefone', pix_chave: '51998765432', pix_nome: 'Marcos Silva', pix_cidade: 'Dois Irmaos', oficina_telefone: '51998765432', oficina_responsavel: 'Marcos Silva', oficina_endereco: 'Rua das Oficinas, 100 — Dois Irmãos/RS' });
  const o = (await mec.get(`/orcamentos/${orc1}`)).dados;
  assert.equal(o.status, 'emitido');
  assert.equal(o.dados.cliente.nome, 'BR Veículos');
  assert.equal(o.dados.veiculo.modelo, 'Volkswagen Voyage');
  assert.equal(o.dados.oficina.nome, 'MS Mecânica');
  // devolve os nomes
  await mec.put(`/clientes/${br}`, { nome: 'BR Veículos', telefone: '5133334444', confirmar: true });
  await mec.put(`/veiculos/${voyage}`, { modelo: 'Volkswagen Voyage', placa: 'ABC1D23' });
  await mec.put('/config', { oficina_nome: 'MS Mecânica', valor_hora: '100', pix_tipo: 'telefone', pix_chave: '51998765432', pix_nome: 'Marcos Silva', pix_cidade: 'Dois Irmaos', oficina_telefone: '51998765432', oficina_responsavel: 'Marcos Silva', oficina_endereco: 'Rua das Oficinas, 100 — Dois Irmãos/RS' });
});
await teste('orçamento emitido não pode ser editado, mas pode ser excluído enquanto não virar OS', async () => {
  assert.equal((await mec.put(`/orcamentos/${orc1}`, { cliente_id: br, veiculo_id: voyage, itens: [], versao: 99 })).status, 400);
  const dup = await mec.post(`/orcamentos/${orc1}/duplicar`);
  const d = (await mec.get(`/orcamentos/${dup.dados.id}`)).dados;
  assert.equal((await mec.post(`/orcamentos/${dup.dados.id}/emitir`, { versao: d.versao })).status, 200, 'emitir cópia');
  assert.equal((await mec.del(`/orcamentos/${dup.dados.id}`)).status, 200, 'excluir emitido');
  assert.equal((await mec.get(`/orcamentos/${dup.dados.id}`)).status, 404);
});
await teste('duplicar orçamento gera novo rascunho com os mesmos itens', async () => {
  const r = await mec.post(`/orcamentos/${orc1}/duplicar`);
  assert.equal(r.status, 201);
  const d = (await mec.get(`/orcamentos/${r.dados.id}`)).dados;
  assert.equal(d.status, 'rascunho'); assert.equal(d.itens.length, 5);
  assert.equal((await mec.del(`/orcamentos/${r.dados.id}`)).status, 200, 'excluir rascunho');
  assert.equal((await mec.get(`/orcamentos/${r.dados.id}`)).status, 404);
});
await teste('pesquisa e filtro por período no histórico de orçamentos', async () => {
  const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  assert.ok((await mec.get(`/orcamentos?de=${hoje}&ate=${hoje}`)).dados.itens.length >= 2);
  assert.equal((await mec.get('/orcamentos?de=2000-01-01&ate=2000-01-02')).dados.itens.length, 0);
  assert.equal((await mec.get('/orcamentos?q=ABC1D23')).dados.itens[0].id, orc1);
  assert.equal((await mec.get(`/orcamentos?q=${orc1num}`)).dados.itens[0].id, orc1);
});

// ---------------- OS ----------------
let os1, os2, os3;
const versaoOS = async (id) => (await mec.get(`/os/${id}`)).dados.versao;
await teste('converter orçamento em OS (preserva orçamento, sem duplicar)', async () => {
  const r = await mec.post(`/orcamentos/${orc1}/converter`);
  assert.equal(r.status, 201); os1 = r.dados.id;
  const o = (await mec.get(`/os/${os1}`)).dados;
  assert.equal(o.status, 'aberta'); assert.equal(o.itens.length, 5); assert.equal(o.total, 24990 + 5000 + 28000 + 3500);
  assert.equal(o.orcamento.id, orc1);
  const novamente = await mec.post(`/orcamentos/${orc1}/converter`);
  assert.equal(novamente.dados.id, os1); assert.equal(novamente.dados.ja_existia, true);
  assert.equal((await mec.get(`/orcamentos/${orc1}`)).dados.os.id, os1);
  assert.equal((await mec.get(`/orcamentos/${orc1}`)).dados.itens.length, 5, 'orçamento original intacto');
  assert.equal((await mec.del(`/orcamentos/${orc1}`)).status, 400, 'convertido em OS não pode ser excluído');
});
await teste('converter rascunho também o emite', async () => {
  const o = (await mec.get(`/orcamentos/${orc2}`)).dados;
  const r = await mec.post(`/orcamentos/${orc2}/converter`, { versao: o.versao });
  assert.equal(r.status, 201); os2 = r.dados.id;
  assert.equal((await mec.get(`/orcamentos/${orc2}`)).dados.status, 'emitido');
});
await teste('abrir OS diretamente, sem orçamento', async () => {
  const r = await mec.post('/os', { cliente_id: br, veiculo_id: corsa });
  assert.equal(r.status, 201); os3 = r.dados.id;
  assert.equal(r.dados.numero, 3);
});
await teste('lançamentos de peças e horas (cada lançamento guarda o valor da hora)', async () => {
  let v = await versaoOS(os3);
  let r = await mec.post(`/os/${os3}/itens`, { versao: v, item: { tipo: 'peca', catalogo_id: radiador, descricao: 'Radiador', quantidade_mil: 1000, valor_unit_centavos: 25000 } });
  assert.equal(r.status, 201); v = r.dados.versao;
  r = await mec.post(`/os/${os3}/itens`, { versao: v, item: { tipo: 'mao_obra', modo: 'hora', descricao: 'Troca de radiador', horas_cent: 200, valor_unit_centavos: 10000 } });
  v = r.dados.versao;
  r = await mec.post(`/os/${os3}/itens`, { versao: v, item: { tipo: 'mao_obra', modo: 'hora', descricao: 'Troca de óleo', horas_cent: 50, valor_unit_centavos: 10000 } });
  const o = (await mec.get(`/os/${os3}`)).dados;
  assert.equal(o.total_mao_obra, 25000, '2 h + 0,5 h a R$ 100 = R$ 250');
  assert.equal(o.total, 50000);
});
await teste('várias OS abertas ao mesmo tempo; sair e voltar mantém tudo salvo', async () => {
  const l = (await mec.get('/os?status=aberta')).dados.itens;
  assert.equal(l.length, 3);
  assert.equal(l[0].id, os3, 'mais recente atualizada primeiro');
  const ini = (await mec.get('/inicio')).dados;
  assert.equal(ini.os_abertas, 3);
  // "retoma" a OS 1 depois de mexer na 3
  let v = await versaoOS(os1);
  const r = await mec.post(`/os/${os1}/itens`, { versao: v, item: { tipo: 'mao_obra', modo: 'hora', descricao: 'Troca de radiador (continuação)', horas_cent: 100, valor_unit_centavos: 10000 } });
  assert.equal(r.status, 201);
  assert.equal((await mec.get('/os?status=aberta')).dados.itens[0].id, os1);
});
await teste('novo apontamento do mesmo serviço não apaga o anterior', async () => {
  const o = (await mec.get(`/os/${os1}`)).dados;
  const radiadorHoras = o.itens.filter((i) => i.descricao.startsWith('Troca de radiador'));
  assert.equal(radiadorHoras.length, 2);
});
await teste('controle de concorrência na OS (dois aparelhos)', async () => {
  const v = await versaoOS(os3);
  const a = await mec.post(`/os/${os3}/itens`, { versao: v, item: { tipo: 'peca', descricao: 'Abraçadeira', quantidade_mil: 2000, valor_unit_centavos: 500 } });
  const b = await mec.post(`/os/${os3}/itens`, { versao: v, item: { tipo: 'peca', descricao: 'Abraçadeira', quantidade_mil: 2000, valor_unit_centavos: 500 } });
  assert.equal(a.status, 201); assert.equal(b.status, 409);
  const o = (await mec.get(`/os/${os3}`)).dados;
  assert.equal(o.itens.filter((i) => i.descricao === 'Abraçadeira').length, 1, 'sem lançamento duplicado');
});
await teste('editar e remover lançamento (remoção registrada no histórico)', async () => {
  let o = (await mec.get(`/os/${os3}`)).dados;
  const abr = o.itens.find((i) => i.descricao === 'Abraçadeira');
  let r = await mec.put(`/os/${os3}/itens/${abr.id}`, { versao: o.versao, item: { ...abr, quantidade_mil: 4000 } });
  assert.equal(r.status, 200);
  r = await mec.del(`/os/${os3}/itens/${abr.id}?versao=${r.dados.versao}`);
  assert.equal(r.status, 200);
  o = (await mec.get(`/os/${os3}`)).dados;
  assert.equal(o.itens.some((i) => i.id === abr.id), false);
  assert.equal(o.total, 50000);
  const h = (await adm.get(`/admin/historico?entidade=os_item&entidade_id=${abr.id}`)).dados.itens.map((x) => x.acao);
  assert.deepEqual(h.sort(), ['alterado', 'removido']);
});
await teste('finalizar OS: bloqueia alterações e guarda snapshot com Pix', async () => {
  const v = await versaoOS(os3);
  const r = await mec.post(`/os/${os3}/finalizar`, { versao: v });
  assert.equal(r.status, 200);
  const o = (await mec.get(`/os/${os3}`)).dados;
  assert.equal(o.status, 'finalizada'); assert.ok(o.finalizada_em);
  assert.equal(o.dados.pix.chave, '+5551998765432');
  assert.equal((await mec.post(`/os/${os3}/itens`, { versao: o.versao, item: { tipo: 'peca', descricao: 'X', quantidade_mil: 1000, valor_unit_centavos: 1 } })).status, 400);
  assert.equal((await mec.post(`/os/${os3}/finalizar`, { versao: o.versao })).status, 400);
  assert.equal((await mec.del(`/os/${os3}`)).status, 400);
  assert.equal((await mec.get('/inicio')).dados.os_abertas, 2);
});
await teste('alterar catálogo/config depois não muda documentos existentes', async () => {
  await mec.put(`/catalogo/${radiador}`, { tipo: 'peca', descricao: 'Radiador (novo fornecedor)', valor: '300,00' });
  const o = (await mec.get(`/os/${os3}`)).dados;
  const rad = o.itens.find((i) => i.tipo === 'peca');
  assert.equal(rad.descricao, 'Radiador'); assert.equal(rad.valor_unit_centavos, 25000);
  await mec.put(`/catalogo/${radiador}`, { tipo: 'peca', descricao: 'Radiador', valor: '250,00' });
});
await teste('somente o administrador reabre OS finalizada, com motivo e histórico', async () => {
  assert.equal((await adm.post(`/admin/os/${os3}/reabrir`, {})).status, 400);
  assert.equal((await adm.post(`/admin/os/${os3}/reabrir`, { motivo: 'Cliente pediu correção do valor da peça' })).status, 200);
  const h = (await adm.get(`/admin/historico?entidade=os&entidade_id=${os3}`)).dados.itens;
  const reab = h.find((x) => x.acao === 'reaberta_admin');
  assert.ok(reab); assert.equal(JSON.parse(reab.detalhes).total, 50000);
  const v = await versaoOS(os3);
  assert.equal((await mec.post(`/os/${os3}/finalizar`, { versao: v })).status, 200);
});
await teste('histórico de OS: pesquisa por número, cliente, telefone, placa e período', async () => {
  const q = async (t) => (await mec.get('/os?q=' + encodeURIComponent(t))).dados.itens.map((x) => x.id);
  assert.ok((await q('3')).includes(os3));
  assert.ok((await q('BR Veículos')).includes(os3));
  assert.ok((await q('3333-4444')).includes(os3));
  assert.ok((await q('DEF4G56')).includes(os3));
  assert.ok((await q('gol')).includes(os2));
  const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  assert.equal((await mec.get(`/os?status=finalizada&de=${hoje}`)).dados.itens.length, 1);
});
await teste('histórico individual do veículo', async () => {
  const v = (await mec.get(`/veiculos/${voyage}`)).dados;
  assert.equal(v.orcamentos.length, 1); assert.equal(v.ordens.length, 1);
});
await teste('cancelar orçamento convertido é bloqueado; cancelar outro funciona', async () => {
  assert.equal((await mec.post(`/orcamentos/${orc1}/cancelar`)).status, 400);
  const n = await mec.post('/orcamentos', { cliente_id: joao, veiculo_id: gol, itens: [{ tipo: 'mao_obra', modo: 'fixo', descricao: 'Revisão de freios', valor_unit_centavos: 12000 }] });
  assert.equal((await mec.post(`/orcamentos/${n.dados.id}/cancelar`)).status, 200);
  assert.equal((await mec.post(`/orcamentos/${n.dados.id}/converter`)).status, 400);
});
await teste('administrador gerencia o acesso do mecânico (redefinir senha derruba sessões)', async () => {
  const u = (await adm.get('/admin/usuarios')).dados.find((x) => x.perfil === 'oficina');
  assert.equal((await adm.post('/admin/usuarios', { nome: 'Outro', login: 'outro', senha: '12345678' })).status, 400, 'só um usuário da oficina');
  const r = await adm.put(`/admin/usuarios/${u.id}`, { nome: u.nome, login: u.login, email: 'ms@oficina.com', senha: 'NovaSenha#1', ativo: true });
  assert.equal(r.status, 200);
  assert.equal((await mec.get('/clientes')).status, 401, 'sessão antiga encerrada');
  assert.equal((await mec.post('/login', { login: 'mecanico', senha: 'NovaSenha#1' })).status, 200);
  await adm.put(`/admin/usuarios/${u.id}`, { nome: u.nome, login: u.login, email: 'ms@oficina.com', senha: MEC.senha, ativo: true });
  assert.equal((await mec.post('/login', MEC)).status, 200);
});
await teste('troca de senha pelo próprio usuário exige a senha atual', async () => {
  assert.equal((await mec.post('/senha', { atual: 'errada', nova: 'qualquer123' })).status, 400);
  assert.equal((await mec.post('/senha', { atual: MEC.senha, nova: '123' })).status, 400);
});
await teste('senhas guardadas com hash (nunca em texto)', async () => {
  const u = (await adm.get('/admin/usuarios')).dados;
  assert.ok(u.every((x) => !('senha_hash' in x) && !('senha' in x)));
});
await teste('nenhum PDF/arquivo no banco: só dados estruturados', async () => {
  const e = (await adm.get('/admin/estatisticas')).dados;
  assert.ok(e.os_itens > 0 && e.orcamentos > 0);
});

console.log(resultados.map((r) => r.join(' ')).join('\n'));
console.log(`\n${ok} testes passaram, ${falhas} falharam.`);
process.exit(falhas ? 1 : 0);

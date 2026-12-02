/* Sistema Oficina Mecânica — front-end (SPA sem dependências) */
'use strict';

// ---------- utilitários ----------
const $app = document.getElementById('app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const numBR = (v) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
// aceita "150", "150,5", "1.234,56" e "1234.56"
const parseNumSimples = (v) => {
  let s = String(v ?? '').trim().replace(/[^\d.,-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};
const dataUTC = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z') : null);
const fmtData = (s) => { const d = dataUTC(s); return d ? d.toLocaleDateString('pt-BR') : ''; };
const fmtDataHora = (s) => { const d = dataUTC(s); return d ? d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''; };
const NOMES = { os: 'OS', orcamento: 'Orçamento' };
const STATUS_TXT = { aberta: 'Aberta', fechada: 'Fechada', cancelada: 'Cancelada', aberto: 'Aberto', aprovado: 'Aprovado', recusado: 'Recusado' };
const numDoc = (d) => `${d.tipo === 'os' ? 'OS' : 'ORC'} ${String(d.numero).padStart(4, '0')}`;
const veicTxt = (v) => (v ? [v.marca, v.modelo, v.ano].filter(Boolean).join(' ') + (v.placa ? ` · ${v.placa}` : '') : '');

let estado = { usuario: null, nomeOficina: null };

function toast(msg, erro = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'on' + (erro ? ' erro' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = ''), 2600);
}

async function api(caminho, opts = {}) {
  const r = await fetch('/api' + caminho, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'content-type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  let dados = null;
  try { dados = await r.json(); } catch { /* sem corpo */ }
  if (r.status === 401 && !caminho.startsWith('/login')) {
    estado.usuario = null;
    telaLogin();
    throw new Error('Sessão expirada');
  }
  if (!r.ok) throw new Error(dados?.erro || 'Erro ao comunicar com o servidor');
  return dados;
}

const ICONES = {
  inicio: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  os: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>',
  orc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>',
  clientes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3"/></svg>',
  config: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  busca: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
};

function shell({ titulo, voltar, acao, secao, conteudo }) {
  const nav = [
    ['inicio', '#/', 'Início', ICONES.inicio],
    ['os', '#/os', 'OS', ICONES.os],
    ['orcamento', '#/orcamentos', 'Orçamentos', ICONES.orc],
    ['clientes', '#/clientes', 'Clientes', ICONES.clientes],
    ['config', '#/config', 'Ajustes', ICONES.config],
  ];
  $app.innerHTML = `
    <div class="shell">
      <header class="topo nao-imprimir">
        ${voltar ? `<a class="voltar" href="${voltar}" aria-label="Voltar">‹</a>` : ''}
        <h1>${esc(titulo)}</h1>
        ${acao ? `<a class="acao-topo" href="${acao.href}">${esc(acao.texto)}</a>` : ''}
      </header>
      <main id="conteudo">${conteudo}</main>
      <nav class="nav nao-imprimir">
        ${nav.map(([k, h, t, i]) => `<a href="${h}" class="${secao === k ? 'ativo' : ''}">${i}<span>${t}</span></a>`).join('')}
      </nav>
    </div>`;
  window.scrollTo(0, 0);
  return document.getElementById('conteudo');
}

function modal(html, aoMontar) {
  const fundo = document.createElement('div');
  fundo.className = 'modal-fundo';
  fundo.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(fundo);
  const fechar = () => fundo.remove();
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', fechar));
  aoMontar?.(fundo.querySelector('.modal'), fechar);
  fundo.querySelector('input, select, textarea')?.focus();
  return fechar;
}

function confirmar(texto, botao = 'Confirmar', perigo = false) {
  return new Promise((resolve) => {
    modal(`<h3>${esc(texto)}</h3>
      <div class="botoes"><button class="btn" data-fechar>Voltar</button>
      <button class="btn ${perigo ? 'perigo' : 'primario'}" id="ok">${esc(botao)}</button></div>`,
    (m, fechar) => {
      m.querySelector('#ok').onclick = () => { fechar(); resolve(true); };
      m.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', () => resolve(false)));
      m.parentElement.addEventListener('click', (e) => { if (e.target === m.parentElement) resolve(false); });
    });
  });
}

const formDados = (form) => Object.fromEntries(new FormData(form).entries());

// ---------- login / primeiro acesso ----------
function telaLogin(configurado = true) {
  $app.innerHTML = `
    <div class="tela-login">
      <form class="card" id="f">
        <div class="marca"><img src="/icon.svg" alt=""><div><h1>${esc(estado.nomeOficina || 'Oficina')}</h1>
        <div class="muted">${configurado ? 'Entre para continuar' : 'Primeiro acesso: crie o usuário'}</div></div></div>
        ${configurado ? '' : `
          <div class="campo"><label>Nome da oficina</label><input name="nome_oficina" required autocomplete="organization"></div>
          <div class="campo"><label>Seu nome</label><input name="nome" required autocomplete="name"></div>`}
        <div class="campo"><label>Usuário</label><input name="login" required autocapitalize="none" autocomplete="username"></div>
        <div class="campo"><label>Senha</label><input name="senha" type="password" required minlength="${configurado ? 1 : 6}" autocomplete="${configurado ? 'current-password' : 'new-password'}"></div>
        <div class="erro-msg" id="err"></div>
        <button class="btn primario bloco">${configurado ? 'Entrar' : 'Criar e entrar'}</button>
      </form>
    </div>`;
  const f = document.getElementById('f');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector('button');
    btn.disabled = true;
    try {
      await api(configurado ? '/login' : '/setup', { method: 'POST', body: formDados(f) });
      estado.usuario = await api('/me');
      if (location.hash === '' || location.hash === '#') location.hash = '#/';
      rotear();
    } catch (err) {
      document.getElementById('err').textContent = err.message;
      btn.disabled = false;
    }
  };
  f.querySelector('input').focus();
}

// ---------- início ----------
async function telaInicio() {
  const c = shell({ titulo: estado.nomeOficina || 'Oficina', secao: 'inicio', conteudo: '<div class="carregando">Carregando…</div>' });
  const r = await api('/resumo');
  c.innerHTML = `
    <div class="atalhos">
      <a class="btn destaque" href="#/doc/novo?tipo=os">+ Nova OS</a>
      <a class="btn primario" href="#/doc/novo?tipo=orcamento">+ Orçamento</a>
    </div>
    <div class="stats">
      <a class="stat" href="#/os?status=aberta"><span>OS abertas</span><b>${r.os_abertas.length}</b></a>
      <a class="stat" href="#/orcamentos?status=aberto"><span>Orçamentos abertos</span><b>${r.orcamentos_abertos}</b></a>
      <a class="stat" href="#/os?status=fechada"><span>Fechado no mês</span><b class="valor">${brl(r.faturado_mes)}</b></a>
    </div>
    <div class="card">
      <h2>OS abertas <small>${r.fechadas_mes} fechada(s) no mês</small></h2>
      ${r.os_abertas.length ? `<ul class="lista">${r.os_abertas.map((d) => `
        <li><a class="item" href="#/doc/${d.id}">
          <div class="princ"><b>OS ${String(d.numero).padStart(4, '0')} · ${esc(d.cliente)}</b>
          <span>${esc([d.modelo, d.placa].filter(Boolean).join(' · ') || 'Sem veículo')}${d.problema ? ' — ' + esc(d.problema) : ''}</span></div>
          <div class="dir">${brl(d.total)}<div class="muted" style="font-size:.78rem">${fmtData(d.criado_em)}</div></div>
        </a></li>`).join('')}</ul>`
      : `<div class="vazio">Nenhuma OS aberta.${r.total_clientes ? '' : '<br><br><a class="btn" href="#/clientes/novo">Cadastrar o primeiro cliente</a>'}</div>`}
    </div>`;
}

// ---------- clientes ----------
async function telaClientes() {
  const c = shell({ titulo: 'Clientes', secao: 'clientes', acao: { href: '#/clientes/novo', texto: '+ Novo' }, conteudo: `
    <div class="busca">${ICONES.busca}<input id="q" type="search" placeholder="Buscar por nome, telefone, placa…" autocomplete="off"></div>
    <div class="card" id="res"><div class="carregando">Carregando…</div></div>` });
  const q = c.querySelector('#q');
  const res = c.querySelector('#res');
  const carregar = async () => {
    const lista = await api('/clientes' + (q.value.trim() ? '?q=' + encodeURIComponent(q.value.trim()) : ''));
    res.innerHTML = lista.length ? `<ul class="lista">${lista.map((cl) => `
      <li><a class="item" href="#/clientes/${cl.id}">
        <div class="princ"><b>${esc(cl.nome)}</b><span>${esc(cl.telefone || '')}${cl.telefone && cl.veiculos_resumo ? ' · ' : ''}${esc(cl.veiculos_resumo || (cl.telefone ? '' : 'Sem veículos'))}</span></div>
        <div class="dir muted">${cl.qtd_veiculos} 🚗</div>
      </a></li>`).join('')}</ul>`
      : `<div class="vazio">${q.value ? 'Nada encontrado.' : 'Nenhum cliente cadastrado ainda.'}</div>`;
  };
  let t;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(carregar, 250); });
  await carregar();
}

function formCliente(cl = {}) {
  return `
    <div class="grade responsiva">
      <div class="campo inteiro"><label>Nome *</label><input name="nome" required value="${esc(cl.nome)}" autocomplete="off"></div>
      <div class="campo"><label>Telefone / WhatsApp</label><input name="telefone" type="tel" inputmode="tel" value="${esc(cl.telefone)}"></div>
      <div class="campo"><label>CPF / CNPJ</label><input name="documento" inputmode="numeric" value="${esc(cl.documento)}"></div>
      <div class="campo inteiro"><label>E-mail</label><input name="email" type="email" value="${esc(cl.email)}"></div>
      <div class="campo inteiro"><label>Endereço</label><input name="endereco" value="${esc(cl.endereco)}"></div>
      <div class="campo inteiro"><label>Observações</label><textarea name="observacoes">${esc(cl.observacoes)}</textarea></div>
    </div>`;
}

function formVeiculo(v = {}) {
  return `
    <div class="grade">
      <div class="campo"><label>Placa</label><input name="placa" value="${esc(v.placa)}" autocapitalize="characters" maxlength="8" placeholder="ABC1D23"></div>
      <div class="campo"><label>Marca</label><input name="marca" value="${esc(v.marca)}" placeholder="VW, Fiat…"></div>
      <div class="campo inteiro"><label>Modelo *</label><input name="modelo" required value="${esc(v.modelo)}" placeholder="Gol 1.0"></div>
      <div class="campo"><label>Ano</label><input name="ano" inputmode="numeric" value="${esc(v.ano)}"></div>
      <div class="campo"><label>Cor</label><input name="cor" value="${esc(v.cor)}"></div>
      <div class="campo inteiro"><label>KM atual</label><input name="km" inputmode="numeric" value="${esc(v.km ?? '')}"></div>
      <div class="campo inteiro"><label>Observações</label><textarea name="observacoes">${esc(v.observacoes)}</textarea></div>
    </div>`;
}

async function telaClienteNovo(params) {
  const volta = params.get('volta');
  const c = shell({ titulo: 'Novo cliente', voltar: volta ? '#' + volta : '#/clientes', secao: 'clientes', conteudo: `
    <form id="f">
      <div class="card"><h2>Dados do cliente</h2>${formCliente()}</div>
      <div class="card"><h2>Veículo <small>opcional</small></h2>${formVeiculo().replace('name="observacoes"', 'name="v_observacoes"')}</div>
      <button class="btn primario bloco">Salvar cliente</button>
    </form>` });
  const f = c.querySelector('#f');
  f.querySelector('[name=modelo]').required = false;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const d = formDados(f);
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      const { id } = await api('/clientes', { method: 'POST', body: d });
      let veiculoId = null;
      if (d.modelo.trim() || d.placa.trim()) {
        const v = await api(`/clientes/${id}/veiculos`, { method: 'POST', body: { placa: d.placa, marca: d.marca, modelo: d.modelo || d.placa, ano: d.ano, cor: d.cor, km: d.km, observacoes: d.v_observacoes } });
        veiculoId = v.id;
      }
      toast('Cliente salvo');
      if (volta) location.hash = `#${volta}${volta.includes('?') ? '&' : '?'}cliente=${id}${veiculoId ? '&veiculo=' + veiculoId : ''}`;
      else location.hash = `#/clientes/${id}`;
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}

async function telaCliente(id) {
  const c = shell({ titulo: 'Cliente', voltar: '#/clientes', secao: 'clientes', conteudo: '<div class="carregando">Carregando…</div>' });
  const cl = await api('/clientes/' + id);
  document.querySelector('.topo h1').textContent = cl.nome;
  const zap = cl.telefone ? cl.telefone.replace(/\D/g, '') : '';
  c.innerHTML = `
    <div class="atalhos">
      <a class="btn destaque" href="#/doc/novo?tipo=os&cliente=${cl.id}">+ Nova OS</a>
      <a class="btn primario" href="#/doc/novo?tipo=orcamento&cliente=${cl.id}">+ Orçamento</a>
    </div>
    <div class="card">
      <h2>Dados <button class="btn pequeno" id="editar">Editar</button></h2>
      <dl class="dados">
        ${cl.telefone ? `<dt>Telefone</dt><dd><a href="tel:${esc(zap)}">${esc(cl.telefone)}</a>${zap ? ` · <a href="https://wa.me/${zap.length <= 11 ? '55' + zap : zap}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</dd>` : ''}
        ${cl.documento ? `<dt>CPF/CNPJ</dt><dd>${esc(cl.documento)}</dd>` : ''}
        ${cl.email ? `<dt>E-mail</dt><dd>${esc(cl.email)}</dd>` : ''}
        ${cl.endereco ? `<dt>Endereço</dt><dd>${esc(cl.endereco)}</dd>` : ''}
        ${cl.observacoes ? `<dt>Obs.</dt><dd>${esc(cl.observacoes)}</dd>` : ''}
        ${!cl.telefone && !cl.documento && !cl.email && !cl.endereco && !cl.observacoes ? '<dd class="muted" style="grid-column:1/-1">Sem dados adicionais.</dd>' : ''}
      </dl>
    </div>
    <div class="card">
      <h2>Veículos <button class="btn pequeno" id="addv">+ Veículo</button></h2>
      ${cl.veiculos.length ? `<ul class="lista">${cl.veiculos.map((v) => `
        <li><div class="item" data-v="${v.id}" style="cursor:pointer">
          <div class="princ"><b>${esc([v.marca, v.modelo].filter(Boolean).join(' '))}${v.ano ? ' ' + esc(v.ano) : ''}</b>
          <span>${esc([v.placa, v.cor, v.km ? numBR(v.km) + ' km' : ''].filter(Boolean).join(' · ') || '—')}</span></div>
          <div class="dir muted">Editar ›</div>
        </div></li>`).join('')}</ul>` : '<div class="vazio">Nenhum veículo cadastrado.</div>'}
    </div>
    <div class="card">
      <h2>Histórico</h2>
      ${cl.documentos.length ? `<ul class="lista">${cl.documentos.map((d) => `
        <li><a class="item" href="#/doc/${d.id}">
          <div class="princ"><b>${numDoc(d)}</b><span>${esc([d.modelo, d.placa].filter(Boolean).join(' · '))} · ${fmtData(d.criado_em)}</span></div>
          <div class="dir">${brl(d.total)}<div><span class="tag ${d.status}">${STATUS_TXT[d.status]}</span></div></div>
        </a></li>`).join('')}</ul>` : '<div class="vazio">Nenhuma OS ou orçamento ainda.</div>'}
    </div>
    ${cl.documentos.length ? '' : '<button class="btn perigo bloco" id="excluir">Excluir cliente</button>'}`;

  c.querySelector('#editar').onclick = () => modal(`<h3>Editar cliente</h3><form id="fm">${formCliente(cl)}
      <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div></form>`,
  (m, fechar) => {
    m.querySelector('#fm').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/clientes/' + id, { method: 'PUT', body: formDados(e.target) }); fechar(); toast('Salvo'); telaCliente(id); }
      catch (err) { toast(err.message, true); }
    };
  });

  const abrirVeiculo = (v) => modal(`<h3>${v ? 'Editar veículo' : 'Novo veículo'}</h3><form id="fm">${formVeiculo(v || {})}
      <div class="botoes">${v ? '<button type="button" class="btn perigo" id="delv">Excluir</button>' : ''}
      <button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div></form>`,
  (m, fechar) => {
    m.querySelector('#fm').onsubmit = async (e) => {
      e.preventDefault();
      try {
        if (v) await api('/veiculos/' + v.id, { method: 'PUT', body: formDados(e.target) });
        else await api(`/clientes/${id}/veiculos`, { method: 'POST', body: formDados(e.target) });
        fechar(); toast('Veículo salvo'); telaCliente(id);
      } catch (err) { toast(err.message, true); }
    };
    m.querySelector('#delv')?.addEventListener('click', async () => {
      fechar();
      if (!(await confirmar('Excluir este veículo?', 'Excluir', true))) return;
      try { await api('/veiculos/' + v.id, { method: 'DELETE' }); toast('Veículo excluído'); telaCliente(id); }
      catch (err) { toast(err.message, true); }
    });
  });
  c.querySelector('#addv').onclick = () => abrirVeiculo(null);
  c.querySelectorAll('[data-v]').forEach((el) => el.addEventListener('click', () => abrirVeiculo(cl.veiculos.find((v) => v.id == el.dataset.v))));
  c.querySelector('#excluir')?.addEventListener('click', async () => {
    if (!(await confirmar(`Excluir o cliente ${cl.nome}?`, 'Excluir', true))) return;
    try { await api('/clientes/' + id, { method: 'DELETE' }); toast('Cliente excluído'); location.hash = '#/clientes'; }
    catch (err) { toast(err.message, true); }
  });
}

// ---------- listas de OS / orçamentos ----------
async function telaDocumentos(tipo, params) {
  const filtros = tipo === 'os'
    ? [['aberta', 'Abertas'], ['fechada', 'Fechadas'], ['cancelada', 'Canceladas'], ['', 'Todas']]
    : [['aberto', 'Abertos'], ['aprovado', 'Aprovados'], ['recusado', 'Recusados'], ['', 'Todos']];
  let status = params.has('status') ? params.get('status') : filtros[0][0];
  const base = tipo === 'os' ? '#/os' : '#/orcamentos';
  const c = shell({
    titulo: tipo === 'os' ? 'Ordens de serviço' : 'Orçamentos', secao: tipo,
    acao: { href: `#/doc/novo?tipo=${tipo}`, texto: '+ Novo' },
    conteudo: `
      <div class="filtros">${filtros.map(([k, t]) => `<button class="chip ${k === status ? 'ativo' : ''}" data-s="${k}">${t}</button>`).join('')}</div>
      <div class="busca">${ICONES.busca}<input id="q" type="search" placeholder="Cliente, placa, modelo ou número" autocomplete="off"></div>
      <div class="card" id="res"><div class="carregando">Carregando…</div></div>`,
  });
  const q = c.querySelector('#q');
  const res = c.querySelector('#res');
  const carregar = async () => {
    const qs = new URLSearchParams({ tipo });
    if (status) qs.set('status', status);
    if (q.value.trim()) qs.set('q', q.value.trim());
    const lista = await api('/documentos?' + qs);
    const soma = lista.reduce((s, d) => s + d.total, 0);
    res.innerHTML = lista.length ? `<ul class="lista">${lista.map((d) => `
      <li><a class="item" href="#/doc/${d.id}">
        <div class="princ"><b>${numDoc(d)} · ${esc(d.cliente)}</b><span>${esc([d.modelo, d.placa].filter(Boolean).join(' · ') || 'Sem veículo')} · ${fmtData(d.criado_em)}</span></div>
        <div class="dir">${brl(d.total)}<div><span class="tag ${d.status}">${STATUS_TXT[d.status]}</span></div></div>
      </a></li>`).join('')}</ul>
      <div class="totais"><div class="grande"><span>${lista.length} registro(s)</span><span>${brl(soma)}</span></div></div>`
      : '<div class="vazio">Nada por aqui.</div>';
  };
  c.querySelectorAll('.chip').forEach((b) => (b.onclick = () => {
    status = b.dataset.s;
    c.querySelectorAll('.chip').forEach((x) => x.classList.toggle('ativo', x === b));
    history.replaceState(null, '', `${base}?status=${status}`);
    carregar();
  }));
  let t;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(carregar, 250); });
  await carregar();
}

// ---------- formulário de orçamento / OS ----------
async function telaDocForm(id, params) {
  let doc;
  if (id) {
    doc = await api('/documentos/' + id);
  } else {
    const cfg = await api('/config');
    doc = {
      tipo: params.get('tipo') === 'orcamento' ? 'orcamento' : 'os',
      cliente_id: Number(params.get('cliente')) || null,
      veiculo_id: Number(params.get('veiculo')) || null,
      itens: [], desconto: 0,
      validade_dias: Number(cfg.validade_padrao) || 7,
    };
  }
  const nome = NOMES[doc.tipo];
  const titulo = id ? `Editar ${numDoc(doc)}` : (doc.tipo === 'os' ? 'Nova OS' : 'Novo orçamento');
  const voltaHash = id ? `#/doc/${id}` : (doc.tipo === 'os' ? '#/os' : '#/orcamentos');
  const c = shell({ titulo, voltar: voltaHash, secao: doc.tipo, conteudo: '<div class="carregando">Carregando…</div>' });
  const clientes = await api('/clientes');
  const itens = doc.itens.map((i) => ({ ...i }));
  if (!itens.length) itens.push({ tipo: 'servico', descricao: '', quantidade: 1, valor_unitario: 0 });

  const rotaNovoCliente = `/doc/novo?tipo=${doc.tipo}`;
  c.innerHTML = `
    <form id="f" autocomplete="off">
      <div class="card">
        <h2>Cliente e veículo</h2>
        <div class="campo"><label>Cliente *</label>
          <div class="linha-sel"><select name="cliente_id" required>
            <option value="">Selecione…</option>
            ${clientes.map((cl) => `<option value="${cl.id}" ${cl.id == doc.cliente_id ? 'selected' : ''}>${esc(cl.nome)}${cl.veiculos_resumo ? ' — ' + esc(cl.veiculos_resumo) : ''}</option>`).join('')}
          </select>${id ? '' : `<a class="btn" href="#/clientes/novo?volta=${encodeURIComponent(rotaNovoCliente)}">+ Novo</a>`}</div>
        </div>
        <div class="campo"><label>Veículo</label>
          <div class="linha-sel"><select name="veiculo_id"><option value="">—</option></select>
          <button type="button" class="btn" id="novoVeic">+ Novo</button></div>
        </div>
        <div class="grade">
          <div class="campo"><label>KM na entrada</label><input name="km" inputmode="numeric" value="${esc(doc.km ?? '')}"></div>
          ${doc.tipo === 'orcamento' ? `<div class="campo"><label>Validade (dias)</label><input name="validade_dias" inputmode="numeric" value="${esc(doc.validade_dias ?? '')}"></div>` : ''}
        </div>
        <div class="campo"><label>${doc.tipo === 'os' ? 'Defeito / relato do cliente' : 'Descrição do serviço solicitado'}</label>
          <textarea name="problema" rows="3">${esc(doc.problema)}</textarea></div>
      </div>

      <div class="card">
        <h2>Peças e serviços</h2>
        <div class="itens-edit" id="itens"></div>
        <div class="botoes">
          <button type="button" class="btn" id="addServ">+ Serviço</button>
          <button type="button" class="btn" id="addPeca">+ Peça</button>
        </div>
        <div class="totais" id="totais"></div>
      </div>

      <div class="card">
        <h2>Fechamento</h2>
        <div class="grade responsiva">
          <div class="campo"><label>Desconto (R$)</label><input name="desconto" inputmode="decimal" value="${doc.desconto ? String(doc.desconto).replace('.', ',') : ''}" placeholder="0,00"></div>
          <div class="campo"><label>Forma de pagamento</label><input name="forma_pagamento" list="formas" value="${esc(doc.forma_pagamento)}">
            <datalist id="formas"><option>Pix</option><option>Dinheiro</option><option>Cartão de débito</option><option>Cartão de crédito</option><option>Boleto</option></datalist></div>
        </div>
        <div class="campo"><label>Observações (saem no PDF)</label><textarea name="observacoes">${esc(doc.observacoes)}</textarea></div>
      </div>

      <button class="btn primario bloco" id="salvar">Salvar ${doc.tipo === 'os' ? 'OS' : 'orçamento'}</button>
    </form>`;

  const f = c.querySelector('#f');
  const selCli = f.cliente_id;
  const selVeic = f.veiculo_id;
  const cacheVeic = {};
  async function carregarVeiculos(manterId) {
    const cid = selCli.value;
    selVeic.innerHTML = '<option value="">—</option>';
    if (!cid) return;
    if (!cacheVeic[cid]) cacheVeic[cid] = (await api('/clientes/' + cid)).veiculos;
    const vs = cacheVeic[cid];
    selVeic.innerHTML = '<option value="">Sem veículo</option>' + vs.map((v) => `<option value="${v.id}" data-km="${v.km ?? ''}">${esc(veicTxt(v))}</option>`).join('');
    if (manterId && vs.some((v) => v.id == manterId)) selVeic.value = manterId;
    else if (vs.length === 1) selVeic.value = vs[0].id;
    preencherKm();
  }
  function preencherKm() {
    const opt = selVeic.selectedOptions[0];
    if (!f.km.value && opt?.dataset.km) f.km.placeholder = 'Último: ' + numBR(opt.dataset.km);
  }
  selCli.addEventListener('change', () => carregarVeiculos());
  selVeic.addEventListener('change', preencherKm);
  await carregarVeiculos(doc.veiculo_id);

  c.querySelector('#novoVeic').onclick = () => {
    if (!selCli.value) return toast('Selecione o cliente primeiro', true);
    modal(`<h3>Novo veículo</h3><form id="fm">${formVeiculo()}
      <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Adicionar</button></div></form>`,
    (m, fechar) => {
      m.querySelector('#fm').onsubmit = async (e) => {
        e.preventDefault();
        try {
          const { id: vid } = await api(`/clientes/${selCli.value}/veiculos`, { method: 'POST', body: formDados(e.target) });
          delete cacheVeic[selCli.value];
          fechar();
          await carregarVeiculos(vid);
          toast('Veículo adicionado');
        } catch (err) { toast(err.message, true); }
      };
    });
  };

  // itens
  const $itens = c.querySelector('#itens');
  const $totais = c.querySelector('#totais');
  function totais() {
    let pecas = 0, serv = 0;
    for (const it of itens) {
      if (!it.descricao?.trim()) continue;
      const t = (Number(it.quantidade) || 0) * (Number(it.valor_unitario) || 0);
      if (it.tipo === 'peca') pecas += t; else serv += t;
    }
    const desc = parseNumSimples(f.desconto.value);
    $totais.innerHTML = `
      <div><span>Serviços</span><span>${brl(serv)}</span></div>
      <div><span>Peças</span><span>${brl(pecas)}</span></div>
      ${desc ? `<div><span>Desconto</span><span>− ${brl(desc)}</span></div>` : ''}
      <div class="grande"><span>Total</span><span>${brl(Math.max(0, pecas + serv - desc))}</span></div>`;
  }
  function desenharItens() {
    $itens.innerHTML = itens.map((it, i) => `
      <div class="it" data-i="${i}">
        <div class="it-topo">
          <div class="tipo-toggle">
            <button type="button" data-t="servico" class="${it.tipo === 'servico' ? 'on' : ''}">Serviço</button>
            <button type="button" data-t="peca" class="${it.tipo === 'peca' ? 'on' : ''}">Peça</button>
          </div>
          <button type="button" class="remover" aria-label="Remover item">×</button>
        </div>
        <input data-c="descricao" placeholder="${it.tipo === 'peca' ? 'Ex.: Filtro de óleo' : 'Ex.: Troca de óleo'}" value="${esc(it.descricao)}">
        <div class="it-valores">
          <div><label>Qtd</label><input data-c="quantidade" inputmode="decimal" value="${esc(String(it.quantidade ?? 1).replace('.', ','))}"></div>
          <div><label>Valor unit. (R$)</label><input data-c="valor_unitario" inputmode="decimal" value="${it.valor_unitario ? esc(String(it.valor_unitario).replace('.', ',')) : ''}" placeholder="0,00"></div>
          <div class="it-total">${brl((Number(it.quantidade) || 0) * (Number(it.valor_unitario) || 0))}</div>
        </div>
      </div>`).join('') || '<div class="vazio">Nenhum item. Adicione serviços ou peças.</div>';
    totais();
  }
  $itens.addEventListener('input', (e) => {
    const el = e.target; const box = el.closest('.it'); if (!box || !el.dataset.c) return;
    const it = itens[box.dataset.i];
    it[el.dataset.c] = el.dataset.c === 'descricao' ? el.value : parseNumSimples(el.value);
    box.querySelector('.it-total').textContent = brl((Number(it.quantidade) || 0) * (Number(it.valor_unitario) || 0));
    totais();
  });
  $itens.addEventListener('click', (e) => {
    const box = e.target.closest('.it'); if (!box) return;
    const i = Number(box.dataset.i);
    if (e.target.dataset.t) {
      itens[i].tipo = e.target.dataset.t;
      box.querySelectorAll('.tipo-toggle button').forEach((b) => b.classList.toggle('on', b === e.target));
      totais();
    } else if (e.target.classList.contains('remover')) {
      itens.splice(i, 1); desenharItens();
    }
  });
  const add = (tipo) => {
    itens.push({ tipo, descricao: '', quantidade: 1, valor_unitario: 0 });
    desenharItens();
    $itens.querySelector('.it:last-child [data-c=descricao]').focus();
  };
  c.querySelector('#addServ').onclick = () => add('servico');
  c.querySelector('#addPeca').onclick = () => add('peca');
  f.desconto.addEventListener('input', totais);
  desenharItens();

  f.onsubmit = async (e) => {
    e.preventDefault();
    const d = formDados(f);
    const corpo = {
      ...d, tipo: doc.tipo,
      desconto: parseNumSimples(d.desconto),
      itens: itens.filter((i) => i.descricao?.trim()),
    };
    const btn = c.querySelector('#salvar'); btn.disabled = true;
    try {
      if (id) { await api('/documentos/' + id, { method: 'PUT', body: corpo }); toast('Salvo'); location.hash = `#/doc/${id}`; }
      else { const r = await api('/documentos', { method: 'POST', body: corpo }); toast(doc.tipo === 'os' ? 'OS criada' : 'Orçamento criado'); location.hash = `#/doc/${r.id}`; }
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}

// ---------- visualizar orçamento / OS ----------
function tabelaItens(itens) {
  const grupos = [['servico', 'Serviços'], ['peca', 'Peças']];
  const linhas = grupos.map(([t, nome]) => {
    const g = itens.filter((i) => i.tipo === t);
    if (!g.length) return '';
    return `<tr class="sub"><td colspan="4">${nome}</td></tr>` + g.map((i) => `
      <tr><td>${esc(i.descricao)}</td><td class="n">${numBR(i.quantidade)}</td>
      <td class="n col-unit">${brl(i.valor_unitario)}</td><td class="n">${brl(i.quantidade * i.valor_unitario)}</td></tr>`).join('');
  }).join('');
  return itens.length ? `<table class="tabela-itens"><thead><tr><th>Descrição</th><th class="n">Qtd</th><th class="n col-unit">Unit.</th><th class="n">Total</th></tr></thead><tbody>${linhas}</tbody></table>`
    : '<div class="vazio">Nenhum item lançado.</div>';
}
function somas(doc) {
  let pecas = 0, serv = 0;
  for (const i of doc.itens) { const t = i.quantidade * i.valor_unitario; if (i.tipo === 'peca') pecas += t; else serv += t; }
  return { pecas, serv, desconto: doc.desconto || 0, total: Math.max(0, pecas + serv - (doc.desconto || 0)) };
}

async function telaDoc(id) {
  const c = shell({ titulo: 'Carregando…', voltar: '#/', secao: 'os', conteudo: '<div class="carregando">Carregando…</div>' });
  const doc = await api('/documentos/' + id);
  const s = somas(doc);
  const ehOS = doc.tipo === 'os';
  document.querySelector('.topo h1').textContent = numDoc(doc);
  document.querySelector('.topo .voltar').href = ehOS ? '#/os' : '#/orcamentos';
  document.querySelectorAll('.nav a').forEach((a, i) => a.classList.toggle('ativo', i === (ehOS ? 1 : 2)));
  const editavel = !ehOS || doc.status === 'aberta';

  const acoes = [];
  acoes.push(`<a class="btn primario" href="#/doc/${id}/imprimir">📄 PDF / Imprimir</a>`);
  if (editavel) acoes.push(`<a class="btn" href="#/doc/${id}/editar">✏️ Editar</a>`);
  if (ehOS) {
    if (doc.status === 'aberta') acoes.push('<button class="btn ok" data-a="fechar">✔ Fechar OS</button>');
    if (doc.status !== 'aberta') acoes.push('<button class="btn" data-a="reabrir">Reabrir OS</button>');
    if (doc.status === 'aberta') acoes.push('<button class="btn perigo" data-a="cancelar">Cancelar OS</button>');
  } else {
    if (doc.derivada) acoes.push(`<a class="btn destaque" href="#/doc/${doc.derivada.id}">Ver OS ${String(doc.derivada.numero).padStart(4, '0')}</a>`);
    else acoes.push('<button class="btn destaque" data-a="gerar-os">🔧 Aprovar e gerar OS</button>');
    if (doc.status !== 'recusado') acoes.push('<button class="btn" data-a="recusar">Recusado</button>');
    if (doc.status !== 'aberto' && !doc.derivada) acoes.push('<button class="btn" data-a="reabrir">Voltar p/ aberto</button>');
    acoes.push('<button class="btn perigo" data-a="excluir">Excluir</button>');
  }

  c.innerHTML = `
    <div class="card">
      <h2><span>${esc(doc.cliente.nome)}</span> <span class="tag ${doc.status}">${STATUS_TXT[doc.status]}</span></h2>
      <dl class="dados">
        <dt>Veículo</dt><dd>${doc.veiculo ? esc(veicTxt(doc.veiculo)) : '—'}</dd>
        ${doc.km ? `<dt>KM</dt><dd>${numBR(doc.km)}</dd>` : ''}
        <dt>Aberto em</dt><dd>${fmtDataHora(doc.criado_em)}</dd>
        ${doc.fechado_em && doc.status === 'fechada' ? `<dt>Fechada em</dt><dd>${fmtDataHora(doc.fechado_em)}</dd>` : ''}
        ${doc.validade_dias ? `<dt>Validade</dt><dd>${doc.validade_dias} dias</dd>` : ''}
        ${doc.cliente.telefone ? `<dt>Telefone</dt><dd><a href="tel:${esc(doc.cliente.telefone.replace(/\D/g, ''))}">${esc(doc.cliente.telefone)}</a></dd>` : ''}
        ${doc.origem ? `<dt>Origem</dt><dd><a href="#/doc/${doc.origem.id}">Orçamento ${String(doc.origem.numero).padStart(4, '0')}</a></dd>` : ''}
      </dl>
      ${doc.problema ? `<p style="margin:12px 0 0;white-space:pre-wrap"><b>${ehOS ? 'Defeito/relato' : 'Solicitação'}:</b> ${esc(doc.problema)}</p>` : ''}
    </div>
    <div class="botoes" style="margin-bottom:14px">${acoes.join('')}</div>
    <div class="card">
      <h2>Peças e serviços</h2>
      ${tabelaItens(doc.itens)}
      <div class="totais">
        <div><span>Serviços</span><span>${brl(s.serv)}</span></div>
        <div><span>Peças</span><span>${brl(s.pecas)}</span></div>
        ${s.desconto ? `<div><span>Desconto</span><span>− ${brl(s.desconto)}</span></div>` : ''}
        <div class="grande"><span>Total</span><span>${brl(s.total)}</span></div>
      </div>
      ${doc.forma_pagamento ? `<p class="muted" style="margin:10px 0 0">Pagamento: ${esc(doc.forma_pagamento)}</p>` : ''}
      ${doc.observacoes ? `<p style="margin:10px 0 0;white-space:pre-wrap"><b>Obs.:</b> ${esc(doc.observacoes)}</p>` : ''}
    </div>
    ${ehOS && doc.status !== 'aberta' ? '<div class="aviso">Para alterar itens desta OS, reabra a OS.</div>' : ''}`;

  c.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', async () => {
    const a = b.dataset.a;
    const textos = {
      fechar: [`Fechar a OS? Total ${brl(s.total)}.`, 'Fechar OS'],
      cancelar: ['Cancelar esta OS?', 'Cancelar OS', true],
      reabrir: ['Reabrir para edição?', 'Reabrir'],
      recusar: ['Marcar orçamento como recusado?', 'Recusado'],
      'gerar-os': ['Aprovar o orçamento e abrir uma OS com estes itens?', 'Gerar OS'],
      excluir: ['Excluir este orçamento?', 'Excluir', true],
    };
    const [t, btn, perigo] = textos[a];
    if (!(await confirmar(t, btn, perigo))) return;
    try {
      if (a === 'excluir') { await api('/documentos/' + id, { method: 'DELETE' }); toast('Excluído'); location.hash = '#/orcamentos'; return; }
      const r = await api(`/documentos/${id}/${a}`, { method: 'POST' });
      if (a === 'gerar-os') { toast('OS criada'); location.hash = `#/doc/${r.id}`; return; }
      toast('Feito'); telaDoc(id);
    } catch (err) { toast(err.message, true); }
  }));
}

// ---------- impressão / PDF ----------
async function telaImprimir(id) {
  const c = shell({ titulo: 'PDF', voltar: `#/doc/${id}`, secao: 'os', conteudo: '<div class="carregando">Carregando…</div>' });
  const [doc, cfg] = await Promise.all([api('/documentos/' + id), api('/config')]);
  const s = somas(doc);
  const ehOS = doc.tipo === 'os';
  const titulo = ehOS ? 'Ordem de Serviço' : 'Orçamento';
  const numero = String(doc.numero).padStart(4, '0');
  document.querySelector('.topo h1').textContent = `${titulo} ${numero}`;
  const nomeArquivo = `${ehOS ? 'OS' : 'Orcamento'}-${numero}-${(doc.cliente.nome || '').replace(/[^\p{L}\p{N}]+/gu, '_')}`;
  const zap = (doc.cliente.telefone || '').replace(/\D/g, '');
  const msgZap = encodeURIComponent(`Olá ${doc.cliente.nome.split(' ')[0]}! Segue ${ehOS ? 'a OS' : 'o orçamento'} ${numero}${doc.veiculo ? ' do ' + veicTxt(doc.veiculo) : ''}: total ${brl(s.total)}. Vou te enviar o PDF.`);

  const kv = (rot, val) => (val ? `<div class="kv"><span>${rot}:</span> ${esc(val)}</div>` : '');
  c.parentElement.querySelector('main').className = 'folha-wrap';
  c.innerHTML = `
    <div class="folha-barra nao-imprimir">
      <button class="btn primario" id="imprimir">📄 Salvar PDF / Imprimir</button>
      ${zap ? `<a class="btn ok" target="_blank" rel="noopener" href="https://wa.me/${zap.length <= 11 ? '55' + zap : zap}?text=${msgZap}">WhatsApp</a>` : ''}
    </div>
    <div class="folha">
      <div class="cab">
        ${cfg.logo ? `<img src="${esc(cfg.logo)}" alt="">` : ''}
        <div class="emp">
          <b>${esc(cfg.nome || 'Oficina Mecânica')}</b>
          ${cfg.documento ? `<div>CNPJ/CPF: ${esc(cfg.documento)}</div>` : ''}
          ${cfg.endereco ? `<div>${esc(cfg.endereco)}</div>` : ''}
          ${[cfg.telefone, cfg.email].filter(Boolean).length ? `<div>${esc([cfg.telefone, cfg.email].filter(Boolean).join(' · '))}</div>` : ''}
        </div>
        <div class="doc">
          <b>${titulo}</b>
          <div>Nº ${numero}</div>
          <div>${fmtData(doc.criado_em)}</div>
          ${ehOS ? `<div>Situação: ${STATUS_TXT[doc.status]}</div>` : ''}
        </div>
      </div>

      <div class="blocos">
        <div>
          <h4>Cliente</h4>
          <div class="kv"><b>${esc(doc.cliente.nome)}</b></div>
          ${kv('CPF/CNPJ', doc.cliente.documento)}
          ${kv('Telefone', doc.cliente.telefone)}
          ${kv('Endereço', doc.cliente.endereco)}
        </div>
        <div>
          <h4>Veículo</h4>
          ${doc.veiculo ? `
            <div class="kv"><b>${esc([doc.veiculo.marca, doc.veiculo.modelo].filter(Boolean).join(' '))}</b></div>
            ${kv('Placa', doc.veiculo.placa)}
            ${kv('Ano', doc.veiculo.ano)}
            ${kv('Cor', doc.veiculo.cor)}` : '<div class="kv">—</div>'}
          ${doc.km ? `<div class="kv"><span>KM:</span> ${numBR(doc.km)}</div>` : ''}
        </div>
      </div>

      ${doc.problema ? `<h4>${ehOS ? 'Defeito / relato do cliente' : 'Serviço solicitado'}</h4><div class="texto">${esc(doc.problema)}</div>` : ''}

      <h4>Peças e serviços</h4>
      <table>
        <thead><tr><th>Descrição</th><th>Tipo</th><th class="n">Qtd</th><th class="n">Unit.</th><th class="n">Total</th></tr></thead>
        <tbody>
          ${doc.itens.length ? [...doc.itens].sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'servico' ? -1 : 1)).map((i) => `
            <tr><td>${esc(i.descricao)}</td><td>${i.tipo === 'peca' ? 'Peça' : 'Serviço'}</td>
            <td class="n">${numBR(i.quantidade)}</td><td class="n">${brl(i.valor_unitario)}</td><td class="n">${brl(i.quantidade * i.valor_unitario)}</td></tr>`).join('')
            : '<tr><td colspan="5">Nenhum item.</td></tr>'}
        </tbody>
      </table>
      <div class="tot">
        <div><span>Serviços</span><span>${brl(s.serv)}</span></div>
        <div><span>Peças</span><span>${brl(s.pecas)}</span></div>
        ${s.desconto ? `<div><span>Desconto</span><span>− ${brl(s.desconto)}</span></div>` : ''}
        <div class="g"><span>TOTAL</span><span>${brl(s.total)}</span></div>
      </div>

      ${doc.forma_pagamento ? `<h4>Pagamento</h4><div>${esc(doc.forma_pagamento)}</div>` : ''}
      ${doc.observacoes ? `<h4>Observações</h4><div class="texto">${esc(doc.observacoes)}</div>` : ''}
      ${!ehOS && doc.validade_dias ? `<p style="margin-top:14px">Orçamento válido por ${doc.validade_dias} dias a partir de ${fmtData(doc.criado_em)}.</p>` : ''}

      <div class="assin">
        <div>${esc(cfg.nome || 'Oficina')}</div>
        <div>${esc(doc.cliente.nome)}${ehOS ? '' : ' — aprovação'}</div>
      </div>
      ${cfg.rodape ? `<div class="rodape">${esc(cfg.rodape)}</div>` : ''}
    </div>`;

  c.querySelector('#imprimir').onclick = () => {
    const tituloAntigo = document.title;
    document.title = nomeArquivo; // vira o nome sugerido do PDF
    window.print();
    setTimeout(() => (document.title = tituloAntigo), 1000);
  };
}

// ---------- ajustes ----------
async function telaConfig() {
  const c = shell({ titulo: 'Ajustes', secao: 'config', conteudo: '<div class="carregando">Carregando…</div>' });
  const cfg = await api('/config');
  c.innerHTML = `
    <form id="f" class="card">
      <h2>Dados da oficina <small>saem no PDF</small></h2>
      <div class="grade responsiva">
        <div class="campo inteiro"><label>Nome da oficina</label><input name="nome" value="${esc(cfg.nome)}"></div>
        <div class="campo"><label>CNPJ / CPF</label><input name="documento" value="${esc(cfg.documento)}"></div>
        <div class="campo"><label>Telefone / WhatsApp</label><input name="telefone" type="tel" value="${esc(cfg.telefone)}"></div>
        <div class="campo inteiro"><label>E-mail</label><input name="email" type="email" value="${esc(cfg.email)}"></div>
        <div class="campo inteiro"><label>Endereço</label><input name="endereco" value="${esc(cfg.endereco)}"></div>
        <div class="campo inteiro"><label>Texto do rodapé do PDF</label><textarea name="rodape" placeholder="Ex.: Garantia de 90 dias para serviços. Peças conforme garantia do fabricante.">${esc(cfg.rodape)}</textarea></div>
        <div class="campo"><label>Validade padrão do orçamento (dias)</label><input name="validade_padrao" inputmode="numeric" value="${esc(cfg.validade_padrao || '7')}"></div>
      </div>
      <div class="campo"><label>Logo</label>
        <img class="logo-prev" id="prev" ${cfg.logo ? `src="${esc(cfg.logo)}"` : 'hidden'} alt="Logo">
        <div class="botoes"><label class="btn" style="margin:0">Escolher imagem<input type="file" id="logo" accept="image/*" hidden></label>
        <button type="button" class="btn perigo" id="semLogo" ${cfg.logo ? '' : 'hidden'}>Remover logo</button></div>
      </div>
      <button class="btn primario bloco">Salvar dados</button>
    </form>

    <form id="fs" class="card">
      <h2>Trocar senha <small>${esc(estado.usuario?.login || '')}</small></h2>
      <div class="campo"><label>Senha atual</label><input name="atual" type="password" required autocomplete="current-password"></div>
      <div class="campo"><label>Nova senha</label><input name="nova" type="password" required minlength="6" autocomplete="new-password"></div>
      <button class="btn bloco">Trocar senha</button>
    </form>

    <button class="btn perigo bloco" id="sair">Sair do sistema</button>`;

  let logo = cfg.logo || null;
  const prev = c.querySelector('#prev');
  c.querySelector('#logo').addEventListener('change', async (e) => {
    const arq = e.target.files[0]; if (!arq) return;
    try {
      logo = await reduzirImagem(arq, 500, 250);
      prev.src = logo; prev.hidden = false; c.querySelector('#semLogo').hidden = false;
    } catch { toast('Não foi possível ler a imagem', true); }
  });
  c.querySelector('#semLogo').onclick = () => { logo = null; prev.hidden = true; c.querySelector('#semLogo').hidden = true; };

  c.querySelector('#f').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const d = formDados(e.target);
      await api('/config', { method: 'PUT', body: { ...d, logo } });
      estado.nomeOficina = d.nome || null;
      toast('Dados salvos');
    } catch (err) { toast(err.message, true); }
  };
  c.querySelector('#fs').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/senha', { method: 'POST', body: formDados(e.target) }); e.target.reset(); toast('Senha alterada'); }
    catch (err) { toast(err.message, true); }
  };
  c.querySelector('#sair').onclick = async () => {
    await api('/logout', { method: 'POST' }).catch(() => {});
    estado.usuario = null;
    location.hash = '#/';
    telaLogin();
  };
}

function reduzirImagem(arquivo, maxW, maxH) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(arquivo);
    img.onload = () => {
      const r = Math.min(1, maxW / img.width, maxH / img.height);
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * r); cv.height = Math.round(img.height * r);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      resolve(cv.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = url;
  });
}

// ---------- roteador ----------
async function rotear() {
  if (!estado.usuario) return;
  const [caminho, qs] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(qs || '');
  const p = caminho.split('/').filter(Boolean);
  try {
    if (!p.length) return await telaInicio();
    if (p[0] === 'clientes' && !p[1]) return await telaClientes();
    if (p[0] === 'clientes' && p[1] === 'novo') return await telaClienteNovo(params);
    if (p[0] === 'clientes') return await telaCliente(Number(p[1]));
    if (p[0] === 'os') return await telaDocumentos('os', params);
    if (p[0] === 'orcamentos') return await telaDocumentos('orcamento', params);
    if (p[0] === 'doc' && p[1] === 'novo') return await telaDocForm(null, params);
    if (p[0] === 'doc' && p[2] === 'editar') return await telaDocForm(Number(p[1]), params);
    if (p[0] === 'doc' && p[2] === 'imprimir') return await telaImprimir(Number(p[1]));
    if (p[0] === 'doc') return await telaDoc(Number(p[1]));
    if (p[0] === 'config') return await telaConfig();
    location.hash = '#/';
  } catch (err) {
    if (err.message === 'Sessão expirada') return;
    const m = document.getElementById('conteudo');
    if (m) m.innerHTML = `<div class="card vazio">${esc(err.message)}<br><br><a class="btn" href="#/">Voltar ao início</a></div>`;
    else toast(err.message, true);
  }
}

window.addEventListener('hashchange', rotear);

(async function iniciar() {
  try {
    const st = await fetch('/api/status').then((r) => r.json());
    estado.nomeOficina = st.nome_oficina;
    if (!st.configurado) return telaLogin(false);
    const me = await fetch('/api/me', { credentials: 'same-origin' });
    if (me.ok) { estado.usuario = await me.json(); rotear(); }
    else telaLogin(true);
  } catch {
    $app.innerHTML = '<div class="carregando">Não foi possível conectar ao servidor.</div>';
  }
})();

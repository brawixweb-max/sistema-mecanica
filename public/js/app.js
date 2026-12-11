// BRAWIX · Sistema Oficina Mecânica — interface (SPA sem framework)
import {
  moeda, centavosParaTexto, paraCentavos, paraEscala, escalaParaTexto, calcularItem, totalizar,
  formatarTelefone, normalizarTelefone, formatarPlaca, normalizarPlaca, placaValida, PIX_TIPOS,
} from './comum.js';
import { VERSAO } from './versao.js';

const $app = document.getElementById('app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num4 = (n) => String(n).padStart(4, '0');
const utc = (s) => (s ? new Date(String(s).replace(' ', 'T') + 'Z') : null);
const data = (s) => (s ? utc(s).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');
const dataHora = (s) => (s ? utc(s).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '');
const STATUS = { rascunho: 'Rascunho', emitido: 'Emitido', cancelado: 'Cancelado', aberta: 'Em andamento', finalizada: 'Finalizada', cancelada: 'Cancelada' };
const PAG = { pendente: 'A receber', recebido: 'Recebido' };
const SIT = { pendente: 'Pendente', parcial: 'Parcialmente pago', pago: 'Pago' };
const FORMAS = { dinheiro: 'Dinheiro', pix: 'PIX', transferencia: 'Transferência', cartao: 'Cartão', outro: 'Outro' };
const TIPOS_MOV = { recebimento: 'Recebimento', adiantamento: 'Adiantamento', uso_credito: 'Uso de crédito', estorno: 'Estorno' };
/** situação financeira a partir do total e do que já foi pago */
const sitFin = (d) => {
  const pago = d.pago_centavos ?? (d.pagamento_status === 'recebido' ? d.total : 0);
  return pago <= 0 && d.total > 0 ? 'pendente' : pago < d.total ? 'parcial' : 'pago';
};
const seloSit = (sit) => `<span class="selo ${sit}">${SIT[sit]}</span>`;
const seloPag = (d) => (d.status === 'finalizada' ? seloSit(sitFin(d)) : '');
const novaChave = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
const dataLocal = (s) => (s ? s.split('-').reverse().join('/') : ''); // AAAA-MM-DD → DD/MM/AAAA
const qtdTxt = (m) => escalaParaTexto(m, 1000);
const horasTxt = (c) => escalaParaTexto(c, 100) + ' h';

let eu = null;          // usuário logado
let sujo = null;        // função que diz se a tela atual tem alterações não salvas

// ---------- ícones ----------
const I = {
  casa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  orc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M12 11v6M9 14h6"/></svg>',
  os: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>',
  cli: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17h-1a1 1 0 0 1-1-1v-4l2-5h11l3 5h1a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-1"/><circle cx="7.5" cy="17.5" r="2"/><circle cx="16.5" cy="17.5" r="2"/><path d="M9.5 17.5h5"/></svg>',
  pecas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h10M7 17h6"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  lixo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg>',
  lixo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>',
  camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="4"/></svg>',
  mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M12 12v6M9 15l3 3 3-3"/></svg>',
  zap: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .2-1.2c-.1-.1-.3-.2-.5-.3z"/></svg>',
  rel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  dinheiro: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/></svg>',
  despesa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/></svg>',
  mais: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>',
};

// ---------- utilidades de interface ----------
function toast(msg, tipo = '') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'on ' + tipo;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.className = ''), tipo === 'erro' ? 4200 : 2400);
}

function estado(texto, tipo = '') {
  const e = document.getElementById('estado');
  if (!e) return;
  e.textContent = texto;
  e.className = 'estado ' + tipo;
  clearTimeout(estado._t);
  if (tipo === 'ok') estado._t = setTimeout(() => { if (e.isConnected) e.textContent = ''; }, 4000);
}
window.addEventListener('offline', () => estado('Sem conexão', 'erro'));
window.addEventListener('online', () => estado('Conectado', 'ok'));

class ApiErro extends Error {
  constructor(status, dados) { super(dados?.erro || 'Erro'); this.status = status; this.dados = dados || {}; }
}
// Cada navegação ganha um número. Uma leitura que termina depois de o usuário já ter ido para outra tela
// é descartada, para a tela antiga (mais lenta) não aparecer por cima da nova.
let navSeq = 0;
class Cancelado extends ApiErro { constructor() { super(0, { erro: '' }); this.cancelado = true; } }

/** Chamada à API. Só mostra "Salvo" depois da confirmação do servidor. */
const preCarga = new Map(); // respostas pedidas antecipadamente (usadas uma única vez)

async function api(caminho, { method = 'GET', body } = {}) {
  const escrita = method !== 'GET';
  const seq = navSeq;
  if (escrita) estado('Salvando…');
  let r;
  try {
    const pre = !escrita && preCarga.get(caminho);
    if (pre) preCarga.delete(caminho);
    r = pre ? await pre : await fetch('/api' + caminho, {
      method, credentials: 'same-origin',
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(escrita ? { 'x-app': 'oficina' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    estado('Sem conexão', 'erro');
    throw new ApiErro(0, { erro: escrita ? 'Sem conexão. Os dados NÃO foram salvos. Tente novamente.' : 'Sem conexão com o servidor.' });
  }
  let dados = null;
  try { dados = await r.json(); } catch { /* sem corpo */ }
  if (!escrita && seq !== navSeq) throw new Cancelado();
  if (r.status === 401 && caminho !== '/login') {
    eu = null; sujo = null; telaLogin(); throw new ApiErro(401, dados);
  }
  if (!r.ok) {
    if (escrita) estado('Não salvo', 'erro');
    throw new ApiErro(r.status, dados);
  }
  if (escrita) estado('Salvo ✓', 'ok');
  return dados;
}

function erroTela(e) {
  if (e?.status === 401 || e?.cancelado) return;
  toast(e?.message || 'Erro inesperado', 'erro');
}

function topo(titulo, voltar) {
  return `<header class="topo">
    <a class="btn-inicio" href="${voltar || '#/'}" data-nav>${voltar ? '‹ Voltar' : I.casa + 'Início'}</a>
    <h1>${esc(titulo)}</h1>
    <span class="dir"><span id="estado" class="estado"></span>${voltar ? `<a class="btn-casa" href="#/" aria-label="Início" title="Início">${I.casa}</a>` : ''}</span>
  </header>`;
}

function tela(titulo, conteudo, voltar) {
  $app.innerHTML = topo(titulo, voltar) + `<main id="main">${conteudo}</main>`;
  window.scrollTo(0, 0);
  return document.getElementById('main');
}

function modal(html, aoMontar) {
  const fundo = document.createElement('div');
  fundo.className = 'modal-fundo';
  fundo.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(fundo);
  document.body.style.overflow = 'hidden';
  let fechado = false;
  const fechar = () => { if (fechado) return; fechado = true; fundo.remove(); if (!document.querySelector('.modal-fundo')) document.body.style.overflow = ''; fundo.dispatchEvent(new Event('fechado')); };
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', fechar));
  const m = fundo.querySelector('.modal');
  aoMontar?.(m, fechar, fundo);
  setTimeout(() => m.querySelector('[autofocus], input:not([readonly]), select, textarea')?.focus(), 50);
  return fechar;
}

function confirmar(titulo, texto = '', botao = 'Confirmar', classe = 'primario') {
  return new Promise((resolve) => {
    let res = false;
    modal(`<h3>${esc(titulo)}</h3>${texto ? `<div class="resumo" style="margin-bottom:16px">${texto}</div>` : ''}
      <div class="botoes"><button class="btn" data-fechar>Voltar</button><button class="btn ${classe}" id="ok">${esc(botao)}</button></div>`,
    (m, fechar, fundo) => {
      m.querySelector('#ok').onclick = () => { res = true; fechar(); };
      fundo.addEventListener('fechado', () => resolve(res));
    });
  });
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const form = (f) => Object.fromEntries(new FormData(f).entries());

/** Envia; se o servidor avisar de possível duplicidade, pergunta e reenvia com confirmar=true. */
async function enviarComDuplicidade(caminho, method, body, descrever) {
  try {
    return await api(caminho, { method, body });
  } catch (e) {
    if (e.status === 409 && e.dados?.codigo === 'duplicado') {
      estado('');
      const lista = (e.dados.duplicados || []).map(descrever).map((t) => `<li>${t}</li>`).join('');
      const ok = await confirmar(e.message, `<ul style="margin:0 0 6px;padding-left:18px">${lista}</ul>Deseja salvar mesmo assim?`, 'Salvar mesmo assim');
      if (!ok) return null;
      return api(caminho, { method, body: { ...body, confirmar: true } });
    }
    throw e;
  }
}

// ---------- login ----------
function telaLogin() {
  $app.innerHTML = `
    <div class="tela-login">${htmlMarca('Oficina', 'login')}<form id="f" class="card" autocomplete="on">
      <h1>Entrar</h1><p class="muted" style="margin:0 0 18px">Sistema da oficina</p>
      <div class="campo"><label for="login">Usuário ou e-mail</label><input id="login" name="login" required autocapitalize="none" autocomplete="username"></div>
      <div class="campo"><label for="senha">Senha</label><input id="senha" name="senha" type="password" required autocomplete="current-password"></div>
      <div class="erro-msg" id="err"></div>
      <button class="btn primario bloco">Entrar</button>
      <p class="ajuda" style="text-align:center;margin-top:14px">Esqueceu a senha? Fale com o suporte BRAWIX.</p>
    </form></div>`;
  ligarMarca($app);
  const f = document.getElementById('f');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = f.querySelector('button'); b.disabled = true;
    try {
      eu = await api('/login', { method: 'POST', body: form(f) });
      if (!location.hash || location.hash === '#') location.hash = '#/';
      rotear();
    } catch (err) {
      document.getElementById('err').textContent = err.message;
      b.disabled = false;
    }
  };
  setTimeout(() => f.login.focus(), 50);
}

// ---------- início ----------
/** Logo da oficina (public/logo.webp). Se não existir, mostra o nome cadastrado. */
function htmlMarca(nome, classe = '') {
  return `<div class="marca-oficina ${classe}"><img src="/logo.webp" alt="${esc(nome)}" width="360" height="368" decoding="async">
    <span class="marca-nome" hidden>${esc(nome)}</span></div>`;
}
function ligarMarca(raiz) {
  const img = raiz.querySelector('.marca-oficina img');
  if (!img) return;
  const falhou = () => { img.hidden = true; raiz.querySelector('.marca-nome').hidden = false; };
  if (img.complete && !img.naturalWidth) falhou(); else img.addEventListener('error', falhou);
}

async function telaInicio() {
  const r = await api('/inicio');
  document.title = r.oficina_nome;
  const tile = (href, ic, titulo, sub, classe = '', extra = '') =>
    `<a class="tile ${classe}" href="${href}"><span class="ic">${ic}</span><b>${titulo}</b>${sub ? `<small>${sub}</small>` : ''}${extra}</a>`;
  $app.innerHTML = `
    <div class="inicio">
      <header class="hero">
        ${htmlMarca(r.oficina_nome)}
        <div class="hero-info">
          <a href="#/os"><span class="rot">OS em aberto</span><b>${r.os_abertas}</b></a>
          <a href="#/relatorios"><span class="rot">A receber</span><b>${moeda(r.a_receber?.total || 0)}</b></a>
        </div>
      </header>
      <nav class="tiles">
        ${tile('#/orcamentos/novo', I.orc, 'Novo orçamento', 'Proposta para o cliente', 'destaque')}
        ${tile('#/os', I.os, 'Ordens de serviço', r.os_abertas ? `${r.os_abertas} em aberto` : 'Nenhuma em aberto', 'destaque azul', r.os_abertas ? `<span class="badge">${r.os_abertas}</span>` : '')}
        ${tile('#/clientes', I.cli, 'Clientes e veículos', 'Cadastro e histórico')}
        ${tile('#/recebimentos', I.dinheiro, 'Recebimentos', 'Pagamentos e adiantamentos')}
        ${tile('#/despesas', I.despesa, 'Despesas', 'Gastos da oficina')}
        ${tile('#/catalogo', I.pecas, 'Peças e serviços', 'Itens frequentes')}
        ${tile('#/relatorios', I.rel, 'Relatórios e cobranças', r.a_receber?.quantidade ? `${moeda(r.a_receber.total)} a receber` : 'Nada pendente', 'largo')}
      </nav>
      <a class="link-sec" href="#/orcamentos">Consultar orçamentos salvos ›</a>
      <div class="rodape-inicio">
        <a class="btn" href="#/config">Configurações</a>
        ${eu?.perfil === 'admin' ? '<a class="btn" href="#/admin">Admin BRAWIX</a>' : ''}
        <button class="btn perigo" id="sair">Sair</button>
      </div>
      <p class="versao">Versão ${VERSAO}</p>
    </div>`;
  ligarMarca($app);
  document.getElementById('sair').onclick = async () => {
    try { await api('/logout', { method: 'POST' }); } catch { /* ignora */ }
    eu = null; location.hash = '#/'; telaLogin();
  };
}

// ---------- clientes e veículos ----------
function formCliente(c = {}) {
  return `<div class="campo"><label>Nome do cliente ou empresa *</label><input name="nome" required maxlength="120" value="${esc(c.nome)}" autocomplete="off"></div>
    <div class="campo"><label>Telefone / WhatsApp com DDD *</label><input name="telefone" required type="tel" inputmode="tel" placeholder="(51) 99999-1234" value="${esc(c.telefone ? formatarTelefone(c.telefone) : '')}"></div>
    <div class="campo"><label>E-mail (opcional)</label><input name="email" type="email" inputmode="email" autocapitalize="none" maxlength="120" placeholder="Para receber relatórios" value="${esc(c.email)}"></div>`;
}
function formVeiculo(v = {}) {
  return `<div class="campo"><label>Modelo do veículo *</label><input name="modelo" required maxlength="80" placeholder="Ex.: Volkswagen Voyage" value="${esc(v.modelo)}" autocomplete="off"></div>
    <div class="campo"><label>Placa *</label><input name="placa" required maxlength="8" autocapitalize="characters" placeholder="ABC1D23" value="${esc(v.placa ? formatarPlaca(v.placa) : '')}" autocomplete="off">
    <div class="ajuda">Padrão antigo (ABC-1234) ou Mercosul (ABC1D23).</div></div>`;
}
function validarCliente(d) {
  if (!d.nome.trim()) return 'Informe o nome';
  if (!normalizarTelefone(d.telefone)) return 'Telefone inválido. Informe DDD + número.';
  if (d.email && !EMAIL_RE.test(d.email.trim())) return 'E-mail inválido';
  return null;
}
function validarVeiculo(d) {
  if (!d.modelo.trim()) return 'Informe o modelo';
  if (!placaValida(d.placa)) return 'Placa inválida. Use ABC1234 ou ABC1D23.';
  return null;
}

/** Modal de cadastro/edição de cliente. Resolve com o id ou null. */
function modalCliente(c = null) {
  return new Promise((resolve) => {
    let res = null;
    modal(`<h3>${c ? 'Editar cliente' : 'Novo cliente'}</h3><form id="fm">${formCliente(c || {})}
      <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div></form>`,
    (m, fechar, fundo) => {
      fundo.addEventListener('fechado', () => resolve(res));
      m.querySelector('#fm').onsubmit = async (e) => {
        e.preventDefault();
        const d = form(e.target);
        const inval = validarCliente(d);
        if (inval) return toast(inval, 'erro');
        try {
          const r = await enviarComDuplicidade(c ? `/clientes/${c.id}` : '/clientes', c ? 'PUT' : 'POST', d,
            (x) => `${esc(x.nome)} — ${esc(formatarTelefone(x.telefone))}`);
          if (!r) return;
          res = c ? c.id : r.id; fechar();
        } catch (err) { erroTela(err); }
      };
    });
  });
}

function modalVeiculo(clienteId, v = null) {
  return new Promise((resolve) => {
    let res = null;
    modal(`<h3>${v ? 'Editar veículo' : 'Novo veículo'}</h3><form id="fm">${formVeiculo(v || {})}
      <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div></form>`,
    (m, fechar, fundo) => {
      fundo.addEventListener('fechado', () => resolve(res));
      const placa = m.querySelector('[name=placa]');
      placa.addEventListener('input', () => { const p = placa.selectionStart; placa.value = placa.value.toUpperCase(); placa.setSelectionRange(p, p); });
      m.querySelector('#fm').onsubmit = async (e) => {
        e.preventDefault();
        const d = form(e.target);
        const inval = validarVeiculo(d);
        if (inval) return toast(inval, 'erro');
        d.placa = normalizarPlaca(d.placa);
        try {
          const r = await enviarComDuplicidade(v ? `/veiculos/${v.id}` : `/clientes/${clienteId}/veiculos`, v ? 'PUT' : 'POST', d,
            (x) => `${esc(formatarPlaca(x.placa))} — ${esc(x.modelo)} (cliente: ${esc(x.cliente)})`);
          if (!r) return;
          res = v ? v.id : r.id; fechar();
        } catch (err) { erroTela(err); }
      };
    });
  });
}

/** Lista paginada genérica com "Carregar mais". */
function listaPaginada(el, montarUrl, renderItem, vazio) {
  let pagina = 1;
  let ultimo = 0;
  const carregar = async (reset) => {
    const meu = ++ultimo;
    if (reset) { pagina = 1; el.innerHTML = '<div class="carregando">Carregando…</div>'; }
    try {
      const r = await api(montarUrl(pagina));
      if (meu !== ultimo) return;
      const html = r.itens.map(renderItem).join('');
      if (reset) el.innerHTML = r.itens.length ? `<ul class="lista">${html}</ul>` : `<div class="vazio">${vazio}</div>`;
      else el.querySelector('.lista').insertAdjacentHTML('beforeend', html);
      el.querySelector('.mais')?.remove();
      if (r.mais) {
        el.insertAdjacentHTML('beforeend', '<button class="btn bloco mais" style="margin-top:10px">Carregar mais</button>');
        el.querySelector('.mais').onclick = () => { pagina++; carregar(false); };
      }
    } catch (e) { if (meu === ultimo) el.innerHTML = `<div class="vazio">${esc(e.message)}</div>`; }
  };
  return carregar;
}

function debounce(fn, ms = 300) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

async function telaClientes() {
  const m = tela('Clientes e veículos', `
    <button class="btn primario bloco" id="novo" style="margin-bottom:14px">${I.mais} Novo cliente</button>
    <div class="campo"><input id="q" type="search" placeholder="Pesquisar nome, telefone, modelo ou placa" autocomplete="off" enterkeyhint="search"></div>
    <div class="card" id="res"></div>`);
  const q = m.querySelector('#q');
  const carregar = listaPaginada(m.querySelector('#res'),
    (p) => `/clientes?pagina=${p}${q.value.trim() ? '&q=' + encodeURIComponent(q.value.trim()) : ''}`,
    (c) => `<li><a class="linha" href="#/clientes/${c.id}"><div class="p"><b>${esc(c.nome)}</b>
      <span>${esc(formatarTelefone(c.telefone))}${c.veiculos ? ' · ' + esc(c.veiculos) : ''}</span></div><span class="seta">›</span></a></li>`,
    'Nenhum cliente encontrado.');
  q.addEventListener('input', debounce(() => carregar(true)));
  m.querySelector('#novo').onclick = async () => { const id = await modalCliente(); if (id) location.hash = `#/clientes/${id}`; };
  await carregar(true);
}

function listaDocs(lista, tipo) {
  if (!lista.length) return `<div class="vazio">Nenhum${tipo === 'os' ? 'a ordem de serviço' : ' orçamento'}.</div>`;
  return `<ul class="lista">${lista.map((d) => `<li><a class="linha" href="#/${tipo === 'os' ? 'os' : 'orcamentos'}/${d.id}">
    <div class="p"><b>${tipo === 'os' ? 'OS' : 'Orçamento'} #${num4(d.numero)}${d.modelo ? ' — ' + esc(d.modelo) : ''}</b>
    <span>${data(d.criado_em)}${d.placa ? ' · ' + esc(formatarPlaca(d.placa)) : ''}</span></div>
    <div class="d">${moeda(d.total)}<div><span class="selo ${d.status}">${STATUS[d.status]}</span> ${seloPag(d)}</div></div></a></li>`).join('')}</ul>`;
}

async function telaCliente(id) {
  const [c, f] = await Promise.all([api(`/clientes/${id}`), api(`/clientes/${id}/financeiro`)]);
  const tel = c.telefone;
  const semHist = !c.orcamentos.length && !c.ordens.length && !(f.movimentos || []).length;
  const m = tela(c.nome, `
    <div class="card">
      <h2>Dados <button class="btn peq" id="ed">${I.edit} Editar</button></h2>
      <dl class="dados"><dt>Nome</dt><dd>${esc(c.nome)}</dd>
      <dt>Telefone</dt><dd><a href="tel:+55${tel}">${esc(formatarTelefone(tel))}</a> · <a href="https://wa.me/55${tel}" target="_blank" rel="noopener">WhatsApp</a></dd>
      <dt>E-mail</dt><dd>${c.email ? esc(c.email) : '<span class="muted">não cadastrado</span>'}</dd></dl>
      <a class="btn bloco" style="margin-top:12px" href="#/relatorios?cliente=${c.id}">${I.rel} Relatório e cobranças deste cliente</a>
    </div>
    ${htmlFinanceiroCliente(c, f)}
    <div class="card">
      <h2>Veículos <button class="btn peq azul" id="addv">${I.mais} Veículo</button></h2>
      ${c.veiculos.length ? `<ul class="lista">${c.veiculos.map((v) => `<li class="veic-li">
        <a class="linha" href="#/veiculos/${v.id}"><div class="p"><b>${esc(v.modelo)}</b><span>${esc(formatarPlaca(v.placa))}</span></div><span class="seta">›</span></a>
        <button class="btn peq perigo" data-rmv="${v.id}" aria-label="Remover ${esc(v.modelo)}" title="Remover veículo">${I.lixo}</button></li>`).join('')}</ul>` : '<div class="vazio">Nenhum veículo. Cadastre o primeiro.</div>'}
    </div>
    <div class="abas"><button class="on" data-aba="orc">Orçamentos</button><button data-aba="os">Ordens de serviço</button></div>
    <div class="card" id="hist">${listaDocs(c.orcamentos, 'orc')}</div>
    ${htmlMovimentos(f.movimentos)}
    ${semHist ? '<button class="btn perigo bloco" id="excc">Excluir cliente</button>' : ''}`, '#/clientes');
  ligarEstornos(m, () => telaCliente(id));
  m.querySelector('#ed').onclick = async () => { if (await modalCliente(c)) { toast('Cliente salvo', 'ok'); telaCliente(id); } };
  m.querySelector('#addv').onclick = async () => { if (await modalVeiculo(c.id)) { toast('Veículo salvo', 'ok'); telaCliente(id); } };
  m.querySelectorAll('[data-rmv]').forEach((b) => (b.onclick = () => removerVeiculo(c.veiculos.find((v) => v.id === Number(b.dataset.rmv)), () => telaCliente(id))));
  m.querySelector('#excc')?.addEventListener('click', async () => {
    const veics = c.veiculos.length ? `<br><span class="muted">${c.veiculos.length === 1 ? 'O veículo dele também sai' : `Os ${c.veiculos.length} veículos dele também saem`}.</span>` : '';
    if (!(await confirmar('Excluir este cliente?', `${esc(c.nome)} sai do sistema e não pode ser recuperado.${veics}`, 'Excluir', 'perigo'))) return;
    try { await api(`/clientes/${id}`, { method: 'DELETE' }); toast('Cliente excluído', 'ok'); location.hash = '#/clientes'; } catch (e) { erroTela(e); }
  });
  m.querySelectorAll('[data-aba]').forEach((b) => (b.onclick = () => {
    m.querySelectorAll('[data-aba]').forEach((x) => x.classList.toggle('on', x === b));
    m.querySelector('#hist').innerHTML = b.dataset.aba === 'os' ? listaDocs(c.ordens, 'os') : listaDocs(c.orcamentos, 'orc');
  }));
}

/** Remove o veículo da lista do cliente. Sem histórico, é apagado; com orçamentos ou OS, só sai da lista. */
async function removerVeiculo(v, depois) {
  if (!v) return;
  if (!(await confirmar('Remover este veículo?', `${esc(v.modelo)} — ${esc(formatarPlaca(v.placa))} sai da lista do cliente.<br><span class="muted">Orçamentos e OS antigos dele continuam no histórico.</span>`, 'Remover', 'perigo'))) return;
  try { await api(`/veiculos/${v.id}`, { method: 'DELETE' }); toast('Veículo removido', 'ok'); depois(); } catch (e) { erroTela(e); }
}

async function telaVeiculo(id) {
  const v = await api(`/veiculos/${id}`);
  const m = tela(v.modelo, `
    <div class="card">
      <h2>Veículo <button class="btn peq" id="ed">${I.edit} Editar</button></h2>
      <dl class="dados"><dt>Modelo</dt><dd>${esc(v.modelo)}</dd><dt>Placa</dt><dd>${esc(formatarPlaca(v.placa))}</dd>
      <dt>Cliente</dt><dd><a href="#/clientes/${v.cliente_id}">${esc(v.cliente)}</a></dd></dl>
    </div>
    <div class="botoes" style="margin-bottom:14px">
      <button class="btn primario inteiro" id="os">Abrir OS</button>
    </div>
    <div class="abas"><button class="on" data-aba="orc">Orçamentos</button><button data-aba="os">Ordens de serviço</button></div>
    <div class="card" id="hist">${listaDocs(v.orcamentos, 'orc')}</div>
    ${v.ativo ? `<button class="btn perigo bloco" id="excv">${I.lixo} Remover veículo</button>` : '<div class="aviso amarelo">Veículo removido da lista do cliente.</div>'}`, `#/clientes/${v.cliente_id}`);
  m.querySelector('#ed').onclick = async () => { if (await modalVeiculo(v.cliente_id, v)) { toast('Veículo salvo', 'ok'); telaVeiculo(id); } };
  m.querySelector('#os').onclick = () => abrirNovaOS(v.cliente_id, v.id);
  m.querySelector('#excv')?.addEventListener('click', () => removerVeiculo(v, () => { location.hash = `#/clientes/${v.cliente_id}`; }));
  m.querySelectorAll('[data-aba]').forEach((b) => (b.onclick = () => {
    m.querySelectorAll('[data-aba]').forEach((x) => x.classList.toggle('on', x === b));
    m.querySelector('#hist').innerHTML = b.dataset.aba === 'os' ? listaDocs(v.ordens, 'os') : listaDocs(v.orcamentos, 'orc');
  }));
}

// ---------- seleção de cliente/veículo ----------
/** Modal para escolher cliente (com pesquisa e opção de cadastrar). Resolve {id, nome, telefone} ou null. */
function escolherCliente() {
  return new Promise((resolve) => {
    let res = null;
    modal(`<h3>Selecionar cliente</h3>
      <div class="campo"><input id="q" type="search" placeholder="Pesquisar nome, telefone ou placa" autocomplete="off"></div>
      <button class="btn azul bloco" id="novo" style="margin-bottom:10px">${I.mais} Cadastrar novo cliente</button>
      <div id="res"></div>
      <button class="btn bloco" data-fechar style="margin-top:12px">Cancelar</button>`,
    (m, fechar, fundo) => {
      fundo.addEventListener('fechado', () => resolve(res));
      const q = m.querySelector('#q');
      const carregar = listaPaginada(m.querySelector('#res'),
        (p) => `/clientes?pagina=${p}${q.value.trim() ? '&q=' + encodeURIComponent(q.value.trim()) : ''}`,
        (c) => `<li><button class="linha" data-id="${c.id}" data-nome="${esc(c.nome)}"><div class="p"><b>${esc(c.nome)}</b>
          <span>${esc(formatarTelefone(c.telefone))}${c.veiculos ? ' · ' + esc(c.veiculos) : ''}</span></div><span class="seta">›</span></button></li>`,
        'Nenhum cliente encontrado.');
      q.addEventListener('input', debounce(() => carregar(true)));
      m.querySelector('#res').addEventListener('click', (e) => {
        const b = e.target.closest('[data-id]');
        if (b) { res = { id: Number(b.dataset.id), nome: b.dataset.nome }; fechar(); }
      });
      m.querySelector('#novo').onclick = async () => {
        const id = await modalCliente();
        if (id) { const c = await api(`/clientes/${id}`); res = { id, nome: c.nome }; fechar(); }
      };
      carregar(true);
    });
  });
}

/** Bloco de cliente+veículo reaproveitado em orçamento e OS. */
function blocoClienteVeiculo(el, estadoInicial, aoMudar) {
  const st = { cliente: null, veiculos: [], veiculo_id: null, ...estadoInicial };
  const desenhar = () => {
    el.innerHTML = `
      <div class="campo"><label>Cliente *</label>
        <button type="button" class="escolha ${st.cliente ? '' : 'vazio-sel'}" id="selCli"><span>${st.cliente ? esc(st.cliente.nome) : 'Toque para selecionar'}</span><span class="seta">›</span></button></div>
      <div class="campo"><label>Veículo *</label>
        <div class="seletor"><select id="selVei" ${st.cliente ? '' : 'disabled'}>
          <option value="">${st.cliente ? (st.veiculos.length ? 'Selecione o veículo' : 'Cliente sem veículo — cadastre') : 'Selecione o cliente primeiro'}</option>
          ${st.veiculos.map((v) => `<option value="${v.id}" ${v.id === st.veiculo_id ? 'selected' : ''}>${esc(v.modelo)} — ${esc(formatarPlaca(v.placa))}</option>`).join('')}
        </select><button type="button" class="btn" id="novoVei" ${st.cliente ? '' : 'disabled'}>${I.mais}</button></div></div>`;
    el.querySelector('#selCli').onclick = async () => {
      const c = await escolherCliente();
      if (!c) return;
      await carregarCliente(c.id);
      aoMudar?.();
    };
    el.querySelector('#selVei').onchange = (e) => { st.veiculo_id = Number(e.target.value) || null; aoMudar?.(); };
    el.querySelector('#novoVei').onclick = async () => {
      const vid = await modalVeiculo(st.cliente.id);
      if (vid) { await carregarCliente(st.cliente.id, vid); aoMudar?.(); }
    };
  };
  const carregarCliente = async (id, veiculoId) => {
    const c = await api(`/clientes/${id}`);
    st.cliente = { id: c.id, nome: c.nome, telefone: c.telefone };
    st.veiculos = c.veiculos;
    st.veiculo_id = veiculoId && c.veiculos.some((v) => v.id === veiculoId) ? veiculoId : c.veiculos.length === 1 ? c.veiculos[0].id : null;
    desenhar();
  };
  desenhar();
  return { st, carregarCliente };
}

// ---------- itens (peças e mão de obra) ----------
let cacheConfig = null;
async function config() { if (!cacheConfig) cacheConfig = await api('/config'); return cacheConfig; }

/** Modal para lançar/editar peça ou mão de obra. Resolve com item calculado ou null. */
async function modalItem(tipo, existente = null, { padraoModo = 'fixo' } = {}) {
  const cfg = await config();
  const valorHora = Number(cfg.valor_hora_centavos || 0);
  const catalogo = await api(`/catalogo?tipo=${tipo === 'peca' ? 'peca' : 'servico'}`);
  return new Promise((resolve) => {
    let res = null;
    const it = existente || { tipo, modo: tipo === 'mao_obra' ? padraoModo : null, descricao: '', quantidade_mil: 1000, horas_cent: 100, valor_unit_centavos: tipo === 'mao_obra' && padraoModo === 'hora' ? valorHora : null };
    let modo = it.modo || (tipo === 'mao_obra' ? 'fixo' : null);
    const titulo = existente ? 'Editar lançamento' : tipo === 'peca' ? 'Adicionar peça' : 'Adicionar mão de obra';
    modal(`<h3>${titulo}</h3><form id="fm" autocomplete="off">
      ${catalogo.length ? `<div class="campo"><label>${tipo === 'peca' ? 'Peça cadastrada' : 'Serviço cadastrado'}</label>
        <select id="cat"><option value="">— Digitar manualmente —</option>
        ${catalogo.map((c) => `<option value="${c.id}" ${c.id === it.catalogo_id ? 'selected' : ''}>${esc(c.descricao)}${c.valor_centavos !== null ? ' — ' + moeda(c.valor_centavos) : ''}</option>`).join('')}
        </select></div>` : ''}
      <div class="campo"><label>Descrição *</label><input name="descricao" required maxlength="200" value="${esc(it.descricao)}" placeholder="${tipo === 'peca' ? 'Ex.: Filtro de óleo' : 'Ex.: Troca de óleo'}"></div>
      ${tipo === 'mao_obra' ? `<div class="campo"><label>Cobrança</label><div class="alternar"><button type="button" data-modo="fixo">Valor fixo</button><button type="button" data-modo="hora">Por hora</button></div></div>` : ''}
      <div class="grade2">
        <div class="campo" id="cQtd"><label id="lQtd"></label><input name="qtd" inputmode="decimal" required></div>
        <div class="campo" id="cVal"><label id="lVal"></label><input name="valor" inputmode="decimal" required placeholder="0,00"></div>
      </div>
      <div class="totais"><div class="g"><span>Total do item</span><span id="tot">R$ 0,00</span></div></div>
      <div class="botoes" style="margin-top:14px"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">${existente ? 'Salvar' : 'Adicionar'}</button></div>
    </form>`, (m, fechar, fundo) => {
      fundo.addEventListener('fechado', () => resolve(res));
      const f = m.querySelector('#fm');
      const desc = f.descricao, qtd = f.qtd, val = f.valor, tot = m.querySelector('#tot');
      const ajustar = () => {
        m.querySelectorAll('[data-modo]').forEach((b) => b.classList.toggle('on', b.dataset.modo === modo));
        if (tipo === 'peca') { m.querySelector('#lQtd').textContent = 'Quantidade *'; m.querySelector('#lVal').textContent = 'Valor unitário (R$) *'; }
        else if (modo === 'hora') { m.querySelector('#lQtd').textContent = 'Horas trabalhadas *'; m.querySelector('#lVal').textContent = 'Valor da hora (R$) *'; }
        else { m.querySelector('#lVal').textContent = 'Valor do serviço (R$) *'; }
        m.querySelector('#cQtd').hidden = tipo === 'mao_obra' && modo === 'fixo';
        m.querySelector('#cVal').style.gridColumn = m.querySelector('#cQtd').hidden ? '1 / -1' : '';
        qtd.required = !m.querySelector('#cQtd').hidden;
        calc();
      };
      const montar = () => {
        const v = paraCentavos(val.value);
        const base = { tipo, modo, descricao: desc.value, valor_unit_centavos: v, catalogo_id: Number(m.querySelector('#cat')?.value) || null };
        if (tipo === 'peca') base.quantidade_mil = paraEscala(qtd.value, 1000, 3);
        if (tipo === 'mao_obra' && modo === 'hora') base.horas_cent = paraEscala(qtd.value, 100, 2);
        return calcularItem(base);
      };
      const calc = () => { const r = montar(); tot.textContent = r.item ? moeda(r.item.total_centavos) : '—'; };
      // valores iniciais
      if (tipo === 'peca') qtd.value = qtdTxt(it.quantidade_mil || 1000);
      else qtd.value = escalaParaTexto(it.horas_cent || 100, 100);
      val.value = centavosParaTexto(it.valor_unit_centavos);
      m.querySelectorAll('[data-modo]').forEach((b) => (b.onclick = () => {
        const antes = modo; modo = b.dataset.modo;
        // ao mudar para "por hora", sugere o valor padrão da hora das configurações
        if (modo === 'hora' && antes !== 'hora' && valorHora) val.value = centavosParaTexto(valorHora);
        ajustar();
      }));
      m.querySelector('#cat')?.addEventListener('change', (e) => {
        const c = catalogo.find((x) => x.id === Number(e.target.value));
        if (!c) return;
        desc.value = c.descricao;
        if (c.valor_centavos !== null && !(tipo === 'mao_obra' && modo === 'hora')) val.value = centavosParaTexto(c.valor_centavos);
        calc();
      });
      f.addEventListener('input', calc);
      ajustar();
      f.onsubmit = (e) => {
        e.preventDefault();
        const r = montar();
        if (r.erro) return toast(r.erro.replace(/ em ".*"$/, ''), 'erro');
        res = r.item; fechar();
      };
    });
  });
}

function htmlItens(itens, editavel) {
  const grupo = (tipo, rotulo) => {
    const g = itens.map((it, i) => ({ it, i })).filter((x) => x.it.tipo === tipo);
    if (!g.length) return '';
    return `<div class="grupo">${rotulo}</div><ul class="itens">${g.map(({ it, i }) => `<li>
      <div class="p"><b>${esc(it.descricao)}</b><span>${tipo === 'peca'
        ? `${qtdTxt(it.quantidade_mil)} × ${moeda(it.valor_unit_centavos)}`
        : it.modo === 'hora' ? `${horasTxt(it.horas_cent)} × ${moeda(it.valor_unit_centavos)}/h` : 'Valor fixo'}</span></div>
      <div class="lado"><div class="v">${moeda(it.total_centavos)}</div>
      ${editavel ? `<div class="acoes"><button type="button" class="ic-btn" data-ed="${i}" aria-label="Editar">${I.edit}</button>
        <button type="button" class="ic-btn del" data-del="${i}" aria-label="Remover">${I.lixo}</button></div>` : ''}</div>
    </li>`).join('')}</ul>`;
  };
  const html = grupo('peca', 'Peças') + grupo('mao_obra', 'Mão de obra');
  return html || '<div class="vazio">Nenhum item lançado ainda.</div>';
}
function htmlTotais(t) {
  return `<div class="totais"><div><span>Total das peças</span><span>${moeda(t.total_pecas)}</span></div>
    <div><span>Total da mão de obra</span><span>${moeda(t.total_mao_obra)}</span></div>
    <div class="g"><span>Valor total</span><span>${moeda(t.total)}</span></div></div>`;
}

// ---------- PDF e WhatsApp ----------
async function compartilhar(tipo, doc, soPdf = false) {
  toast('Gerando PDF…');
  let r;
  try {
    const { gerarPDF } = await import('./pdf.js');
    r = await gerarPDF(tipo, doc);
  } catch (e) { return toast(e.message || 'Não foi possível gerar o PDF', 'erro'); }
  const arquivo = new File([r.blob], r.nome, { type: 'application/pdf' });
  const tel = doc.dados.cliente?.telefone;
  let msg = 'Olá! Segue o documento referente ao seu veículo. Qualquer dúvida, estou à disposição.';
  if (tipo === 'os' && doc.status === 'finalizada') msg += ` Valor total: ${moeda(doc.total)}.${r.pix ? ' Pagamento via Pix pelo QR Code no PDF.' : ''}`;

  const baixar = () => {
    const url = URL.createObjectURL(r.blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: r.nome });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  if (soPdf) { baixar(); return toast(`PDF gerado (${Math.round(r.blob.size / 1024)} KB)`, 'ok'); }

  const podeArquivo = navigator.canShare && navigator.canShare({ files: [arquivo] });
  const compartilharArquivo = async () => {
    try { await navigator.share({ files: [arquivo], text: msg }); return true; }
    catch (e) { if (e.name === 'AbortError') return true; return false; }
  };
  if (podeArquivo) {
    // A geração pode "consumir" o toque do usuário; se o navegador recusar, pedimos um novo toque.
    if (await compartilharArquivo()) return;
    modal(`<h3>PDF pronto</h3><p>Toque em compartilhar e escolha o WhatsApp. Confirme o contato do cliente antes de enviar.</p>
      <div class="botoes"><button class="btn" data-fechar>Fechar</button><button class="btn verde" id="sh">${I.zap} Compartilhar</button></div>`,
    (m, fechar) => { m.querySelector('#sh').onclick = async () => { await compartilharArquivo(); fechar(); }; });
    return;
  }
  // Sem compartilhamento de arquivos: baixa o PDF e abre a conversa para anexar manualmente.
  baixar();
  modal(`<h3>PDF baixado</h3><p>O PDF <b>${esc(r.nome)}</b> foi salvo no aparelho.</p>
    <p>Abra a conversa do cliente e <b>anexe o arquivo manualmente</b> (clipe 📎 → Documento).</p>
    <div class="botoes"><button class="btn" data-fechar>Fechar</button>
    <a class="btn verde" target="_blank" rel="noopener" href="https://wa.me/${tel ? '55' + tel : ''}?text=${encodeURIComponent(msg)}" data-fechar>${I.zap} Abrir WhatsApp</a></div>`);
}

/** Reduz a foto no aparelho (lado maior até 1600 px, JPEG 80%) para ficar leve no envio e no banco. */
async function reduzirFoto(arq) {
  const MAX = 1600;
  let fonte;
  try { fonte = await createImageBitmap(arq, { imageOrientation: 'from-image' }); }
  catch {
    fonte = await new Promise((ok, falha) => { const img = new Image(); img.onload = () => ok(img); img.onerror = falha; img.src = URL.createObjectURL(arq); });
  }
  const w0 = fonte.width || fonte.naturalWidth, h0 = fonte.height || fonte.naturalHeight;
  const k = Math.min(1, MAX / Math.max(w0, h0));
  const w = Math.round(w0 * k), h = Math.round(h0 * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(fonte, 0, 0, w, h);
  let blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
  if (blob && blob.size > 1_400_000) blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.6));
  if (!blob) throw new Error('foto');
  return { blob, w, h };
}

/** Envia o orçamento ou a OS em PDF para o e-mail cadastrado do cliente (pelo servidor, via Resend). */
async function enviarPorEmail(tipo, doc) {
  let cli;
  try { cli = await api(`/clientes/${doc.cliente_id}`); } catch (e) { return erroTela(e); }
  if (!cli.email) {
    if (await confirmar('Cliente sem e-mail', `${esc(cli.nome)} não tem e-mail cadastrado.`, 'Cadastrar e-mail')) {
      if (await modalCliente(cli)) toast('Cliente salvo. Toque em "Enviar por e-mail" de novo.', 'ok');
    }
    return;
  }
  const nomeDoc = tipo === 'os' ? `OS #${num4(doc.numero)}` : `Orçamento #${num4(doc.numero)}`;
  if (!(await confirmar('Enviar por e-mail?', `<dl class="dados"><dt>Para</dt><dd>${esc(cli.email)}</dd><dt>Documento</dt><dd>${nomeDoc} · ${moeda(doc.total)}</dd></dl>`, 'Enviar', 'azul'))) return;
  try {
    toast('Gerando PDF…');
    const { gerarPDF } = await import('./pdf.js');
    const r = await gerarPDF(tipo, doc);
    const b64 = await new Promise((ok, falha) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(',')[1]); fr.onerror = falha; fr.readAsDataURL(r.blob); });
    estado('Enviando…');
    const resp = await api(`/${tipo === 'os' ? 'os' : 'orcamentos'}/${doc.id}/email`, { method: 'POST', body: { destinatario: cli.email, pdf_base64: b64, nome_arquivo: r.nome } });
    estado('Enviado ✓', 'ok');
    toast(`E-mail enviado para ${resp.destinatario}`, 'ok');
  } catch (e) { erroTela(e); }
}

// pré-carrega o gerador de PDF ao abrir um documento (rápido no toque de compartilhar)
const preCarregarPDF = () => setTimeout(() => import('./pdf.js').then((m) => m.preCarregar?.()).catch(() => {}), 600);

// ---------- orçamentos ----------
async function telaOrcamentoForm(id, params) {
  let orc = null;
  if (id) {
    orc = await api(`/orcamentos/${id}`);
    if (orc.status !== 'rascunho') { location.hash = `#/orcamentos/${id}`; return; }
  }
  const itens = orc ? orc.itens.map((i) => ({ ...i })) : [];
  let alterado = false;
  const m = tela(id ? `Orçamento #${num4(orc.numero)}` : 'Novo orçamento', `
    <div class="card"><h2>Cliente e veículo</h2><div id="cv"></div></div>
    <div class="card"><h2>Peças e mão de obra</h2>
      <div id="itens"></div>
      <div class="botoes"><button type="button" class="btn azul" id="addP">${I.mais} Adicionar peça</button><button type="button" class="btn azul" id="addM">${I.mais} Adicionar mão de obra</button></div>
      <div id="tot" style="margin-top:12px"></div>
    </div>
    <div class="card"><div class="campo" style="margin:0"><label for="obs">Observações (opcional)</label>
      <textarea id="obs" maxlength="1000" placeholder="Ex.: Serviço sujeito à aprovação do cliente.">${esc(orc?.observacoes)}</textarea></div></div>
    <div class="botoes">
      <button class="btn" id="rasc">Salvar rascunho</button>
      <button class="btn primario" id="emitir">${I.ok} Salvar e emitir</button>
    </div>`, id ? `#/orcamentos/${id}` : '#/');

  const cv = blocoClienteVeiculo(m.querySelector('#cv'), {}, () => (alterado = true));
  const cid = orc?.cliente_id || Number(params.get('cliente'));
  if (cid) await cv.carregarCliente(cid, orc?.veiculo_id || Number(params.get('veiculo')) || null);

  const desenhar = () => {
    m.querySelector('#itens').innerHTML = htmlItens(itens, true);
    m.querySelector('#tot').innerHTML = htmlTotais(totalizar(itens));
  };
  m.querySelector('#itens').addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-ed]'), del = e.target.closest('[data-del]');
    if (ed) { const i = Number(ed.dataset.ed); const n = await modalItem(itens[i].tipo, itens[i]); if (n) { itens[i] = n; alterado = true; desenhar(); } }
    if (del) { const i = Number(del.dataset.del); if (await confirmar('Remover este item?', esc(itens[i].descricao), 'Remover', 'perigo')) { itens.splice(i, 1); alterado = true; desenhar(); } }
  });
  m.querySelector('#addP').onclick = async () => { const n = await modalItem('peca'); if (n) { itens.push(n); alterado = true; desenhar(); } };
  m.querySelector('#addM').onclick = async () => { const n = await modalItem('mao_obra'); if (n) { itens.push(n); alterado = true; desenhar(); } };
  m.querySelector('#obs').addEventListener('input', () => (alterado = true));
  desenhar();
  sujo = () => alterado;

  let versao = orc?.versao;
  const salvar = async (emitir) => {
    if (!cv.st.cliente) return toast('Selecione o cliente', 'erro');
    if (!cv.st.veiculo_id) return toast('Selecione o veículo', 'erro');
    if (emitir && !itens.length) return toast('Adicione pelo menos um item', 'erro');
    const body = { cliente_id: cv.st.cliente.id, veiculo_id: cv.st.veiculo_id, observacoes: m.querySelector('#obs').value, itens, versao };
    const botoes = m.querySelectorAll('#rasc, #emitir');
    botoes.forEach((b) => (b.disabled = true));
    try {
      let oid = id;
      if (id) { const r = await api(`/orcamentos/${id}`, { method: 'PUT', body }); versao = r.versao; }
      else { const r = await api('/orcamentos', { method: 'POST', body }); oid = r.id; versao = r.versao; }
      if (emitir) await api(`/orcamentos/${oid}/emitir`, { method: 'POST', body: { versao } });
      alterado = false; sujo = null;
      toast(emitir ? 'Orçamento emitido' : 'Rascunho salvo', 'ok');
      location.hash = `#/orcamentos/${oid}`;
    } catch (e) {
      botoes.forEach((b) => (b.disabled = false));
      erroTela(e);
      if (e.dados?.codigo === 'conflito' && id) setTimeout(rotear, 1500);
    }
  };
  m.querySelector('#rasc').onclick = () => salvar(false);
  m.querySelector('#emitir').onclick = () => salvar(true);
}

async function telaOrcamento(id) {
  const o = await api(`/orcamentos/${id}`);
  const ras = o.status === 'rascunho';
  const m = tela(`Orçamento #${num4(o.numero)}`, `
    <div class="card"><h2>${esc(o.dados.cliente.nome)} <span class="selo ${o.status}">${STATUS[o.status]}</span></h2>
      <dl class="dados"><dt>Veículo</dt><dd>${esc(o.dados.veiculo.modelo)} — ${esc(formatarPlaca(o.dados.veiculo.placa))}</dd>
      <dt>Telefone</dt><dd>${esc(formatarTelefone(o.dados.cliente.telefone))}</dd>
      <dt>Data</dt><dd>${data(o.emitido_em || o.criado_em)}</dd>
      ${o.os ? `<dt>OS</dt><dd><a href="#/os/${o.os.id}">OS #${num4(o.os.numero)}</a></dd>` : ''}</dl></div>
    <div class="card"><h2>Itens</h2>${htmlItens(o.itens, false)}${htmlTotais(o)}
      ${o.observacoes ? `<p style="white-space:pre-wrap;margin:12px 0 0"><b>Observações:</b> ${esc(o.observacoes)}</p>` : ''}</div>
    <div class="botoes">
      ${ras ? `<a class="btn primario inteiro" href="#/orcamentos/${id}/editar">${I.edit} Continuar editando</a>` : ''}
      ${o.status !== 'cancelado' ? `<button class="btn verde" id="zap">${I.zap} Enviar pelo WhatsApp</button><button class="btn" id="pdf">${I.pdf} Gerar PDF</button><button class="btn inteiro" id="mail">${I.mail} Enviar por e-mail</button>` : ''}
      ${o.status !== 'cancelado' && !o.os ? `<button class="btn azul inteiro" id="conv">${I.os} Converter em ordem de serviço</button>` : ''}
      <button class="btn" id="dup">Duplicar</button>
      ${o.status !== 'cancelado' && !o.os ? '<button class="btn perigo" id="canc">Cancelar orçamento</button>' : ''}
      ${!o.os ? `<button class="btn perigo inteiro" id="exc">${ras ? 'Excluir rascunho' : 'Excluir orçamento'}</button>` : ''}
      <a class="btn inteiro" href="#/">${I.casa} Voltar ao início</a>
    </div>`, '#/orcamentos');
  if (o.status !== 'cancelado') preCarregarPDF();

  const garantirEmitido = async () => {
    if (o.status !== 'rascunho') return true;
    if (!o.itens.length) { toast('Adicione itens antes de enviar', 'erro'); return false; }
    const ok = await confirmar('Emitir o orçamento?', 'Para gerar o documento, o orçamento será emitido e não poderá mais ser editado (você poderá duplicá-lo).', 'Emitir');
    if (!ok) return false;
    try {
      await api(`/orcamentos/${id}/emitir`, { method: 'POST', body: { versao: o.versao } });
      Object.assign(o, await api(`/orcamentos/${id}`));
      return true;
    } catch (e) { erroTela(e); return false; }
  };
  m.querySelector('#zap')?.addEventListener('click', async () => { if (await garantirEmitido()) { await compartilhar('orcamento', o); telaOrcamento(id); } });
  m.querySelector('#mail')?.addEventListener('click', async () => { if (await garantirEmitido()) { await enviarPorEmail('orcamento', o); if (ras) telaOrcamento(id); } });
  m.querySelector('#pdf')?.addEventListener('click', async () => { if (await garantirEmitido()) { await compartilhar('orcamento', o, true); if (ras) telaOrcamento(id); } });
  m.querySelector('#conv')?.addEventListener('click', async () => {
    if (!(await confirmar('Converter em ordem de serviço?', 'Será criada uma nova OS com o mesmo cliente, veículo e itens. O orçamento continua disponível.', 'Criar OS'))) return;
    try { const r = await api(`/orcamentos/${id}/converter`, { method: 'POST', body: { versao: o.versao } }); toast(r.ja_existia ? 'Esta OS já existia' : 'OS criada', 'ok'); location.hash = `#/os/${r.id}`; }
    catch (e) { erroTela(e); }
  });
  m.querySelector('#dup').onclick = async () => {
    try { const r = await api(`/orcamentos/${id}/duplicar`, { method: 'POST', body: {} }); toast(`Rascunho #${num4(r.numero)} criado`, 'ok'); location.hash = `#/orcamentos/${r.id}/editar`; }
    catch (e) { erroTela(e); }
  };
  m.querySelector('#canc')?.addEventListener('click', async () => {
    if (!(await confirmar('Cancelar este orçamento?', 'Ele continuará no histórico como cancelado.', 'Cancelar orçamento', 'perigo'))) return;
    try { await api(`/orcamentos/${id}/cancelar`, { method: 'POST', body: {} }); telaOrcamento(id); } catch (e) { erroTela(e); }
  });
  m.querySelector('#exc')?.addEventListener('click', async () => {
    const aviso = ras ? 'Esta ação não pode ser desfeita.'
      : `O orçamento #${num4(o.numero)} sai da lista e não pode ser recuperado.${o.status === 'emitido' ? '<br><span class="muted">Se ele já foi enviado ao cliente, prefira “Cancelar orçamento”, que mantém o registro.</span>' : ''}`;
    if (!(await confirmar(ras ? 'Excluir este rascunho?' : 'Excluir este orçamento?', aviso, 'Excluir', 'perigo'))) return;
    try { await api(`/orcamentos/${id}`, { method: 'DELETE' }); toast(ras ? 'Rascunho excluído' : 'Orçamento excluído', 'ok'); location.hash = '#/orcamentos'; } catch (e) { erroTela(e); }
  });
}

function filtrosHTML(statusOpcoes) {
  return `<div class="filtros">
    <input class="inteiro" id="q" type="search" placeholder="Buscar nº, cliente, telefone ou placa" autocomplete="off">
    ${statusOpcoes ? `<select class="inteiro" id="st">${statusOpcoes.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select>` : ''}
    <div><label for="de">De</label><input id="de" type="date"></div><div><label for="ate">Até</label><input id="ate" type="date"></div>
  </div>`;
}

async function telaOrcamentos() {
  const m = tela('Orçamentos', `
    <a class="btn primario bloco" href="#/orcamentos/novo" style="margin-bottom:14px">${I.mais} Novo orçamento</a>
    ${filtrosHTML([['', 'Todas as situações'], ['rascunho', 'Rascunhos'], ['emitido', 'Emitidos'], ['cancelado', 'Cancelados']])}
    <div class="card" id="res"></div>`);
  const g = (s) => m.querySelector(s);
  const carregar = listaPaginada(g('#res'), (p) => {
    const qs = new URLSearchParams({ pagina: p });
    if (g('#q').value.trim()) qs.set('q', g('#q').value.trim());
    if (g('#st').value) qs.set('status', g('#st').value);
    if (g('#de').value) qs.set('de', g('#de').value);
    if (g('#ate').value) qs.set('ate', g('#ate').value);
    return '/orcamentos?' + qs;
  }, (d) => `<li><a class="linha" href="#/orcamentos/${d.id}"><div class="p"><b>#${num4(d.numero)} · ${esc(d.cliente)}</b>
    <span>${data(d.criado_em)} · ${esc(d.modelo)} · ${esc(formatarPlaca(d.placa))}</span></div>
    <div class="d">${moeda(d.total)}<div><span class="selo ${d.status}">${STATUS[d.status]}</span></div></div></a></li>`, 'Nenhum orçamento encontrado.');
  g('#q').addEventListener('input', debounce(() => carregar(true)));
  ['#st', '#de', '#ate'].forEach((s) => g(s).addEventListener('change', () => carregar(true)));
  await carregar(true);
}

// ---------- ordens de serviço ----------
async function abrirNovaOS(clienteId, veiculoId) {
  if (!(await confirmar('Abrir ordem de serviço?', 'Será criada uma nova OS em andamento para este veículo.', 'Abrir OS'))) return;
  try { const r = await api('/os', { method: 'POST', body: { cliente_id: clienteId, veiculo_id: veiculoId } }); toast(`OS #${num4(r.numero)} aberta`, 'ok'); location.hash = `#/os/${r.id}`; }
  catch (e) { erroTela(e); }
}

async function telaNovaOS(params) {
  const m = tela('Nova ordem de serviço', `
    <div class="card"><h2>Cliente e veículo</h2><div id="cv"></div></div>
    <button class="btn primario bloco" id="abrir">${I.os} Abrir ordem de serviço</button>`, '#/os');
  const cv = blocoClienteVeiculo(m.querySelector('#cv'), {});
  if (params.get('cliente')) await cv.carregarCliente(Number(params.get('cliente')), Number(params.get('veiculo')) || null);
  m.querySelector('#abrir').onclick = async (e) => {
    if (!cv.st.cliente) return toast('Selecione o cliente', 'erro');
    if (!cv.st.veiculo_id) return toast('Selecione o veículo', 'erro');
    e.target.disabled = true;
    try { const r = await api('/os', { method: 'POST', body: { cliente_id: cv.st.cliente.id, veiculo_id: cv.st.veiculo_id } }); toast(`OS #${num4(r.numero)} aberta`, 'ok'); location.hash = `#/os/${r.id}`; }
    catch (err) { e.target.disabled = false; erroTela(err); }
  };
}

async function telaListaOS(params) {
  const aba = params.get('aba') === 'historico' ? 'historico' : 'abertas';
  const m = tela('Ordens de serviço', `
    <a class="btn primario bloco" href="#/os/nova" style="margin-bottom:14px">${I.mais} Nova ordem de serviço</a>
    <div class="abas"><button data-aba="abertas" class="${aba === 'abertas' ? 'on' : ''}">Em aberto</button><button data-aba="historico" class="${aba === 'historico' ? 'on' : ''}">Histórico</button></div>
    <div id="filt" ${aba === 'abertas' ? 'hidden' : ''}>${filtrosHTML([['', 'Todas'], ['aberta', 'Em andamento'], ['finalizada', 'Finalizadas'], ['a_receber', 'Finalizadas a receber'], ['recebido', 'Finalizadas recebidas'], ['cancelada', 'Canceladas']])}</div>
    <div class="card" id="res"></div>`);
  m.querySelectorAll('[data-aba]').forEach((b) => (b.onclick = () => { location.hash = `#/os?aba=${b.dataset.aba}`; }));
  const g = (s) => m.querySelector(s);
  const carregar = listaPaginada(g('#res'), (p) => {
    const qs = new URLSearchParams({ pagina: p });
    if (aba === 'abertas') qs.set('status', 'aberta');
    else {
      if (g('#q').value.trim()) qs.set('q', g('#q').value.trim());
      const st = g('#st').value;
      if (st === 'a_receber') qs.set('pagamento', 'pendente');
      else if (st === 'recebido') qs.set('pagamento', 'recebido');
      else if (st) qs.set('status', st);
      if (g('#de').value) qs.set('de', g('#de').value);
      if (g('#ate').value) qs.set('ate', g('#ate').value);
    }
    return '/os?' + qs;
  }, (d) => `<li><a class="linha" href="#/os/${d.id}"><div class="p"><b>OS #${num4(d.numero)} — ${esc(d.modelo)} — ${esc(formatarPlaca(d.placa))}</b>
    <span>Cliente: ${esc(d.cliente)}</span>
    <span>${aba === 'abertas' ? `Aberta em ${data(d.criado_em)} · atualizada ${dataHora(d.atualizado_em)}` : `Abertura ${data(d.criado_em)}${d.finalizada_em ? ' · Finalização ' + data(d.finalizada_em) : ''}`}</span></div>
    <div class="d"><span class="muted" style="font-size:.78rem;font-weight:500">${d.status === 'aberta' ? 'Total parcial' : 'Total'}</span><br>${moeda(d.total)}
    <div><span class="selo ${d.status}">${STATUS[d.status]}</span> ${seloPag(d)}</div></div></a></li>`,
  aba === 'abertas' ? 'Nenhuma OS em aberto.' : 'Nenhuma OS encontrada.');
  if (aba === 'historico') {
    g('#q').addEventListener('input', debounce(() => carregar(true)));
    ['#st', '#de', '#ate'].forEach((s) => g(s).addEventListener('change', () => carregar(true)));
  }
  await carregar(true);
}

const hojeBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()); // AAAA-MM-DD

/** Pergunta data (padrão: hoje) e forma do recebimento. Resolve {data, forma} ou null. */
function pedirDataRecebimento(descricao, total) {
  return new Promise((resolve) => {
    let res = null;
    modal(`<h3>Registrar recebimento</h3><div class="resumo" style="margin-bottom:12px">${descricao}<br>Valor: <b>${moeda(total)}</b></div>
      <form id="fm"><div class="grade2"><div class="campo"><label>Data do recebimento</label><input type="date" name="data" required max="${hojeBR()}" value="${hojeBR()}"></div>
      <div class="campo"><label>Forma de pagamento</label><select name="forma" required><option value="">Selecione…</option>${Object.entries(FORMAS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div></div>
      <div class="botoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn verde">Confirmar recebimento</button></div></form>`,
    (m, fechar, fundo) => {
      fundo.addEventListener('fechado', () => resolve(res));
      m.querySelector('#fm').onsubmit = (e) => { e.preventDefault(); res = { data: e.target.data.value, forma: e.target.forma.value }; fechar(); };
    });
  });
}

async function telaOS(id) {
  const o = await api(`/os/${id}`);
  const aberta = o.status === 'aberta';
  const cli = o.dados.cliente, vei = o.dados.veiculo;
  const m = tela(`OS #${num4(o.numero)}`, `
    <div class="card"><h2>${esc(cli.nome)} <span class="selo ${o.status}">${STATUS[o.status]}</span></h2>
      <dl class="dados">
        <dt>Telefone</dt><dd><a href="tel:+55${esc(cli.telefone)}">${esc(formatarTelefone(cli.telefone))}</a></dd>
        <dt>Veículo</dt><dd>${esc(vei.modelo)}</dd><dt>Placa</dt><dd>${esc(formatarPlaca(vei.placa))}</dd>
        <dt>Abertura</dt><dd>${dataHora(o.criado_em)}</dd>
        ${o.finalizada_em ? `<dt>Finalização</dt><dd>${dataHora(o.finalizada_em)}</dd>` : ''}
        ${o.cancelada_em ? `<dt>Cancelamento</dt><dd>${dataHora(o.cancelada_em)}</dd>` : ''}
        ${o.orcamento ? `<dt>Origem</dt><dd><a href="#/orcamentos/${o.orcamento.id}">Orçamento #${num4(o.orcamento.numero)}</a></dd>` : ''}
      </dl></div>
    <div class="card"><h2>Lançamentos</h2>
      ${htmlItens(o.itens, aberta)}
      ${aberta ? `<div class="botoes" style="margin-top:6px"><button class="btn azul" id="addP">${I.mais} Adicionar peça</button><button class="btn azul" id="addM">${I.mais} Adicionar mão de obra</button></div>` : ''}
      <div style="margin-top:12px">${htmlTotais(o)}</div></div>
    <div class="card"><h2>Observações ${aberta ? `<button class="btn peq" id="obs">${I.edit} Editar</button>` : ''}</h2>
      <p style="white-space:pre-wrap;margin:0" class="${o.observacoes ? '' : 'muted'}">${o.observacoes ? esc(o.observacoes) : 'Nenhuma observação.'}</p></div>
    <div class="card"><h2>Fotos ${o.status !== 'cancelada' ? `<button class="btn peq" id="addfoto">${I.camera} Adicionar</button>` : ''}</h2>
      ${(o.fotos || []).length ? `<div class="fotos">${o.fotos.map((f) => `<button type="button" class="foto" data-foto="${f.id}"><img src="/api/fotos/${f.id}" alt="Foto da OS" loading="lazy"></button>`).join('')}</div>`
        : '<p class="muted" style="margin:0">Nenhuma foto.</p>'}
      <input type="file" id="arqfoto" accept="image/*" hidden></div>
    ${o.status === 'finalizada' && o.financeiro ? htmlPagamentoOS(o) : ''}
    ${o.status === 'cancelada' ? '<div class="aviso amarelo">OS cancelada: não entra nos relatórios nem nas cobranças.</div>' : ''}
    <div id="pixBox"></div>
    <div class="botoes">
      ${aberta ? `<button class="btn verde inteiro" id="fin">${I.ok} Finalizar ordem de serviço</button>` : ''}
      ${o.status !== 'cancelada' ? `<button class="btn verde" id="zap">${I.zap} Enviar pelo WhatsApp</button><button class="btn" id="pdf">${I.pdf} Gerar PDF</button><button class="btn inteiro" id="mail">${I.mail} Enviar por e-mail</button>` : ''}
      ${aberta && o.itens.length ? '<button class="btn perigo inteiro" id="canc">Cancelar OS</button>' : ''}
      ${o.status === 'finalizada' && !o.pago_centavos && eu?.perfil === 'admin' ? '<button class="btn perigo inteiro" id="reab">Reabrir OS (administrador)</button>' : ''}
      <a class="btn inteiro" href="#/os">Ver outras OS em aberto</a>
      ${o.pode_excluir ? '<button class="btn perigo inteiro" id="excos">Excluir OS</button>' : ''}
      <a class="btn inteiro" href="#/">${I.casa} Voltar ao início</a>
    </div>`, '#/os');
  preCarregarPDF();
  let versao = o.versao;

  const recarregar = () => telaOS(id).catch(erroTela);
  const falhaOS = (e) => { erroTela(e); if (e.dados?.codigo === 'conflito' || e.status === 400) setTimeout(recarregar, 1200); };
  if (aberta) {
    m.querySelector('#addP').onclick = async () => {
      const it = await modalItem('peca'); if (!it) return;
      try { await api(`/os/${id}/itens`, { method: 'POST', body: { versao, item: it } }); toast('Peça lançada', 'ok'); recarregar(); } catch (e) { falhaOS(e); }
    };
    m.querySelector('#addM').onclick = async () => {
      const it = await modalItem('mao_obra', null, { padraoModo: 'hora' }); if (!it) return;
      try { await api(`/os/${id}/itens`, { method: 'POST', body: { versao, item: it } }); toast('Mão de obra lançada', 'ok'); recarregar(); } catch (e) { falhaOS(e); }
    };
    m.addEventListener('click', async (e) => {
      const ed = e.target.closest('[data-ed]'), del = e.target.closest('[data-del]');
      if (ed) {
        const it = o.itens[Number(ed.dataset.ed)];
        const n = await modalItem(it.tipo, it); if (!n) return;
        try { await api(`/os/${id}/itens/${it.id}`, { method: 'PUT', body: { versao, item: n } }); toast('Lançamento alterado', 'ok'); recarregar(); } catch (er) { falhaOS(er); }
      }
      if (del) {
        const it = o.itens[Number(del.dataset.del)];
        if (!(await confirmar('Remover este lançamento?', `${esc(it.descricao)} — ${moeda(it.total_centavos)}<br><span class="muted">A remoção fica registrada no histórico.</span>`, 'Remover', 'perigo'))) return;
        try { await api(`/os/${id}/itens/${it.id}?versao=${versao}`, { method: 'DELETE' }); toast('Lançamento removido', 'ok'); recarregar(); } catch (er) { falhaOS(er); }
      }
    });
    m.querySelector('#obs').onclick = () => modal(`<h3>Observações</h3><form id="fm"><div class="campo"><textarea name="obs" maxlength="1000" rows="5">${esc(o.observacoes)}</textarea></div>
      <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div></form>`,
    (mm, fechar) => {
      mm.querySelector('#fm').onsubmit = async (e) => {
        e.preventDefault();
        try { await api(`/os/${id}`, { method: 'PUT', body: { versao, observacoes: e.target.obs.value } }); fechar(); recarregar(); } catch (er) { fechar(); falhaOS(er); }
      };
    });
    m.querySelector('#fin').onclick = async () => {
      if (!o.itens.length) return toast('Adicione pelo menos um lançamento antes de finalizar', 'erro');
      const pecas = o.itens.filter((i) => i.tipo === 'peca'), mao = o.itens.filter((i) => i.tipo === 'mao_obra');
      const lista = (arr) => arr.map((i) => `<li>${esc(i.descricao)} — ${moeda(i.total_centavos)}</li>`).join('') || '<li class="muted">nenhum</li>';
      const ok = await confirmar('Finalizar ordem de serviço?', `
        <dl class="dados" style="margin-bottom:10px"><dt>Cliente</dt><dd>${esc(cli.nome)}</dd><dt>Veículo</dt><dd>${esc(vei.modelo)} — ${esc(formatarPlaca(vei.placa))}</dd></dl>
        <b>Peças</b><ul style="margin:4px 0 8px;padding-left:18px">${lista(pecas)}</ul>
        <b>Serviços</b><ul style="margin:4px 0 8px;padding-left:18px">${lista(mao)}</ul>
        ${htmlTotais(o)}
        <p class="muted" style="margin:10px 0 0">Depois de finalizada, a OS não pode mais ser alterada.</p>`, 'Confirmar finalização', 'verde');
      if (!ok) return;
      try { await api(`/os/${id}/finalizar`, { method: 'POST', body: { versao } }); toast('OS finalizada', 'ok'); recarregar(); } catch (e) { falhaOS(e); }
    };
  }
  m.querySelector('#zap')?.addEventListener('click', () => compartilhar('os', o));
  m.querySelector('#addfoto')?.addEventListener('click', () => m.querySelector('#arqfoto').click());
  m.querySelector('#arqfoto')?.addEventListener('change', async (e) => {
    const arq = e.target.files?.[0];
    e.target.value = '';
    if (!arq) return;
    try {
      estado('Preparando foto…');
      const { blob, w, h } = await reduzirFoto(arq);
      estado('Enviando foto…');
      const r = await fetch(`/api/os/${id}/fotos?w=${w}&h=${h}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'image/jpeg', 'x-app': 'oficina' }, body: blob });
      if (!r.ok) { let d = {}; try { d = await r.json(); } catch { /* sem corpo */ } throw new ApiErro(r.status, d); }
      estado('Foto salva ✓', 'ok');
      telaOS(id);
    } catch (err) { erroTela(err.message && !(err instanceof ApiErro) ? new ApiErro(0, { erro: 'Não foi possível ler essa foto. Tente outra.' }) : err); }
  });
  m.querySelectorAll('[data-foto]').forEach((b) => (b.onclick = () => {
    const fid = Number(b.dataset.foto);
    modal(`<div class="foto-grande"><img src="/api/fotos/${fid}" alt="Foto da OS"></div>
      <div class="botoes"><button class="btn perigo" id="excfoto">${I.lixo} Excluir</button><button class="btn" data-fechar>Fechar</button></div>`, (mm, fechar) => {
      mm.querySelector('#excfoto').onclick = async () => {
        fechar();
        if (!(await confirmar('Excluir esta foto?', 'Ela sai da OS e não pode ser recuperada.', 'Excluir', 'perigo'))) return;
        try { await api(`/fotos/${fid}`, { method: 'DELETE' }); toast('Foto excluída', 'ok'); telaOS(id); } catch (err) { erroTela(err); }
      };
    });
  }));
  m.querySelector('#excos')?.addEventListener('click', async () => {
    const extra = o.status === 'finalizada' ? '<br><span class="muted">Ela também sai dos relatórios.</span>' : '';
    if (!(await confirmar('Excluir esta OS?', `OS #${num4(o.numero)} de ${esc(o.dados.cliente.nome)} será apagada e não pode ser recuperada.${extra}`, 'Excluir', 'perigo'))) return;
    try { await api(`/os/${id}`, { method: 'DELETE' }); toast('OS excluída', 'ok'); location.hash = '#/os'; } catch (e) { erroTela(e); }
  });
  m.querySelector('#mail')?.addEventListener('click', () => enviarPorEmail('os', o));
  m.querySelector('#pdf')?.addEventListener('click', () => compartilhar('os', o, true));
  ligarEstornos(m, recarregar);
  m.querySelector('#canc')?.addEventListener('click', () => modal(`<h3>Cancelar esta OS?</h3>
    <p class="muted">Use quando o serviço não for realizado. A OS fica no histórico como cancelada e não entra nos relatórios.</p>
    <form id="fm"><div class="campo"><label>Motivo *</label><textarea name="motivo" required maxlength="500" placeholder="Ex.: cliente desistiu do serviço"></textarea></div>
    <div class="botoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn perigo">Cancelar OS</button></div></form>`,
  (mm, fechar) => {
    mm.querySelector('#fm').onsubmit = async (e) => {
      e.preventDefault();
      try { await api(`/os/${id}/cancelar`, { method: 'POST', body: { versao, motivo: e.target.motivo.value } }); fechar(); toast('OS cancelada', 'ok'); recarregar(); } catch (er) { fechar(); falhaOS(er); }
    };
  }));
  m.querySelector('#reab')?.addEventListener('click', () => modal(`<h3>Reabrir OS finalizada</h3>
    <p class="muted">Correção excepcional. Os dados da finalização ficam guardados no histórico.</p>
    <form id="fm"><div class="campo"><label>Motivo *</label><textarea name="motivo" required maxlength="500"></textarea></div>
    <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn perigo">Reabrir</button></div></form>`,
  (mm, fechar) => {
    mm.querySelector('#fm').onsubmit = async (e) => {
      e.preventDefault();
      try { await api(`/admin/os/${id}/reabrir`, { method: 'POST', body: { motivo: e.target.motivo.value } }); fechar(); toast('OS reaberta', 'ok'); recarregar(); } catch (er) { erroTela(er); }
    };
  }));

  // Pix na OS finalizada
  if (!aberta && o.dados.pix && o.total > 0) {
    try {
      const { gerarPix, svgQR } = await import('./pix.js');
      const codigo = gerarPix({ ...o.dados.pix, valorCentavos: o.total, txid: `OS${num4(o.numero)}` });
      m.querySelector('#pixBox').innerHTML = `<div class="card pix"><h2>Pagamento via Pix</h2>${await svgQR(codigo)}
        <p style="margin:0 0 8px"><b>${moeda(o.total)}</b> · ${esc(o.dados.pix.nome)}</p>
        <textarea readonly id="cc">${esc(codigo)}</textarea>
        <button class="btn bloco" id="copiar" style="margin-top:8px">Copiar código Pix</button></div>`;
      m.querySelector('#copiar').onclick = async () => {
        try { await navigator.clipboard.writeText(codigo); toast('Código copiado', 'ok'); }
        catch { const t = m.querySelector('#cc'); t.select(); document.execCommand('copy'); toast('Código copiado', 'ok'); }
      };
    } catch (e) { m.querySelector('#pixBox').innerHTML = `<div class="aviso amarelo">Pix: ${esc(e.message)}</div>`; }
  }
}

// ---------- catálogo ----------
async function telaCatalogo(params) {
  const tipo = params.get('tipo') === 'servico' ? 'servico' : 'peca';
  const lista = await api(`/catalogo?tipo=${tipo}`);
  const m = tela('Peças e serviços', `
    <div class="abas"><button data-t="peca" class="${tipo === 'peca' ? 'on' : ''}">Peças</button><button data-t="servico" class="${tipo === 'servico' ? 'on' : ''}">Serviços</button></div>
    <button class="btn primario bloco" id="novo" style="margin-bottom:14px">${I.mais} Cadastrar ${tipo === 'peca' ? 'peça' : 'serviço'}</button>
    <div class="campo"><input id="q" type="search" placeholder="Pesquisar" autocomplete="off"></div>
    <div class="card"><ul class="lista" id="res"></ul></div>
`);
  const desenhar = () => {
    const q = m.querySelector('#q').value.trim().toLowerCase();
    const f = lista.filter((c) => !q || c.descricao.toLowerCase().includes(q));
    m.querySelector('#res').innerHTML = f.length ? f.map((c) => `<li><button class="linha" data-id="${c.id}"><div class="p"><b>${esc(c.descricao)}</b></div>
      <div class="d">${c.valor_centavos !== null ? moeda(c.valor_centavos) : '<span class="muted">sem valor</span>'}</div><span class="seta">›</span></button></li>`).join('')
      : `<li class="vazio">${q ? 'Nada encontrado.' : 'Nenhum item cadastrado.'}</li>`;
  };
  m.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => (location.hash = `#/catalogo?tipo=${b.dataset.t}`)));
  m.querySelector('#q').addEventListener('input', desenhar);
  const editar = (c) => modal(`<h3>${c ? 'Editar' : 'Cadastrar'} ${tipo === 'peca' ? 'peça' : 'serviço'}</h3><form id="fm">
      <div class="campo"><label>Descrição *</label><input name="descricao" required maxlength="200" value="${esc(c?.descricao)}"></div>
      <div class="campo"><label>Valor padrão (R$)${tipo === 'peca' ? ' *' : ' — opcional'}</label><input name="valor" inputmode="decimal" placeholder="0,00" value="${c ? centavosParaTexto(c.valor_centavos) : ''}" ${tipo === 'peca' ? 'required' : ''}></div>
      <div class="botoes">${c ? '<button type="button" class="btn perigo" id="rm">Remover</button>' : '<button type="button" class="btn" data-fechar>Cancelar</button>'}<button class="btn primario">Salvar</button></div></form>`,
  (mm, fechar) => {
    mm.querySelector('#fm').onsubmit = async (e) => {
      e.preventDefault();
      const d = form(e.target);
      if (d.valor && paraCentavos(d.valor) === null) return toast('Valor inválido', 'erro');
      try { await api(c ? `/catalogo/${c.id}` : '/catalogo', { method: c ? 'PUT' : 'POST', body: { ...d, tipo } }); fechar(); toast('Salvo', 'ok'); telaCatalogo(params); }
      catch (er) { erroTela(er); }
    };
    mm.querySelector('#rm')?.addEventListener('click', async () => {
      fechar();
      if (!(await confirmar('Remover do cadastro?', 'Orçamentos e OS já feitos não são alterados.', 'Remover', 'perigo'))) return;
      try { await api(`/catalogo/${c.id}`, { method: 'DELETE' }); toast('Removido', 'ok'); telaCatalogo(params); } catch (er) { erroTela(er); }
    });
  });
  m.querySelector('#novo').onclick = () => editar(null);
  m.querySelector('#res').addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) editar(lista.find((c) => c.id === Number(b.dataset.id))); });
  desenhar();
}

// ---------- configurações ----------
async function telaConfig() {
  const c = await api('/config');
  cacheConfig = c;
  const m = tela('Configurações', `
    <form id="f">
      <div class="card"><h2>Dados da oficina</h2>
        <div class="campo"><label>Nome da oficina *</label><input name="oficina_nome" required maxlength="80" value="${esc(c.oficina_nome)}"></div>
        <div class="campo"><label>Nome do responsável</label><input name="oficina_responsavel" maxlength="80" value="${esc(c.oficina_responsavel)}"></div>
        <div class="campo"><label>Endereço</label><input name="oficina_endereco" maxlength="160" value="${esc(c.oficina_endereco)}"></div>
        <div class="campo"><label>Telefone / WhatsApp</label><input name="oficina_telefone" type="tel" inputmode="tel" value="${esc(c.oficina_telefone ? formatarTelefone(c.oficina_telefone) : '')}"></div>
        <div class="campo"><label>CPF/CNPJ (opcional)</label><input name="oficina_documento" inputmode="numeric" value="${esc(c.oficina_documento)}"></div>
      </div>
      <div class="card"><h2>Mão de obra</h2>
        <div class="campo"><label>Valor padrão da hora (R$) *</label><input name="valor_hora" inputmode="decimal" required value="${centavosParaTexto(c.valor_hora_centavos ?? 0)}"></div>
      </div>
      <div class="card"><h2>Pix</h2>
        <div class="campo"><label>Tipo de chave</label><select name="pix_tipo">${Object.entries(PIX_TIPOS).map(([k, v]) => `<option value="${k}" ${c.pix_tipo === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="campo"><label>Chave Pix</label><input name="pix_chave" maxlength="100" autocapitalize="none" value="${esc(c.pix_chave)}"></div>
        <div class="campo"><label>Nome do titular</label><input name="pix_nome" maxlength="60" value="${esc(c.pix_nome)}"><div class="ajuda">Até 25 letras, sem acentos (ajustado automaticamente).</div></div>
        <div class="campo"><label>Cidade do titular</label><input name="pix_cidade" maxlength="40" value="${esc(c.pix_cidade)}"><div class="ajuda">Até 15 letras.</div></div>
      </div>
      <button class="btn primario bloco">Salvar configurações</button>
    </form>
    <form id="fs" class="card" style="margin-top:14px"><h2>Segurança</h2>
      <div class="campo"><label>Senha atual</label><input name="atual" type="password" required autocomplete="current-password"></div>
      <div class="campo"><label>Nova senha</label><input name="nova" type="password" required minlength="8" autocomplete="new-password"><div class="ajuda">Mínimo de 8 caracteres.</div></div>
      <button class="btn bloco">Alterar senha</button>
    </form>`);
  m.querySelector('#f').onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/config', { method: 'PUT', body: form(e.target) }); cacheConfig = null; toast('Configurações salvas', 'ok'); if (r.config) telaConfig(); }
    catch (er) { erroTela(er); }
  };
  m.querySelector('#fs').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/senha', { method: 'POST', body: form(e.target) }); e.target.reset(); toast('Senha alterada', 'ok'); } catch (er) { erroTela(er); }
  };
}

// ---------- administração BRAWIX ----------
async function telaAdmin() {
  if (eu?.perfil !== 'admin') { location.hash = '#/'; return; }
  const [usuarios, est, hist] = await Promise.all([api('/admin/usuarios'), api('/admin/estatisticas'), api('/admin/historico')]);
  const of = usuarios.find((u) => u.perfil === 'oficina');
  const m = tela('Administração BRAWIX', `
    <div class="card"><h2>Acesso do mecânico</h2>
      ${of ? `<dl class="dados"><dt>Nome</dt><dd>${esc(of.nome)}</dd><dt>Usuário</dt><dd>${esc(of.login)}</dd><dt>E-mail</dt><dd>${esc(of.email || '—')}</dd>
        <dt>Situação</dt><dd>${of.ativo ? 'Ativo' : 'Bloqueado'}</dd><dt>Último acesso</dt><dd>${of.ultimo_login ? dataHora(of.ultimo_login) : '—'}</dd></dl>
        <button class="btn bloco" id="edUser" style="margin-top:12px">Editar / redefinir senha</button>`
      : `<p class="muted">Ainda não existe usuário da oficina.</p><button class="btn primario bloco" id="novoUser">Criar acesso do mecânico</button>`}
    </div>
    <div class="card"><h2>Uso do banco</h2><dl class="dados">${Object.entries(est).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl></div>
    <div class="card"><h2>Histórico de alterações</h2><ul class="lista">${hist.itens.map((h) => `<li><div class="linha" style="cursor:default"><div class="p">
      <b>${esc(h.entidade)} ${h.entidade_id ?? ''} · ${esc(h.acao)}</b><span>${dataHora(h.criado_em)} · ${esc(h.usuario || '')}</span></div></div></li>`).join('') || '<li class="vazio">Sem registros.</li>'}</ul></div>`);
  const editar = (u) => modal(`<h3>${u ? 'Editar acesso' : 'Criar acesso do mecânico'}</h3><form id="fm">
      <div class="campo"><label>Nome *</label><input name="nome" required value="${esc(u?.nome)}"></div>
      <div class="campo"><label>Usuário *</label><input name="login" required autocapitalize="none" value="${esc(u?.login)}"></div>
      <div class="campo"><label>E-mail (opcional, também serve para login)</label><input name="email" type="email" value="${esc(u?.email)}"></div>
      <div class="campo"><label>${u ? 'Nova senha (deixe em branco para manter)' : 'Senha *'}</label><input name="senha" type="password" ${u ? '' : 'required'} minlength="8" autocomplete="new-password"></div>
      ${u ? `<div class="campo"><label><input type="checkbox" name="ativo" ${u.ativo ? 'checked' : ''} style="width:auto;min-height:0;margin-right:8px">Acesso ativo</label></div>` : ''}
      <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div></form>`,
  (mm, fechar) => {
    mm.querySelector('#fm').onsubmit = async (e) => {
      e.preventDefault();
      const d = form(e.target);
      if (u) d.ativo = e.target.ativo.checked;
      try { await api(u ? `/admin/usuarios/${u.id}` : '/admin/usuarios', { method: u ? 'PUT' : 'POST', body: d }); fechar(); toast('Acesso salvo', 'ok'); telaAdmin(); }
      catch (er) { erroTela(er); }
    };
  });
  m.querySelector('#edUser')?.addEventListener('click', () => editar(of));
  m.querySelector('#novoUser')?.addEventListener('click', () => editar(null));
}


// ---------- financeiro: recebimentos, créditos e movimentações ----------
function htmlFinanceiroCliente(c, f) {
  const cr = f.credito;
  const podeUsar = cr.disponivel > 0 && f.a_receber.length;
  const linhaOS = (o, aberta) => `<li><a class="linha" href="#/os/${o.id}"><div class="p"><b>OS #${num4(o.numero)} — ${esc(o.modelo)}</b>
    <span>${esc(formatarPlaca(o.placa))} · ${aberta ? 'aberta em ' + data(o.criado_em) : 'finalizada em ' + data(o.finalizada_em)}</span>
    ${aberta ? '' : `<span>Total ${moeda(o.total)} · pago ${moeda(o.pago_centavos)}</span>`}</div>
    <div class="d">${aberta ? `<span class="muted" style="font-size:.78rem;font-weight:500">parcial</span><br>${moeda(o.total)}<div><span class="selo aberta">Em andamento</span></div>`
      : `<span class="muted" style="font-size:.78rem;font-weight:500">saldo</span><br>${moeda(o.saldo)}<div>${seloSit(o.pago_centavos > 0 ? 'parcial' : 'pendente')}</div>`}</div></a></li>`;
  return `<div class="card"><h2>Financeiro</h2>
    <div class="resumo-grade">
      <div class="amarelo"><span>Pendente de pagamento</span><b>${moeda(f.pendente.total)}</b></div>
      <div class="verde"><span>Crédito disponível</span><b>${moeda(cr.disponivel)}</b></div>
    </div>
    <div class="totais" style="margin-top:8px"><div><span>Adiantamentos recebidos</span><span>${moeda(cr.recebido)}</span></div>
      <div><span>Adiantamentos utilizados</span><span>${moeda(cr.utilizado)}</span></div></div>
    <div class="botoes" style="margin-top:12px">
      <a class="btn verde" href="#/recebimentos/novo?cliente=${c.id}&tipo=recebimento&volta=${encodeURIComponent('/clientes/' + c.id)}">${I.dinheiro} Registrar recebimento</a>
      <a class="btn" href="#/recebimentos/novo?cliente=${c.id}&tipo=adiantamento&volta=${encodeURIComponent('/clientes/' + c.id)}">Registrar adiantamento</a>
      ${podeUsar ? `<a class="btn azul inteiro" href="#/recebimentos/novo?cliente=${c.id}&tipo=uso_credito&volta=${encodeURIComponent('/clientes/' + c.id)}">Usar crédito em OS (${moeda(cr.disponivel)})</a>` : ''}
    </div>
    ${f.a_receber.length ? `<div class="grupo" style="margin-top:14px">OS finalizadas com saldo a receber</div><ul class="lista">${f.a_receber.map((o) => linhaOS(o, false)).join('')}</ul>` : ''}
    ${f.em_andamento.length ? `<div class="grupo" style="margin-top:14px">OS em andamento</div><ul class="lista">${f.em_andamento.map((o) => linhaOS(o, true)).join('')}</ul>` : ''}
  </div>`;
}

function descMov(mv) {
  const os = (mv.alocacoes || []).map((a) => `<a href="#/os/${a.os_id}">OS #${num4(a.numero)}</a> ${moeda(a.valor)}`).join(' · ');
  const partes = [mv.forma ? FORMAS[mv.forma] : null, mv.descricao ? esc(mv.descricao) : null].filter(Boolean).join(' · ');
  return [partes, os].filter(Boolean).join('<br>');
}

/** Histórico cronológico de movimentações do cliente, com estorno. */
function htmlMovimentos(lista) {
  return `<div class="card"><h2>Movimentações <small class="muted">ordem cronológica</small></h2>
    ${lista.length ? `<ul class="lista mov">${lista.map((mv) => {
      const entrada = mv.tipo === 'recebimento' || mv.tipo === 'adiantamento';
      return `<li class="${mv.estornado ? 'estornado' : ''}"><div class="linha" style="cursor:default"><div class="p">
        <b>${dataLocal(mv.data)} · ${TIPOS_MOV[mv.tipo]}${mv.tipo === 'uso_credito' ? ' <span class="muted" style="font-weight:500">(não é dinheiro novo)</span>' : ''}</b>
        <span>${descMov(mv)}</span>
        ${mv.estornado ? `<span class="txt-estorno">Estornado em ${dataLocal(mv.estorno_data)}${mv.estorno_motivo ? ': ' + esc(mv.estorno_motivo) : ''}</span>` : ''}</div>
        <div class="d"><span class="${mv.tipo === 'estorno' ? 'muted' : entrada ? 'valor-entrada' : 'valor-credito'}">${mv.tipo === 'estorno' ? '' : entrada ? '+ ' : ''}${moeda(mv.valor_centavos)}</span>
        ${!mv.estornado && mv.tipo !== 'estorno' ? `<div><button class="btn peq discreto" data-estornar="${mv.id}" data-desc="${esc(TIPOS_MOV[mv.tipo] + ' de ' + moeda(mv.valor_centavos) + ' em ' + dataLocal(mv.data))}">Estornar</button></div>` : ''}
        </div></div></li>`;
    }).join('')}</ul>` : '<div class="vazio">Nenhuma movimentação ainda.</div>'}
  </div>`;
}

function ligarEstornos(raiz, aoTerminar) {
  raiz.addEventListener('click', (e) => {
    const b = e.target.closest('[data-estornar]');
    if (!b) return;
    modal(`<h3>Estornar movimentação?</h3><p>${b.dataset.desc}</p>
      <p class="muted">O lançamento original continua no histórico, marcado como estornado. Se precisar, faça um novo lançamento com o valor correto.</p>
      <form id="fm"><div class="campo"><label>Motivo do estorno *</label><textarea name="motivo" required maxlength="300" placeholder="Ex.: valor digitado errado"></textarea></div>
      <div class="botoes"><button type="button" class="btn" data-fechar>Voltar</button><button class="btn perigo">Estornar</button></div></form>`,
    (m, fechar) => {
      m.querySelector('#fm').onsubmit = async (ev) => {
        ev.preventDefault();
        try { await api(`/movimentos/${b.dataset.estornar}/estornar`, { method: 'POST', body: { motivo: ev.target.motivo.value } }); fechar(); toast('Movimentação estornada', 'ok'); aoTerminar(); }
        catch (er) { fechar(); erroTela(er); }
      };
    });
  });
}

function htmlPagamentoOS(o) {
  const f = o.financeiro;
  const volta = encodeURIComponent('/os/' + o.id);
  return `<div class="card"><h2>Pagamento ${seloSit(f.situacao)}</h2>
    <div class="totais"><div><span>Valor da OS</span><span>${moeda(o.total)}</span></div>
      <div><span>Pago (recebimentos e créditos)</span><span>${moeda(f.pago)}</span></div>
      <div class="g"><span>Saldo pendente</span><span>${moeda(f.saldo)}</span></div></div>
    ${f.movimentos.length ? `<div class="grupo" style="margin-top:12px">Pagamentos desta OS</div><ul class="lista mov">${f.movimentos.map((mv) => `<li class="${mv.estornado ? 'estornado' : ''}">
      <div class="linha" style="cursor:default"><div class="p"><b>${dataLocal(mv.data)} · ${TIPOS_MOV[mv.tipo]}</b>
      <span>${[mv.forma ? FORMAS[mv.forma] : null, mv.descricao ? esc(mv.descricao) : null, mv.qtd_os > 1 ? `parte de ${moeda(mv.valor_movimento)} (${mv.qtd_os} OS)` : null].filter(Boolean).join(' · ')}</span>
      ${mv.estornado ? '<span class="txt-estorno">Estornado</span>' : ''}</div>
      <div class="d">${moeda(mv.valor_aplicado)}${!mv.estornado ? `<div><button class="btn peq discreto" data-estornar="${mv.id}" data-desc="${esc(TIPOS_MOV[mv.tipo] + ' de ' + moeda(mv.valor_movimento) + ' em ' + dataLocal(mv.data) + (mv.qtd_os > 1 ? ' — atenção: este lançamento também pagou outras OS, todas serão afetadas' : ''))}">Estornar</button></div>` : ''}</div></div></li>`).join('')}</ul>` : ''}
    ${f.saldo > 0 ? `<div class="botoes" style="margin-top:12px">
      <a class="btn verde inteiro" href="#/recebimentos/novo?cliente=${o.cliente_id}&tipo=recebimento&os=${o.id}&volta=${volta}">${I.dinheiro} Registrar pagamento</a>
      ${f.credito_cliente > 0 ? `<a class="btn azul inteiro" href="#/recebimentos/novo?cliente=${o.cliente_id}&tipo=uso_credito&os=${o.id}&volta=${volta}">Usar crédito do cliente (${moeda(f.credito_cliente)} disponível)</a>` : ''}
    </div>` : '<p class="muted" style="margin:10px 0 0">OS quitada.</p>'}
  </div>`;
}

/** Formulário único: pagamento de OS (integral, parcial ou várias), adiantamento ou uso de crédito. */
async function telaNovoMovimento(params) {
  const volta = params.get('volta');
  const st = { cliente: null, fin: null, tipo: params.get('tipo') || 'recebimento', chave: novaChave(), aloc: new Map(), manual: false };
  const osInicial = Number(params.get('os')) || null;
  const m = tela('Registrar recebimento', `
    <form id="f" autocomplete="off">
      <div class="card">
        <div class="campo"><label>Cliente *</label><button type="button" class="escolha vazio-sel" id="selCli"><span>Toque para selecionar</span><span class="seta">›</span></button></div>
        <div class="campo"><label>O que está registrando?</label>
          <div class="alternar tres" id="tipos">
            <button type="button" data-t="recebimento">Pagamento de OS</button>
            <button type="button" data-t="adiantamento">Adiantamento</button>
            <button type="button" data-t="uso_credito">Usar crédito</button>
          </div><p class="ajuda" id="ajudaTipo" hidden></p></div>
        <div class="grade2">
          <div class="campo"><label for="valor" id="lValor">Valor recebido (R$) *</label><input id="valor" inputmode="decimal" placeholder="0,00" required></div>
          <div class="campo"><label for="data">Data</label><input id="data" type="date" max="${hojeBR()}" value="${hojeBR()}" required></div>
        </div>
        <div class="campo" id="cForma"><label for="forma">Forma de pagamento *</label><select id="forma">
          <option value="">Selecione…</option>${Object.entries(FORMAS).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div>
        <div class="campo" style="margin-bottom:0"><label for="desc">Observação (opcional)</label><input id="desc" maxlength="300" placeholder="Ex.: pagamento da semana"></div>
      </div>
      <div class="card" id="cOS"></div>
      <div class="card" id="resumo"></div>
      <button class="btn verde bloco" id="salvar">${I.ok} Registrar</button>
    </form>`, volta ? '#' + volta : '#/recebimentos');
  const g = (x) => m.querySelector(x);
  const valor = () => paraCentavos(g('#valor').value) || 0;

  const desenharTipo = () => {
    m.querySelectorAll('[data-t]').forEach((b) => {
      b.classList.toggle('on', b.dataset.t === st.tipo);
      if (b.dataset.t === 'uso_credito') b.hidden = !(st.fin && st.fin.credito.disponivel > 0);
    });
    g('#ajudaTipo').textContent = st.tipo === 'adiantamento'
      ? 'Dinheiro recebido antes do serviço. Vira crédito do cliente para usar em OS futuras.'
      : st.tipo === 'uso_credito' ? 'Abate o valor de OS usando o crédito que o cliente já pagou antes. Não é dinheiro novo.'
        : 'Pagamento integral ou parcial de uma ou mais OS finalizadas.';
    g('#lValor').textContent = st.tipo === 'uso_credito' ? 'Crédito a utilizar (R$) *' : 'Valor recebido (R$) *';
    g('#cForma').hidden = st.tipo === 'uso_credito';
    g('#salvar').innerHTML = `${I.ok} ${st.tipo === 'adiantamento' ? 'Registrar adiantamento' : st.tipo === 'uso_credito' ? 'Usar crédito' : 'Registrar recebimento'}`;
  };

  /** distribui o valor nas OS marcadas, da mais antiga para a mais nova */
  const distribuir = () => {
    if (!st.fin) return;
    let resto = valor();
    for (const o of st.fin.a_receber) {
      if (!st.aloc.has(o.id)) continue;
      const v = Math.min(resto, o.saldo);
      st.aloc.set(o.id, v); resto -= v;
    }
  };

  const desenharOS = () => {
    const box = g('#cOS');
    if (!st.cliente) { box.innerHTML = '<div class="vazio">Selecione o cliente.</div>'; return; }
    if (st.tipo === 'adiantamento') {
      box.innerHTML = `<h2>Crédito do cliente</h2><p style="margin:0">Crédito atual: <b>${moeda(st.fin.credito.disponivel)}</b>. Este adiantamento será somado ao crédito.</p>`;
      return;
    }
    if (!st.fin.a_receber.length) {
      box.innerHTML = `<h2>OS a receber</h2><div class="vazio">Este cliente não tem OS finalizadas com saldo. ${st.tipo === 'recebimento' ? 'Se o cliente está pagando antes do serviço, registre como <b>Adiantamento</b>.' : ''}</div>`;
      return;
    }
    box.innerHTML = `<h2>OS a receber <button type="button" class="btn peq" id="auto">Distribuir automaticamente</button></h2>
      ${st.tipo === 'uso_credito' ? `<p class="ajuda" style="margin-top:0">Crédito disponível: <b>${moeda(st.fin.credito.disponivel)}</b></p>` : ''}
      <ul class="lista">${st.fin.a_receber.map((o) => `<li class="linha-rel">
        <label class="marca"><input type="checkbox" data-os="${o.id}" ${st.aloc.has(o.id) ? 'checked' : ''}></label>
        <div class="linha" style="cursor:default"><div class="p"><b>OS #${num4(o.numero)} — ${esc(o.modelo)}</b>
          <span>Total ${moeda(o.total)} · saldo <b>${moeda(o.saldo)}</b></span></div>
          <div class="d"><input class="valor-os" data-v="${o.id}" inputmode="decimal" value="${st.aloc.has(o.id) ? centavosParaTexto(st.aloc.get(o.id)) : ''}" ${st.aloc.has(o.id) ? '' : 'disabled'} aria-label="Valor aplicado na OS ${o.numero}"></div></div></li>`).join('')}</ul>`;
    box.querySelector('#auto').onclick = () => {
      if (!st.aloc.size) st.fin.a_receber.forEach((o) => st.aloc.set(o.id, 0));
      st.manual = false; distribuir(); desenharOS(); desenharResumo();
    };
  };

  const somaAloc = () => [...st.aloc.values()].reduce((a, b) => a + (b || 0), 0);
  const desenharResumo = () => {
    const box = g('#resumo');
    if (!st.cliente) { box.hidden = true; return; }
    box.hidden = false;
    const v = valor();
    if (st.tipo === 'adiantamento') {
      box.innerHTML = `<div class="totais"><div class="g"><span>Crédito após registrar</span><span>${moeda(st.fin.credito.disponivel + v)}</span></div></div>`;
      return;
    }
    const soma = somaAloc();
    const sobra = v - soma;
    const saldoOS = st.fin.a_receber.filter((o) => st.aloc.has(o.id)).reduce((a, o) => a + o.saldo, 0);
    box.innerHTML = `<div class="totais">
      <div><span>Saldo das OS selecionadas</span><span>${moeda(saldoOS)}</span></div>
      <div><span>${st.tipo === 'uso_credito' ? 'Crédito aplicado' : 'Valor aplicado nas OS'}</span><span>${moeda(soma)}</span></div>
      <div class="g"><span>Saldo pendente depois</span><span>${moeda(Math.max(0, saldoOS - soma))}</span></div></div>
      ${st.tipo === 'recebimento' && sobra > 0 ? `<label class="aviso verde" style="display:flex;gap:10px;align-items:center;margin:12px 0 0;cursor:pointer">
        <input type="checkbox" id="sobra" checked style="width:22px;height:22px;min-height:0"> Guardar a sobra de <b>${moeda(sobra)}</b> como crédito do cliente</label>` : ''}
      ${st.tipo === 'uso_credito' ? `<p class="ajuda">Crédito restante: <b>${moeda(st.fin.credito.disponivel - v)}</b></p>` : ''}
      ${sobra < 0 ? '<div class="aviso amarelo" style="margin:12px 0 0">A soma aplicada nas OS é maior que o valor informado.</div>' : ''}`;
  };

  async function escolher(id) {
    const [c, f] = await Promise.all([api(`/clientes/${id}`), api(`/clientes/${id}/financeiro`)]);
    st.cliente = { id: c.id, nome: c.nome }; st.fin = f; st.aloc = new Map();
    if (st.tipo === 'uso_credito' && f.credito.disponivel <= 0) st.tipo = 'recebimento';
    g('#selCli').classList.remove('vazio-sel'); g('#selCli span').textContent = c.nome;
    if (osInicial && f.a_receber.some((o) => o.id === osInicial)) {
      st.aloc.set(osInicial, 0);
      const o = f.a_receber.find((x) => x.id === osInicial);
      const sug = st.tipo === 'uso_credito' ? Math.min(o.saldo, f.credito.disponivel) : o.saldo;
      g('#valor').value = centavosParaTexto(sug);
      distribuir();
    } else if (st.tipo === 'uso_credito') {
      // sugere usar o crédito até o total devido, da OS mais antiga para a mais nova
      f.a_receber.forEach((o) => st.aloc.set(o.id, 0));
      g('#valor').value = centavosParaTexto(Math.min(f.credito.disponivel, f.pendente.total));
      distribuir();
    }
    desenharTipo(); desenharOS(); desenharResumo();
  }

  g('#selCli').onclick = async () => { const c = await escolherCliente(); if (c) escolher(c.id); };
  m.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => {
    st.tipo = b.dataset.t;
    if (st.tipo === 'uso_credito' && st.fin) {
      const v = valor();
      if (!v || v > st.fin.credito.disponivel) g('#valor').value = centavosParaTexto(Math.min(st.fin.credito.disponivel, st.fin.pendente.total));
      if (!st.aloc.size) st.fin.a_receber.forEach((o) => st.aloc.set(o.id, 0));
      distribuir();
    }
    desenharTipo(); desenharOS(); desenharResumo();
  }));
  g('#valor').addEventListener('input', () => {
    if (st.fin && st.tipo !== 'adiantamento') {
      if (!st.aloc.size) st.fin.a_receber.forEach((o) => st.aloc.set(o.id, 0));
      if (!st.manual) { distribuir(); desenharOS(); }
    }
    desenharResumo();
  });
  g('#cOS').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-os]');
    if (cb) {
      const idOs = Number(cb.dataset.os);
      if (cb.checked) st.aloc.set(idOs, 0); else st.aloc.delete(idOs);
      if (!st.manual) distribuir();
      desenharOS(); desenharResumo();
    }
  });
  g('#cOS').addEventListener('input', (e) => {
    const inp = e.target.closest('[data-v]');
    if (!inp) return;
    st.manual = true;
    st.aloc.set(Number(inp.dataset.v), paraCentavos(inp.value) || 0);
    desenharResumo();
  });

  g('#f').onsubmit = async (e) => {
    e.preventDefault();
    if (!st.cliente) return toast('Selecione o cliente', 'erro');
    const v = valor();
    if (!v) return toast('Informe o valor', 'erro');
    const forma = g('#forma').value;
    if (st.tipo !== 'uso_credito' && !forma) return toast('Informe a forma de pagamento', 'erro');
    const alocacoes = [...st.aloc.entries()].filter(([, val]) => val > 0).map(([os_id, val]) => ({ os_id, valor: val }));
    if (st.tipo !== 'adiantamento') {
      if (!alocacoes.length) return toast('Selecione as OS e o valor de cada uma', 'erro');
      for (const a of alocacoes) {
        const o = st.fin.a_receber.find((x) => x.id === a.os_id);
        if (a.valor > o.saldo) return toast(`Valor maior que o saldo da OS #${num4(o.numero)}`, 'erro');
      }
      const soma = alocacoes.reduce((s2, a) => s2 + a.valor, 0);
      if (soma > v) return toast('A soma aplicada nas OS é maior que o valor', 'erro');
      if (st.tipo === 'uso_credito' && soma !== v) return toast('Distribua todo o crédito entre as OS', 'erro');
      if (st.tipo === 'uso_credito' && v > st.fin.credito.disponivel) return toast('Crédito disponível insuficiente', 'erro');
      if (st.tipo === 'recebimento' && soma < v && !g('#sobra')?.checked) return toast('Distribua todo o valor ou marque para guardar a sobra como crédito', 'erro');
    }
    const btn = g('#salvar'); btn.disabled = true;
    try {
      const r = await api('/movimentos', { method: 'POST', body: {
        cliente_id: st.cliente.id, tipo: st.tipo, valor: v, data: g('#data').value, forma: st.tipo === 'uso_credito' ? null : forma,
        descricao: g('#desc').value, alocacoes: st.tipo === 'adiantamento' ? [] : alocacoes, sobra_credito: !!g('#sobra')?.checked, chave: st.chave,
      } });
      toast(st.tipo === 'adiantamento' ? 'Adiantamento registrado' : st.tipo === 'uso_credito' ? 'Crédito aplicado' : `Recebimento registrado${r.sobra_credito ? ' (sobra guardada como crédito)' : ''}`, 'ok');
      location.hash = volta ? '#' + volta : `#/clientes/${st.cliente.id}`;
    } catch (er) {
      btn.disabled = false; erroTela(er);
      if (er.dados?.codigo === 'conflito') escolher(st.cliente.id);
    }
  };

  desenharTipo();
  if (params.get('cliente')) await escolher(Number(params.get('cliente')));
  else { desenharOS(); desenharResumo(); }
}

async function telaRecebimentos() {
  const m = tela('Recebimentos', `
    <div class="botoes" style="margin-bottom:14px">
      <a class="btn verde" href="#/recebimentos/novo?tipo=recebimento">${I.dinheiro} Pagamento de OS</a>
      <a class="btn" href="#/recebimentos/novo?tipo=adiantamento">Adiantamento</a>
    </div>
    <div class="card"><h2>Últimos lançamentos</h2><div id="res"></div></div>`);
  const carregar = listaPaginada(m.querySelector('#res'), (p) => `/movimentos?pagina=${p}`,
    (mv) => `<li class="${mv.estornado ? 'estornado' : ''}"><a class="linha" href="#/clientes/${mv.cliente_id}"><div class="p">
      <b>${esc(mv.cliente)}</b><span>${dataLocal(mv.data)} · ${TIPOS_MOV[mv.tipo]}${mv.forma ? ' · ' + FORMAS[mv.forma] : ''}${(mv.alocacoes || []).length ? ' · ' + mv.alocacoes.map((a) => 'OS #' + num4(a.numero)).join(', ') : ''}</span>
      ${mv.estornado ? '<span class="txt-estorno">Estornado</span>' : ''}</div>
      <div class="d"><span class="${mv.tipo === 'recebimento' || mv.tipo === 'adiantamento' ? 'valor-entrada' : mv.tipo === 'uso_credito' ? 'valor-credito' : 'muted'}">${moeda(mv.valor_centavos)}</span></div></a></li>`,
    'Nenhum lançamento ainda.');
  await carregar(true);
}

// ---------- despesas ----------
let cacheCategorias = null;
async function categorias(forcar) { if (!cacheCategorias || forcar) cacheCategorias = await api('/despesas/categorias'); return cacheCategorias; }

function opcoesCategoria(lista, sel) {
  return lista.map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.nome)}</option>`).join('') + '<option value="nova">+ Nova categoria…</option>';
}
async function tratarNovaCategoria(select, anterior) {
  if (select.value !== 'nova') return;
  const nome = await new Promise((resolve) => {
    let res = null;
    modal(`<h3>Nova categoria</h3><form id="fm"><div class="campo"><label>Nome *</label><input name="nome" required maxlength="40" placeholder="Ex.: Internet e telefone"></div>
      <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Criar</button></div></form>`,
    (mm, fechar, fundo) => { fundo.addEventListener('fechado', () => resolve(res)); mm.querySelector('#fm').onsubmit = (e) => { e.preventDefault(); res = e.target.nome.value; fechar(); }; });
  });
  if (!nome) { select.value = anterior || ''; return; }
  try {
    const r = await api('/despesas/categorias', { method: 'POST', body: { nome } });
    const lista = await categorias(true);
    select.innerHTML = opcoesCategoria(lista, r.id);
    toast('Categoria criada', 'ok');
  } catch (e) { erroTela(e); select.value = anterior || ''; }
}

/** Lista das categorias com renomear e remover. A removida sai da escolha; despesas antigas mantêm o nome. */
async function gerenciarCategorias(aoMudar) {
  let mudou = false;
  const lista = await categorias(true);
  modal(`<h3>Categorias de despesa</h3>
    <ul class="lista">${lista.map((c) => `<li><div class="linha" style="cursor:default"><div class="p"><b>${esc(c.nome)}</b></div>
      <div class="botoes" style="margin:0;flex-wrap:nowrap"><button class="btn peq" data-ren="${c.id}">Renomear</button><button class="btn peq perigo" data-rem="${c.id}">Remover</button></div></div></li>`).join('')}</ul>
    <div class="botoes"><button class="btn inteiro" data-fechar>Fechar</button></div>`,
  (mm, fechar, fundo) => {
    fundo.addEventListener('fechado', () => { if (mudou) aoMudar(); });
    const nomeDe = (cid) => lista.find((c) => c.id === cid)?.nome || '';
    mm.querySelectorAll('[data-ren]').forEach((b) => (b.onclick = async () => {
      const cid = Number(b.dataset.ren);
      fechar();
      const nome = await new Promise((resolve) => {
        let res = null;
        modal(`<h3>Renomear categoria</h3><form id="fr"><div class="campo"><label>Nome *</label><input name="nome" required maxlength="40" value="${esc(nomeDe(cid))}"></div>
          <div class="botoes"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div></form>`,
        (m2, f2, fundo2) => { fundo2.addEventListener('fechado', () => resolve(res)); m2.querySelector('#fr').onsubmit = (e) => { e.preventDefault(); res = e.target.nome.value.trim(); f2(); }; });
      });
      if (nome && nome !== nomeDe(cid)) {
        try { await api(`/despesas/categorias/${cid}`, { method: 'PUT', body: { nome } }); toast('Categoria renomeada', 'ok'); mudou = true; } catch (e) { erroTela(e); }
      }
      if (mudou) aoMudar(); else gerenciarCategorias(aoMudar);
    }));
    mm.querySelectorAll('[data-rem]').forEach((b) => (b.onclick = async () => {
      const cid = Number(b.dataset.rem);
      fechar();
      if (await confirmar('Remover esta categoria?', `${esc(nomeDe(cid))} sai da lista de categorias.<br><span class="muted">As despesas já lançadas nela não mudam.</span>`, 'Remover', 'perigo')) {
        try { await api(`/despesas/categorias/${cid}`, { method: 'DELETE' }); toast('Categoria removida', 'ok'); mudou = true; } catch (e) { erroTela(e); }
      }
      if (mudou) aoMudar(); else gerenciarCategorias(aoMudar);
    }));
  });
}

function formDespesa(d, cats) {
  return `<div class="campo"><label>Descrição *</label><input name="descricao" required maxlength="150" value="${esc(d.descricao)}" placeholder="Ex.: Gasolina" list="sugDesp"></div>
    <datalist id="sugDesp"><option>Gasolina</option><option>Almoço</option><option>Compra de material</option><option>Estacionamento</option><option>Ferramentas</option></datalist>
    <div class="grade2">
      <div class="campo"><label>Valor (R$) *</label><input name="valor" inputmode="decimal" required placeholder="0,00" value="${d.valor_centavos ? centavosParaTexto(d.valor_centavos) : ''}"></div>
      <div class="campo"><label>Data *</label><input name="data" type="date" required max="${hojeBR()}" value="${d.data || hojeBR()}"></div>
    </div>
    <div class="campo"><label>Categoria *</label><select name="categoria_id" required>${opcoesCategoria(cats, d.categoria_id)}</select></div>
    <details ${d.forma || d.observacao ? 'open' : ''}><summary class="mais-det">Forma de pagamento e observação (opcional)</summary>
      <div class="campo" style="margin-top:10px"><label>Forma de pagamento</label><select name="forma"><option value="">—</option>
        ${Object.entries(FORMAS).map(([k, t]) => `<option value="${k}" ${d.forma === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="campo"><label>Observação</label><input name="observacao" maxlength="500" value="${esc(d.observacao)}"></div>
    </details>`;
}
function lerFormDespesa(f) {
  const d = form(f);
  const valor = paraCentavos(d.valor);
  if (!d.descricao.trim()) return { erro: 'Informe a descrição' };
  if (!valor) return { erro: 'Informe o valor' };
  if (!Number(d.categoria_id)) return { erro: 'Escolha a categoria' };
  return { dados: { descricao: d.descricao, valor, data: d.data, categoria_id: Number(d.categoria_id), forma: d.forma || null, observacao: d.observacao || null } };
}

async function telaDespesas(params) {
  const cats = await categorias();
  const st = { periodo: params.get('periodo') || 'mes', de: params.get('de') || '', ate: params.get('ate') || '', cat: params.get('categoria') || '', dados: null };
  const m = tela('Despesas', `
    <form id="nova" class="card"><h2>Registrar despesa</h2>${formDespesa({ categoria_id: null }, cats)}
      <button class="btn primario bloco">${I.ok} Salvar despesa</button></form>
    <div class="card" id="ref"></div>
    <div class="card">
      <label>Período</label>
      <div class="chips">${PERIODOS.map(([k, t]) => `<button type="button" class="chip" data-p="${k}">${t}</button>`).join('')}</div>
      <div class="grade2" id="pers" style="margin-top:10px"><div class="campo"><label>De</label><input id="de" type="date"></div><div class="campo"><label>Até</label><input id="ate" type="date"></div></div>
      <div class="campo" style="margin:10px 0 0"><label>Categoria</label><select id="fcat"><option value="">Todas as categorias</option>${cats.map((c) => `<option value="${c.id}">${esc(c.nome)}</option>`).join('')}</select></div>
      <button type="button" class="link-sec" id="gcat" style="border:0;background:none;width:100%;cursor:pointer">Gerenciar categorias</button>
    </div>
    <div id="res"></div>`);
  const g = (x) => m.querySelector(x);
  const fNova = g('#nova');
  let catAnterior = '';
  fNova.categoria_id.value = '';
  fNova.categoria_id.insertAdjacentHTML('afterbegin', '<option value="" selected>Selecione…</option>');
  fNova.categoria_id.addEventListener('focus', () => (catAnterior = fNova.categoria_id.value));
  fNova.categoria_id.addEventListener('change', () => tratarNovaCategoria(fNova.categoria_id, catAnterior));
  fNova.onsubmit = async (e) => {
    e.preventDefault();
    const r = lerFormDespesa(fNova);
    if (r.erro) return toast(r.erro, 'erro');
    const b = fNova.querySelector('button.primario'); b.disabled = true;
    try {
      await api('/despesas', { method: 'POST', body: r.dados });
      toast('Despesa registrada', 'ok');
      fNova.descricao.value = ''; fNova.valor.value = ''; fNova.observacao.value = ''; fNova.forma.value = '';
      carregar();
    } catch (er) { erroTela(er); } finally { b.disabled = false; }
  };

  g('#gcat').onclick = () => gerenciarCategorias(() => { cacheCategorias = null; telaDespesas(params); });
  const opcoesDe = (d) => (cacheCategorias.some((c) => c.id === d.categoria_id) ? cacheCategorias : [{ id: d.categoria_id, nome: `${d.categoria} (removida)` }, ...cacheCategorias]);
  const editar = (d) => modal(`<h3>Editar despesa</h3><form id="fm">${formDespesa(d, opcoesDe(d))}
      <div class="botoes"><button type="button" class="btn perigo" id="exc">Excluir</button><button class="btn primario">Salvar</button></div></form>`,
  (mm, fechar) => {
    const sel = mm.querySelector('[name=categoria_id]');
    let ant = String(d.categoria_id);
    sel.addEventListener('focus', () => (ant = sel.value));
    sel.addEventListener('change', () => tratarNovaCategoria(sel, ant));
    mm.querySelector('#fm').onsubmit = async (e) => {
      e.preventDefault();
      const r = lerFormDespesa(e.target);
      if (r.erro) return toast(r.erro, 'erro');
      try { await api(`/despesas/${d.id}`, { method: 'PUT', body: r.dados }); fechar(); toast('Despesa alterada', 'ok'); carregar(); } catch (er) { erroTela(er); }
    };
    mm.querySelector('#exc').onclick = async () => {
      fechar();
      if (!(await confirmar('Excluir esta despesa?', `${esc(d.descricao)} — ${moeda(d.valor_centavos)} em ${dataLocal(d.data)}<br><span class="muted">A exclusão fica registrada no histórico.</span>`, 'Excluir', 'perigo'))) return;
      try { await api(`/despesas/${d.id}`, { method: 'DELETE' }); toast('Despesa excluída', 'ok'); carregar(); } catch (er) { erroTela(er); }
    };
  });

  async function carregar() {
    m.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', b.dataset.p === st.periodo));
    g('#pers').hidden = st.periodo !== 'personalizado';
    if (st.periodo !== 'personalizado' || !st.de || !st.ate) [st.de, st.ate] = periodoDe(st.periodo === 'personalizado' ? 'mes' : st.periodo);
    g('#de').value = st.de; g('#ate').value = st.ate; g('#fcat').value = st.cat;
    const q = new URLSearchParams({ periodo: st.periodo }); if (st.cat) q.set('categoria', st.cat);
    if (st.periodo === 'personalizado') { q.set('de', st.de); q.set('ate', st.ate); }
    history.replaceState(null, '', '#/despesas?' + q); rotaAnterior = location.hash;
    if (!st.de || !st.ate || st.de > st.ate) return (g('#res').innerHTML = '<div class="card vazio">Verifique as datas do período.</div>');
    const qs = new URLSearchParams({ de: st.de, ate: st.ate }); if (st.cat) qs.set('categoria_id', st.cat);
    try { st.dados = await api('/despesas?' + qs); } catch (e) { g('#res').innerHTML = `<div class="card vazio">${esc(e.message)}</div>`; return; }
    const d = st.dados;
    g('#ref').innerHTML = `<div class="resumo-grade tres"><div><span>Hoje</span><b>${moeda(d.referencia.hoje)}</b></div>
      <div><span>Esta semana</span><b>${moeda(d.referencia.semana)}</b></div><div><span>Este mês</span><b>${moeda(d.referencia.mes)}</b></div></div>`;
    g('#res').innerHTML = `<div class="card"><h2>Total no período <small class="muted">${dataLocal(d.periodo.de)} a ${dataLocal(d.periodo.ate)}</small></h2>
        <div class="totais"><div class="g"><span>${d.quantidade} despesa${d.quantidade === 1 ? '' : 's'}</span><span>${moeda(d.total)}</span></div></div>
        ${d.por_categoria.length ? `<div class="grupo" style="margin-top:12px">Por categoria</div><div class="totais">${d.por_categoria.map((c) => `<div><span>${esc(c.categoria)} (${c.quantidade})</span><span>${moeda(c.total)}</span></div>`).join('')}</div>` : ''}
        ${d.quantidade ? `<button class="btn bloco" id="pdf" style="margin-top:12px">${I.pdf} Gerar PDF do relatório de despesas</button>` : ''}</div>
      <div class="card"><h2>Despesas</h2>${d.itens.length ? `<ul class="lista">${d.itens.map((x) => `<li><button class="linha" data-d="${x.id}"><div class="p"><b>${esc(x.descricao)}</b>
        <span>${dataLocal(x.data)} · ${esc(x.categoria)}${x.forma ? ' · ' + FORMAS[x.forma] : ''}</span></div><div class="d">${moeda(x.valor_centavos)}</div><span class="seta">›</span></button></li>`).join('')}</ul>
        ${d.mais ? '<p class="ajuda">Mostrando as 50 mais recentes. O total e o PDF consideram todas.</p>' : ''}` : '<div class="vazio">Nenhuma despesa no período.</div>'}</div>`;
    g('#res').querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => editar(d.itens.find((x) => x.id === Number(b.dataset.d)))));
    g('#pdf')?.addEventListener('click', gerarPdf);
  }

  async function gerarPdf() {
    toast('Gerando PDF…');
    try {
      const qs = new URLSearchParams({ de: st.de, ate: st.ate }); if (st.cat) qs.set('categoria_id', st.cat);
      let itens = [], pagina = 1, r;
      do { r = await api(`/despesas?${qs}&pagina=${pagina++}`); itens = itens.concat(r.itens); } while (r.mais && pagina <= 60);
      const cfg = await config();
      const { gerarDespesasPDF } = await import('./pdf.js');
      const catNome = st.cat ? cacheCategorias.find((c) => String(c.id) === String(st.cat))?.nome : null;
      const out = await gerarDespesasPDF({
        oficina: { nome: cfg.oficina_nome || 'Oficina', responsavel: cfg.oficina_responsavel, endereco: cfg.oficina_endereco, telefone: cfg.oficina_telefone, documento: cfg.oficina_documento },
        periodo: r.periodo, categoria: catNome, itens, total: r.total, por_categoria: r.por_categoria,
      });
      const url = URL.createObjectURL(out.blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: out.nome });
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast(`PDF gerado (${Math.round(out.blob.size / 1024)} KB)`, 'ok');
    } catch (e) { toast(e.message || 'Falha ao gerar PDF', 'erro'); }
  }

  m.querySelectorAll('.chip').forEach((b) => (b.onclick = () => { st.periodo = b.dataset.p; if (st.periodo === 'personalizado' && (!st.de || !st.ate)) [st.de, st.ate] = periodoDe('mes'); carregar(); }));
  ['#de', '#ate'].forEach((x) => g(x).addEventListener('change', () => { st.de = g('#de').value; st.ate = g('#ate').value; carregar(); }));
  g('#fcat').addEventListener('change', () => { st.cat = g('#fcat').value; carregar(); });
  await carregar();
}

// ---------- relatórios e cobranças ----------
const somaDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function periodoDe(chave) {
  const h = hojeBR();
  if (chave === 'hoje') return [h, h];
  if (chave === '7d') return [somaDias(h, -6), h];
  if (chave === '30d') return [somaDias(h, -29), h];
  if (chave === 'semana') { const dow = new Date(h + 'T12:00:00Z').getUTCDay(); return [somaDias(h, -((dow + 6) % 7)), h]; } // segunda-feira
  if (chave === 'mes') return [h.slice(0, 8) + '01', h];
  return null;
}
const PERIODOS = [['hoje', 'Hoje'], ['semana', 'Semana'], ['mes', 'Mês'], ['7d', '7 dias'], ['30d', '30 dias'], ['personalizado', 'Datas']];
const PERIODOS_REL = [['hoje', 'Hoje'], ['semana', 'Semana'], ['mes', 'Mês'], ['personalizado', 'Datas']];

function resumoDe(ordens) {
  const r = { quantidade: 0, total_pecas: 0, total_mao_obra: 0, total: 0, recebido: 0, pendente: 0 };
  for (const o of ordens) {
    const pago = Math.min(o.pago_centavos || 0, o.total);
    r.quantidade++; r.total_pecas += o.total_pecas; r.total_mao_obra += o.total_mao_obra; r.total += o.total;
    r.recebido += pago; r.pendente += o.total - pago;
  }
  return r;
}
/** Detalhes que ficam recolhidos em "Mais detalhes" (recebimentos, créditos, despesas, em andamento). */
function htmlDetalhesRelatorio(d, um) {
  const rc = d.recebimentos, desp = d.despesas, linha = (t, v, cls = '') => `<div class="${cls}"><span>${t}</span><span>${v}</span></div>`;
  return `<details class="card detalhes"><summary>Mais detalhes</summary>
    <div class="grupo">Serviços do período</div>
    <div class="totais">${linha('Peças', moeda(d.resumo.total_pecas))}${linha('Mão de obra', moeda(d.resumo.total_mao_obra))}</div>
    <div class="grupo">Recebido no período</div>
    <div class="totais">${linha('Pagamentos de OS', moeda(rc.recebimentos_os))}${linha('Adiantamentos', moeda(rc.adiantamentos))}${rc.creditos_utilizados ? linha('Crédito usado em OS', moeda(rc.creditos_utilizados), 'muted') : ''}</div>
    ${d.creditos.total ? `<div class="grupo">Crédito de clientes</div><div class="totais">${um ? linha('Disponível', moeda(d.creditos.total))
      : d.creditos.clientes.map((c) => linha(`<a href="#/clientes/${c.cliente_id}">${esc(c.nome)}</a>`, moeda(c.credito))).join('')}</div>` : ''}
    ${desp ? `<div class="grupo">Despesas e saldo</div><div class="totais">${linha('Despesas', moeda(desp.total))}${linha('Entrou − despesas', `<span class="${d.resultado_operacional < 0 ? 'valor-negativo' : ''}">${moeda(d.resultado_operacional)}</span>`, 'g')}</div>` : ''}
    ${desp && desp.por_categoria.length ? `<div class="grupo">Despesas por categoria <a href="#/despesas?periodo=personalizado&de=${d.periodo.de}&ate=${d.periodo.ate}" style="font-weight:600">ver ›</a></div>
      <div class="totais">${desp.por_categoria.map((c) => linha(esc(c.categoria), moeda(c.total))).join('')}</div>` : ''}
    ${d.em_andamento.quantidade ? `<div class="grupo">Em andamento (não entram nos totais)</div>
      <ul class="lista">${d.em_andamento.ordens.slice(0, 20).map((o) => `<li><a class="linha" href="#/os/${o.id}"><div class="p"><b>OS #${num4(o.numero)} · ${esc(o.modelo)}</b>
        <span>${um ? '' : esc(o.cliente) + ' · '}aberta em ${data(o.criado_em)}</span></div><div class="d">${moeda(o.total)}</div></a></li>`).join('')}</ul>` : ''}
  </details>`;
}

async function telaRelatorios(params) {
  const st = {
    cliente: null,
    periodo: params.get('periodo') || 'mes',
    de: params.get('de') || '', ate: params.get('ate') || '',
    dados: null, sel: new Set(),
  };
  if (params.get('cliente')) {
    const c = await api(`/clientes/${Number(params.get('cliente'))}`);
    st.cliente = { id: c.id, nome: c.nome };
  }
  const m = tela('Relatórios e cobranças', `
    <div class="card filtro-rel">
      <div class="chips" id="chips">${PERIODOS_REL.map(([k, t]) => `<button type="button" class="chip" data-p="${k}">${t}</button>`).join('')}</div>
      <div class="grade2" id="pers" style="margin-top:10px">
        <div class="campo"><label for="de">De</label><input id="de" type="date"></div>
        <div class="campo"><label for="ate">Até</label><input id="ate" type="date"></div>
      </div>
    </div>
    <div id="res"><div class="carregando">Carregando…</div></div>`);
  const g = (x) => m.querySelector(x);

  const desenharFiltros = () => {
    m.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', b.dataset.p === st.periodo));
    g('#pers').hidden = st.periodo !== 'personalizado';
    if (st.periodo !== 'personalizado' || !st.de || !st.ate) [st.de, st.ate] = periodoDe(st.periodo === 'personalizado' ? 'mes' : st.periodo);
    g('#de').value = st.de; g('#ate').value = st.ate;
  };
  const atualizarUrl = () => {
    const q = new URLSearchParams({ periodo: st.periodo });
    if (st.cliente) q.set('cliente', st.cliente.id);
    if (st.periodo === 'personalizado') { q.set('de', st.de); q.set('ate', st.ate); }
    history.replaceState(null, '', '#/relatorios?' + q);
    rotaAnterior = location.hash;
  };

  async function carregar() {
    desenharFiltros(); atualizarUrl();
    if (!st.de || !st.ate) return (g('#res').innerHTML = '<div class="card vazio">Escolha as datas do período.</div>');
    if (st.de > st.ate) return (g('#res').innerHTML = '<div class="card vazio">A data inicial é maior que a final.</div>');
    g('#res').innerHTML = '<div class="carregando">Carregando…</div>';
    const qs = new URLSearchParams({ de: st.de, ate: st.ate });
    if (st.cliente) qs.set('cliente_id', st.cliente.id);
    try { st.dados = await api('/relatorios?' + qs); } catch (e) { g('#res').innerHTML = `<div class="card vazio">${esc(e.message)}</div>`; return; }
    st.sel = new Set(st.dados.grupos.flatMap((gr) => gr.ordens.map((o) => o.id)));
    desenhar();
  }

  const ordensSel = () => st.dados.grupos.flatMap((gr) => gr.ordens).filter((o) => st.sel.has(o.id));

  function desenhar() {
    const d = st.dados;
    const um = !!st.cliente;
    const porData = st.periodo === 'personalizado' ? `&de=${st.de}&ate=${st.ate}` : '';
    const linkCli = (cid) => `#/relatorios?cliente=${cid}&periodo=${st.periodo}${porData}`;
    const pendTodas = d.pendente_todas_as_datas;

    if (!um) {
      // quem deve: soma por cliente das OS finalizadas com saldo (todas as datas)
      const devedores = new Map();
      for (const o of d.pendentes.ordens) {
        const x = devedores.get(o.cliente_id) || { id: o.cliente_id, nome: o.cliente, qtd: 0, total: 0 };
        x.qtd++; x.total += o.saldo; devedores.set(o.cliente_id, x);
      }
      const lista = [...devedores.values()].sort((a, b) => b.total - a.total);
      g('#res').innerHTML = `
        <div class="card"><div class="resumo-grade">
          <div class="verde"><span>Entrou</span><b>${moeda(d.recebimentos.total_recebido)}</b></div>
          <div class="amarelo"><span>A receber</span><b>${moeda(pendTodas.total)}</b></div>
        </div>
        <p class="linha-info">Serviços feitos: <b>${moeda(d.resumo.total)}</b> em ${d.resumo.quantidade} OS</p></div>
        <div class="card"><h2>Quem deve</h2>
          ${lista.length ? `<ul class="lista">${lista.map((c) => `<li><a class="linha" href="${linkCli(c.id)}"><div class="p"><b>${esc(c.nome)}</b><span>${c.qtd} OS</span></div>
            <div class="d">${moeda(c.total)}</div><span class="seta">›</span></a></li>`).join('')}</ul>` : '<div class="vazio">Ninguém deve nada. 👍</div>'}
        </div>
        <div class="botoes"><button class="btn" id="selCli">Ver um cliente</button><button class="btn" id="pdf" ${d.grupos.length ? '' : 'disabled'}>${I.pdf} PDF do período</button></div>
        ${htmlDetalhesRelatorio(d, false)}`;
      g('#selCli').onclick = async () => { const c = await escolherCliente(); if (c) { st.cliente = c; carregar(); } };
      g('#pdf')?.addEventListener('click', () => gerarPdfRelatorio(true));
      return;
    }

    // um cliente: OS do período para marcar, receber e enviar
    const ordens = d.grupos.flatMap((gr) => gr.ordens);
    const sel = ordensSel();
    const rs = resumoDe(sel);
    const selPend = sel.filter((o) => o.saldo > 0);
    const noPeriodo = new Set(ordens.map((o) => o.id));
    const antigas = d.pendentes.ordens.filter((o) => !noPeriodo.has(o.id));
    const linhaOS = (o) => `<li class="linha-rel">
      <label class="marca"><input type="checkbox" data-sel="${o.id}" ${st.sel.has(o.id) ? 'checked' : ''} aria-label="Incluir OS ${o.numero}"></label>
      <a class="linha" href="#/os/${o.id}"><div class="p"><b>OS #${num4(o.numero)}</b><span>${esc(o.modelo)} · ${data(o.finalizada_em)}</span></div>
        <div class="d">${moeda(o.total)}<div>${seloSit(o.situacao)}</div></div></a></li>`;
    g('#res').innerHTML = `
      <div class="card barra-sel">
        <h2>${esc(st.cliente.nome)} <button class="btn peq" id="todos">‹ Todos</button></h2>
        <div class="resumo-grade"><div class="amarelo"><span>Deve</span><b>${moeda(pendTodas.total)}</b></div><div><span>Serviços no período</span><b>${moeda(d.resumo.total)}</b></div></div>
        ${ordens.length ? `<ul class="lista" style="margin-top:8px">${ordens.map(linhaOS).join('')}</ul>
          <div class="totais"><div class="g"><span>Marcadas (${sel.length})</span><span>${moeda(rs.total)}</span></div></div>
          <div class="botoes" style="margin-top:12px">
            ${selPend.length ? `<button class="btn verde inteiro" id="receber">${I.ok} Receber ${moeda(rs.pendente)}</button>` : ''}
            <button class="btn" id="pdf" ${sel.length ? '' : 'disabled'}>${I.pdf} PDF</button>
            <button class="btn azul" id="email" ${sel.length ? '' : 'disabled'}>${I.mail} E-mail</button>
          </div>` : '<div class="vazio">Nenhuma OS finalizada neste período.</div>'}
        <a class="link-sec" href="#/recebimentos/novo?cliente=${st.cliente.id}&tipo=recebimento&volta=${encodeURIComponent(location.hash.slice(1))}">Receber outro valor</a>
        <div id="envios"></div>
      </div>
      ${antigas.length ? `<div class="card"><h2>De outros períodos</h2><ul class="lista">${antigas.map((o) => `<li><a class="linha" href="#/os/${o.id}"><div class="p"><b>OS #${num4(o.numero)}</b>
        <span>${esc(o.modelo)} · ${data(o.finalizada_em)}</span></div><div class="d">${moeda(o.saldo)}</div></a></li>`).join('')}</ul></div>` : ''}
      ${htmlDetalhesRelatorio(d, true)}`;
    g('#todos').onclick = () => { st.cliente = null; carregar(); };

    m.querySelectorAll('[data-sel]').forEach((cb) => cb.addEventListener('change', () => {
      const idOs = Number(cb.dataset.sel);
      if (cb.checked) st.sel.add(idOs); else st.sel.delete(idOs);
      desenhar();
    }));
    g('#receber')?.addEventListener('click', receberSelecionadas);
    g('#pdf')?.addEventListener('click', () => gerarPdfRelatorio(true));
    g('#email')?.addEventListener('click', enviarEmail);
    if (um) carregarEnvios();
  }

  async function carregarEnvios() {
    try {
      const lista = await api(`/relatorios/envios?cliente_id=${st.cliente.id}`);
      const el = g('#envios'); if (!el || !lista.length) return;
      el.innerHTML = `<div class="grupo">Últimos envios por e-mail</div><ul class="lista">${lista.slice(0, 5).map((e) => `<li><div class="linha" style="cursor:default"><div class="p">
        <b>${dataHora(e.criado_em)} → ${esc(e.destinatario)}</b><span>${dataLocal(e.periodo_de)} a ${dataLocal(e.periodo_ate)}${e.erro ? ' · ' + esc(e.erro) : ''}</span></div>
        <div class="d"><span class="selo ${e.resultado === 'enviado' ? 'recebido' : 'cancelada'}">${e.resultado === 'enviado' ? 'Enviado' : 'Falhou'}</span></div></div></li>`).join('')}</ul>`;
    } catch { /* lista de envios é só informativa */ }
  }

  async function receberSelecionadas() {
    const pend = ordensSel().filter((o) => o.saldo > 0);
    if (!pend.length) return;
    const total = pend.reduce((s2, o) => s2 + o.saldo, 0);
    const lista = `<ul style="margin:6px 0 0;padding-left:18px">${pend.map((o) => `<li>OS #${num4(o.numero)} — ${esc(o.modelo)} — saldo ${moeda(o.saldo)}</li>`).join('')}</ul>`;
    const rec = await pedirDataRecebimento(`<b>${esc(st.cliente.nome)}</b> · ${pend.length} OS${lista}`, total);
    if (!rec) return;
    try {
      const r = await api('/recebimentos', { method: 'POST', body: { cliente_id: st.cliente.id, os_ids: pend.map((o) => o.id), data: rec.data, forma: rec.forma, chave: novaChave() } });
      toast(`${r.quantidade} OS marcadas como recebidas (${moeda(r.total)})`, 'ok');
      carregar();
    } catch (e) { erroTela(e); if (e.dados?.codigo === 'conflito') carregar(); }
  }

  /** Monta e gera o PDF (selecionadas no fechamento de um cliente; tudo no relatório geral). */
  async function montarPdf() {
    const d = st.dados;
    const grupos = st.cliente
      ? d.grupos.map((gr) => ({ ...gr, ordens: gr.ordens.filter((o) => st.sel.has(o.id)) })).filter((gr) => gr.ordens.length)
      : d.grupos;
    grupos.forEach((gr) => (gr.resumo = resumoDe(gr.ordens)));
    const { gerarRelatorioPDF } = await import('./pdf.js');
    return gerarRelatorioPDF({ oficina: d.oficina, cliente: st.cliente ? d.cliente : null, periodo: d.periodo, grupos, resumo: resumoDe(grupos.flatMap((gr) => gr.ordens)) });
  }

  async function gerarPdfRelatorio() {
    toast('Gerando PDF…');
    try {
      const r = await montarPdf();
      const url = URL.createObjectURL(r.blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: r.nome });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast(`PDF gerado (${Math.round(r.blob.size / 1024)} KB)`, 'ok');
    } catch (e) { toast(e.message || 'Falha ao gerar PDF', 'erro'); }
  }

  async function enviarEmail() {
    const d = st.dados;
    if (!d.cliente.email) {
      const ok = await confirmar('Cliente sem e-mail', 'É necessário cadastrar o e-mail do cliente antes do envio.', 'Cadastrar e-mail');
      if (!ok) return;
      const c = await api(`/clientes/${st.cliente.id}`);
      if (await modalCliente(c)) { toast('Cliente salvo', 'ok'); carregar(); }
      return;
    }
    if (!d.email_configurado) {
      return confirmar('Envio de e-mail não configurado', 'O envio automático ainda não foi ativado pela BRAWIX (provedor de e-mail e remetente). Enquanto isso, use "Gerar PDF".', 'Entendi');
    }
    const sel = ordensSel();
    const rs = resumoDe(sel);
    const ok = await confirmar('Enviar relatório por e-mail?', `
      <dl class="dados"><dt>Para</dt><dd>${esc(d.cliente.email)}</dd>
      <dt>Assunto</dt><dd>Relatório de serviços executados — ${esc(d.cliente.nome)}</dd>
      <dt>Período</dt><dd>${dataLocal(d.periodo.de)} a ${dataLocal(d.periodo.ate)}</dd>
      <dt>Conteúdo</dt><dd>${sel.length} OS · ${moeda(rs.total)} (pendente ${moeda(rs.pendente)})</dd></dl>
      <p class="ajuda">Confira o endereço. O PDF será gerado e anexado.</p>`, 'Enviar e-mail', 'azul');
    if (!ok) return;
    try {
      toast('Gerando PDF…');
      const r = await montarPdf();
      const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(r.blob); });
      estado('Enviando…');
      const resp = await api('/relatorios/email', { method: 'POST', body: {
        cliente_id: st.cliente.id, de: d.periodo.de, ate: d.periodo.ate, os_ids: sel.map((o) => o.id),
        destinatario: d.cliente.email, pdf_base64: b64, nome_arquivo: r.nome,
      } });
      estado('Enviado ✓', 'ok');
      toast(`E-mail enviado para ${resp.destinatario}`, 'ok');
      carregarEnvios();
    } catch (e) { erroTela(e); carregarEnvios(); }
  }

  m.querySelectorAll('.chip').forEach((b) => (b.onclick = () => {
    st.periodo = b.dataset.p;
    if (st.periodo === 'personalizado' && (!st.de || !st.ate)) [st.de, st.ate] = periodoDe('mes');
    carregar();
  }));
  ['#de', '#ate'].forEach((x) => g(x).addEventListener('change', () => { st.de = g('#de').value; st.ate = g('#ate').value; carregar(); }));
  await carregar();
}

// ---------- roteador ----------
let rotaAnterior = location.hash;
async function rotear() {
  if (!eu) return;
  const [caminho, qs] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(qs || '');
  const p = caminho.split('/').filter(Boolean);
  rotaAnterior = location.hash;
  navSeq++;
  sujo = null;
  document.querySelectorAll('.modal-fundo').forEach((x) => x.remove());
  document.body.style.overflow = '';
  try {
    if (!p.length) return await telaInicio();
    if (p[0] === 'clientes' && !p[1]) return await telaClientes();
    if (p[0] === 'clientes') return await telaCliente(Number(p[1]));
    if (p[0] === 'veiculos') return await telaVeiculo(Number(p[1]));
    if (p[0] === 'catalogo') return await telaCatalogo(params);
    if (p[0] === 'orcamentos' && !p[1]) return await telaOrcamentos();
    if (p[0] === 'orcamentos' && p[1] === 'novo') return await telaOrcamentoForm(null, params);
    if (p[0] === 'orcamentos' && p[2] === 'editar') return await telaOrcamentoForm(Number(p[1]), params);
    if (p[0] === 'orcamentos') return await telaOrcamento(Number(p[1]));
    if (p[0] === 'os' && !p[1]) return await telaListaOS(params);
    if (p[0] === 'os' && p[1] === 'nova') return await telaNovaOS(params);
    if (p[0] === 'os') return await telaOS(Number(p[1]));
    if (p[0] === 'relatorios') return await telaRelatorios(params);
    if (p[0] === 'recebimentos' && p[1] === 'novo') return await telaNovoMovimento(params);
    if (p[0] === 'recebimentos') return await telaRecebimentos();
    if (p[0] === 'despesas') return await telaDespesas(params);
    if (p[0] === 'config') return await telaConfig();
    if (p[0] === 'admin') return await telaAdmin();
    location.hash = '#/';
  } catch (e) {
    if (e?.status === 401 || e?.cancelado) return;
    tela('Ops', `<div class="card vazio">${esc(e.message)}<br><br><a class="btn" href="#/">Voltar ao início</a></div>`);
  }
}

window.addEventListener('hashchange', async (e) => {
  if (sujo && sujo()) {
    const destino = location.hash;
    history.replaceState(null, '', rotaAnterior || '#/');
    if (await confirmar('Sair sem salvar?', 'Existem alterações neste orçamento que ainda não foram salvas.', 'Sair sem salvar', 'perigo')) {
      sujo = null; location.hash = destino;
    }
    return;
  }
  rotear();
});
// Link para a própria rota (por exemplo, a casinha quando o endereço já é #/) não dispara hashchange:
// nesse caso a tela é montada de novo, para o botão sempre levar ao destino.
document.addEventListener('click', async (e) => {
  const a = e.target.closest?.('a[href^="#"]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey) return;
  const destino = a.getAttribute('href');
  const atual = location.hash || '#/';
  if (destino !== atual && !(destino === '#/' && (atual === '#' || atual === ''))) return;
  e.preventDefault();
  if (sujo && sujo() && !(await confirmar('Sair sem salvar?', 'Existem alterações neste orçamento que ainda não foram salvas.', 'Sair sem salvar', 'perigo'))) return;
  if (destino !== location.hash) history.replaceState(null, '', destino);
  rotear();
});
window.addEventListener('beforeunload', (e) => { if (sujo && sujo()) { e.preventDefault(); e.returnValue = ''; } });

// ---------- atualização do app (service worker) ----------
function avisarAtualizacao(sw) {
  if (document.getElementById('aviso-versao')) return;
  const b = document.createElement('button');
  b.id = 'aviso-versao'; b.className = 'aviso-versao';
  b.innerHTML = 'Nova versão disponível · <b>Atualizar</b>';
  b.onclick = () => {
    if (sujo && sujo() && !confirm('Há alterações não salvas. Atualizar mesmo assim?')) return;
    sw.postMessage('atualizar');
  };
  document.body.appendChild(b);
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    const verificar = (sw) => sw && sw.addEventListener('statechange', () => { if (sw.state === 'installed' && navigator.serviceWorker.controller) avisarAtualizacao(sw); });
    if (reg.waiting && navigator.serviceWorker.controller) avisarAtualizacao(reg.waiting);
    reg.addEventListener('updatefound', () => verificar(reg.installing));
    // confere se há versão nova ao voltar para o app
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  let recarregou = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!recarregou && document.getElementById('aviso-versao')) { recarregou = true; location.reload(); } });
}

(async function iniciar() {
  try {
    // na tela inicial, já pede os dados dela junto com a sessão (uma ida ao servidor a menos)
    const ehInicio = !location.hash || location.hash === '#' || location.hash === '#/';
    if (ehInicio) preCarga.set('/inicio', fetch('/api/inicio', { credentials: 'same-origin' }));
    const r = await fetch('/api/me', { credentials: 'same-origin' });
    if (r.ok) { eu = await r.json(); rotear(); } else { preCarga.clear(); telaLogin(); }
  } catch {
    $app.innerHTML = '<div class="carregando">Sem conexão com o servidor. Verifique a internet e recarregue.</div>';
  }
})();

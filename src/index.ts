// BRAWIX · Sistema Oficina Mecânica — Cloudflare Worker (API + arquivos estáticos)
import { Ctx, Env, HttpError, json } from './http';
import { login, logout, trocarSenha, usuarioDaSessao } from './auth';
import * as cad from './cadastros';
import * as doc from './documentos';
import * as adm from './admin';
import * as rel from './relatorios';
import * as fot from './fotos';
import * as fin from './financeiro';
import * as desp from './despesas';

type Handler = (c: Ctx) => Promise<Response>;
type Rota = [string, RegExp, string[], Handler, boolean?]; // método, padrão, params, handler, somenteAdmin

const rotas: Rota[] = [];
function r(metodo: string, caminho: string, h: Handler, somenteAdmin = false) {
  const params: string[] = [];
  const re = new RegExp('^' + caminho.replace(/:(\w+)/g, (_, p) => { params.push(p); return '(\\d+)'; }) + '$');
  rotas.push([metodo, re, params, h, somenteAdmin]);
}

r('GET', '/api/me', async (c) => json(c.user));
r('POST', '/api/senha', (c) => trocarSenha(c.req, c.env, c.user));
r('GET', '/api/inicio', cad.inicio);
r('GET', '/api/config', cad.getConfig);
r('PUT', '/api/config', cad.putConfig);

r('GET', '/api/clientes', cad.listarClientes);
r('POST', '/api/clientes', cad.criarCliente);
r('GET', '/api/clientes/:id', cad.verCliente);
r('PUT', '/api/clientes/:id', cad.editarCliente);
r('DELETE', '/api/clientes/:id', cad.excluirCliente);
r('POST', '/api/clientes/:id/veiculos', cad.criarVeiculo);
r('GET', '/api/veiculos/:id', cad.verVeiculo);
r('PUT', '/api/veiculos/:id', cad.editarVeiculo);
r('DELETE', '/api/veiculos/:id', cad.excluirVeiculo);

r('GET', '/api/catalogo', cad.listarCatalogo);
r('POST', '/api/catalogo', cad.criarCatalogo);
r('PUT', '/api/catalogo/:id', cad.editarCatalogo);
r('DELETE', '/api/catalogo/:id', cad.removerCatalogo);

r('GET', '/api/orcamentos', doc.listarOrcamentos);
r('POST', '/api/orcamentos', doc.criarOrcamento);
r('GET', '/api/orcamentos/:id', doc.verOrcamento);
r('PUT', '/api/orcamentos/:id', doc.editarOrcamento);
r('DELETE', '/api/orcamentos/:id', doc.excluirOrcamento);
r('POST', '/api/orcamentos/:id/emitir', doc.emitirOrcamento);
r('POST', '/api/orcamentos/:id/cancelar', doc.cancelarOrcamento);
r('POST', '/api/orcamentos/:id/duplicar', doc.duplicarOrcamento);
r('POST', '/api/orcamentos/:id/converter', doc.converterOrcamento);
r('POST', '/api/orcamentos/:id/email', rel.enviarOrcamento);

r('GET', '/api/os', doc.listarOS);
r('POST', '/api/os', doc.criarOS);
r('GET', '/api/os/:id', doc.verOS);
r('PUT', '/api/os/:id', doc.editarOS);
r('DELETE', '/api/os/:id', doc.excluirOS);
r('POST', '/api/os/:id/itens', doc.adicionarItemOS);
r('PUT', '/api/os/:id/itens/:item', doc.editarItemOS);
r('DELETE', '/api/os/:id/itens/:item', doc.removerItemOS);
r('POST', '/api/os/:id/finalizar', doc.finalizarOS);
r('POST', '/api/os/:id/cancelar', doc.cancelarOS);
r('POST', '/api/os/:id/recebimento', doc.registrarRecebimento);
r('POST', '/api/os/:id/desfazer-recebimento', doc.desfazerRecebimento);
r('POST', '/api/os/:id/email', rel.enviarOS);
r('POST', '/api/os/:id/fotos', fot.adicionarFoto);
r('GET', '/api/fotos/:id', fot.verFoto);
r('DELETE', '/api/fotos/:id', fot.excluirFoto);
r('POST', '/api/recebimentos', doc.recebimentoConjunto);

r('GET', '/api/clientes/:id/financeiro', fin.financeiroCliente);
r('GET', '/api/movimentos', fin.listarMovimentos);
r('POST', '/api/movimentos', fin.criarMovimento);
r('POST', '/api/movimentos/:id/estornar', fin.estornarMovimento);

r('GET', '/api/despesas', desp.listarDespesas);
r('POST', '/api/despesas', desp.criarDespesa);
r('PUT', '/api/despesas/:id', desp.editarDespesa);
r('DELETE', '/api/despesas/:id', desp.excluirDespesa);
r('GET', '/api/despesas/categorias', desp.listarCategorias);
r('POST', '/api/despesas/categorias', desp.criarCategoria);
r('PUT', '/api/despesas/categorias/:id', desp.renomearCategoria);
r('DELETE', '/api/despesas/categorias/:id', desp.removerCategoria);

r('GET', '/api/relatorios', rel.relatorio);
r('POST', '/api/relatorios/email', rel.enviarRelatorio);
r('GET', '/api/relatorios/envios', rel.listarEnvios);

r('GET', '/api/admin/usuarios', adm.listarUsuarios, true);
r('POST', '/api/admin/usuarios', adm.criarUsuario, true);
r('PUT', '/api/admin/usuarios/:id', adm.editarUsuario, true);
r('GET', '/api/admin/historico', adm.historico, true);
r('GET', '/api/admin/estatisticas', adm.estatisticas, true);
r('POST', '/api/admin/os/:id/reabrir', doc.reabrirOS, true);

const SEGURANCA: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; " +
    "font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};

let HTTPS = false;
function comCabecalhos(res: Response) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(SEGURANCA)) h.set(k, v);
  if (HTTPS) h.set('strict-transport-security', 'max-age=31536000');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '');
  const metodo = req.method;

  // Proteção contra CSRF: escrita só via fetch do próprio app (cabeçalho customizado + SameSite=Strict)
  if (metodo !== 'GET' && req.headers.get('x-app') !== 'oficina') throw new HttpError(403, 'Requisição não permitida');

  if (path === '/api/login' && metodo === 'POST') return login(req, env);
  if (path === '/api/logout' && metodo === 'POST') return logout(req, env);

  const achadas = rotas.filter(([, re]) => re.test(path));
  if (!achadas.length) throw new HttpError(404, 'Rota não encontrada');
  const rota = achadas.find(([m]) => m === metodo);
  if (!rota) throw new HttpError(405, 'Método não permitido');

  const user = await usuarioDaSessao(req, env);
  if (!user) throw new HttpError(401, 'Sessão expirada. Entre novamente.');
  if (rota[4] && user.perfil !== 'admin') throw new HttpError(403, 'Acesso restrito ao administrador');

  const m = path.match(rota[1])!;
  const params: Record<string, string> = {};
  rota[2].forEach((p, i) => (params[p] = m[i + 1]));
  return rota[3]({ req, env, url, params, user });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    HTTPS = url.protocol === 'https:';
    if (url.pathname.startsWith('/api/')) {
      try {
        return comCabecalhos(await api(req, env, url));
      } catch (e) {
        if (e instanceof HttpError) return comCabecalhos(json({ erro: e.message, ...(e.extra || {}) }, e.status));
        const msg = String((e as Error)?.message || e);
        console.error('erro', msg);
        if (/limit|exceeded/i.test(msg)) return comCabecalhos(json({ erro: 'Limite diário do banco atingido. Tente novamente mais tarde.' }, 503));
        return comCabecalhos(json({ erro: 'Erro interno. Os dados não foram salvos.' }, 500));
      }
    }
    return comCabecalhos(await env.ASSETS.fetch(req));
  },
};

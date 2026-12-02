export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  RESEND_API_KEY?: string;   // segredo: npx wrangler secret put RESEND_API_KEY
  EMAIL_REMETENTE?: string;  // ex.: "MS Mecânica <relatorios@dominio-verificado.com.br>"
  EMAIL_API_URL?: string;    // opcional (testes); padrão https://api.resend.com/emails
}

export interface Usuario {
  id: number;
  nome: string;
  login: string;
  email: string | null;
  perfil: 'admin' | 'oficina';
}

export interface Ctx {
  req: Request;
  env: Env;
  url: URL;
  params: Record<string, string>;
  user: Usuario;
}

export class HttpError extends Error {
  constructor(public status: number, msg: string, public extra?: Record<string, unknown>) {
    super(msg);
  }
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

export async function corpo<T = Record<string, unknown>>(req: Request, max = 200_000): Promise<T> {
  const tam = Number(req.headers.get('content-length') || 0);
  if (tam > max) throw new HttpError(413, 'Dados muito grandes');
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'Dados inválidos');
  }
}

/** Texto obrigatório/opcional com limite. */
export function texto(v: unknown, max: number, obrigatorio = false, nome = 'Campo'): string | null {
  const s = v === undefined || v === null ? '' : String(v).trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  if (!s) {
    if (obrigatorio) throw new HttpError(400, `${nome} é obrigatório`);
    return null;
  }
  if (s.length > max) throw new HttpError(400, `${nome} muito longo (máx. ${max})`);
  return s;
}

export function id(v: unknown, nome = 'ID'): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `${nome} inválido`);
  return n;
}

export function inteiro(v: unknown, nome = 'Valor'): number {
  const n = Number(v);
  if (!Number.isInteger(n)) throw new HttpError(400, `${nome} inválido`);
  return n;
}

export function paginacao(url: URL, porPagina = 30) {
  const p = Math.max(1, Math.min(10_000, Number(url.searchParams.get('pagina')) || 1));
  return { limite: porPagina, offset: (p - 1) * porPagina, pagina: p };
}

/** Filtro de período (datas locais AAAA-MM-DD, fuso de Brasília). */
export function periodo(url: URL, coluna: string) {
  const w: string[] = [];
  const p: unknown[] = [];
  const de = url.searchParams.get('de');
  const ate = url.searchParams.get('ate');
  const ok = (d: string | null) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (ok(de)) { w.push(`date(${coluna}, '-3 hours') >= ?`); p.push(de); }
  if (ok(ate)) { w.push(`date(${coluna}, '-3 hours') <= ?`); p.push(ate); }
  return { w, p };
}

export function randomToken(bytes = 32): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256(s: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function registrar(env: Env, entidade: string, entidadeId: number | null, acao: string, usuarioId: number | null, detalhes?: unknown) {
  return env.DB.prepare(
    `INSERT INTO historico (entidade, entidade_id, acao, usuario_id, detalhes) VALUES (?, ?, ?, ?, ?)`,
  ).bind(entidade, entidadeId, acao, usuarioId, detalhes === undefined ? null : JSON.stringify(detalhes));
}

export const conflito = () =>
  new HttpError(409, 'Este registro foi alterado em outro aparelho. Recarregue a tela para ver a versão atual.', { codigo: 'conflito' });

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function email(v: unknown, nome = 'E-mail'): string | null {
  const e = texto(v, 120)?.toLowerCase() ?? null;
  if (e && !EMAIL_RE.test(e)) throw new HttpError(400, `${nome} inválido`);
  return e;
}

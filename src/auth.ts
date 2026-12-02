import { Env, HttpError, Usuario, corpo, json, randomToken, registrar, sha256, texto } from './http';

const SESSAO_DIAS = 30;
const PBKDF2_ITER = 100_000; // máximo suportado pelo Workers
const MAX_FALHAS_USUARIO = 5;  // por usuário
const MAX_FALHAS_IP = 20;      // por IP (mais alto: vários aparelhos podem sair do mesmo IP)
const BLOQUEIO_MIN = 15;

const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function hashSenha(senha: string, saltB64?: string) {
  const salt = saltB64 ? deB64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, key, 256);
  return { hash: b64(bits), salt: b64(salt) };
}

function igual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function validarSenhaNova(s: unknown): string {
  const senha = String(s ?? '');
  if (senha.length < 8) throw new HttpError(400, 'A senha precisa ter pelo menos 8 caracteres');
  if (senha.length > 200) throw new HttpError(400, 'Senha muito longa');
  return senha;
}

function cookie(req: Request, valor: string, maxAge: number) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `sessao=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

function lerCookie(req: Request) {
  const m = (req.headers.get('cookie') || '').match(/(?:^|;\s*)sessao=([a-f0-9]{64})/);
  return m ? m[1] : null;
}

export async function usuarioDaSessao(req: Request, env: Env): Promise<Usuario | null> {
  const token = lerCookie(req);
  if (!token) return null;
  return env.DB.prepare(
    `SELECT u.id, u.nome, u.login, u.email, u.perfil FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token_hash = ? AND s.expira_em > datetime('now') AND u.ativo = 1`,
  ).bind(await sha256(token)).first<Usuario>();
}

async function bloqueado(env: Env, chaves: string[]) {
  const r = await env.DB.prepare(
    `SELECT MAX(bloqueado_ate) AS ate FROM tentativas_login WHERE chave IN (${chaves.map(() => '?').join(',')}) AND bloqueado_ate > datetime('now')`,
  ).bind(...chaves).first<{ ate: string | null }>();
  return r?.ate || null;
}

async function registrarFalha(env: Env, chaves: string[]) {
  await env.DB.batch(chaves.map((c) =>
    env.DB.prepare(
      `INSERT INTO tentativas_login (chave, falhas, atualizado_em) VALUES (?, 1, datetime('now'))
       ON CONFLICT(chave) DO UPDATE SET
         falhas = CASE WHEN atualizado_em < datetime('now', '-${BLOQUEIO_MIN} minutes') THEN 1 ELSE falhas + 1 END,
         atualizado_em = datetime('now')`,
    ).bind(c),
  ).concat(chaves.map((c) =>
    env.DB.prepare(
      `UPDATE tentativas_login SET bloqueado_ate = datetime('now', '+${BLOQUEIO_MIN} minutes'), falhas = 0
       WHERE chave = ? AND falhas >= ?`,
    ).bind(c, c.startsWith('ip:') ? MAX_FALHAS_IP : MAX_FALHAS_USUARIO),
  )));
}

export async function login(req: Request, env: Env) {
  const b = await corpo<{ login?: string; senha?: string }>(req);
  const ident = (texto(b.login, 150) || '').toLowerCase();
  const senha = String(b.senha ?? '');
  if (!ident || !senha) throw new HttpError(400, 'Informe usuário e senha');
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  const chaves = [`ip:${ip}`, `u:${ident}`];
  if (await bloqueado(env, chaves)) {
    throw new HttpError(429, `Muitas tentativas. Aguarde ${BLOQUEIO_MIN} minutos e tente novamente.`);
  }
  const u = await env.DB.prepare(
    `SELECT * FROM usuarios WHERE (login = ? OR email = ?) AND ativo = 1`,
  ).bind(ident, ident).first<Usuario & { senha_hash: string; senha_salt: string }>();
  const { hash } = await hashSenha(senha, u?.senha_salt ?? 'AAAAAAAAAAAAAAAAAAAAAA==');
  if (!u || !igual(hash, u.senha_hash)) {
    await registrarFalha(env, chaves);
    throw new HttpError(401, 'Usuário ou senha incorretos');
  }
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM tentativas_login WHERE chave IN (?, ?)`).bind(...chaves),
    env.DB.prepare(`DELETE FROM sessoes WHERE expira_em <= datetime('now')`),
    env.DB.prepare(`INSERT INTO sessoes (token_hash, usuario_id, expira_em) VALUES (?, ?, datetime('now', '+${SESSAO_DIAS} days'))`)
      .bind(await sha256(token), u.id),
  ]);
  return json(
    { id: u.id, nome: u.nome, login: u.login, perfil: u.perfil },
    200,
    { 'set-cookie': cookie(req, token, SESSAO_DIAS * 86400) },
  );
}

export async function logout(req: Request, env: Env) {
  const token = lerCookie(req);
  if (token) await env.DB.prepare(`DELETE FROM sessoes WHERE token_hash = ?`).bind(await sha256(token)).run();
  return json({ ok: true }, 200, { 'set-cookie': cookie(req, '', 0) });
}

export async function trocarSenha(req: Request, env: Env, user: Usuario) {
  const b = await corpo<{ atual?: string; nova?: string }>(req);
  const u = await env.DB.prepare(`SELECT senha_hash, senha_salt FROM usuarios WHERE id = ?`).bind(user.id)
    .first<{ senha_hash: string; senha_salt: string }>();
  const atual = await hashSenha(String(b.atual ?? ''), u!.senha_salt);
  if (!igual(atual.hash, u!.senha_hash)) throw new HttpError(400, 'Senha atual incorreta');
  const nova = validarSenhaNova(b.nova);
  const { hash, salt } = await hashSenha(nova);
  const tokenAtual = lerCookie(req);
  await env.DB.batch([
    env.DB.prepare(`UPDATE usuarios SET senha_hash = ?, senha_salt = ?, atualizado_em = datetime('now') WHERE id = ?`).bind(hash, salt, user.id),
    // encerra as outras sessões
    env.DB.prepare(`DELETE FROM sessoes WHERE usuario_id = ? AND token_hash <> ?`).bind(user.id, tokenAtual ? await sha256(tokenAtual) : ''),
    registrar(env, 'usuario', user.id, 'senha_alterada', user.id),
  ]);
  return json({ ok: true });
}

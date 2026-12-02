import { Ctx, HttpError, corpo, id, json, paginacao, registrar, texto } from './http';
import { hashSenha, validarSenhaNova } from './auth';

// Somente o perfil "admin" (BRAWIX) chega aqui — checado no roteador.

export async function listarUsuarios(c: Ctx) {
  const r = await c.env.DB.prepare(
    `SELECT u.id, u.nome, u.login, u.email, u.perfil, u.ativo, u.criado_em,
       (SELECT MAX(s.criado_em) FROM sessoes s WHERE s.usuario_id = u.id) AS ultimo_login
     FROM usuarios u ORDER BY u.perfil, u.nome`,
  ).all();
  return json(r.results);
}

function dadosUsuario(b: Record<string, unknown>) {
  const nome = texto(b.nome, 80, true, 'Nome')!;
  const login = texto(b.login, 40, true, 'Usuário')!.toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(login)) throw new HttpError(400, 'Usuário deve ter 3 a 40 caracteres: letras, números, ponto, hífen ou _');
  const email = texto(b.email, 120)?.toLowerCase() ?? null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new HttpError(400, 'E-mail inválido');
  return { nome, login, email };
}

/** Cria o usuário da oficina (só existe um usuário operacional). */
export async function criarUsuario(c: Ctx) {
  const b = await corpo(c.req);
  const d = dadosUsuario(b);
  const ja = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM usuarios WHERE perfil = 'oficina'`).first<{ n: number }>();
  if (ja && ja.n > 0) throw new HttpError(400, 'O usuário da oficina já existe. Use "Redefinir senha".');
  const senha = validarSenhaNova(b.senha);
  const { hash, salt } = await hashSenha(senha);
  try {
    const r = await c.env.DB.prepare(
      `INSERT INTO usuarios (nome, login, email, perfil, senha_hash, senha_salt) VALUES (?, ?, ?, 'oficina', ?, ?) RETURNING id`,
    ).bind(d.nome, d.login, d.email, hash, salt).first<{ id: number }>();
    await registrar(c.env, 'usuario', r!.id, 'criado', c.user.id, { login: d.login }).run();
    return json({ id: r!.id }, 201);
  } catch {
    throw new HttpError(409, 'Usuário ou e-mail já em uso');
  }
}

export async function editarUsuario(c: Ctx) {
  const uid = id(c.params.id);
  const b = await corpo(c.req);
  const alvo = await c.env.DB.prepare(`SELECT id, perfil FROM usuarios WHERE id = ?`).bind(uid).first<{ id: number; perfil: string }>();
  if (!alvo) throw new HttpError(404, 'Usuário não encontrado');
  const d = dadosUsuario(b);
  const ativo = b.ativo === false || b.ativo === 0 ? 0 : 1;
  if (uid === c.user.id && !ativo) throw new HttpError(400, 'Você não pode desativar o próprio acesso');
  const stmts = [
    c.env.DB.prepare(`UPDATE usuarios SET nome = ?, login = ?, email = ?, ativo = ?, atualizado_em = datetime('now') WHERE id = ?`)
      .bind(d.nome, d.login, d.email, ativo, uid),
  ];
  const acoes: string[] = ['dados_alterados'];
  if (b.senha) {
    const { hash, salt } = await hashSenha(validarSenhaNova(b.senha));
    stmts.push(c.env.DB.prepare(`UPDATE usuarios SET senha_hash = ?, senha_salt = ? WHERE id = ?`).bind(hash, salt, uid));
    stmts.push(c.env.DB.prepare(`DELETE FROM sessoes WHERE usuario_id = ?`).bind(uid)); // derruba sessões antigas
    stmts.push(c.env.DB.prepare(`DELETE FROM tentativas_login WHERE chave = ?`).bind(`u:${d.login}`));
    acoes.push('senha_redefinida');
  }
  if (!ativo) stmts.push(c.env.DB.prepare(`DELETE FROM sessoes WHERE usuario_id = ?`).bind(uid));
  stmts.push(registrar(c.env, 'usuario', uid, acoes.join('+'), c.user.id, { login: d.login, ativo }));
  try {
    await c.env.DB.batch(stmts);
  } catch {
    throw new HttpError(409, 'Usuário ou e-mail já em uso');
  }
  return json({ ok: true });
}

export async function historico(c: Ctx) {
  const { limite, offset } = paginacao(c.url, 50);
  const ent = c.url.searchParams.get('entidade');
  const eid = c.url.searchParams.get('entidade_id');
  const w: string[] = [];
  const p: unknown[] = [];
  if (ent) { w.push('h.entidade = ?'); p.push(ent); }
  if (eid) { w.push('h.entidade_id = ?'); p.push(Number(eid)); }
  const r = await c.env.DB.prepare(
    `SELECT h.id, h.entidade, h.entidade_id, h.acao, h.detalhes, h.criado_em, u.nome AS usuario
     FROM historico h LEFT JOIN usuarios u ON u.id = h.usuario_id
     ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY h.id DESC LIMIT ? OFFSET ?`,
  ).bind(...p, limite + 1, offset).all();
  return json({ itens: r.results.slice(0, limite), mais: r.results.length > limite });
}

/** Números simples para acompanhar o consumo do banco. */
export async function estatisticas(c: Ctx) {
  const tabelas = ['clientes', 'veiculos', 'catalogo', 'orcamentos', 'orcamento_itens', 'ordens_servico', 'os_itens', 'historico', 'sessoes', 'envios_email', 'movimentos', 'alocacoes', 'despesas'];
  const r = await c.env.DB.batch(tabelas.map((t) => c.env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`)));
  const out: Record<string, number> = {};
  tabelas.forEach((t, i) => (out[t] = (r[i].results[0] as { n: number }).n));
  return json(out);
}

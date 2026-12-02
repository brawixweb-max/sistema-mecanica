// Sistema Oficina Mecânica - Cloudflare Worker (API + assets estáticos)
// Banco: D1 (binding DB). Front: ./public (binding ASSETS).

const SESSAO_DIAS = 30;
const PBKDF2_ITER = 100000;

// ---------- utilitários ----------
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
const erro = (msg, status = 400) => json({ erro: msg }, status);

class HttpError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

const txt = (v, max = 2000) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};
const num = (v, def = 0) => {
  if (v === undefined || v === null || v === '') return def;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : def;
};
const int = (v) => {
  if (v === undefined || v === null || v === '') return null;
  const n = parseInt(String(v).replace(/\D/g, ''), 10);
  return Number.isFinite(n) ? n : null;
};

function b64(buf) {
  let s = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function randomHex(n = 32) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function hashSenha(senha, saltB64) {
  const salt = saltB64
    ? Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0))
    : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER },
    key,
    256,
  );
  return { hash: b64(bits), salt: b64(salt) };
}
function igual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function cookieSessao(req, token, maxAge) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `sessao=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}
function lerCookie(req, nome) {
  const c = req.headers.get('cookie') || '';
  const m = c.match(new RegExp('(?:^|;\\s*)' + nome + '=([^;]+)'));
  return m ? m[1] : null;
}
async function body(req) {
  try { return await req.json(); } catch { throw new HttpError(400, 'JSON inválido'); }
}

// ---------- auth ----------
async function usuarioDaSessao(req, env) {
  const token = lerCookie(req, 'sessao');
  if (!token) return null;
  return env.DB.prepare(
    `SELECT u.id, u.nome, u.login FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id
     WHERE s.token = ? AND s.expira_em > datetime('now')`,
  ).bind(token).first();
}
async function criarSessao(req, env, usuarioId) {
  const token = randomHex(32);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM sessoes WHERE expira_em <= datetime('now')`),
    env.DB.prepare(`INSERT INTO sessoes (token, usuario_id, expira_em) VALUES (?, ?, datetime('now', '+${SESSAO_DIAS} days'))`)
      .bind(token, usuarioId),
  ]);
  return cookieSessao(req, token, SESSAO_DIAS * 86400);
}

// ---------- documentos (orçamento / OS) ----------
const STATUS = {
  orcamento: ['aberto', 'aprovado', 'recusado'],
  os: ['aberta', 'fechada', 'cancelada'],
};
const TOTAL_SQL = `(SELECT COALESCE(SUM(i.quantidade * i.valor_unitario), 0) FROM itens i WHERE i.documento_id = d.id)`;

function normalizarItens(lista) {
  if (!Array.isArray(lista)) return [];
  return lista
    .map((it, idx) => ({
      tipo: it.tipo === 'servico' ? 'servico' : 'peca',
      descricao: txt(it.descricao, 300),
      quantidade: num(it.quantidade, 1),
      valor_unitario: num(it.valor_unitario, 0),
      ordem: idx,
    }))
    .filter((it) => it.descricao);
}
function insertsItens(env, docId, itens) {
  return itens.map((it) =>
    env.DB.prepare(
      `INSERT INTO itens (documento_id, tipo, descricao, quantidade, valor_unitario, ordem) VALUES (?, ?, ?, ?, ?, ?)`,
    ).bind(docId, it.tipo, it.descricao, it.quantidade, it.valor_unitario, it.ordem),
  );
}
async function carregarDocumento(env, id) {
  const doc = await env.DB.prepare(
    `SELECT d.*, ${TOTAL_SQL} AS subtotal FROM documentos d WHERE d.id = ?`,
  ).bind(id).first();
  if (!doc) throw new HttpError(404, 'Documento não encontrado');
  const [cliente, veiculo, itens, origem, derivada] = await Promise.all([
    env.DB.prepare(`SELECT * FROM clientes WHERE id = ?`).bind(doc.cliente_id).first(),
    doc.veiculo_id ? env.DB.prepare(`SELECT * FROM veiculos WHERE id = ?`).bind(doc.veiculo_id).first() : null,
    env.DB.prepare(`SELECT * FROM itens WHERE documento_id = ? ORDER BY ordem, id`).bind(id).all(),
    doc.origem_id ? env.DB.prepare(`SELECT id, tipo, numero FROM documentos WHERE id = ?`).bind(doc.origem_id).first() : null,
    env.DB.prepare(`SELECT id, tipo, numero FROM documentos WHERE origem_id = ?`).bind(id).first(),
  ]);
  doc.total = Math.max(0, doc.subtotal - (doc.desconto || 0));
  return { ...doc, cliente, veiculo, itens: itens.results, origem, derivada };
}
async function validarClienteVeiculo(env, clienteId, veiculoId) {
  const c = await env.DB.prepare(`SELECT id FROM clientes WHERE id = ?`).bind(clienteId).first();
  if (!c) throw new HttpError(400, 'Cliente inválido');
  if (veiculoId) {
    const v = await env.DB.prepare(`SELECT id FROM veiculos WHERE id = ? AND cliente_id = ?`).bind(veiculoId, clienteId).first();
    if (!v) throw new HttpError(400, 'Veículo não pertence ao cliente');
  }
}
function camposDoc(b) {
  return {
    km: int(b.km),
    problema: txt(b.problema),
    observacoes: txt(b.observacoes),
    desconto: Math.max(0, num(b.desconto, 0)),
    forma_pagamento: txt(b.forma_pagamento, 200),
    validade_dias: int(b.validade_dias),
  };
}
async function atualizarKmVeiculo(env, veiculoId, km) {
  if (veiculoId && km) {
    await env.DB.prepare(`UPDATE veiculos SET km = ? WHERE id = ? AND (km IS NULL OR km < ?)`).bind(km, veiculoId, km).run();
  }
}

// ---------- rotas ----------
async function api(req, env, url) {
  const path = url.pathname.replace(/\/+$/, '');
  const m = req.method;
  const seg = path.split('/').filter(Boolean); // ['api', ...]

  // públicas
  if (path === '/api/status' && m === 'GET') {
    const u = await env.DB.prepare(`SELECT COUNT(*) AS n FROM usuarios`).first();
    const nome = await env.DB.prepare(`SELECT valor FROM config WHERE chave = 'nome'`).first();
    return json({ configurado: u.n > 0, nome_oficina: nome?.valor || null });
  }
  if (path === '/api/setup' && m === 'POST') {
    const u = await env.DB.prepare(`SELECT COUNT(*) AS n FROM usuarios`).first();
    if (u.n > 0) return erro('Sistema já configurado', 403);
    const b = await body(req);
    const nome = txt(b.nome, 100), login = txt(b.login, 60)?.toLowerCase(), senha = String(b.senha || '');
    if (!nome || !login || senha.length < 6) return erro('Informe nome, usuário e senha (mínimo 6 caracteres)');
    const { hash, salt } = await hashSenha(senha);
    const r = await env.DB.prepare(`INSERT INTO usuarios (nome, login, senha_hash, senha_salt) VALUES (?, ?, ?, ?) RETURNING id`)
      .bind(nome, login, hash, salt).first();
    const nomeOficina = txt(b.nome_oficina, 120);
    if (nomeOficina) await env.DB.prepare(`INSERT OR REPLACE INTO config (chave, valor) VALUES ('nome', ?)`).bind(nomeOficina).run();
    const cookie = await criarSessao(req, env, r.id);
    return json({ ok: true }, 200, { 'set-cookie': cookie });
  }
  if (path === '/api/login' && m === 'POST') {
    const b = await body(req);
    const login = txt(b.login, 60)?.toLowerCase();
    const u = login && await env.DB.prepare(`SELECT * FROM usuarios WHERE login = ?`).bind(login).first();
    if (!u) { await hashSenha('x'); return erro('Usuário ou senha incorretos', 401); }
    const { hash } = await hashSenha(String(b.senha || ''), u.senha_salt);
    if (!igual(hash, u.senha_hash)) return erro('Usuário ou senha incorretos', 401);
    const cookie = await criarSessao(req, env, u.id);
    return json({ ok: true, nome: u.nome }, 200, { 'set-cookie': cookie });
  }
  if (path === '/api/logout' && m === 'POST') {
    const token = lerCookie(req, 'sessao');
    if (token) await env.DB.prepare(`DELETE FROM sessoes WHERE token = ?`).bind(token).run();
    return json({ ok: true }, 200, { 'set-cookie': cookieSessao(req, '', 0) });
  }

  // daqui pra baixo, precisa estar logado
  const user = await usuarioDaSessao(req, env);
  if (!user) return erro('Não autenticado', 401);

  if (path === '/api/me' && m === 'GET') return json(user);

  if (path === '/api/senha' && m === 'POST') {
    const b = await body(req);
    const u = await env.DB.prepare(`SELECT * FROM usuarios WHERE id = ?`).bind(user.id).first();
    const atual = await hashSenha(String(b.atual || ''), u.senha_salt);
    if (!igual(atual.hash, u.senha_hash)) return erro('Senha atual incorreta', 400);
    const nova = String(b.nova || '');
    if (nova.length < 6) return erro('A nova senha precisa ter pelo menos 6 caracteres');
    const { hash, salt } = await hashSenha(nova);
    await env.DB.prepare(`UPDATE usuarios SET senha_hash = ?, senha_salt = ? WHERE id = ?`).bind(hash, salt, user.id).run();
    return json({ ok: true });
  }

  // config da oficina
  if (path === '/api/config') {
    const CHAVES = ['nome', 'documento', 'telefone', 'email', 'endereco', 'rodape', 'logo', 'validade_padrao'];
    if (m === 'GET') {
      const r = await env.DB.prepare(`SELECT chave, valor FROM config`).all();
      const cfg = {};
      for (const row of r.results) cfg[row.chave] = row.valor;
      return json(cfg);
    }
    if (m === 'PUT') {
      const b = await body(req);
      const stmts = [];
      for (const k of CHAVES) {
        if (!(k in b)) continue;
        const max = k === 'logo' ? 400000 : 1000;
        const v = txt(b[k], max);
        if (k === 'logo' && v && !/^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(v)) return erro('Logo inválida');
        stmts.push(env.DB.prepare(`INSERT OR REPLACE INTO config (chave, valor) VALUES (?, ?)`).bind(k, v));
      }
      if (stmts.length) await env.DB.batch(stmts);
      return json({ ok: true });
    }
  }

  // painel inicial
  if (path === '/api/resumo' && m === 'GET') {
    const [abertas, orc, mes, clientes] = await Promise.all([
      env.DB.prepare(
        `SELECT d.id, d.numero, d.criado_em, d.problema, c.nome AS cliente, v.modelo, v.placa,
                ${TOTAL_SQL} - d.desconto AS total
         FROM documentos d JOIN clientes c ON c.id = d.cliente_id LEFT JOIN veiculos v ON v.id = d.veiculo_id
         WHERE d.tipo = 'os' AND d.status = 'aberta' ORDER BY d.criado_em ASC LIMIT 50`,
      ).all(),
      env.DB.prepare(`SELECT COUNT(*) AS n FROM documentos WHERE tipo = 'orcamento' AND status = 'aberto'`).first(),
      env.DB.prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(${TOTAL_SQL} - d.desconto), 0) AS total FROM documentos d
         WHERE d.tipo = 'os' AND d.status = 'fechada'
           AND strftime('%Y-%m', d.fechado_em, '-3 hours') = strftime('%Y-%m', 'now', '-3 hours')`,
      ).first(),
      env.DB.prepare(`SELECT COUNT(*) AS n FROM clientes`).first(),
    ]);
    return json({
      os_abertas: abertas.results,
      orcamentos_abertos: orc.n,
      fechadas_mes: mes.n,
      faturado_mes: mes.total,
      total_clientes: clientes.n,
    });
  }

  // clientes
  if (seg[1] === 'clientes') {
    const id = seg[2] ? int(seg[2]) : null;
    if (!id && m === 'GET') {
      const q = txt(url.searchParams.get('q'), 100);
      let r;
      if (q) {
        const like = `%${q}%`;
        const placa = `%${q.replace(/[\s-]/g, '')}%`;
        r = await env.DB.prepare(
          `SELECT c.*, (SELECT COUNT(*) FROM veiculos v WHERE v.cliente_id = c.id) AS qtd_veiculos,
                  (SELECT GROUP_CONCAT(COALESCE(v.placa, v.modelo), ', ') FROM veiculos v WHERE v.cliente_id = c.id) AS veiculos_resumo
           FROM clientes c
           WHERE c.nome LIKE ? OR c.telefone LIKE ? OR c.documento LIKE ?
              OR EXISTS (SELECT 1 FROM veiculos v WHERE v.cliente_id = c.id
                         AND (REPLACE(REPLACE(v.placa,'-',''),' ','') LIKE ? OR v.modelo LIKE ?))
           ORDER BY c.nome COLLATE NOCASE LIMIT 100`,
        ).bind(like, like, like, placa, like).all();
      } else {
        r = await env.DB.prepare(
          `SELECT c.*, (SELECT COUNT(*) FROM veiculos v WHERE v.cliente_id = c.id) AS qtd_veiculos,
                  (SELECT GROUP_CONCAT(COALESCE(v.placa, v.modelo), ', ') FROM veiculos v WHERE v.cliente_id = c.id) AS veiculos_resumo
           FROM clientes c ORDER BY c.nome COLLATE NOCASE LIMIT 500`,
        ).all();
      }
      return json(r.results);
    }
    if (!id && m === 'POST') {
      const b = await body(req);
      const nome = txt(b.nome, 150);
      if (!nome) return erro('Informe o nome do cliente');
      const r = await env.DB.prepare(
        `INSERT INTO clientes (nome, telefone, documento, email, endereco, observacoes) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
      ).bind(nome, txt(b.telefone, 40), txt(b.documento, 30), txt(b.email, 150), txt(b.endereco, 300), txt(b.observacoes)).first();
      return json({ id: r.id }, 201);
    }
    if (id && seg[3] === 'veiculos' && m === 'POST') {
      const c = await env.DB.prepare(`SELECT id FROM clientes WHERE id = ?`).bind(id).first();
      if (!c) return erro('Cliente não encontrado', 404);
      const b = await body(req);
      const modelo = txt(b.modelo, 100);
      if (!modelo) return erro('Informe o modelo do veículo');
      const r = await env.DB.prepare(
        `INSERT INTO veiculos (cliente_id, placa, marca, modelo, ano, cor, km, observacoes) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      ).bind(id, txt(b.placa, 10)?.toUpperCase() ?? null, txt(b.marca, 60), modelo, txt(b.ano, 20), txt(b.cor, 30), int(b.km), txt(b.observacoes)).first();
      return json({ id: r.id }, 201);
    }
    if (id && !seg[3]) {
      if (m === 'GET') {
        const c = await env.DB.prepare(`SELECT * FROM clientes WHERE id = ?`).bind(id).first();
        if (!c) return erro('Cliente não encontrado', 404);
        const [veiculos, docs] = await Promise.all([
          env.DB.prepare(`SELECT * FROM veiculos WHERE cliente_id = ? ORDER BY id`).bind(id).all(),
          env.DB.prepare(
            `SELECT d.id, d.tipo, d.numero, d.status, d.criado_em, d.fechado_em, d.veiculo_id, v.modelo, v.placa,
                    ${TOTAL_SQL} - d.desconto AS total
             FROM documentos d LEFT JOIN veiculos v ON v.id = d.veiculo_id
             WHERE d.cliente_id = ? ORDER BY d.criado_em DESC LIMIT 200`,
          ).bind(id).all(),
        ]);
        return json({ ...c, veiculos: veiculos.results, documentos: docs.results });
      }
      if (m === 'PUT') {
        const b = await body(req);
        const nome = txt(b.nome, 150);
        if (!nome) return erro('Informe o nome do cliente');
        await env.DB.prepare(
          `UPDATE clientes SET nome = ?, telefone = ?, documento = ?, email = ?, endereco = ?, observacoes = ? WHERE id = ?`,
        ).bind(nome, txt(b.telefone, 40), txt(b.documento, 30), txt(b.email, 150), txt(b.endereco, 300), txt(b.observacoes), id).run();
        return json({ ok: true });
      }
      if (m === 'DELETE') {
        const d = await env.DB.prepare(`SELECT COUNT(*) AS n FROM documentos WHERE cliente_id = ?`).bind(id).first();
        if (d.n > 0) return erro('Este cliente tem orçamentos ou OS e não pode ser excluído');
        await env.DB.batch([
          env.DB.prepare(`DELETE FROM veiculos WHERE cliente_id = ?`).bind(id),
          env.DB.prepare(`DELETE FROM clientes WHERE id = ?`).bind(id),
        ]);
        return json({ ok: true });
      }
    }
  }

  // veículos
  if (seg[1] === 'veiculos' && seg[2]) {
    const id = int(seg[2]);
    if (m === 'PUT') {
      const b = await body(req);
      const modelo = txt(b.modelo, 100);
      if (!modelo) return erro('Informe o modelo do veículo');
      await env.DB.prepare(
        `UPDATE veiculos SET placa = ?, marca = ?, modelo = ?, ano = ?, cor = ?, km = ?, observacoes = ? WHERE id = ?`,
      ).bind(txt(b.placa, 10)?.toUpperCase() ?? null, txt(b.marca, 60), modelo, txt(b.ano, 20), txt(b.cor, 30), int(b.km), txt(b.observacoes), id).run();
      return json({ ok: true });
    }
    if (m === 'DELETE') {
      const d = await env.DB.prepare(`SELECT COUNT(*) AS n FROM documentos WHERE veiculo_id = ?`).bind(id).first();
      if (d.n > 0) return erro('Este veículo tem orçamentos ou OS e não pode ser excluído');
      await env.DB.prepare(`DELETE FROM veiculos WHERE id = ?`).bind(id).run();
      return json({ ok: true });
    }
  }

  // documentos
  if (seg[1] === 'documentos') {
    const id = seg[2] ? int(seg[2]) : null;
    const acao = seg[3];

    if (!id && m === 'GET') {
      const tipo = url.searchParams.get('tipo') === 'orcamento' ? 'orcamento' : 'os';
      const status = txt(url.searchParams.get('status'), 20);
      const q = txt(url.searchParams.get('q'), 100);
      const where = ['d.tipo = ?'];
      const params = [tipo];
      if (status && STATUS[tipo].includes(status)) { where.push('d.status = ?'); params.push(status); }
      if (q) {
        const like = `%${q}%`;
        where.push(`(c.nome LIKE ? OR v.modelo LIKE ? OR REPLACE(v.placa,'-','') LIKE ? OR CAST(d.numero AS TEXT) = ?)`);
        params.push(like, like, `%${q.replace(/[\s-]/g, '')}%`, q.replace(/\D/g, '') || '-1');
      }
      const r = await env.DB.prepare(
        `SELECT d.id, d.tipo, d.numero, d.status, d.criado_em, d.fechado_em, c.nome AS cliente, v.modelo, v.placa,
                ${TOTAL_SQL} - d.desconto AS total
         FROM documentos d JOIN clientes c ON c.id = d.cliente_id LEFT JOIN veiculos v ON v.id = d.veiculo_id
         WHERE ${where.join(' AND ')} ORDER BY d.criado_em DESC LIMIT 300`,
      ).bind(...params).all();
      return json(r.results);
    }

    if (!id && m === 'POST') {
      const b = await body(req);
      const tipo = b.tipo === 'orcamento' ? 'orcamento' : 'os';
      const clienteId = int(b.cliente_id);
      const veiculoId = int(b.veiculo_id);
      if (!clienteId) return erro('Selecione o cliente');
      await validarClienteVeiculo(env, clienteId, veiculoId);
      const f = camposDoc(b);
      const status = tipo === 'os' ? 'aberta' : 'aberto';
      const r = await env.DB.prepare(
        `INSERT INTO documentos (tipo, numero, cliente_id, veiculo_id, status, km, problema, observacoes, desconto, forma_pagamento, validade_dias)
         VALUES (?, (SELECT COALESCE(MAX(numero), 0) + 1 FROM documentos WHERE tipo = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      ).bind(tipo, tipo, clienteId, veiculoId, status, f.km, f.problema, f.observacoes, f.desconto, f.forma_pagamento, tipo === 'orcamento' ? f.validade_dias : null).first();
      const itens = normalizarItens(b.itens);
      if (itens.length) await env.DB.batch(insertsItens(env, r.id, itens));
      await atualizarKmVeiculo(env, veiculoId, f.km);
      return json({ id: r.id }, 201);
    }

    if (id && !acao) {
      if (m === 'GET') return json(await carregarDocumento(env, id));
      if (m === 'PUT') {
        const atual = await env.DB.prepare(`SELECT * FROM documentos WHERE id = ?`).bind(id).first();
        if (!atual) return erro('Documento não encontrado', 404);
        if (atual.tipo === 'os' && atual.status !== 'aberta') return erro('Só é possível editar OS aberta. Reabra a OS para alterar.');
        const b = await body(req);
        const clienteId = int(b.cliente_id) || atual.cliente_id;
        const veiculoId = 'veiculo_id' in b ? int(b.veiculo_id) : atual.veiculo_id;
        await validarClienteVeiculo(env, clienteId, veiculoId);
        const f = camposDoc(b);
        const itens = normalizarItens(b.itens);
        await env.DB.batch([
          env.DB.prepare(
            `UPDATE documentos SET cliente_id = ?, veiculo_id = ?, km = ?, problema = ?, observacoes = ?, desconto = ?, forma_pagamento = ?, validade_dias = ? WHERE id = ?`,
          ).bind(clienteId, veiculoId, f.km, f.problema, f.observacoes, f.desconto, f.forma_pagamento, atual.tipo === 'orcamento' ? f.validade_dias : null, id),
          env.DB.prepare(`DELETE FROM itens WHERE documento_id = ?`).bind(id),
          ...insertsItens(env, id, itens),
        ]);
        await atualizarKmVeiculo(env, veiculoId, f.km);
        return json({ ok: true });
      }
      if (m === 'DELETE') {
        const atual = await env.DB.prepare(`SELECT tipo, status FROM documentos WHERE id = ?`).bind(id).first();
        if (!atual) return erro('Documento não encontrado', 404);
        if (atual.tipo === 'os' && atual.status === 'fechada') return erro('OS fechada não pode ser excluída');
        await env.DB.batch([
          env.DB.prepare(`UPDATE documentos SET origem_id = NULL WHERE origem_id = ?`).bind(id),
          env.DB.prepare(`DELETE FROM itens WHERE documento_id = ?`).bind(id),
          env.DB.prepare(`DELETE FROM documentos WHERE id = ?`).bind(id),
        ]);
        return json({ ok: true });
      }
    }

    if (id && acao && m === 'POST') {
      const atual = await env.DB.prepare(`SELECT * FROM documentos WHERE id = ?`).bind(id).first();
      if (!atual) return erro('Documento não encontrado', 404);
      const transicoes = {
        os: { fechar: ['aberta', 'fechada'], reabrir: ['fechada|cancelada', 'aberta'], cancelar: ['aberta', 'cancelada'] },
        orcamento: { aprovar: ['aberto|recusado', 'aprovado'], recusar: ['aberto|aprovado', 'recusado'], reabrir: ['aprovado|recusado', 'aberto'] },
      };
      const t = transicoes[atual.tipo][acao];
      if (t) {
        if (!t[0].split('|').includes(atual.status)) return erro(`Não é possível ${acao} neste status (${atual.status})`);
        const fechado = acao === 'fechar' ? `datetime('now')` : acao === 'reabrir' ? 'NULL' : 'fechado_em';
        await env.DB.prepare(`UPDATE documentos SET status = ?, fechado_em = ${fechado} WHERE id = ?`).bind(t[1], id).run();
        return json({ ok: true });
      }
      if (acao === 'gerar-os' && atual.tipo === 'orcamento') {
        const ja = await env.DB.prepare(`SELECT id FROM documentos WHERE origem_id = ?`).bind(id).first();
        if (ja) return json({ id: ja.id });
        const r = await env.DB.prepare(
          `INSERT INTO documentos (tipo, numero, cliente_id, veiculo_id, status, km, problema, observacoes, desconto, forma_pagamento, origem_id)
           VALUES ('os', (SELECT COALESCE(MAX(numero), 0) + 1 FROM documentos WHERE tipo = 'os'), ?, ?, 'aberta', ?, ?, ?, ?, ?, ?) RETURNING id`,
        ).bind(atual.cliente_id, atual.veiculo_id, atual.km, atual.problema, atual.observacoes, atual.desconto, atual.forma_pagamento, id).first();
        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO itens (documento_id, tipo, descricao, quantidade, valor_unitario, ordem)
             SELECT ?, tipo, descricao, quantidade, valor_unitario, ordem FROM itens WHERE documento_id = ?`,
          ).bind(r.id, id),
          env.DB.prepare(`UPDATE documentos SET status = 'aprovado' WHERE id = ?`).bind(id),
        ]);
        return json({ id: r.id }, 201);
      }
      return erro('Ação inválida', 404);
    }
  }

  return erro('Rota não encontrada', 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await api(req, env, url);
      } catch (e) {
        if (e instanceof HttpError) return erro(e.message, e.status);
        console.error(e);
        return erro('Erro interno no servidor', 500);
      }
    }
    return env.ASSETS.fetch(req);
  },
};

import { Ctx, HttpError, id, json, registrar } from './http';

const MAX_BYTES = 1_500_000; // limite de uma linha do D1 é 2 MB; o app manda ~150–400 KB
const MAX_POR_OS = 12;

async function osExiste(c: Ctx, oid: number) {
  const o = await c.env.DB.prepare(`SELECT id, numero, status FROM ordens_servico WHERE id = ?`).bind(oid).first<{ id: number; numero: number; status: string }>();
  if (!o) throw new HttpError(404, 'OS não encontrada');
  return o;
}

/** Lista das fotos de uma OS (só metadados). */
export async function listarFotos(c: Ctx, oid: number) {
  const r = await c.env.DB.prepare(`SELECT id, largura, altura, tamanho, criado_em FROM os_fotos WHERE os_id = ? ORDER BY id`).bind(oid).all();
  return r.results;
}

/** Recebe a foto como JPEG cru no corpo (o app reduz a imagem antes de enviar). */
export async function adicionarFoto(c: Ctx) {
  const oid = id(c.params.id);
  const o = await osExiste(c, oid);
  if (o.status === 'cancelada') throw new HttpError(400, 'OS cancelada não recebe fotos');
  const tipo = c.req.headers.get('content-type') || '';
  if (!tipo.startsWith('image/jpeg')) throw new HttpError(415, 'Envie a foto em JPEG');
  const tam = Number(c.req.headers.get('content-length') || 0);
  if (tam > MAX_BYTES) throw new HttpError(413, 'Foto muito grande');
  const buf = new Uint8Array(await c.req.arrayBuffer());
  if (!buf.length) throw new HttpError(400, 'Foto vazia');
  if (buf.length > MAX_BYTES) throw new HttpError(413, 'Foto muito grande');
  if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) throw new HttpError(400, 'O arquivo não é uma foto JPEG');
  const qtd = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM os_fotos WHERE os_id = ?`).bind(oid).first<{ n: number }>();
  if ((qtd?.n ?? 0) >= MAX_POR_OS) throw new HttpError(400, `Máximo de ${MAX_POR_OS} fotos por OS`);
  const larg = Math.min(10000, Math.max(0, Number(c.url.searchParams.get('w')) || 0)) || null;
  const alt = Math.min(10000, Math.max(0, Number(c.url.searchParams.get('h')) || 0)) || null;
  const r = await c.env.DB.prepare(
    `INSERT INTO os_fotos (os_id, dados, tamanho, largura, altura, usuario_id) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, criado_em`,
  ).bind(oid, buf, buf.length, larg, alt, c.user.id).first<{ id: number; criado_em: string }>();
  await registrar(c.env, 'os', oid, 'foto_adicionada', c.user.id, { foto_id: r!.id, tamanho: buf.length }).run();
  return json({ id: r!.id, criado_em: r!.criado_em, tamanho: buf.length }, 201);
}

/** A imagem em si (para <img src>). Só para quem está logado; o navegador pode guardar por um tempo. */
export async function verFoto(c: Ctx) {
  const fid = id(c.params.id);
  const f = await c.env.DB.prepare(`SELECT dados FROM os_fotos WHERE id = ?`).bind(fid).first<{ dados: ArrayBuffer | number[] }>();
  if (!f) throw new HttpError(404, 'Foto não encontrada');
  const bytes = f.dados instanceof ArrayBuffer ? new Uint8Array(f.dados) : new Uint8Array(f.dados as number[]);
  return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=604800, immutable' } });
}

export async function excluirFoto(c: Ctx) {
  const fid = id(c.params.id);
  const f = await c.env.DB.prepare(`SELECT id, os_id FROM os_fotos WHERE id = ?`).bind(fid).first<{ id: number; os_id: number }>();
  if (!f) throw new HttpError(404, 'Foto não encontrada');
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM os_fotos WHERE id = ?`).bind(fid),
    registrar(c.env, 'os', f.os_id, 'foto_excluida', c.user.id, { foto_id: fid }),
  ]);
  return json({ ok: true });
}

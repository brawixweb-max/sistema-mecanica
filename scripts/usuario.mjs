#!/usr/bin/env node
// Cria ou redefine um usuário direto no banco (uso técnico da BRAWIX).
// Serve para criar o primeiro administrador e para recuperar o acesso do administrador.
//
//   node scripts/usuario.mjs --perfil admin --login brawix --nome "BRAWIX Suporte" [--email x@y] --remoto
//   node scripts/usuario.mjs --perfil oficina --login mecanico --nome "Mecânico" --local
//
// A senha é pedida no terminal (não fica no histórico do shell). Use --senha só em testes.
import { webcrypto as crypto } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => {
  if (v.startsWith('--')) a.push([v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
  return a;
}, []));
const perfil = args.perfil;
const login = String(args.login || '').toLowerCase();
if (!['admin', 'oficina'].includes(perfil) || !/^[a-z0-9._-]{3,40}$/.test(login) || !args.nome) {
  console.error('Uso: node scripts/usuario.mjs --perfil admin|oficina --login usuario --nome "Nome" [--email e-mail] --local|--remoto');
  process.exit(1);
}
if (!args.local && !args.remoto) { console.error('Informe --local ou --remoto'); process.exit(1); }

async function perguntar(q) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((r) => rl.question(q, (a) => { rl.close(); r(a); }));
}
const senha = typeof args.senha === 'string' ? args.senha : await perguntar('Senha (mín. 8 caracteres): ');
if (senha.length < 8) { console.error('Senha muito curta'); process.exit(1); }

const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
const b64 = (b) => Buffer.from(b).toString('base64');
const q = (s) => (s === null || s === undefined || s === true ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`);

const sql = `INSERT INTO usuarios (nome, login, email, perfil, senha_hash, senha_salt, ativo)
VALUES (${q(args.nome)}, ${q(login)}, ${q(args.email ? String(args.email).toLowerCase() : null)}, ${q(perfil)}, ${q(b64(bits))}, ${q(b64(salt))}, 1)
ON CONFLICT(login) DO UPDATE SET nome = excluded.nome, email = excluded.email, perfil = excluded.perfil,
  senha_hash = excluded.senha_hash, senha_salt = excluded.senha_salt, ativo = 1, atualizado_em = datetime('now');
DELETE FROM sessoes WHERE usuario_id = (SELECT id FROM usuarios WHERE login = ${q(login)});
DELETE FROM tentativas_login WHERE chave = ${q('u:' + login)};
INSERT INTO historico (entidade, entidade_id, acao, detalhes) SELECT 'usuario', id, 'definido_via_terminal', ${q(JSON.stringify({ login, perfil }))} FROM usuarios WHERE login = ${q(login)};`;

const arq = join(tmpdir(), `usuario-${Date.now()}.sql`);
writeFileSync(arq, sql, { mode: 0o600 });
try {
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'sistema-mecanica', args.remoto ? '--remote' : '--local', `--file=${arq}`, '-y'], { stdio: 'inherit' });
  console.log(`\nUsuário "${login}" (${perfil}) definido com sucesso.`);
} finally {
  unlinkSync(arq);
}

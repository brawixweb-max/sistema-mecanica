#!/usr/bin/env node
// Cria ou redefine um usuário direto no banco (uso técnico da BRAWIX).
// Serve para criar o primeiro administrador e para recuperar o acesso do administrador.
//
//   node scripts/usuario.mjs --perfil admin --login brawix --nome "BRAWIX Suporte" [--email x@y] --remoto
//   node scripts/usuario.mjs --perfil oficina --login mecanico --nome "Mecânico" --local
//
// A senha é pedida no terminal sem aparecer na tela (e não fica no histórico do shell).
// --senha existe só para testes automatizados.
// Funciona no Windows (PowerShell/CMD), macOS e Linux.
import { webcrypto as crypto } from 'node:crypto';
import { writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wrangler } from './wrangler.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => {
  if (v.startsWith('--')) a.push([v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]);
  return a;
}, []));
const perfil = args.perfil;
const login = String(args.login || '').toLowerCase();
if (!['admin', 'oficina'].includes(perfil) || !/^[a-z0-9._-]{3,40}$/.test(login) || typeof args.nome !== 'string') {
  console.error('Uso: node scripts/usuario.mjs --perfil admin|oficina --login usuario --nome "Nome" [--email e-mail] --local|--remoto');
  process.exit(1);
}
if (!args.local && !args.remoto) { console.error('Informe --local ou --remoto'); process.exit(1); }

/** Lê a senha sem mostrar os caracteres. */
function lerSenha(pergunta) {
  return new Promise((resolve) => {
    const entrada = process.stdin;
    process.stdout.write(pergunta);
    if (!entrada.isTTY) {
      // entrada redirecionada (ex.: pipe): lê tudo uma vez e entrega uma linha por pergunta
      if (!lerSenha.linhas) {
        lerSenha.linhas = new Promise((ok) => {
          let buf = '';
          entrada.setEncoding('utf8');
          entrada.on('data', (d) => { buf += d; });
          entrada.on('end', () => ok(buf.split(/\r?\n/)));
        });
      }
      lerSenha.linhas.then((l) => { process.stdout.write('\n'); resolve(l.shift() ?? ''); });
      return;
    }
    let senha = '';
    entrada.setRawMode(true);
    entrada.resume();
    entrada.setEncoding('utf8');
    const aoDigitar = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n') {
          entrada.setRawMode(false); entrada.pause(); entrada.removeListener('data', aoDigitar);
          process.stdout.write('\n'); resolve(senha); return;
        }
        if (c === '\u0003') { process.stdout.write('\n'); process.exit(130); } // Ctrl+C
        if (c === '\u0008' || c === '\u007f') { if (senha.length) { senha = senha.slice(0, -1); process.stdout.write('\b \b'); } continue; }
        if (c >= ' ') { senha += c; process.stdout.write('*'); }
      }
    };
    entrada.on('data', aoDigitar);
  });
}

let senha;
if (typeof args.senha === 'string') senha = args.senha;
else {
  senha = await lerSenha('Senha (mín. 8 caracteres): ');
  if (senha.length >= 8) {
    const conf = await lerSenha('Repita a senha: ');
    if (conf !== senha) { console.error('As senhas não conferem.'); process.exit(1); }
  }
}
if (senha.length < 8) { console.error('Senha muito curta (mínimo 8 caracteres).'); process.exit(1); }

const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
const b64 = (b) => Buffer.from(b).toString('base64');
const q = (s) => (s === null || s === undefined || s === true ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`);

const sql = `INSERT INTO usuarios (nome, login, email, perfil, senha_hash, senha_salt, ativo)
VALUES (${q(args.nome)}, ${q(login)}, ${q(typeof args.email === 'string' ? args.email.toLowerCase() : null)}, ${q(perfil)}, ${q(b64(bits))}, ${q(b64(salt))}, 1)
ON CONFLICT(login) DO UPDATE SET nome = excluded.nome, email = excluded.email, perfil = excluded.perfil,
  senha_hash = excluded.senha_hash, senha_salt = excluded.senha_salt, ativo = 1, atualizado_em = datetime('now');
DELETE FROM sessoes WHERE usuario_id = (SELECT id FROM usuarios WHERE login = ${q(login)});
DELETE FROM tentativas_login WHERE chave = ${q('u:' + login)};
INSERT INTO historico (entidade, entidade_id, acao, detalhes) SELECT 'usuario', id, 'definido_via_terminal', ${q(JSON.stringify({ login, perfil }))} FROM usuarios WHERE login = ${q(login)};`;

// arquivo temporário só com o hash (nunca a senha), apagado logo em seguida
const arq = join(tmpdir(), `usuario-${Date.now()}.sql`);
writeFileSync(arq, sql, { mode: 0o600 });
try {
  wrangler(['d1', 'execute', 'sistema-mecanica', args.remoto ? '--remote' : '--local', `--file=${arq}`, '-y']);
  console.log(`\nUsuário "${login}" (${perfil}) definido com sucesso.`);
} catch {
  console.error('\nFalha ao gravar no banco. Confira se está logado (npx wrangler whoami) e tente de novo.');
  process.exitCode = 1;
} finally {
  try { unlinkSync(arq); } catch { /* já removido */ }
}

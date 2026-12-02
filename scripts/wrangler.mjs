// Executa o Wrangler do projeto sem depender de "npx" nem de shell.
// Funciona igual no Windows, macOS e Linux (caminhos com espaço incluídos).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = join(raiz, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

export function wrangler(args) {
  if (!existsSync(bin)) {
    console.error('Wrangler não encontrado. Rode "npm install" na pasta do projeto primeiro.');
    process.exit(1);
  }
  execFileSync(process.execPath, [bin, ...args], { stdio: 'inherit', cwd: raiz });
}

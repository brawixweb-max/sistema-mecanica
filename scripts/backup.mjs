#!/usr/bin/env node
// Exporta o banco remoto para um arquivo .sql em ./backups (guarde fora do servidor, ex.: Google Drive).
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const agora = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 16).replace(/[:T]/g, '-');
mkdirSync('backups', { recursive: true });
const arq = `backups/oficina-${agora}.sql`;
execFileSync('npx', ['wrangler', 'd1', 'export', 'sistema-mecanica', '--remote', `--output=${arq}`], { stdio: 'inherit' });
console.log(`\nBackup salvo em ${arq}`);

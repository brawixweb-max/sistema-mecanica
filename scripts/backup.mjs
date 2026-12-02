#!/usr/bin/env node
// Exporta o banco remoto para um arquivo .sql em ./backups (guarde fora do servidor, ex.: Google Drive).
// Funciona no Windows, macOS e Linux.
import { mkdirSync } from 'node:fs';
import { wrangler } from './wrangler.mjs';
const agora = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 16).replace(/[:T]/g, '-');
mkdirSync('backups', { recursive: true });
const arq = `backups/oficina-${agora}.sql`;
wrangler(['d1', 'export', 'sistema-mecanica', '--remote', `--output=${arq}`]);
console.log(`\nBackup salvo em ${arq}`);

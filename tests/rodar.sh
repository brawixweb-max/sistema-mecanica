#!/usr/bin/env bash
# Recria um banco LOCAL de teste, sobe o servidor e roda os testes de API e de interface.
set -e
cd "$(dirname "$0")/.."
pkill -f "wrangler dev" 2>/dev/null || true
rm -rf .wrangler
npx wrangler d1 migrations apply sistema-mecanica --local > /dev/null
node scripts/usuario.mjs --perfil admin --login brawix --nome "BRAWIX Suporte" --email suporte@brawix.com.br --senha 'Brawix@2026' --local > /dev/null
node scripts/usuario.mjs --perfil oficina --login mecanico --nome "Marcos Silva" --senha 'Oficina@2026' --local > /dev/null
npx wrangler dev --port 8787 --ip 127.0.0.1 > /tmp/wrangler-dev.log 2>&1 &
for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:8787/ && break; sleep 1; done
node tests/api.test.mjs
NO_PROXY=127.0.0.1,localhost python3 tests/ui_test.py

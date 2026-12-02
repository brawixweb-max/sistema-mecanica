#!/usr/bin/env bash
# Recria um banco LOCAL de teste, sobe o servidor (com provedor de e-mail falso) e roda todos os testes.
set -e
cd "$(dirname "$0")/.."
pkill -f "wrangler dev" 2>/dev/null || true
pkill -f "tests/mock-email.mjs" 2>/dev/null || true
rm -rf .wrangler
npx wrangler d1 migrations apply sistema-mecanica --local > /dev/null
node scripts/usuario.mjs --perfil admin --login brawix --nome "BRAWIX Suporte" --email suporte@brawix.com.br --senha 'Brawix@2026' --local > /dev/null
node scripts/usuario.mjs --perfil oficina --login mecanico --nome "Marcos Silva" --senha 'Oficina@2026' --local > /dev/null
node tests/mock-email.mjs > /tmp/mock-email.log 2>&1 &
# variáveis só para o teste local (o arquivo .dev.vars não vai para o Git)
cat > .dev.vars <<VARS
RESEND_API_KEY=re_teste_local
EMAIL_REMETENTE=MS Mecânica <relatorios@teste.local>
EMAIL_API_URL=http://127.0.0.1:8799/emails
VARS
NO_PROXY=127.0.0.1,localhost npx wrangler dev --port 8787 --ip 127.0.0.1 > /tmp/wrangler-dev.log 2>&1 &
for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:8787/ && break; sleep 1; done
# a versão do service worker precisa acompanhar a do app (senão o celular não percebe a atualização)
node -e 'const f=require("fs");const a=f.readFileSync("public/js/versao.js","utf8").match(/\x27(.+?)\x27/)[1];const b=f.readFileSync("public/sw.js","utf8").match(/VERSAO = \x27(.+?)\x27/)[1];const c=require("./package.json").version;if(a!==b||a!==c){console.error("Versões diferentes: versao.js="+a+" sw.js="+b+" package.json="+c);process.exit(1)}console.log("Versão "+a+" (app, service worker e package.json conferem)")'
node tests/api.test.mjs
node tests/etapa2.test.mjs
node tests/etapa3.test.mjs
[ "$SEM_UI" = 1 ] || NO_PROXY=127.0.0.1,localhost python3 tests/ui_test.py

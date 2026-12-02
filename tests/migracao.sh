#!/usr/bin/env bash
# Confere que a migração 0003 preserva os dados existentes:
# cria banco só até a 0002, popula com os testes das etapas 1 e 2, tira uma "foto", aplica a 0003 e compara.
set -e
cd "$(dirname "$0")/.."
RAIZ=$(pwd)
pkill -f "wrangler dev" 2>/dev/null || true; pkill -f "tests/mock-email.mjs" 2>/dev/null || true
# versão anterior do sistema (etapa 2) num diretório separado, com o mesmo node_modules
V2=/tmp/oficina-etapa2; rm -rf $V2; git worktree prune
git worktree add -q -f $V2 ${VERSAO_ANTERIOR:-40d6096}
ln -s $RAIZ/node_modules $V2/node_modules
cd $V2
npx wrangler d1 migrations apply sistema-mecanica --local > /dev/null
node scripts/usuario.mjs --perfil admin --login brawix --nome "BRAWIX Suporte" --email suporte@brawix.com.br --senha 'Brawix@2026' --local > /dev/null
node scripts/usuario.mjs --perfil oficina --login mecanico --nome "Marcos Silva" --senha 'Oficina@2026' --local > /dev/null
node tests/mock-email.mjs > /dev/null 2>&1 &
printf 'RESEND_API_KEY=re_teste_local\nEMAIL_REMETENTE=MS Mecânica <relatorios@teste.local>\nEMAIL_API_URL=http://127.0.0.1:8799/emails\n' > .dev.vars
NO_PROXY=127.0.0.1 npx wrangler dev --port 8787 --ip 127.0.0.1 > /tmp/mig-dev.log 2>&1 &
for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:8787/ && break; sleep 1; done
node tests/api.test.mjs | tail -1; node tests/etapa2.test.mjs | tail -1
pkill -f "wrangler dev"; sleep 1
Q="SELECT (SELECT COUNT(*) FROM clientes) cli, (SELECT COUNT(*) FROM veiculos) vei, (SELECT COUNT(*) FROM orcamentos) orc, (SELECT COUNT(*) FROM orcamento_itens) orci, (SELECT COUNT(*) FROM ordens_servico) os, (SELECT COUNT(*) FROM os_itens) osi, (SELECT SUM(total) FROM ordens_servico) soma, (SELECT COUNT(*) FROM historico) hist, (SELECT COUNT(*) FROM envios_email) env, (SELECT group_concat(id||':'||status||':'||pagamento_status||':'||total, ' ') FROM ordens_servico) lista, (SELECT COUNT(*) FROM ordens_servico WHERE pagamento_status='recebido' AND total>0) recebidas, (SELECT SUM(total) FROM ordens_servico WHERE pagamento_status='recebido') soma_recebida"
npx wrangler d1 execute sistema-mecanica --local --command "$Q" --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s)[0].results[0])))' > /tmp/antes.json
cp $RAIZ/migrations/0003_*.sql migrations/
npx wrangler d1 migrations apply sistema-mecanica --local 2>&1 | grep -E "0003" | head -1
npx wrangler d1 execute sistema-mecanica --local --command "$Q" --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s)[0].results[0])))' > /tmp/depois.json
Q2="SELECT (SELECT COUNT(*) FROM movimentos) movs, (SELECT SUM(valor_centavos) FROM movimentos) soma_movs, (SELECT COUNT(*) FROM alocacoes) alocs, (SELECT COUNT(*) FROM ordens_servico WHERE pagamento_status='recebido' AND pago_centavos<>total) inconsistentes, (SELECT COUNT(*) FROM despesa_categorias) categorias"
npx wrangler d1 execute sistema-mecanica --local --command "$Q2" --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.stringify(JSON.parse(s)[0].results[0])))' > /tmp/novos.json
npx wrangler d1 execute sistema-mecanica --local --command "PRAGMA foreign_key_check" --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log("violações de chave estrangeira:", JSON.parse(s)[0].results.length))'
node -e '
const a=require("/tmp/antes.json"), d=require("/tmp/depois.json"), n=require("/tmp/novos.json");
console.log("antes :", JSON.stringify(a)); console.log("depois:", JSON.stringify(d)); console.log("novos :", JSON.stringify(n));
const ok = JSON.stringify(a)===JSON.stringify(d) && n.movs===a.recebidas && n.alocs===a.recebidas && n.soma_movs===a.soma_recebida && n.inconsistentes===0;
console.log(ok ? "MIGRAÇÃO 0003 OK: dados anteriores preservados e recebimentos convertidos" : "MIGRAÇÃO 0003 COM DIFERENÇAS"); process.exit(ok?0:1)'
pkill -f "tests/mock-email.mjs" 2>/dev/null || true
pkill -f "tests/mock-email.mjs" 2>/dev/null || true
cd $RAIZ; git worktree remove -f $V2

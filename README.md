# Sistema Oficina Mecânica

Sistema simples para oficina mecânica: **clientes (com vários veículos), orçamentos e ordens de serviço**, com saída em **PDF**. Feito para usar no celular.

- Cloudflare Worker (API) + arquivos estáticos (`public/`)
- Banco **D1** (`schema.sql`)
- Front em JavaScript puro, sem build

## Funcionalidades

- **Primeiro acesso:** cria o usuário e o nome da oficina
- **Clientes:** cadastro, busca por nome, telefone ou placa, link para WhatsApp, histórico
- **Veículos:** vários por cliente (placa, marca, modelo, ano, cor, KM)
- **Orçamento:** serviços e peças, desconto, validade. "Aprovar e gerar OS" copia os itens para uma OS nova
- **OS:** fica **aberta** até ser **fechada** (também pode ser cancelada ou reaberta). Fechada não edita
- **PDF:** página de impressão A4 com logo e dados da oficina. "Salvar PDF / Imprimir" usa o navegador (no celular: Compartilhar → Imprimir → Salvar PDF)
- **Início:** OS abertas, orçamentos abertos e total fechado no mês
- **Ajustes:** dados da oficina, logo, rodapé do PDF, validade padrão e troca de senha

## Publicar no Cloudflare

```bash
npm install
npx wrangler login

# 1. criar o banco e colar o database_id em wrangler.jsonc
npx wrangler d1 create sistema-mecanica

# 2. criar as tabelas no banco remoto
npm run db:remote

# 3. publicar o Worker
npm run deploy
```

Abra a URL do Worker e faça o **primeiro acesso** para criar o usuário.

> Com deploy pelo Git (Workers Builds), configure o comando de deploy `npx wrangler deploy`. As tabelas precisam ser criadas uma vez com `npm run db:remote`.

## Rodar localmente

```bash
npm install
npm run db:local
npm run dev     # http://localhost:8787
```

## Estrutura

```
src/index.js        API (auth, clientes, veículos, documentos, config, resumo)
public/index.html   SPA
public/app.js       telas e roteamento por hash
public/app.css      estilos (mobile primeiro + impressão)
schema.sql          tabelas D1
wrangler.jsonc      configuração do Worker
```

## API (resumo)

| Método | Rota | |
|---|---|---|
| GET | `/api/status` | se já tem usuário |
| POST | `/api/setup` · `/api/login` · `/api/logout` | acesso |
| GET/PUT | `/api/config` | dados da oficina |
| GET | `/api/resumo` | painel inicial |
| GET/POST | `/api/clientes` | lista (`?q=`) / cria |
| GET/PUT/DELETE | `/api/clientes/:id` | |
| POST | `/api/clientes/:id/veiculos` | |
| PUT/DELETE | `/api/veiculos/:id` | |
| GET/POST | `/api/documentos` | `?tipo=os|orcamento&status=&q=` |
| GET/PUT/DELETE | `/api/documentos/:id` | |
| POST | `/api/documentos/:id/{fechar,reabrir,cancelar,aprovar,recusar,gerar-os}` | |

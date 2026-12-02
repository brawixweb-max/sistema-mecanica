# BRAWIX · Sistema de Gestão Simplificada para Oficina Mecânica

É um caderno digital da oficina. Ele guarda clientes e veículos, peças e serviços frequentes, orçamentos e ordens de serviço (OS), gera PDF, compartilha pelo WhatsApp e cria o Pix das OS finalizadas.

- **Cloudflare Workers + D1.** A API é TypeScript e a interface é uma página leve sem framework, instalável como PWA.
- **Sem custos recorrentes.** Funciona dentro do plano gratuito da Cloudflare (estimativa no fim deste documento).
- **Sem APIs externas.** PDF, Pix e QR Code são gerados no próprio navegador.

---

## 1. Estrutura do projeto

```
src/                     API (Cloudflare Worker, TypeScript)
  index.ts               roteador, cabeçalhos de segurança, controle de perfil
  auth.ts                login, sessões, hash de senha, limite de tentativas
  cadastros.ts           configurações, clientes, veículos, peças/serviços
  documentos.ts          orçamentos e ordens de serviço (snapshots, versões)
  admin.ts               área do administrador BRAWIX
  relatorios.ts          relatórios, fechamento por cliente e envio por e-mail (etapa 2)
  financeiro.ts          recebimentos, pagamentos parciais, adiantamentos, uso de crédito e estornos (etapa 3)
  despesas.ts            despesas da oficina e categorias (etapa 3)
  http.ts                utilitários (validação, paginação, histórico)
public/                  interface (servida como arquivos estáticos)
  index.html, app.css
  js/app.js              telas
  js/comum.js            regras COMPARTILHADAS com o servidor (cálculos, placa, telefone, Pix)
  js/pdf.js              PDF com jsPDF + AutoTable (carregado só quando pedido)
  js/pix.js              BR Code Pix (EMV) + CRC16 + QR Code vetorial
  vendor/                jsPDF, AutoTable, qrcode-generator (MIT)
  manifest.webmanifest, sw.js, icons/   PWA instalável
migrations/0001_inicial.sql   estrutura do banco
migrations/0002_pagamentos_relatorios.sql   etapa 2 (preserva todos os dados)
migrations/0003_financeiro_despesas.sql     etapa 3 (aditiva: só cria tabelas/colunas)
scripts/usuario.mjs      cria/redefine usuário pelo terminal (admin e recuperação) — Windows, macOS e Linux
scripts/wrangler.mjs     chama o Wrangler do projeto sem npx/shell (compatível com Windows)
scripts/backup.mjs       exporta o banco remoto para .sql
tests/api.test.mjs       43 testes da API
tests/etapa2.test.mjs    22 testes da etapa 2 (pagamentos, relatórios, e-mail)
tests/mock-email.mjs     provedor de e-mail FALSO para testes locais
tests/etapa3.test.mjs    18 testes da etapa 3 (recebimentos, créditos, estornos, despesas)
tests/migracao.sh        confere a migração 0003 sobre um banco com dados das etapas 1 e 2
tests/ui_test.py         teste de interface (iPhone, Android e computador) + PDFs
tests/rodar.sh           recria banco local, sobe o servidor e roda tudo
```

O servidor importa `public/js/comum.js`, então os cálculos e as validações são **os mesmos no navegador e no servidor**. O servidor recalcula tudo e não confia no total enviado pela tela.

## 2. Banco de dados e relacionamentos

```
usuarios (admin | oficina) ──< sessoes
clientes ──< veiculos
clientes ──< orcamentos >── veiculos          orcamentos ──< orcamento_itens
clientes ──< ordens_servico >── veiculos      ordens_servico ──< os_itens
orcamentos ──(0..1)── ordens_servico          (orcamento_id UNIQUE: impede conversão duplicada)
catalogo (peças e serviços reutilizáveis)     config (dados da oficina, valor da hora, Pix)
historico (auditoria)                          tentativas_login (limite de tentativas)
envios_email (registro de cada envio de relatório: data, destinatário, resultado — sem o PDF)
```

- **Dinheiro em centavos inteiros.** A quantidade de peças fica em milésimos (1,5 = 1500) e as horas em centésimos (0,5 h = 50), então os cálculos não têm erro de arredondamento.
- **Cada item guarda uma cópia** da descrição, do valor e do valor da hora usados. Mudar o catálogo ou a configuração depois não altera documentos já feitos.
- **Snapshot:** ao **emitir** um orçamento ou **finalizar** uma OS, o sistema congela em JSON os dados da oficina, do cliente, do veículo e do Pix. Gerar o PDF de novo reconstrói o documento com esses dados.
- **Concorrência:** orçamentos e OS têm `versao`. Uma gravação feita com versão antiga (por exemplo, de outro aparelho) é recusada com o aviso "alterado em outro aparelho", e nada é sobrescrito. As gravações em lote usam uma marca aleatória (`trava`), então o lote inteiro vale ou nada vale.
- **Lançamentos de OS não são apagados.** A remoção é lógica (`removido_em`). Alterações e remoções ficam no `historico` com os valores anteriores.
- **Numeração automática e exclusiva** (UNIQUE) e separada para orçamentos e OS.

### Etapa 2 — alterações no banco (`0002_pagamentos_relatorios.sql`)

- `ordens_servico`: novo estado do serviço **Cancelada** e estado de pagamento independente: `pagamento_status` (**pendente**/**recebido**) + `recebido_em`; `cancelada_em`. Como o SQLite não altera restrições CHECK, a tabela é recriada copiando todas as linhas (mesmos ids, números, totais e snapshots); `os_itens` é copiada e recriada junto, para nenhuma chave estrangeira ficar inválida. **Testado com dados reais da etapa 1: mesmas contagens, mesmos totais e verificação de chaves estrangeiras sem erros.** Todas as OS existentes ficam com pagamento *pendente*.
- `clientes.email` (opcional) e tabela `envios_email`.
- Índices novos para relatório por data de finalização e por situação de pagamento.

### Etapa 3 — alterações no banco (`0003_financeiro_despesas.sql`, aditiva)

- **`movimentos`** — livro de movimentações do cliente, **imutável**: `recebimento` (dinheiro aplicado em OS), `adiantamento` (dinheiro que vira crédito), `uso_credito` (aplica crédito em OS — **não é dinheiro novo**) e `estorno` (anula um lançamento anterior). `estorna_id` é UNIQUE (um lançamento só pode ser estornado uma vez) e `chave` é UNIQUE (o mesmo envio — duplo toque, rede instável — nunca é gravado duas vezes).
- **`alocacoes`** — quanto de cada recebimento/uso de crédito foi aplicado em cada OS (um pagamento pode quitar várias OS, e uma OS pode ter vários pagamentos).
- **`ordens_servico.pago_centavos`** — cache do total pago, recalculado na mesma transação de cada movimentação. Saldo = total − pago; situação: **Pendente** (nada pago), **Parcialmente pago**, **Pago** (saldo zero). O estado do serviço (em andamento/finalizada/cancelada) continua independente.
- **`despesa_categorias`** (6 iniciais) e **`despesas`** (exclusão lógica; alterações e exclusões no histórico).
- **Conversão:** cada OS marcada como recebida na etapa 2 virou um recebimento integral com a data registrada. **Testado com `tests/migracao.sh`:** banco com dados reais das etapas 1 e 2 → contagens, totais e situação de todas as OS iguais antes e depois; 4 OS recebidas → 4 movimentos e 4 alocações somando exatamente o mesmo valor; nenhuma violação de chave estrangeira.

**Como a consistência é garantida:** cada movimentação é um único lote transacional do D1. As regras (valor não pode passar do saldo da OS; crédito usado não pode passar do disponível; adiantamento já utilizado não pode ser estornado) são verificadas **dentro** da transação, com o valor atual do banco: se alguma falhar, o lote inteiro é desfeito e nada fica pela metade. Foi testado com dois aparelhos tentando usar o mesmo crédito ao mesmo tempo: um passa, o outro é recusado.

## 3. Funcionalidades implementadas

**Tela inicial.** Mostra o nome da oficina, a pergunta "O que deseja fazer?" e quatro botões: Novo orçamento, Ordens de serviço ("N em aberto"), Clientes e veículos, Peças e serviços. Logo abaixo há um link discreto para consultar os orçamentos salvos e, no rodapé, Configurações e Sair. Todas as telas têm um botão de Início no topo e um indicador discreto de *Salvando… / Salvo ✓ / Não salvo / Sem conexão*. O "Salvo" só aparece depois que o banco confirma.

**Usuários.** São dois perfis: *Administrador BRAWIX* e *Usuário da oficina*. Não existe cadastro público.
- O administrador cria e redefine o acesso do mecânico, ativa ou bloqueia o acesso, consulta o histórico e o uso do banco e pode reabrir uma OS finalizada (com motivo obrigatório, guardando o estado anterior).
- O login aceita usuário ou e-mail. As senhas usam PBKDF2-SHA256 com 100 mil iterações.
- A sessão usa um token aleatório; o banco guarda só o hash dele. O cookie é HttpOnly, Secure e SameSite=Strict.
- Proteção contra CSRF: toda escrita exige um cabeçalho próprio do app.
- O login bloqueia por 15 minutos depois de 5 erros no mesmo usuário ou 20 erros no mesmo IP.
- Recuperação de acesso: a senha do mecânico é redefinida pelo administrador. A do administrador é redefinida por `scripts/usuario.mjs`.
- Os cabeçalhos de segurança incluem CSP, X-Frame-Options e HSTS.

**Clientes e veículos.**
- O cliente tem só nome e telefone com DDD, validados.
- O sistema avisa de possível duplicado (mesmo telefone, ou mesmo nome sem considerar acento e maiúsculas) e permite salvar mesmo assim.
- Um cliente pode ter vários veículos (modelo e placa).
- A placa é aceita nos padrões antigo e Mercosul, normalizada (maiúsculas, sem espaço nem hífen) e gera aviso se já estiver cadastrada.
- A pesquisa encontra nome, telefone, modelo e placa.
- Há histórico de orçamentos e OS por cliente e por veículo.
- A partir de um veículo é possível começar um orçamento ou abrir uma OS direto.

**Peças e serviços.**
- Cadastro de descrição e valor padrão (opcional no serviço).
- No lançamento dá para escolher um item cadastrado, usar o valor padrão, alterar o preço só naquele lançamento ou digitar um item manual.
- O catálogo nunca é alterado pelos lançamentos.

**Orçamentos.**
- Pode ser criado pela tela inicial ou pelo cliente/veículo.
- Cliente ou veículo novo é cadastrado num painel por cima, sem perder o que já foi preenchido. O sistema avisa antes de sair com alterações não salvas.
- Peças: quantidade × valor unitário. Mão de obra: valor fixo ou por hora (horas × valor da hora; o valor padrão vem das configurações e pode ser alterado em cada lançamento).
- Mostra o total das peças, o total da mão de obra e o total geral.
- Situações: Rascunho, Emitido ou Cancelado. Ações: salvar, emitir, PDF, WhatsApp, converter em OS, duplicar, cancelar, excluir rascunho (com confirmação).
- O histórico mostra número, data, cliente, veículo, placa, valor e situação, com pesquisa, filtro por situação e por período, e paginação.
- Orçamento emitido não é editado. Para mudar, duplica-se.

**Ordens de serviço.**
- A OS é aberta direto ou pela conversão de um orçamento. A conversão cria uma OS nova com numeração própria, guarda a origem e não duplica.
- Cada lançamento de peça ou de mão de obra é salvo na hora. Sair da tela não finaliza a OS, e ela pode ficar aberta por dias.
- Cada apontamento de horas é um lançamento próprio e guarda o valor da hora usado. Voltar ao mesmo serviço cria um novo apontamento, sem apagar o anterior.
- Não há limite de OS abertas. A lista "Em aberto" mostra a OS atualizada mais recentemente primeiro.
- A finalização mostra um resumo e pede confirmação. Ela registra data e hora, bloqueia alterações e libera PDF, WhatsApp e Pix. A OS finalizada não volta a ficar aberta sozinha: só o administrador reabre.
- O histórico pesquisa por número, cliente, telefone, veículo, placa e período.

**PDF.**
- Segue o modelo enviado: título "ORÇAMENTO" ou "ORDEM DE SERVIÇO" em azul-marinho, dados da oficina, número e data, dados do cliente, tabelas de peças e de mão de obra (com horas e valor da hora), totais, observações e "Agradecemos pela preferência."
- A OS finalizada traz o QR Code Pix vetorial, o Copia e Cola e o valor.
- Documentos grandes viram várias páginas, com o cabeçalho da tabela repetido e numeração de páginas.

**Pix.**
- Configuração: tipo de chave (CPF, CNPJ, e-mail, telefone ou aleatória), chave, titular e cidade, tudo validado. CPF e CNPJ têm os dígitos verificadores conferidos.
- O BR Code (EMV) é gerado localmente com valor fixo e o CRC16 é validado antes de usar.
- O sistema não afirma que houve pagamento. Sem chave configurada, o Pix simplesmente não aparece.

**WhatsApp.**
- Gera o PDF e abre o compartilhamento nativo do aparelho com o arquivo anexado (Web Share API). O mecânico escolhe o WhatsApp e confirma o contato.
- Se o aparelho não suportar, o PDF é baixado e a conversa do cliente é aberta para anexar à mão.
- A mensagem padrão é a do pedido. Na OS finalizada ela inclui o valor total.

**Relatórios e cobranças (etapa 2)** — nova opção na tela inicial, que mostra discretamente o total a receber.
- **Serviço e pagamento separados:** finalizar encerra o serviço e deixa o pagamento *pendente*. Na OS finalizada: "Marcar como recebida" (com data do recebimento, padrão hoje, sem data futura) e "Desfazer recebimento" (fica no histórico). OS em andamento pode ser **cancelada** (com motivo) e sai dos relatórios.
- **Filtros:** cliente (ou todos), Hoje, Últimos 7 dias, Últimos 30 dias, Esta semana (segunda a hoje), Este mês, Período personalizado — sempre pela **data de finalização**, no horário de Brasília.
- **Resultado:** cada OS com número, data de finalização, veículo, placa, peças, mão de obra, total e situação do pagamento (abre a OS ao tocar). Resumo: quantidade, total executado, recebido e pendente — só das OS do filtro. Em "todos os clientes", agrupa por cliente com subtotais e total geral.
- **Separação clara:** *executadas no período* (somadas), *em andamento* (lista à parte, **não somada**) e *finalizadas e não pagas de todas as datas* (aviso de quanto ainda há a receber).
- **Fechamento por cliente:** marcar quais OS entram (todas vêm marcadas), ver total e pendente das selecionadas, **registrar recebimento conjunto** (tudo ou nada; recusa OS de outro cliente, já recebidas ou não finalizadas), **gerar PDF** e **enviar por e-mail**. O fechamento só consolida: não altera, apaga ou duplica OS.
- **PDF do relatório:** oficina e contato, cliente, período, tabela das OS (veículo, placa, valores, pagamento), totais de peças, mão de obra, geral, recebido e pendente. Gerado no navegador, sem imagens.
- **E-mail pelo backend (Resend):** confirma o destinatário (precisa ser o e-mail cadastrado do cliente), gera o PDF, o Worker envia com o PDF anexado, assunto e texto pedidos. "Enviado" só aparece quando o provedor devolve a aceitação (id da mensagem). Cada tentativa fica registrada (data, destinatário, período, OS, resultado, erro). Sem e-mail cadastrado, o sistema pede o cadastro. Limite de 50 envios/dia no sistema para proteger a cota gratuita.

**Recebimentos, créditos e despesas (etapa 3)**
- **Recebimentos** (tela inicial): um formulário único com cliente, valor, data (hoje, alterável), forma (dinheiro, PIX, transferência, cartão, outro), observação e destinação:
  - *Pagamento de OS*: lista as OS finalizadas com saldo; o valor é **distribuído automaticamente** da mais antiga para a mais nova, ou à mão em cada OS. Mostra saldo antes/depois. Pagamento parcial é só informar um valor menor. Se sobrar, pode guardar a sobra como crédito do cliente.
  - *Adiantamento*: dinheiro sem OS, vira crédito do cliente.
  - *Usar crédito*: abate OS com o crédito (sem pedir forma de pagamento — não é dinheiro novo). Pode usar só parte do crédito.
- **Cliente:** card *Financeiro* com pendente de pagamento, crédito disponível, adiantamentos recebidos e utilizados, OS com saldo e OS em andamento; área **Movimentações** em ordem cronológica (datas, valores, formas, OS relacionadas, estornos).
- **OS finalizada:** valor, pago, saldo, situação, pagamentos desta OS e botões *Registrar pagamento* e *Usar crédito do cliente*.
- **Estorno:** qualquer lançamento pode ser estornado com motivo; o original continua no histórico, marcado como estornado; o saldo/crédito volta e faz-se um novo lançamento correto. Estornar um recebimento que gerou sobra estorna o crédito junto. Não é possível estornar um adiantamento já usado (estorna-se antes o uso).
- **Despesas** (tela inicial): registro rápido (descrição com sugestões, valor, data, categoria; forma e observação recolhidas como opcionais), categorias iniciais + "Nova categoria…" na própria lista, totais de hoje/semana/mês, filtros de período e categoria, total por categoria, edição e exclusão com confirmação e histórico, **PDF do relatório de despesas**.
- **Relatórios e cobranças** agora separa: *serviços executados* (OS finalizadas e valor), *recebimentos no período* (total efetivamente recebido, vinculados a OS, adiantamentos, créditos utilizados — estes últimos informados à parte, sem somar como dinheiro), *valores pendentes* (total devido, OS pendentes/parciais, créditos disponíveis por cliente), *despesas* (total e por categoria) e o **resultado operacional simplificado** (entradas de dinheiro − despesas), com aviso explícito de que **não é lucro contábil**.

## 4. Resultado dos testes

`tests/rodar.sh` roda os 43 testes da API, os 22 da etapa 2, os 18 da etapa 3 e o teste de interface. **Resultado: 43/43, 22/22 e 18/18 testes passaram, e o teste de interface terminou sem nenhum erro de JavaScript.** `tests/migracao.sh` confere a migração 0003 sobre dados existentes (aprovada).

| Área | O que foi testado |
|---|---|
| Usuários | login do admin (por usuário e por e-mail) e do mecânico, 401 sem login, 403 do mecânico em rotas admin, CSRF, ausência de cadastro público, bloqueio após 5 erros, troca e redefinição de senha (derruba sessões antigas), senha nunca exposta |
| Clientes e veículos | campos obrigatórios, telefone, duplicidade (nome e telefone), vários veículos, placas antiga e Mercosul normalizadas, placa inválida, placa repetida, edição, pesquisa por nome, telefone, modelo e placa, histórico do veículo |
| Catálogo | cadastro, duplicidade, seleção, preço alterado no lançamento sem mudar o catálogo |
| Orçamentos | cálculos em centavos (peça fracionada, mão de obra fixa e por hora), veículo de outro cliente recusado, valores inválidos, edição de rascunho, conflito de versão sem perda de itens, numeração, emissão com snapshot (mudar cliente, veículo ou oficina depois não altera o documento), bloqueio de edição, duplicar, excluir rascunho, filtro por período e pesquisa, cancelamento |
| OS | conversão sem duplicar, conversão de rascunho, abertura direta, horas (2 h + 0,5 h × R$ 100 = R$ 250), três OS simultâneas, sair e retomar, novo apontamento preservando o anterior, conflito entre dois aparelhos sem lançamento duplicado, editar e remover com histórico, finalização com snapshot e Pix, bloqueios, reabertura só pelo admin, pesquisa |
| Interface | fluxo completo no iPhone (390 px), Android (360 px) e computador (1366 px): login → orçamento com veículo novo no meio → item do catálogo → mão de obra por hora → emitir → PDF → converter → lançar horas → sair e voltar → finalizar com resumo → Pix → WhatsApp → alerta de duplicidade |
| Etapa 2 | finalizar sem receber; OS em andamento não recebe; recebimento individual (data, sem futura, sem duplicar) e desfazer; admin não reabre OS recebida; cancelamento com motivo (fora dos relatórios); relatório por semana, 30 dias, período personalizado e período vazio/invertido; mensal de todos os clientes agrupado com totais por cliente e geral; em andamento separado e não somado; pendente de todas as datas; recebimento conjunto (recusa outro cliente/já recebida/em andamento sem alterar nada; sucesso com 3 OS); itens e snapshots preservados; e-mail: validação do endereço, cliente sem e-mail, destinatário diferente, OS de outro cliente/fora do período, anexo que não é PDF, envio aceito (conferido no provedor falso: destinatário, assunto, texto, chave e anexo `%PDF-`), falha do provedor registrada; interface: fechamento, desmarcar OS, PDF, e-mail, recebimento conjunto, aviso de cadastro de e-mail |
| Etapa 3 | (1) pagamento integral; (2) parcial R$ 800 → 300 → saldo 500 → 500 → quitada, com os dois lançamentos no histórico; (3) R$ 700 distribuídos em três OS de R$ 1.000 → saldo R$ 300; (4) adiantamento de R$ 1.000 sem OS → crédito R$ 1.000; (5) R$ 600 de crédito numa OS de R$ 600 → restam R$ 400; (6) R$ 1.000 de crédito numa OS de R$ 1.200 → R$ 200 pendentes; (7) envio repetido com a mesma chave grava uma vez só, crédito esgotado é recusado, e dois aparelhos ao mesmo tempo: um passa, o outro é recusado; (8) uso de crédito não entra como recebimento; (9) despesas de seis categorias com totais de hoje, 7 dias, 30 dias, personalizado e por categoria; edição/exclusão com histórico; (10) relatórios existentes continuam fechando (pago + pendente = total, por cliente e geral; resultado = entradas − despesas); (11) dados anteriores preservados. Também: validações (OS de outro cliente, OS em andamento, data futura, forma ausente, centavos não inteiros, OS repetida, sobra sem autorização), estornos (motivo obrigatório, não estorna duas vezes, estorno não se estorna, bloqueio de adiantamento já usado, estorno de sobra), atalhos da etapa 2. Interface: pagamento distribuído, adiantamento, uso de crédito, estorno, pagamento a partir da OS, despesas e relatório ampliado |
| Pix | CRC conferido com o exemplo oficial do BCB (`1D3D`). O QR do PDF foi lido por um decodificador (OpenCV) e devolveu exatamente o Copia e Cola gerado |

> Os testes rodaram no Chrome com tela de iPhone e de Android. Ainda falta conferir em um iPhone e um Android **físicos**, principalmente o compartilhamento de arquivo com o WhatsApp, antes de entregar.

## 5. Tamanho real dos PDFs

Medido nos arquivos baixados pelo teste de interface:

| Documento | Páginas | Tamanho |
|---|---|---|
| Orçamento (2 itens + observação) | 1 | **4,5 KB** |
| OS finalizada com QR Code Pix | 1 | **9,4 KB** |
| Orçamento grande (60 itens + observação longa) | 3 | **11,0 KB** |
| Relatório geral (2 clientes, 6 OS) | 1 | **5,9 KB** |
| Fechamento de um cliente (4 OS) | 1 | **5,3 KB** |
| Relatório geral com 8 clientes e 20 OS | 2 | **10,6 KB** |
| Relatório de despesas (6 despesas) | 1 | **5,2 KB** |

Os PDFs não têm imagens (`pdfimages` não lista nenhuma), usam texto selecionável, fonte padrão Helvetica e compressão ligada. O QR Code é desenhado com retângulos vetoriais. Os PDFs são gerados só quando pedidos e nunca são armazenados no banco nem no R2.

## 6. Estimativa de consumo do D1

Limites do plano gratuito, conferidos em 02/12/2026 na documentação da Cloudflare:
- **5 milhões** de linhas lidas por dia e **100 mil** linhas gravadas por dia
- **5 GB** de armazenamento por conta e **500 MB** por banco
- **7 dias** de Time Travel
- Desde 01/09/2026, quando o limite diário é atingido, as consultas falham até a meia-noite UTC.

Um dia movimentado na oficina (estimativa): 8 OS e 5 orçamentos, ~10 lançamentos cada, ~150 aberturas de tela e pesquisas.

| Item | Estimativa por dia | % do limite gratuito |
|---|---|---|
| Linhas gravadas (cada lançamento de OS grava ~6 linhas; cada recebimento ~10, com alocações, cache e histórico; cada despesa ~3) | ~1.500 | ~1,5% |
| Linhas lidas (listas paginadas de 30 com índices; pesquisa textual varre clientes e veículos) | ~150 mil com 2 mil clientes | ~3% |
| Armazenamento (~3 KB por documento com itens e snapshot; ~2.500 documentos/ano) | ~8 MB/ano | ~1,6% de 500 MB/ano |

Para manter o consumo baixo, o sistema não grava a cada tecla (o orçamento é salvo pelo botão, e na OS cada lançamento confirmado é uma gravação), não fica consultando o servidor sozinho e não carrega todos os registros: as listas são paginadas.

## 7. Publicação na Cloudflare (não feita — aguardando autorização)

```bash
npm install
npx wrangler login

# 1. Banco PRÓPRIO desta oficina (isolado dos outros projetos BRAWIX)
npx wrangler d1 create sistema-mecanica
#    → copie o database_id para wrangler.jsonc

# 2. Estrutura do banco
npm run db:migrar:remoto

# 3. Usuários (a senha é pedida no terminal)
node scripts/usuario.mjs --perfil admin --login brawix --nome "BRAWIX Suporte" --email suporte@brawix.com.br --remoto
node scripts/usuario.mjs --perfil oficina --login mecanico --nome "Nome do mecânico" --remoto
#    funciona no PowerShell/CMD; a senha é digitada duas vezes e não aparece na tela
#    (o acesso do mecânico também pode ser criado depois, na tela Admin BRAWIX)

# 4. Publicar
npm run deploy
```

Depois de publicar, entre com o usuário da oficina, abra **Configurações** e preencha nome, responsável, endereço, telefone, valor da hora e Pix. Para instalar no celular: no iPhone (Safari), Compartilhar → Adicionar à Tela de Início; no Android (Chrome), menu → Instalar app.

**Ambiente local de demonstração** (com dados fictícios: MS Mecânica, BR Veículos, João Pereira, Voyage, Corsa, Uno, Gol…; o script cria um `.dev.vars` apontando o e-mail para o provedor falso local):

```bash
./tests/rodar.sh      # cria o banco local, usuários de teste e dados de demonstração
npm run dev           # http://127.0.0.1:8787  ·  mecanico / Oficina@2026  ·  brawix / Brawix@2026
```

### Ativar o envio de relatórios por e-mail (Resend — plano gratuito: 3.000 e-mails/mês, até 100/dia)

1. Criar conta em resend.com (plano Free, sem cartão) e adicionar o domínio remetente (ex.: `brawix.com.br` ou o domínio da oficina). Cadastrar no DNS os registros SPF/DKIM indicados e aguardar o status **Verified**.
2. Criar uma API key com permissão só de envio e guardá-la como segredo:
   ```bash
   npx wrangler secret put RESEND_API_KEY
   ```
3. Em `wrangler.jsonc`, preencher `"EMAIL_REMETENTE": "MS Mecânica <relatorios@dominio-verificado.com.br>"` e publicar (`npm run deploy`).

Enquanto isso não for feito, o botão "Enviar por e-mail" avisa que o envio não está configurado e o resto funciona normalmente. Nada é contratado automaticamente: ao atingir a cota gratuita, o Resend apenas para de enviar.

## 8. Backup

1. **Automático, sem custo:** o D1 Time Travel permite voltar o banco a qualquer minuto dos **últimos 7 dias** (plano gratuito).
2. **Manual ou agendado** (recomendado uma vez por semana): `npm run backup` gera `backups/oficina-AAAA-MM-DD-HH-MM.sql` com toda a estrutura e todos os dados. Guarde o arquivo fora da Cloudflare (por exemplo, no Google Drive da BRAWIX). Ele contém dados pessoais dos clientes, então não deixe em local público.

## 9. Recuperação de dados

**Voltar o banco a um momento dos últimos 7 dias:**
```bash
npx wrangler d1 time-travel info sistema-mecanica                            # mostra o ponto atual
npx wrangler d1 time-travel restore sistema-mecanica --timestamp=2026-12-01T18:00:00-03:00
```
A restauração mostra um *bookmark* para desfazer, se for preciso.

**Restaurar de um arquivo de backup** (perda total, ou mais de 7 dias):
```bash
npx wrangler d1 create sistema-mecanica-restaurado
npx wrangler d1 execute sistema-mecanica-restaurado --remote --file=backups/oficina-AAAA-MM-DD-HH-MM.sql
# troque database_name/database_id em wrangler.jsonc para o banco restaurado e rode: npm run deploy
```

**Recuperar o acesso:** o mecânico é atendido pelo administrador (tela Admin BRAWIX → Editar / redefinir senha). O administrador recupera o próprio acesso com `node scripts/usuario.mjs --perfil admin --login brawix --nome "BRAWIX Suporte" --remoto`.

## Decisões e limitações

- **Next.js + OpenNext não foi usado** (aprovado): Worker com TypeScript e interface sem framework deixam o projeto menor, mais rápido e com menos manutenção. Tailwind foi substituído por um CSS próprio pequeno.
- **"QR Code Pix dinâmico":** o Pix dinâmico de verdade depende de um banco ou PSP via API (com custo). O sistema gera o **QR estático com valor fixo** e marca de uso único, que é o que dá para gerar localmente e de graça. O cliente paga normalmente pelo app do banco, e o valor já vem preenchido.
- **Sem confirmação automática de pagamento**, como pedido: o mecânico confere o recebimento no banco.
- **Recebimentos do período** contam pela **data do pagamento**; os serviços executados, pela **data de finalização** da OS — são coisas diferentes e aparecem separadas. Um estorno feito depois retira o lançamento estornado também dos períodos anteriores (o relatório mostra sempre a situação atual).
- **Etapa 2 → 3:** "Marcar como recebida" virou *Registrar pagamento* (aceita valor parcial) e "Desfazer recebimento" virou *Estornar* (preserva o histórico). As rotas antigas continuam funcionando.
- **Relatório por e-mail:** o destinatário precisa ser o e-mail **cadastrado** do cliente (se mudou, atualiza-se o cadastro antes) — evita enviar dados de um cliente para endereço errado.
- **Logo:** seguindo o pedido, a interface e os PDFs não têm logo. A logo da oficina foi usada só como **ícone do app** instalado no celular.

---
Desenvolvido por **BRAWIX — Soluções em Tecnologia**.

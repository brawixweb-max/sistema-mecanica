"""Teste de interface ponta a ponta (Chrome headless, telas de celular e computador).
Uso: python3 tests/ui_test.py  (servidor local rodando e dados criados por tests/api.test.mjs)
Gera capturas em tests/saida/ e os PDFs baixados.
"""
import asyncio, os, sys, json
from playwright.async_api import async_playwright

BASE = os.environ.get('BASE', 'http://127.0.0.1:8787')
OUT = os.path.join(os.path.dirname(__file__), 'saida')
os.makedirs(OUT, exist_ok=True)
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
erros = []
resultado = {}

async def shot(pg, nome, full=False):
    await pg.wait_for_timeout(350)
    await pg.screenshot(path=f'{OUT}/{nome}.png', full_page=full)

async def ir(pg, h):
    await pg.evaluate('h => { location.hash = h }', '#' + h)
    await pg.wait_for_timeout(1100)

async def login(pg, u, s):
    await pg.goto(BASE + '/')
    await pg.wait_for_selector('#login')
    await pg.fill('#login', u); await pg.fill('#senha', s)
    await pg.click('button:has-text("Entrar")')
    await pg.wait_for_selector('.tiles')

async def baixar_pdf(pg, seletor, nome):
    async with pg.expect_download() as d:
        await pg.click(seletor)
    dl = await d.value
    caminho = f'{OUT}/{nome}'
    await dl.save_as(caminho)
    return os.path.getsize(caminho)

async def celular(br, nome, w, h, ua):
    ctx = await br.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, is_mobile=True, has_touch=True,
                               user_agent=ua, accept_downloads=True, locale='pt-BR', timezone_id='America/Sao_Paulo')
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: erros.append(f'{nome}: {e}'))
    pg.on('response', lambda r: print('RESP', r.status, r.request.method, r.url) if '/api/' in r.url and r.request.method != 'GET' and os.environ.get('DEBUG') else None)
    pg.on('console', lambda m: erros.append(f'{nome} console: {m.text}') if m.type == 'error' and '401' not in m.text and '409' not in m.text else None)
    return ctx, pg

async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path=CHROME, args=['--no-proxy-server'])
        ios_ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
        and_ua = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'

        # ================= iPhone (390x844) — fluxo completo =================
        ctx, pg = await celular(br, 'iphone', 390, 844, ios_ua)
        await pg.goto(BASE + '/'); await pg.wait_for_selector('#login'); await shot(pg, 'm01-login')
        await login(pg, 'mecanico', 'Oficina@2026')
        await shot(pg, 'm02-inicio')

        # novo orçamento pela tela inicial
        await pg.click('text=Novo orçamento'); await pg.wait_for_selector('#selCli')
        await pg.click('#selCli'); await pg.wait_for_selector('.modal #q')
        await pg.fill('.modal #q', 'joao'); await pg.wait_for_timeout(700)
        await pg.click('.modal [data-id]'); await pg.wait_for_timeout(700)
        # cadastrar veículo novo durante o orçamento sem perder dados
        await pg.click('#novoVei'); await pg.wait_for_selector('.modal [name=modelo]')
        await pg.fill('.modal [name=modelo]', 'Chevrolet Onix'); await pg.fill('.modal [name=placa]', 'qwe2r34')
        await pg.click('.modal button:has-text("Salvar")'); await pg.wait_for_timeout(900)
        sel = await pg.eval_on_selector('#selVei', 'e => e.selectedOptions[0].textContent')
        assert 'Onix' in sel, sel
        await pg.click('#addP'); await pg.wait_for_selector('.modal #cat')
        await pg.select_option('.modal #cat', label='Filtro de óleo — R$ 35,00')
        await pg.fill('.modal [name=qtd]', '1'); await shot(pg, 'm03-modal-peca')
        await pg.click('.modal button:has-text("Adicionar")')
        await pg.click('#addM'); await pg.wait_for_selector('.modal [data-modo]')
        await pg.select_option('.modal #cat', label='Troca de óleo — R$ 50,00')
        await pg.click('.modal [data-modo=hora]')
        await pg.fill('.modal [name=qtd]', '0,5'); await shot(pg, 'm04-modal-mao-obra')
        await pg.click('.modal button:has-text("Adicionar")')
        await pg.fill('#obs', 'Óleo 5W30 fornecido pelo cliente.')
        await shot(pg, 'm05-orcamento-form', True)
        total = (await pg.inner_text('#tot .g')).replace('\xa0', ' ')
        assert 'R$ 85,00' in total, total  # 35 + 0,5h×100
        await pg.click('#emitir'); await pg.wait_for_selector('.selo.emitido')
        await shot(pg, 'm06-orcamento-emitido', True)
        resultado['pdf_orcamento_kb'] = round(await baixar_pdf(pg, '#pdf', 'orcamento.pdf') / 1024, 1)

        # converter em OS e trabalhar
        await pg.click('#conv'); await pg.click('.modal #ok'); await pg.wait_for_selector('text=Lançamentos')
        await pg.click('#addM'); await pg.wait_for_selector('.modal [data-modo]')
        await pg.fill('.modal [name=descricao]', 'Diagnóstico elétrico')
        await pg.fill('.modal [name=qtd]', '1,5'); await pg.click('.modal button:has-text("Adicionar")')
        await pg.wait_for_selector('text=Diagnóstico elétrico')
        await shot(pg, 'm07-os-aberta', True)
        url_os = pg.url
        # sai da OS, vai para outra e volta
        await ir(pg, '/os'); await shot(pg, 'm08-os-em-aberto', True)
        await ir(pg, url_os.split('#')[1]); await pg.wait_for_selector('text=Diagnóstico elétrico')
        # finalizar com resumo
        await pg.click('#fin'); await pg.wait_for_selector('.modal h3:has-text("Finalizar")')
        await shot(pg, 'm09-resumo-finalizar')
        await pg.click('.modal #ok'); await pg.wait_for_selector('.selo.finalizada')
        await pg.wait_for_selector('.pix svg')
        await shot(pg, 'm10-os-finalizada-pix', True)
        resultado['pdf_os_finalizada_kb'] = round(await baixar_pdf(pg, '#pdf', 'os-finalizada.pdf') / 1024, 1)
        resultado['pix_copia_cola'] = await pg.input_value('#cc')

        # WhatsApp: sem Web Share no Chrome desktop headless → baixa e abre conversa
        await pg.click('#zap'); await pg.wait_for_selector('.modal h3')
        resultado['whatsapp_fallback'] = await pg.inner_text('.modal h3')
        href = await pg.get_attribute('.modal a.verde', 'href')
        resultado['whatsapp_link'] = href.split('?')[0]
        await shot(pg, 'm11-whatsapp-fallback')
        await pg.click('.modal [data-fechar]')

        for nome, h in [('m12-clientes', '/clientes'), ('m13-cliente', '/clientes/1'), ('m14-veiculo', '/veiculos/1'),
                        ('m15-catalogo', '/catalogo'), ('m16-catalogo-servicos', '/catalogo?tipo=servico'),
                        ('m17-orcamentos', '/orcamentos'), ('m18-os-historico', '/os?aba=historico'), ('m19-config', '/config'),
                        ('m20-os-nova', '/os/nova')]:
            await ir(pg, h); await shot(pg, nome, True)
        # alerta de duplicidade na interface
        await ir(pg, '/clientes'); await pg.click('#novo'); await pg.fill('.modal [name=nome]', 'BR Veiculos'); await pg.fill('.modal [name=telefone]', '51 3333-4444')
        await pg.click('.modal button:has-text("Salvar")'); await pg.wait_for_selector('.modal h3:has-text("Já existe")')
        await shot(pg, 'm21-alerta-duplicado')

        # ===== etapa 2: relatórios e cobranças =====
        await ir(pg, '/'); await pg.wait_for_selector('text=Relatórios e cobranças'); await shot(pg, 'r01-inicio-com-relatorios')
        await ir(pg, '/os/9'); await pg.wait_for_selector('text=Registrar pagamento'); await shot(pg, 'r02-os-finalizada-a-receber', True)
        await ir(pg, '/relatorios?periodo=30d'); await pg.wait_for_selector('.resumo-grade'); await shot(pg, 'r04-relatorio-todos-30d', True)
        resultado['pdf_relatorio_geral_kb'] = round(await baixar_pdf(pg, '#pdf', 'relatorio-geral.pdf') / 1024, 1)
        # fechamento do cliente BR Veículos
        await pg.click('#selCli'); await pg.wait_for_selector('.modal #q'); await pg.fill('.modal #q', 'BR Ve'); await pg.wait_for_timeout(700)
        await pg.click('.modal [data-id]'); await pg.wait_for_selector('.barra-sel')
        await pg.click('.chip[data-p="semana"]'); await pg.wait_for_timeout(900)
        await pg.click('.chip[data-p="mes"]'); await pg.wait_for_selector('.barra-sel')
        await shot(pg, 'r05-fechamento-cliente', True)
        resultado['pdf_fechamento_kb'] = round(await baixar_pdf(pg, '#pdf', 'fechamento-br.pdf') / 1024, 1)
        # desmarca uma OS e confere o total selecionado
        n_antes = await pg.eval_on_selector_all('[data-sel]:checked', 'e => e.length')
        await pg.locator('[data-sel]').first.uncheck(); await pg.wait_for_timeout(300)
        n_depois = await pg.eval_on_selector_all('[data-sel]:checked', 'e => e.length')
        assert n_depois == n_antes - 1, (n_antes, n_depois)
        await pg.locator('[data-sel]').first.check(); await pg.wait_for_timeout(300)
        # enviar por e-mail (provedor falso local)
        await pg.click('#email'); await pg.wait_for_selector('.modal h3:has-text("Enviar relatório")'); await shot(pg, 'r06-confirmar-email')
        await pg.click('.modal #ok'); await pg.wait_for_selector('#toast.ok:has-text("E-mail enviado")', timeout=15000)
        await pg.wait_for_timeout(800); await shot(pg, 'r07-email-enviado', True)
        resultado['email_ui'] = await pg.inner_text('#toast')
        # recebimento conjunto das pendentes
        await pg.click('#receber'); await pg.wait_for_selector('.modal button:has-text("Confirmar recebimento")'); await shot(pg, 'r08-recebimento-conjunto')
        await pg.select_option('.modal [name=forma]', 'pix')
        await pg.click('.modal button:has-text("Confirmar recebimento")'); await pg.wait_for_selector('#toast.ok:has-text("recebidas")')
        await pg.wait_for_timeout(1200); await shot(pg, 'r09-apos-recebimento', True)
        resultado['pendente_apos_receber'] = (await pg.inner_text('.resumo-grade .amarelo b')).replace('\xa0', ' ')
        # cliente sem e-mail → aviso de cadastro
        await pg.click('#todos'); await pg.wait_for_selector('#selCli')
        await pg.click('#selCli'); await pg.wait_for_selector('.modal #q'); await pg.fill('.modal #q', 'joao'); await pg.wait_for_timeout(700)
        await pg.click('.modal [data-id]'); await pg.wait_for_selector('.barra-sel')
        await pg.click('#email'); await pg.wait_for_selector('.modal h3:has-text("Cliente sem e-mail")'); await shot(pg, 'r10-cliente-sem-email')
        await pg.click('.modal #ok'); await pg.wait_for_selector('.modal [name=email]'); await shot(pg, 'r11-cadastro-email')
        await pg.click('.modal button:has-text("Cancelar")')

        # ===== etapa 3: recebimentos, créditos e despesas =====
        async def cid(nome):
            return await pg.evaluate("async n => (await (await fetch('/api/clientes?q=' + encodeURIComponent(n))).json()).itens[0].id", nome)
        await ir(pg, '/'); await shot(pg, 'f01-inicio-etapa3', True)
        # pagamento parcial distribuído: Transportes Lima deve R$ 300 em 2 OS; paga R$ 250
        await ir(pg, '/recebimentos'); await shot(pg, 'f02-recebimentos', True)
        await pg.click('text=Pagamento de OS'); await pg.wait_for_selector('#selCli')
        await pg.click('#selCli'); await pg.wait_for_selector('.modal #q'); await pg.fill('.modal #q', 'Lima'); await pg.wait_for_timeout(700)
        await pg.click('.modal [data-id]'); await pg.wait_for_selector('[data-os]')
        await pg.fill('#valor', '250'); await pg.select_option('#forma', 'pix'); await pg.wait_for_timeout(300)
        await shot(pg, 'f03-pagamento-distribuido', True)
        txt = (await pg.inner_text('#resumo')).replace('\xa0', ' ')
        assert 'R$ 50,00' in txt, txt   # saldo depois: 300 - 250
        await pg.click('#salvar'); await pg.wait_for_selector('#toast.ok:has-text("Recebimento registrado")')
        await pg.wait_for_selector('text=Movimentações'); await shot(pg, 'f04-cliente-lima-financeiro', True)
        # adiantamento pela página do cliente (Carlos Souza)
        carlos = await cid('Carlos Souza')
        await ir(pg, f'/clientes/{carlos}'); await pg.click('text=Registrar adiantamento'); await pg.wait_for_selector('#valor')
        await pg.fill('#valor', '500'); await pg.select_option('#forma', 'dinheiro'); await pg.fill('#desc', 'Adiantamento recebido')
        await shot(pg, 'f05-adiantamento')
        await pg.click('#salvar'); await pg.wait_for_selector('#toast.ok:has-text("Adiantamento")')
        await pg.wait_for_selector('text=Usar crédito em OS')
        # usar crédito: R$ 500 de crédito numa OS com saldo R$ 300 → sobra R$ 200
        await pg.click('text=Usar crédito em OS'); await pg.wait_for_selector('[data-os]'); await pg.wait_for_timeout(400)
        assert (await pg.input_value('#valor')) == '300,00', await pg.input_value('#valor')
        await shot(pg, 'f06-usar-credito', True)
        await pg.click('#salvar'); await pg.wait_for_selector('#toast.ok:has-text("Crédito aplicado")'); await pg.wait_for_timeout(900)
        cred = (await pg.inner_text('.resumo-grade .verde b')).replace('\xa0', ' ')
        assert cred == 'R$ 200,00', cred
        await shot(pg, 'f07-cliente-carlos-credito', True)
        # estorno pela tela (último lançamento ativo)
        await pg.locator('[data-estornar]').last.click(); await pg.wait_for_selector('.modal [name=motivo]')
        await pg.fill('.modal [name=motivo]', 'Teste de estorno pela tela'); await shot(pg, 'f08-estorno')
        await pg.click('.modal button:has-text("Estornar")'); await pg.wait_for_selector('#toast.ok:has-text("estornada")'); await pg.wait_for_timeout(900)
        await shot(pg, 'f09-apos-estorno', True)
        # pagamento parcial a partir da OS (Mercado Central deve R$ 200)
        merc = await cid('Mercado Central')
        os_id = await pg.evaluate("async c => (await (await fetch('/api/clientes/' + c + '/financeiro')).json()).a_receber[0].id", merc)
        await ir(pg, f'/os/{os_id}'); await pg.wait_for_selector('text=Saldo pendente'); await shot(pg, 'f10-os-parcial', True)
        await pg.click('text=Registrar pagamento'); await pg.wait_for_selector('[data-os]:checked')
        assert (await pg.input_value('#valor')) == '200,00'
        await pg.select_option('#forma', 'cartao'); await pg.click('#salvar')
        await pg.wait_for_selector('.selo.pago'); await shot(pg, 'f11-os-quitada', True)
        # despesas
        await ir(pg, '/despesas'); await pg.wait_for_selector('#nova')
        await pg.fill('#nova [name=descricao]', 'Gasolina da moto'); await pg.fill('#nova [name=valor]', '45,90')
        await pg.select_option('#nova [name=categoria_id]', label='Combustível')
        await pg.click('#nova button.primario'); await pg.wait_for_selector('#toast.ok:has-text("Despesa registrada")'); await pg.wait_for_timeout(900)
        await shot(pg, 'f12-despesas', True)
        await pg.click('.chip[data-p="30d"]'); await pg.wait_for_selector('#pdf')
        resultado['pdf_despesas_kb'] = round(await baixar_pdf(pg, '#pdf', 'despesas.pdf') / 1024, 1)
        await pg.click('[data-d]'); await pg.wait_for_selector('.modal #exc'); await shot(pg, 'f13-editar-despesa'); await pg.click('.modal-fundo', position={'x': 5, 'y': 5})
        # relatórios ampliados
        await ir(pg, '/relatorios?periodo=30d'); await pg.wait_for_selector('text=Mais detalhes')
        await shot(pg, 'f14-relatorio-geral', True)
        resultado['pdf_relatorio_geral_etapa3_kb'] = round(await baixar_pdf(pg, '#pdf', 'relatorio-geral-etapa3.pdf') / 1024, 1)

        # documento grande: 60 itens → várias páginas, nada cortado
        oid = await pg.evaluate('''async () => {
          const h = { 'content-type': 'application/json', 'x-app': 'oficina' };
          const itens = [];
          for (let i = 1; i <= 45; i++) itens.push({ tipo: 'peca', descricao: 'Peça de teste número ' + i + (i % 7 === 0 ? ' com descrição bem longa para verificar a quebra de linha dentro da tabela do PDF' : ''), quantidade_mil: 1000 * (i % 3 + 1), valor_unit_centavos: 1234 * i });
          for (let i = 1; i <= 15; i++) itens.push({ tipo: 'mao_obra', modo: i % 2 ? 'hora' : 'fixo', descricao: 'Serviço ' + i, horas_cent: 75 * i, valor_unit_centavos: 10000 });
          let r = await fetch('/api/orcamentos', { method: 'POST', headers: h, body: JSON.stringify({ cliente_id: 1, veiculo_id: 1, itens, observacoes: 'Observação longa. '.repeat(40) }) });
          const o = await r.json();
          await fetch('/api/orcamentos/' + o.id + '/emitir', { method: 'POST', headers: h, body: JSON.stringify({ versao: o.versao }) });
          return o.id;
        }''')
        await ir(pg, f'/orcamentos/{oid}'); await pg.wait_for_selector('#pdf')
        resultado['pdf_grande_60_itens_kb'] = round(await baixar_pdf(pg, '#pdf', 'orcamento-grande.pdf') / 1024, 1)
        await ctx.close()

        # ================= Android (360x780) =================
        ctx, pg = await celular(br, 'android', 360, 780, and_ua)
        await login(pg, 'mecanico', 'Oficina@2026')
        await shot(pg, 'a01-inicio')
        await ir(pg, '/os/2'); await shot(pg, 'a02-os', True)
        await ir(pg, '/orcamentos/novo'); await shot(pg, 'a03-orcamento-novo', True)
        await ir(pg, '/relatorios?cliente=1&periodo=mes'); await pg.wait_for_selector('.resumo-grade'); await shot(pg, 'a04-relatorio-cliente', True)
        await ir(pg, '/despesas'); await pg.wait_for_selector('#nova'); await shot(pg, 'a05-despesas', True)
        await ir(pg, '/recebimentos/novo?tipo=recebimento&cliente=1'); await pg.wait_for_timeout(800); await shot(pg, 'a06-recebimento', True)
        await ctx.close()

        # ================= Computador (1366x800) + administrador =================
        ctx = await br.new_context(viewport={'width': 1366, 'height': 800}, accept_downloads=True, locale='pt-BR', timezone_id='America/Sao_Paulo')
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: erros.append(f'desktop: {e}'))
        await login(pg, 'brawix', 'Brawix@2026')
        await shot(pg, 'd01-inicio-admin')
        await ir(pg, '/os?aba=historico'); await shot(pg, 'd02-os-historico')
        await ir(pg, '/os/3'); await shot(pg, 'd03-os-finalizada', True)
        await ir(pg, '/admin'); await shot(pg, 'd04-admin', True)
        await ir(pg, '/relatorios?periodo=30d'); await pg.wait_for_selector('.resumo-grade'); await shot(pg, 'd05-relatorios', True)
        await ir(pg, '/despesas'); await pg.wait_for_selector('#nova'); await shot(pg, 'd06-despesas', True)
        # mecânico não vê admin
        await ctx.close()

        await br.close()

asyncio.run(main())
resultado['erros_js'] = erros
print(json.dumps(resultado, ensure_ascii=False, indent=2))
sys.exit(1 if erros else 0)

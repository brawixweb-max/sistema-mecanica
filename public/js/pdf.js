// Geração de PDF no navegador (jsPDF + AutoTable), carregado só quando o usuário pede.
// Texto selecionável, vetorial, fonte padrão Helvetica, compressão ligada. A única imagem é o logo da
// oficina, reduzido para um JPEG pequeno (cerca de 10 KB) para o PDF continuar leve.
import { moeda, formatarTelefone, formatarPlaca, escalaParaTexto } from './comum.js';
import { gerarPix, matrizQR } from './pix.js';

let carregando = null;
function carregarScript(src) {
  return new Promise((ok, falha) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => falha(new Error('Não foi possível carregar o gerador de PDF. Verifique a conexão.'));
    document.head.appendChild(s);
  });
}
async function bibliotecas() {
  if (!carregando) {
    carregando = carregarScript('/vendor/jspdf.umd.min.js')
      .then(() => carregarScript('/vendor/jspdf.plugin.autotable.min.js'))
      .catch((e) => { carregando = null; throw e; });
  }
  await carregando;
  return window.jspdf.jsPDF;
}

// Logo da oficina no cabeçalho: /logo.webp redimensionado num canvas e convertido em JPEG pequeno.
// Se o logo não carregar, o PDF sai normalmente, só sem ele.
let logoPronto = null;
function logoPDF() {
  if (!logoPronto) {
    logoPronto = new Promise((ok) => {
      const img = new Image();
      img.onload = () => {
        try {
          const w = 220, h = Math.round((w * img.naturalHeight) / img.naturalWidth);
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const g = c.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, 0, 0, w, h);
          ok({ dados: c.toDataURL('image/jpeg', 0.82), proporcao: h / w });
        } catch { ok(null); }
      };
      img.onerror = () => ok(null);
      img.src = '/logo.webp';
    }).then((l) => { if (!l) logoPronto = null; return l; });
  }
  return logoPronto;
}
/** Busca uma foto da OS e reduz para o PDF (lado maior 900 px, JPEG 70%: em geral 50 a 120 KB). */
async function fotoPDF(fid) {
  try {
    const r = await fetch(`/api/fotos/${fid}`, { credentials: 'same-origin' });
    if (!r.ok) return null;
    const bmp = await createImageBitmap(await r.blob());
    const k = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(bmp, 0, 0, w, h);
    return { dados: c.toDataURL('image/jpeg', 0.7), w, h };
  } catch { return null; }
}

async function desenharLogo(pdf, R) {
  const l = await logoPDF();
  if (!l) return;
  const w = 18;
  try { pdf.addImage(l.dados, 'JPEG', R - w, 7, w, w * l.proporcao, 'logo-oficina', 'FAST'); } catch { /* sem logo */ }
}

const AZUL = [27, 54, 93];      // azul-marinho
const CINZA = [100, 112, 125];
const LINHA = [222, 226, 231];

const dataBR = (s) => {
  if (!s) return '';
  const d = new Date(String(s).replace(' ', 'T') + (String(s).includes('Z') || String(s).includes('+') ? '' : 'Z'));
  return d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
};
const dataHoraBR = (s) => {
  if (!s) return '';
  const d = new Date(String(s).replace(' ', 'T') + 'Z');
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
};
const num4 = (n) => String(n).padStart(4, '0');
const qtdTxt = (mil) => escalaParaTexto(mil, 1000);
const horasTxt = (cent) => escalaParaTexto(cent, 100) + ' h';
const docTxt = (d) => {
  const s = String(d || '');
  if (s.length === 11) return `CPF ${s.slice(0, 3)}.${s.slice(3, 6)}.${s.slice(6, 9)}-${s.slice(9)}`;
  if (s.length === 14) return `CNPJ ${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}`;
  return s;
};

/**
 * @param {'orcamento'|'os'} tipo
 * @param {object} d documento retornado pela API (com d.dados = snapshot ou dados atuais)
 * @returns {Promise<{blob: Blob, nome: string, pix: string|null}>}
 */
export async function gerarPDF(tipo, d) {
  const jsPDF = await bibliotecas();
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  pdf.setProperties({ title: '', creator: 'BRAWIX', author: d.dados.oficina.nome });
  const L = 16, R = 194, W = R - L; // margens
  await desenharLogo(pdf, R);
  const ehOS = tipo === 'os';
  const numero = String(d.numero).padStart(4, '0');
  const titulo = ehOS ? 'ORDEM DE SERVIÇO' : 'ORÇAMENTO';
  const of = d.dados.oficina;

  // ---------- cabeçalho ----------
  let y = 22;
  pdf.setFont('helvetica', 'bold').setFontSize(22).setTextColor(...AZUL);
  pdf.text(titulo, L, y);
  y += 10;
  pdf.setFontSize(13).setTextColor(20);
  pdf.text(of.nome, L, y);
  pdf.text(`Nº ${numero}`, R, y, { align: 'right' });
  pdf.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...CINZA);
  const linhasOf = [of.responsavel, of.endereco, of.telefone ? formatarTelefone(of.telefone) : null, of.documento ? docTxt(of.documento) : null].filter(Boolean);
  const datas = [];
  if (ehOS) {
    datas.push(`Abertura: ${dataBR(d.criado_em)}`);
    if (d.finalizada_em) datas.push(`Finalização: ${dataHoraBR(d.finalizada_em)}`);
    datas.push(d.status === 'finalizada' ? 'Situação: Finalizada' : 'Situação: Em andamento');
  } else {
    datas.push(`Emissão: ${dataBR(d.emitido_em || d.criado_em)}`);
    if (d.status === 'rascunho') datas.push('RASCUNHO');
    if (d.status === 'cancelado') datas.push('CANCELADO');
  }
  const nLinhas = Math.max(linhasOf.length, datas.length);
  for (let i = 0; i < nLinhas; i++) {
    y += 5;
    if (linhasOf[i]) pdf.text(pdf.splitTextToSize(linhasOf[i], 120)[0], L, y);
    if (datas[i]) pdf.text(datas[i], R, y, { align: 'right' });
  }
  y += 5;
  pdf.setDrawColor(...AZUL).setLineWidth(0.6).line(L, y, R, y);

  // ---------- identificação ----------
  y += 9;
  pdf.setFont('helvetica', 'bold').setFontSize(10).setTextColor(20);
  const cli = d.dados.cliente || {}, vei = d.dados.veiculo || {};
  // veículo e placa em destaque, logo abaixo do cabeçalho
  pdf.setFillColor(235, 241, 250).roundedRect(L, y - 5.5, W, 10, 1.5, 1.5, 'F');
  pdf.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...AZUL);
  pdf.text(`${vei.modelo || 'Veículo'}`, L + 3, y + 1.2);
  pdf.text(`Placa ${formatarPlaca(vei.placa) || '—'}`, R - 3, y + 1.2, { align: 'right' });
  y += 13;
  pdf.setFont('helvetica', 'bold').setFontSize(10).setTextColor(20);
  pdf.text('DADOS DO CLIENTE', L, y);
  pdf.setFont('helvetica', 'normal').setFontSize(10);
  const pares = [
    ['Cliente', cli.nome], ['Telefone', formatarTelefone(cli.telefone)],
    ['Veículo', vei.modelo], ['Placa', formatarPlaca(vei.placa)],
  ];
  pares.forEach(([k, v], i) => {
    const col = i % 2, lin = Math.floor(i / 2);
    const x = col ? L + W / 2 : L;
    const yy = y + 6 + lin * 5.5;
    pdf.setTextColor(...CINZA).text(`${k}:`, x, yy);
    pdf.setTextColor(20).text(String(v || '—'), x + 19, yy);
  });
  y += 6 + 2 * 5.5 + 3;

  // ---------- itens ----------
  const pecas = d.itens.filter((i) => i.tipo === 'peca');
  const mao = d.itens.filter((i) => i.tipo === 'mao_obra');
  const estilo = {
    theme: 'plain',
    margin: { left: L, right: 210 - R, top: 18, bottom: 18 },
    styles: { font: 'helvetica', fontSize: 9.5, cellPadding: { top: 2.2, bottom: 2.2, left: 2.5, right: 2.5 }, textColor: 20, overflow: 'linebreak', lineColor: LINHA },
    headStyles: { fillColor: AZUL, textColor: 255, fontStyle: 'bold' },
    bodyStyles: { lineWidth: { bottom: 0.2 } },
    columnStyles: { 0: { cellWidth: 'auto' }, 1: { halign: 'center', cellWidth: 24 }, 2: { halign: 'right', cellWidth: 32 }, 3: { halign: 'right', cellWidth: 32 } },
    rowPageBreak: 'avoid',
    showHead: 'everyPage',
    didParseCell: (c) => { if (c.section === 'head') c.cell.styles.halign = ['left', 'center', 'right', 'right'][c.column.index]; },
  };
  const secao = (rotulo) => {
    if (y > 265) { pdf.addPage(); y = 20; }
    pdf.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...AZUL).text(rotulo, L, y + 4);
    y += 6;
  };
  if (pecas.length) {
    secao('PEÇAS');
    pdf.autoTable({
      ...estilo, startY: y,
      head: [['Descrição', 'Qtd.', 'Valor unit.', 'Total']],
      body: pecas.map((i) => [i.descricao, qtdTxt(i.quantidade_mil), moeda(i.valor_unit_centavos), moeda(i.total_centavos)]),
    });
    y = pdf.lastAutoTable.finalY + 6;
  }
  if (mao.length) {
    secao('MÃO DE OBRA');
    pdf.autoTable({
      ...estilo, startY: y,
      head: [['Serviço', 'Horas', 'Valor hora', 'Total']],
      body: mao.map((i) => i.modo === 'hora'
        ? [i.descricao, horasTxt(i.horas_cent), moeda(i.valor_unit_centavos), moeda(i.total_centavos)]
        : [i.descricao, '—', 'valor fixo', moeda(i.total_centavos)]),
    });
    y = pdf.lastAutoTable.finalY + 6;
  }
  if (!d.itens.length) {
    pdf.setFont('helvetica', 'italic').setFontSize(10).setTextColor(...CINZA).text('Nenhum item lançado.', L, y + 4);
    y += 10;
  }

  // ---------- totais ----------
  if (y > 250) { pdf.addPage(); y = 20; }
  const xRot = R - 80;
  pdf.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...CINZA);
  pdf.text('Total das peças', xRot, y + 4); pdf.setTextColor(20).text(moeda(d.total_pecas), R, y + 4, { align: 'right' });
  pdf.setTextColor(...CINZA).text('Total da mão de obra', xRot, y + 10); pdf.setTextColor(20).text(moeda(d.total_mao_obra), R, y + 10, { align: 'right' });
  pdf.setDrawColor(...LINHA).setLineWidth(0.3).line(xRot, y + 13.5, R, y + 13.5);
  pdf.setFont('helvetica', 'bold').setFontSize(13).setTextColor(20).text('VALOR TOTAL', xRot, y + 21);
  pdf.setTextColor(...AZUL).setFontSize(15).text(moeda(d.total), R, y + 21, { align: 'right' });
  y += 30;

  // ---------- observações ----------
  if (d.observacoes) {
    const linhas = pdf.setFont('helvetica', 'normal').setFontSize(9.5).splitTextToSize(d.observacoes, W);
    if (y + 8 + linhas.length * 4.6 > 280) { pdf.addPage(); y = 20; }
    pdf.setFont('helvetica', 'bold').setFontSize(10).setTextColor(20).text('Observações', L, y);
    pdf.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(60);
    let yy = y + 5.5;
    for (const ln of linhas) {
      if (yy > 282) { pdf.addPage(); yy = 20; }
      pdf.text(ln, L, yy); yy += 4.6;
    }
    y = yy + 4;
  }

  // ---------- Pix (somente OS finalizada com chave configurada) ----------
  let codigoPix = null;
  const pix = d.dados.pix;
  if (ehOS && d.status === 'finalizada' && pix && d.total > 0) {
    codigoPix = gerarPix({ ...pix, valorCentavos: d.total, txid: `OS${numero}` });
    const m = await matrizQR(codigoPix);
    const tamQR = 38;
    if (y + tamQR + 10 > 282) { pdf.addPage(); y = 20; }
    pdf.setDrawColor(...LINHA).setLineWidth(0.3).roundedRect(L, y, W, tamQR + 8, 2, 2);
    const passo = tamQR / m.length;
    pdf.setFillColor(0, 0, 0);
    m.forEach((linha, yy) => {
      // agrupa módulos escuros consecutivos: menos objetos, PDF menor
      let x0 = -1;
      for (let x = 0; x <= linha.length; x++) {
        if (x < linha.length && linha[x]) { if (x0 < 0) x0 = x; }
        else if (x0 >= 0) { pdf.rect(L + 4 + x0 * passo, y + 4 + yy * passo, (x - x0) * passo + 0.01, passo + 0.01, 'F'); x0 = -1; }
      }
    });
    const xt = L + tamQR + 10;
    pdf.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...AZUL).text('Pagamento via Pix', xt, y + 9);
    pdf.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(20).text(`Valor: ${moeda(d.total)}`, xt, y + 15);
    pdf.setTextColor(...CINZA).text(`Favorecido: ${pix.nome}`, xt, y + 20);
    pdf.setFontSize(8).text('Pix Copia e Cola:', xt, y + 26);
    pdf.setFont('courier', 'normal').setFontSize(6.8).setTextColor(40);
    const linhasPix = pdf.splitTextToSize(codigoPix, R - xt - 4);
    pdf.text(linhasPix.slice(0, 4), xt, y + 30);
    y += tamQR + 16;
  }

  // ---------- fotos da OS (página própria, 6 por página, reduzidas para o PDF continuar leve) ----------
  if (ehOS && Array.isArray(d.fotos) && d.fotos.length) {
    const fotos = (await Promise.all(d.fotos.map((f) => fotoPDF(f.id)))).filter(Boolean);
    const gap = 6, cw = (W - gap) / 2, ch = 66;
    fotos.forEach((f, i) => {
      const naPag = i % 6;
      if (naPag === 0) {
        pdf.addPage();
        pdf.setFont('helvetica', 'bold').setFontSize(13).setTextColor(...AZUL);
        pdf.text(`FOTOS · OS Nº ${numero}`, L, 22);
        pdf.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...CINZA);
        pdf.text(`${vei.modelo || ''}${vei.placa ? ' · Placa ' + formatarPlaca(vei.placa) : ''}`, R, 22, { align: 'right' });
        pdf.setDrawColor(...AZUL).setLineWidth(0.6).line(L, 26, R, 26);
      }
      const col = naPag % 2, lin = Math.floor(naPag / 2);
      const x0 = L + col * (cw + gap), y0 = 32 + lin * (ch + gap);
      pdf.setFillColor(243, 246, 250).roundedRect(x0, y0, cw, ch, 1.5, 1.5, 'F');
      const k = Math.min(cw / f.w, ch / f.h);
      const w = f.w * k, h = f.h * k;
      try { pdf.addImage(f.dados, 'JPEG', x0 + (cw - w) / 2, y0 + (ch - h) / 2, w, h, `foto-${i}`, 'FAST'); } catch { /* foto ilegível */ }
    });
  }

  // ---------- rodapé em todas as páginas ----------
  const paginas = pdf.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'italic').setFontSize(9).setTextColor(...CINZA);
    pdf.text('Agradecemos pela preferência.', 105, 287, { align: 'center' });
    if (paginas > 1) {
      pdf.setFont('helvetica', 'normal').setFontSize(8).text(`${titulo} Nº ${numero} · página ${p} de ${paginas}`, R, 287, { align: 'right' });
    }
  }

  const blob = pdf.output('blob');
  // nome do arquivo com o veículo e a placa (ex.: OS-0002-Etios-prata-IWT2C32.pdf)
  const limpo = (t, n) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, n);
  const partes = [ehOS ? 'OS' : 'Orcamento', numero, limpo(vei.modelo, 30) || 'veiculo', limpo(vei.placa, 8)].filter(Boolean);
  return { blob, nome: `${partes.join('-')}.pdf`, pix: codigoPix };
}

/** Baixa as bibliotecas antecipadamente (o compartilhamento fica mais rápido). */
export function preCarregar() { logoPDF(); return bibliotecas().catch(() => {}); }

/**
 * Relatório consolidado de serviços executados (fechamento por cliente ou geral).
 * @param {{oficina:object, cliente:object|null, periodo:{de:string,ate:string}, grupos:Array, resumo:object}} r
 */
export async function gerarRelatorioPDF(r) {
  const jsPDF = await bibliotecas();
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  pdf.setProperties({ title: '', creator: 'BRAWIX', author: r.oficina.nome });
  const L = 16, R = 194, W = R - L;
  await desenharLogo(pdf, R);
  const of = r.oficina;
  const dataISO = (s) => s.split('-').reverse().join('/');
  const titulo = 'RELATÓRIO DE SERVIÇOS';

  // cabeçalho
  let y = 22;
  pdf.setFont('helvetica', 'bold').setFontSize(20).setTextColor(...AZUL).text(titulo, L, y);
  y += 10;
  pdf.setFontSize(13).setTextColor(20).text(of.nome, L, y);
  pdf.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...CINZA);
  pdf.text(`Emitido em ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`, R, y, { align: 'right' });
  const contato = [of.responsavel, of.endereco, [of.telefone ? formatarTelefone(of.telefone) : null, of.documento ? docTxt(of.documento) : null].filter(Boolean).join(' · ')].filter(Boolean);
  for (const c of contato) { y += 5; pdf.text(pdf.splitTextToSize(c, 150)[0], L, y); }
  y += 5;
  pdf.setDrawColor(...AZUL).setLineWidth(0.6).line(L, y, R, y);

  y += 9;
  pdf.setFont('helvetica', 'bold').setFontSize(10).setTextColor(20).text(r.cliente ? 'CLIENTE' : 'CLIENTES', L, y);
  pdf.setFont('helvetica', 'normal');
  const pares = r.cliente
    ? [['Cliente', r.cliente.nome], ['Telefone', formatarTelefone(r.cliente.telefone)], ['Período', `${dataISO(r.periodo.de)} a ${dataISO(r.periodo.ate)}`], ['E-mail', r.cliente.email || '—']]
    : [['Clientes', 'Todos'], ['Período', `${dataISO(r.periodo.de)} a ${dataISO(r.periodo.ate)}`]];
  pares.forEach(([k, v], i) => {
    const x = i % 2 ? L + W / 2 : L, yy = y + 6 + Math.floor(i / 2) * 5.5;
    pdf.setTextColor(...CINZA).text(`${k}:`, x, yy);
    pdf.setTextColor(20).text(String(v), x + 19, yy);
  });
  y += 6 + Math.ceil(pares.length / 2) * 5.5 + 3;
  pdf.setFont('helvetica', 'italic').setFontSize(8.5).setTextColor(...CINZA)
    .text('Ordens de serviço finalizadas no período (data de finalização, horário de Brasília).', L, y);
  y += 4;

  const estilo = {
    theme: 'plain',
    margin: { left: L, right: 210 - R, top: 18, bottom: 18 },
    styles: { font: 'helvetica', fontSize: 8.8, cellPadding: { top: 2, bottom: 2, left: 2, right: 2 }, textColor: 20, overflow: 'linebreak', lineColor: LINHA },
    headStyles: { fillColor: AZUL, textColor: 255, fontStyle: 'bold' },
    bodyStyles: { lineWidth: { bottom: 0.2 } },
    footStyles: { fillColor: [242, 245, 249], textColor: 20, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 13 }, 1: { cellWidth: 23 }, 2: { cellWidth: 'auto' }, 3: { cellWidth: 19 }, 4: { halign: 'right', cellWidth: 21 }, 5: { halign: 'right', cellWidth: 24 }, 6: { halign: 'right', cellWidth: 23 }, 7: { halign: 'right', cellWidth: 21 } },
    rowPageBreak: 'avoid',
    showHead: 'everyPage',
    didParseCell: (c) => { if (c.section !== 'body') c.cell.styles.halign = ['left', 'left', 'left', 'left', 'right', 'right', 'right', 'right'][c.column.index]; },
  };
  const saldoTxt = (o) => { const sd = Math.max(0, o.total - (o.pago_centavos || 0)); return sd === 0 ? 'Pago' : moeda(sd); };
  const cab = [['OS', 'Finalização', 'Veículo', 'Placa', 'Peças', 'Mão de obra', 'Total', 'Saldo']];
  for (const g of r.grupos) {
    if (!r.cliente) {
      if (y > 262) { pdf.addPage(); y = 20; }
      pdf.setFont('helvetica', 'bold').setFontSize(10.5).setTextColor(...AZUL).text(g.nome, L, y + 5);
      y += 7;
    } else y += 2;
    pdf.autoTable({
      ...estilo, startY: y, head: cab,
      body: g.ordens.map((o) => [
        num4(o.numero), dataBR(o.finalizada_em), o.modelo, formatarPlaca(o.placa),
        moeda(o.total_pecas), moeda(o.total_mao_obra), moeda(o.total),
        saldoTxt(o),
      ]),
      foot: [[{ content: `${g.ordens.length} OS`, colSpan: 4 }, moeda(g.resumo.total_pecas), moeda(g.resumo.total_mao_obra), moeda(g.resumo.total), moeda(g.resumo.pendente)]],
      showFoot: 'lastPage',
    });
    y = pdf.lastAutoTable.finalY + 2;
    if (!r.cliente) {
      pdf.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...CINZA)
        .text(`Já pago ${moeda(g.resumo.recebido)}  ·  Pendente ${moeda(g.resumo.pendente)}`, R, y + 3, { align: 'right' });
      y += 8;
    }
  }

  // resumo consolidado
  y += 6;
  if (y > 240) { pdf.addPage(); y = 20; }
  const xR = R - 86;
  const linhaTot = (rot, val, yy, cor = 20) => { pdf.setTextColor(...CINZA).text(rot, xR, yy); pdf.setTextColor(...(Array.isArray(cor) ? cor : [cor, cor, cor])).text(val, R, yy, { align: 'right' }); };
  pdf.setFont('helvetica', 'bold').setFontSize(10).setTextColor(20).text('RESUMO', xR, y);
  pdf.setFont('helvetica', 'normal').setFontSize(10);
  linhaTot('Ordens de serviço', String(r.resumo.quantidade), y + 6);
  linhaTot('Total das peças', moeda(r.resumo.total_pecas), y + 11.5);
  linhaTot('Total da mão de obra', moeda(r.resumo.total_mao_obra), y + 17);
  pdf.setDrawColor(...LINHA).setLineWidth(0.3).line(xR, y + 20, R, y + 20);
  pdf.setFont('helvetica', 'bold').setFontSize(12).setTextColor(20).text('TOTAL GERAL', xR, y + 27);
  pdf.setTextColor(...AZUL).setFontSize(14).text(moeda(r.resumo.total), R, y + 27, { align: 'right' });
  pdf.setFont('helvetica', 'normal').setFontSize(10);
  linhaTot('Total já pago', moeda(r.resumo.recebido), y + 34, [21, 128, 61]);
  pdf.setFont('helvetica', 'bold');
  linhaTot('Total pendente', moeda(r.resumo.pendente), y + 40, [161, 92, 7]);

  const paginas = pdf.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'italic').setFontSize(9).setTextColor(...CINZA).text('Agradecemos pela preferência.', 105, 287, { align: 'center' });
    if (paginas > 1) pdf.setFont('helvetica', 'normal').setFontSize(8).text(`página ${p} de ${paginas}`, R, 287, { align: 'right' });
  }
  const base = r.cliente ? String(r.cliente.nome).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) : 'todos-clientes';
  return { blob: pdf.output('blob'), nome: `Relatorio-${base}-${r.periodo.de}_a_${r.periodo.ate}.pdf` };
}

/** Relatório de despesas da oficina no período (por categoria + relação detalhada). */
export async function gerarDespesasPDF(r) {
  const jsPDF = await bibliotecas();
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  pdf.setProperties({ title: '', creator: 'BRAWIX', author: r.oficina.nome });
  const L = 16, R = 194;
  await desenharLogo(pdf, R);
  const of = r.oficina;
  const dataISO = (s) => s.split('-').reverse().join('/');
  const FORMAS = { dinheiro: 'Dinheiro', pix: 'PIX', transferencia: 'Transferência', cartao: 'Cartão', outro: 'Outro' };
  let y = 22;
  pdf.setFont('helvetica', 'bold').setFontSize(20).setTextColor(...AZUL).text('RELATÓRIO DE DESPESAS', L, y);
  y += 10;
  pdf.setFontSize(13).setTextColor(20).text(of.nome, L, y);
  pdf.setFont('helvetica', 'normal').setFontSize(9.5).setTextColor(...CINZA)
    .text(`Emitido em ${new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`, R, y, { align: 'right' });
  for (const c of [of.responsavel, of.endereco, of.telefone ? formatarTelefone(of.telefone) : null].filter(Boolean)) { y += 5; pdf.text(String(c), L, y); }
  y += 5; pdf.setDrawColor(...AZUL).setLineWidth(0.6).line(L, y, R, y);
  y += 8;
  pdf.setFont('helvetica', 'normal').setFontSize(10).setTextColor(...CINZA).text('Período:', L, y);
  pdf.setTextColor(20).text(`${dataISO(r.periodo.de)} a ${dataISO(r.periodo.ate)}`, L + 18, y);
  pdf.setTextColor(...CINZA).text('Categoria:', L + 90, y);
  pdf.setTextColor(20).text(r.categoria || 'Todas', L + 110, y);
  y += 6;
  const base = {
    theme: 'plain', margin: { left: L, right: 210 - R, top: 18, bottom: 18 },
    styles: { font: 'helvetica', fontSize: 9, cellPadding: { top: 2, bottom: 2, left: 2, right: 2 }, textColor: 20, overflow: 'linebreak', lineColor: LINHA },
    headStyles: { fillColor: AZUL, textColor: 255, fontStyle: 'bold' }, bodyStyles: { lineWidth: { bottom: 0.2 } },
    footStyles: { fillColor: [242, 245, 249], textColor: 20, fontStyle: 'bold' }, rowPageBreak: 'avoid', showHead: 'everyPage',
  };
  pdf.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...AZUL).text('POR CATEGORIA', L, y + 4);
  pdf.autoTable({
    ...base, startY: y + 6,
    head: [['Categoria', 'Quantidade', 'Total']],
    body: r.por_categoria.map((c) => [c.categoria, String(c.quantidade), moeda(c.total)]),
    foot: [['Total do período', String(r.itens.length), moeda(r.total)]],
    columnStyles: { 0: { cellWidth: 'auto' }, 1: { halign: 'right', cellWidth: 28 }, 2: { halign: 'right', cellWidth: 34 } },
    didParseCell: (c) => { if (c.section !== 'body') c.cell.styles.halign = ['left', 'right', 'right'][c.column.index]; },
  });
  y = pdf.lastAutoTable.finalY + 8;
  pdf.setFont('helvetica', 'bold').setFontSize(10).setTextColor(...AZUL).text('RELAÇÃO DETALHADA', L, y + 4);
  pdf.autoTable({
    ...base, startY: y + 6,
    head: [['Data', 'Descrição', 'Categoria', 'Forma', 'Valor']],
    body: [...r.itens].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id - b.id))
      .map((d) => [dataISO(d.data), d.descricao + (d.observacao ? `\n${d.observacao}` : ''), d.categoria, d.forma ? FORMAS[d.forma] : '—', moeda(d.valor_centavos)]),
    foot: [[{ content: 'Total', colSpan: 4 }, moeda(r.total)]],
    columnStyles: { 0: { cellWidth: 21 }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 42 }, 3: { cellWidth: 24 }, 4: { halign: 'right', cellWidth: 26 } },
    didParseCell: (c) => { if (c.section !== 'body') c.cell.styles.halign = c.column.index === 4 ? 'right' : 'left'; },
  });
  const paginas = pdf.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal').setFontSize(8).setTextColor(...CINZA);
    pdf.text('Controle interno de despesas da oficina — não é documento contábil.', L, 287);
    if (paginas > 1) pdf.text(`página ${p} de ${paginas}`, R, 287, { align: 'right' });
  }
  return { blob: pdf.output('blob'), nome: `Despesas-${r.periodo.de}_a_${r.periodo.ate}.pdf` };
}

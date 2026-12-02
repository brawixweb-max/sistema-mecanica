// Geração de PDF no navegador (jsPDF + AutoTable), carregado só quando o usuário pede.
// Texto selecionável, vetorial, fonte padrão Helvetica, compressão ligada, sem imagens.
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
  pdf.text('DADOS DO CLIENTE', L, y);
  pdf.setFont('helvetica', 'normal').setFontSize(10);
  const cli = d.dados.cliente || {}, vei = d.dados.veiculo || {};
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
  const nomeCliente = String(cli.nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
  return { blob, nome: `${ehOS ? 'OS' : 'Orcamento'}-${numero}-${nomeCliente || 'cliente'}.pdf`, pix: codigoPix };
}

/** Baixa as bibliotecas antecipadamente (o compartilhamento fica mais rápido). */
export function preCarregar() { return bibliotecas().catch(() => {}); }

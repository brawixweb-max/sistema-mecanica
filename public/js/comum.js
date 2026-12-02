// Regras compartilhadas entre navegador e servidor (o Worker importa este mesmo arquivo).
// Assim os cálculos e validações são idênticos nos dois lados.

/** Remove acentos e deixa minúsculo — usado em pesquisa e detecção de duplicidade. */
export function semAcento(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
}
export function textoBusca(s) {
  return semAcento(s).toLowerCase().replace(/\s+/g, ' ').trim();
}

// ---------- placa ----------
/** Normaliza placa: maiúsculas, sem espaços/hífen. */
export function normalizarPlaca(p) {
  return String(p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
/** Aceita padrão antigo (ABC1234) e Mercosul (ABC1D23). */
export function placaValida(p) {
  return /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(normalizarPlaca(p));
}
export function formatarPlaca(p) {
  const n = normalizarPlaca(p);
  return /^[A-Z]{3}[0-9]{4}$/.test(n) ? `${n.slice(0, 3)}-${n.slice(3)}` : n;
}

// ---------- telefone ----------
/** Retorna só os dígitos com DDD (10 ou 11), removendo +55. Vazio se inválido. */
export function normalizarTelefone(t) {
  let d = String(t ?? '').replace(/\D/g, '');
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length !== 10 && d.length !== 11) return '';
  if (Number(d.slice(0, 2)) < 11) return '';
  return d;
}
export function formatarTelefone(d) {
  d = String(d ?? '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return d;
}

// ---------- dinheiro ----------
/** "1.234,56" | "1234.56" | "150" → centavos inteiros. Retorna null se inválido. */
export function paraCentavos(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  let s = String(v ?? '').trim().replace(/[R$\s]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const [int, dec = ''] = s.split('.');
  return Number(int) * 100 + Number((dec + '00').slice(0, 2));
}
export function moeda(c) {
  return ((Number(c) || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
export function centavosParaTexto(c) {
  if (c === null || c === undefined || c === '') return '';
  return ((Number(c) || 0) / 100).toFixed(2).replace('.', ',');
}

/** Decimal com até `casas` casas → inteiro escalado. "0,5" horas com escala 100 → 50. */
export function paraEscala(v, escala, casas) {
  let s = String(v ?? '').trim().replace(',', '.');
  if (!s) return null;
  const re = new RegExp(`^\\d+(\\.\\d{0,${casas}})?$`);
  if (!re.test(s)) return null;
  const [int, dec = ''] = s.split('.');
  return Number(int) * escala + Number((dec + '000').slice(0, casas));
}
export function escalaParaTexto(n, escala) {
  if (n === null || n === undefined) return '';
  const v = n / escala;
  return String(Math.round(v * 1000) / 1000).replace('.', ',');
}

// ---------- itens (peças e mão de obra) ----------
export const LIMITES = {
  descricao: 200,
  valorMax: 100_000_000, // R$ 1.000.000,00 por unidade/hora
  quantidadeMax: 10_000_000, // 10.000 unidades (milésimos)
  horasMax: 100_000, // 1.000 horas (centésimos)
  itensMax: 200,
};

/**
 * Normaliza e calcula um item. Entrada aceita números já escalados.
 * peca:              quantidade_mil × valor_unit_centavos / 1000
 * mao_obra / fixo:   valor_unit_centavos
 * mao_obra / hora:   horas_cent × valor_unit_centavos / 100
 * Retorna { item } ou { erro }.
 */
export function calcularItem(it) {
  const tipo = it.tipo === 'mao_obra' ? 'mao_obra' : it.tipo === 'peca' ? 'peca' : null;
  if (!tipo) return { erro: 'Tipo de item inválido' };
  const descricao = String(it.descricao ?? '').trim().replace(/\s+/g, ' ').slice(0, LIMITES.descricao);
  if (!descricao) return { erro: 'Informe a descrição do item' };
  const valor = Number(it.valor_unit_centavos);
  if (!Number.isInteger(valor) || valor < 0 || valor > LIMITES.valorMax) return { erro: `Valor inválido em "${descricao}"` };
  const catalogo_id = Number.isInteger(Number(it.catalogo_id)) && Number(it.catalogo_id) > 0 ? Number(it.catalogo_id) : null;

  if (tipo === 'peca') {
    const q = Number(it.quantidade_mil);
    if (!Number.isInteger(q) || q <= 0 || q > LIMITES.quantidadeMax) return { erro: `Quantidade inválida em "${descricao}"` };
    return { item: { tipo, modo: null, catalogo_id, descricao, quantidade_mil: q, horas_cent: null, valor_unit_centavos: valor, total_centavos: Math.round((q * valor) / 1000) } };
  }
  const modo = it.modo === 'hora' ? 'hora' : 'fixo';
  if (modo === 'fixo') {
    return { item: { tipo, modo, catalogo_id, descricao, quantidade_mil: 1000, horas_cent: null, valor_unit_centavos: valor, total_centavos: valor } };
  }
  const h = Number(it.horas_cent);
  if (!Number.isInteger(h) || h <= 0 || h > LIMITES.horasMax) return { erro: `Horas inválidas em "${descricao}"` };
  return { item: { tipo, modo, catalogo_id, descricao, quantidade_mil: 1000, horas_cent: h, valor_unit_centavos: valor, total_centavos: Math.round((h * valor) / 100) } };
}

export function totalizar(itens) {
  let pecas = 0, maoObra = 0;
  for (const i of itens) {
    if (i.tipo === 'peca') pecas += i.total_centavos; else maoObra += i.total_centavos;
  }
  return { total_pecas: pecas, total_mao_obra: maoObra, total: pecas + maoObra };
}

// ---------- documentos (CPF/CNPJ) ----------
export function cpfValido(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  for (let t = 9; t < 11; t++) {
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(d[i]) * (t + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(d[t])) return false;
  }
  return true;
}
export function cnpjValido(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (n) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * pesos[i];
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

// ---------- Pix ----------
export const PIX_TIPOS = { cpf: 'CPF', cnpj: 'CNPJ', email: 'E-mail', telefone: 'Telefone', aleatoria: 'Chave aleatória' };

/** Normaliza a chave Pix para o formato do DICT. Retorna { chave } ou { erro }. */
export function normalizarChavePix(tipo, chave) {
  const c = String(chave ?? '').trim();
  switch (tipo) {
    case 'cpf': { const d = c.replace(/\D/g, ''); return cpfValido(d) ? { chave: d } : { erro: 'CPF inválido' }; }
    case 'cnpj': { const d = c.replace(/\D/g, ''); return cnpjValido(d) ? { chave: d } : { erro: 'CNPJ inválido' }; }
    case 'email': {
      const e = c.toLowerCase();
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 77 ? { chave: e } : { erro: 'E-mail inválido' };
    }
    case 'telefone': { const d = normalizarTelefone(c); return d ? { chave: '+55' + d } : { erro: 'Telefone inválido (use DDD + número)' }; }
    case 'aleatoria': {
      const e = c.toLowerCase();
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(e) ? { chave: e } : { erro: 'Chave aleatória inválida' };
    }
    default: return { erro: 'Tipo de chave inválido' };
  }
}
/** Nome/cidade no BR Code: sem acento, maiúsculo, caracteres simples. */
export function textoPix(s, max) {
  return semAcento(s).toUpperCase().replace(/[^A-Z0-9 .\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Geração local do BR Code Pix (padrão EMV® QRCPS-MPM, Manual de Padrões para Iniciação do Pix — BCB).
// QR "estático com valor": não depende de API de banco nem tem custo.
import { normalizarChavePix, textoPix } from './comum.js';

const campo = (id, valor) => {
  const v = String(valor);
  if (v.length > 99) throw new Error(`Campo ${id} muito longo`);
  return id + String(v.length).padStart(2, '0') + v;
};

/** CRC16-CCITT-FALSE (polinômio 0x1021, inicial 0xFFFF), exigido no campo 63. */
export function crc16(str) {
  let crc = 0xffff;
  const bytes = new TextEncoder().encode(str);
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Monta o código "Pix Copia e Cola".
 * @param {{tipo:string, chave:string, nome:string, cidade:string, valorCentavos:number, txid?:string}} p
 */
export function gerarPix(p) {
  const k = normalizarChavePix(p.tipo, p.chave);
  if (k.erro) throw new Error('Chave Pix inválida: ' + k.erro);
  const nome = textoPix(p.nome, 25);
  const cidade = textoPix(p.cidade, 15);
  if (!nome || !cidade) throw new Error('Nome e cidade do titular são obrigatórios');
  const v = Number(p.valorCentavos);
  if (!Number.isInteger(v) || v <= 0) throw new Error('Valor do Pix inválido');
  const txid = String(p.txid || '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';

  const conta = campo('00', 'br.gov.bcb.pix') + campo('01', k.chave);
  let payload =
    campo('00', '01') +
    campo('01', '12') + // uso único (valor definido)
    campo('26', conta) +
    campo('52', '0000') +
    campo('53', '986') + // BRL
    campo('54', (v / 100).toFixed(2)) +
    campo('58', 'BR') +
    campo('59', nome) +
    campo('60', cidade) +
    campo('62', campo('05', txid)) +
    '6304';
  payload += crc16(payload);
  const val = validarPix(payload);
  if (!val.ok) throw new Error('Falha ao validar o código Pix: ' + val.erro);
  return payload;
}

/** Valida estrutura TLV e CRC de um código Pix. */
export function validarPix(payload) {
  if (typeof payload !== 'string' || payload.length < 30) return { ok: false, erro: 'código curto' };
  const corpo = payload.slice(0, -4);
  if (!corpo.endsWith('6304')) return { ok: false, erro: 'CRC ausente' };
  if (crc16(corpo) !== payload.slice(-4)) return { ok: false, erro: 'CRC incorreto' };
  const campos = {};
  let i = 0;
  while (i < corpo.length - 4) {
    const id = corpo.slice(i, i + 2);
    const tam = Number(corpo.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(id) || !Number.isInteger(tam)) return { ok: false, erro: 'estrutura inválida' };
    campos[id] = corpo.slice(i + 4, i + 4 + tam);
    i += 4 + tam;
  }
  if (i !== corpo.length - 4) return { ok: false, erro: 'tamanho inconsistente' };
  if (campos['00'] !== '01' || campos['53'] !== '986' || campos['58'] !== 'BR') return { ok: false, erro: 'campos obrigatórios' };
  if (!campos['26'] || !campos['26'].includes('br.gov.bcb.pix')) return { ok: false, erro: 'chave Pix ausente' };
  return { ok: true, valor: campos['54'] ? Number(campos['54']) : null };
}

/** Matriz do QR Code (true = módulo escuro), via qrcode-generator (MIT). */
export async function matrizQR(texto) {
  const { default: qrcode } = await import('../vendor/qrcode.mjs');
  const qr = qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  const m = [];
  for (let y = 0; y < n; y++) {
    const linha = [];
    for (let x = 0; x < n; x++) linha.push(qr.isDark(y, x));
    m.push(linha);
  }
  return m;
}

/** QR em SVG vetorial para exibir na tela. */
export async function svgQR(texto, tamanho = 220) {
  const m = await matrizQR(texto);
  const n = m.length + 8; // zona de silêncio de 4 módulos
  let d = '';
  m.forEach((linha, y) => linha.forEach((on, x) => { if (on) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${tamanho}" height="${tamanho}" shape-rendering="crispEdges" role="img" aria-label="QR Code Pix"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

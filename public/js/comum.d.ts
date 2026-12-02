export function semAcento(s: unknown): string;
export function textoBusca(s: unknown): string;
export function normalizarPlaca(p: unknown): string;
export function placaValida(p: unknown): boolean;
export function formatarPlaca(p: unknown): string;
export function normalizarTelefone(t: unknown): string;
export function formatarTelefone(d: unknown): string;
export function paraCentavos(v: unknown): number | null;
export function moeda(c: unknown): string;
export function centavosParaTexto(c: unknown): string;
export function paraEscala(v: unknown, escala: number, casas: number): number | null;
export function escalaParaTexto(n: number | null | undefined, escala: number): string;
export const LIMITES: { descricao: number; valorMax: number; quantidadeMax: number; horasMax: number; itensMax: number };
export interface ItemCalc {
  tipo: 'peca' | 'mao_obra'; modo: 'fixo' | 'hora' | null; catalogo_id: number | null; descricao: string;
  quantidade_mil: number; horas_cent: number | null; valor_unit_centavos: number; total_centavos: number;
}
export function calcularItem(it: Record<string, unknown>): { item?: ItemCalc; erro?: string };
export function totalizar(itens: { tipo: string; total_centavos: number }[]): { total_pecas: number; total_mao_obra: number; total: number };
export function cpfValido(v: unknown): boolean;
export function cnpjValido(v: unknown): boolean;
export const PIX_TIPOS: Record<string, string>;
export function normalizarChavePix(tipo: string, chave: unknown): { chave?: string; erro?: string };
export function textoPix(s: unknown, max: number): string;

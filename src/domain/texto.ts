/**
 * Normalização de texto para a busca.
 *
 * A consulta precisa ser tolerante a acento, caixa e pontuação: quem pesquisa
 * "formacao" tem que encontrar "Formação". Em vez de normalizar por expressão
 * regular acento por acento, a normalização Unicode NFD separa a letra do
 * sinal diacrítico e o sinal é descartado.
 */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Quebra o termo de busca em palavras, descartando vazios. */
export function tokenizar(texto: string): string[] {
  const normalizado = normalizar(texto);
  return normalizado === '' ? [] : normalizado.split(' ');
}

/**
 * Pontua a relevância de um registro para os termos buscados.
 *
 * O título pesa mais que o corpo do texto: uma formação cujo título contém
 * "saúde mental" deve aparecer antes de outra que só cita o assunto no resumo.
 * Registro sem nenhum termo recebe zero e é descartado por quem consulta.
 */
export function pontuar(termos: string[], titulo: string, corpo: string): number {
  if (termos.length === 0) return 1;

  const tituloNormalizado = normalizar(titulo);
  const corpoNormalizado = normalizar(corpo);

  let pontos = 0;
  for (const termo of termos) {
    if (tituloNormalizado.includes(termo)) pontos += 3;
    if (corpoNormalizado.includes(termo)) pontos += 1;
  }
  return pontos;
}

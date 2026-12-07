import type {
  CategoriaPublicacao,
  FacetasAcervo,
  FiltrosAcervo,
  Modalidade,
  Paginacao,
  RedeAtendida,
  TipoAcervo,
} from '../types.js';

/**
 * Validação dos parâmetros vindos do cliente.
 *
 * Nada que chega pela rede é usado como veio: cada parâmetro tem tipo, domínio e
 * tamanho conferidos antes de tocar no repositório. Filtros de tema e público
 * são comparados com os valores existentes no acervo, o que além de evitar
 * resultados vazios por erro de digitação impede que texto arbitrário entre na
 * consulta.
 */
export type Validacao<T> = { ok: true; valor: T } | { ok: false; mensagem: string };

const TIPOS: TipoAcervo[] = ['formacao', 'publicacao'];
const MODALIDADES: Modalidade[] = ['online', 'presencial', 'hibrido'];
const CATEGORIAS: CategoriaPublicacao[] = ['levantamento', 'guia', 'plataforma', 'artigo'];
const STATUS_REDE: RedeAtendida['status'][] = ['ativo', 'negociacao', 'concluida'];

const TERMO_MAXIMO = 100;
const TAMANHO_PADRAO = 10;
const TAMANHO_MAXIMO = 50;

export interface ConsultaValidada {
  filtros: FiltrosAcervo;
  paginacao: Paginacao;
}

export function validarConsulta(params: URLSearchParams, facetas: FacetasAcervo): Validacao<ConsultaValidada> {
  const termo = (params.get('q') ?? '').trim();
  if (termo.length > TERMO_MAXIMO) {
    return { ok: false, mensagem: `o termo de busca deve ter no máximo ${TERMO_MAXIMO} caracteres` };
  }

  const tipo = opcionalDoDominio(params.get('tipo'), TIPOS);
  if (tipo === 'invalido') return { ok: false, mensagem: 'tipo deve ser formacao ou publicacao' };

  const tema = params.get('tema');
  if (tema !== null && !facetas.temas.some((faceta) => faceta.valor === tema)) {
    return { ok: false, mensagem: 'tema não existe no acervo' };
  }

  const publico = params.get('publico');
  if (publico !== null && !facetas.publicos.some((faceta) => faceta.valor === publico)) {
    return { ok: false, mensagem: 'público-alvo não existe no acervo' };
  }

  const modalidade = opcionalDoDominio(params.get('modalidade'), MODALIDADES);
  if (modalidade === 'invalido') return { ok: false, mensagem: 'modalidade inválida' };

  const categoria = opcionalDoDominio(params.get('categoria'), CATEGORIAS);
  if (categoria === 'invalido') return { ok: false, mensagem: 'categoria inválida' };

  const anoBruto = params.get('ano');
  let ano: number | null = null;
  if (anoBruto !== null) {
    const numero = Number(anoBruto);
    if (!Number.isInteger(numero) || numero < 1990 || numero > 2100) {
      return { ok: false, mensagem: 'ano deve ser um número entre 1990 e 2100' };
    }
    ano = numero;
  }

  const pagina = inteiroPositivo(params.get('pagina'), 1, 1, 9999);
  if (pagina === null) return { ok: false, mensagem: 'página deve ser um número inteiro positivo' };

  const tamanho = inteiroPositivo(params.get('tamanho'), TAMANHO_PADRAO, 1, TAMANHO_MAXIMO);
  if (tamanho === null) {
    return { ok: false, mensagem: `tamanho deve estar entre 1 e ${TAMANHO_MAXIMO}` };
  }

  return {
    ok: true,
    valor: {
      filtros: {
        tipo: tipo ?? null,
        termo,
        tema,
        publico,
        modalidade: modalidade ?? null,
        categoria: categoria ?? null,
        ano,
      },
      paginacao: { pagina, tamanho },
    },
  };
}

export interface FiltrosRedesValidados {
  termo: string;
  uf: string | null;
  status: RedeAtendida['status'] | null;
}

export function validarFiltrosRedes(params: URLSearchParams): Validacao<FiltrosRedesValidados> {
  const termo = (params.get('q') ?? '').trim();
  if (termo.length > TERMO_MAXIMO) {
    return { ok: false, mensagem: `o termo de busca deve ter no máximo ${TERMO_MAXIMO} caracteres` };
  }

  const ufBruta = params.get('uf');
  const uf = ufBruta === null ? null : ufBruta.toUpperCase();
  if (uf !== null && !/^[A-Z]{2}$/.test(uf)) {
    return { ok: false, mensagem: 'UF deve ter duas letras' };
  }

  const status = opcionalDoDominio(params.get('status'), STATUS_REDE);
  if (status === 'invalido') return { ok: false, mensagem: 'status inválido' };

  return { ok: true, valor: { termo, uf, status: status ?? null } };
}

/**
 * Extrai a chave de acesso do corpo do login.
 *
 * O corpo já chega como JSON validado e limitado a 1 KB pelo leitor de requisição;
 * aqui só se confere o formato e o tamanho da chave.
 */
export function validarChave(corpo: unknown): Validacao<string> {
  if (typeof corpo !== 'object' || corpo === null) {
    return { ok: false, mensagem: 'corpo da requisição deve ser um objeto JSON' };
  }

  const chave = (corpo as Record<string, unknown>)['chave'];
  if (typeof chave !== 'string' || chave.length < 8 || chave.length > 200) {
    return { ok: false, mensagem: 'chave ausente ou com tamanho inválido' };
  }
  return { ok: true, valor: chave };
}

function opcionalDoDominio<T extends string>(valor: string | null, dominio: T[]): T | null | 'invalido' {
  if (valor === null || valor === '') return null;
  return dominio.includes(valor as T) ? (valor as T) : 'invalido';
}

function inteiroPositivo(
  bruto: string | null,
  padrao: number,
  minimo: number,
  maximo: number,
): number | null {
  if (bruto === null || bruto === '') return padrao;

  const numero = Number(bruto);
  if (!Number.isInteger(numero) || numero < minimo || numero > maximo) return null;
  return numero;
}

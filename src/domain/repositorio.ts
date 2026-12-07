import { readFileSync } from 'node:fs';
import path from 'node:path';

import type {
  CategoriaPublicacao,
  Faceta,
  FacetasAcervo,
  FiltrosAcervo,
  Formacao,
  ItemAcervo,
  Modalidade,
  Paginacao,
  Publicacao,
  RedeAtendida,
  ResultadoConsulta,
  ResultadoRedes,
} from '../types.js';
import { normalizar, pontuar, tokenizar } from './texto.js';

/**
 * Repositório do acervo.
 *
 * O enunciado não exige banco de dados, então o acervo é lido de arquivos JSON
 * uma única vez, na inicialização, e mantido em memória como uma coleção
 * imutável. Uma consulta percorre a coleção, aplica os filtros e ordena por
 * relevância — operação barata para o volume de um acervo institucional.
 */
export class AcervoRepositorio {
  private readonly itens: readonly ItemAcervo[];
  private readonly redes: readonly RedeAtendida[];
  private readonly porId: ReadonlyMap<string, ItemAcervo>;

  constructor(raizDados: string) {
    this.itens = [
      ...lerColecao<Formacao>(path.join(raizDados, 'formacoes.json')),
      ...lerColecao<Publicacao>(path.join(raizDados, 'publicacoes.json')),
    ];
    this.redes = lerColecao<RedeAtendida>(path.join(raizDados, 'redes.json'));

    const indice = new Map<string, ItemAcervo>();
    for (const item of this.itens) {
      if (indice.has(item.id)) {
        throw new Error(`id duplicado no acervo: ${item.id}`);
      }
      indice.set(item.id, item);
    }
    this.porId = indice;
  }

  get totalItens(): number {
    return this.itens.length;
  }

  /** Consulta pública: busca textual, filtros combináveis e paginação. */
  consultar(filtros: FiltrosAcervo, paginacao: Paginacao): ResultadoConsulta {
    const termos = tokenizar(filtros.termo);

    const candidatos = this.itens
      .filter((item) => casaFiltros(item, filtros))
      .map((item) => ({ item, pontos: pontuar(termos, item.titulo, corpoDoItem(item)) }))
      .filter(({ pontos }) => termos.length === 0 || pontos > 0);

    candidatos.sort((a, b) => {
      if (b.pontos !== a.pontos) return b.pontos - a.pontos;
      if (b.item.ano !== a.item.ano) return b.item.ano - a.item.ano;
      return a.item.titulo.localeCompare(b.item.titulo, 'pt-BR');
    });

    const total = candidatos.length;
    const totalPaginas = Math.max(1, Math.ceil(total / paginacao.tamanho));
    const inicio = (paginacao.pagina - 1) * paginacao.tamanho;

    return {
      itens: candidatos.slice(inicio, inicio + paginacao.tamanho).map(({ item }) => item),
      total,
      pagina: paginacao.pagina,
      tamanho: paginacao.tamanho,
      totalPaginas,
    };
  }

  /** Ficha completa de um registro do catálogo. */
  obter(id: string): ItemAcervo | null {
    return this.porId.get(id) ?? null;
  }

  /** Valores disponíveis para os filtros, com a contagem de cada um. */
  facetas(tipo: FiltrosAcervo['tipo'] = null): FacetasAcervo {
    const base = tipo === null ? this.itens : this.itens.filter((item) => item.tipo === tipo);

    const temas = contador(base.flatMap((item) => item.temas));
    const publicos = contador(base.flatMap((item) => item.publicosAlvo));
    const anos = contador(base.map((item) => String(item.ano)));
    const modalidades = contador(
      base.filter((item): item is Formacao => item.tipo === 'formacao').map((item) => item.modalidade),
    );
    const categorias = contador(
      base.filter((item): item is Publicacao => item.tipo === 'publicacao').map((item) => item.categoria),
    );

    return {
      temas: [...temas.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
        .map(([valor, total]) => ({ valor, rotulo: valor, total })),
      publicos: [...publicos.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
        .map(([valor, total]) => ({ valor, rotulo: valor, total })),
      modalidades: rotular(modalidades, ROTULOS_MODALIDADE),
      categorias: rotular(categorias, ROTULOS_CATEGORIA),
      anos: [...anos.entries()]
        .sort((a, b) => Number(b[0]) - Number(a[0]))
        .map(([valor, total]) => ({ valor, rotulo: valor, total })),
      tipos: rotular(contador(base.map((item) => item.tipo)), ROTULOS_TIPO),
    };
  }

  /** Área interna: redes atendidas e seus contatos (dado sensível). */
  listarRedes(filtros: {
    termo: string;
    uf: string | null;
    status: RedeAtendida['status'] | null;
  }): ResultadoRedes {
    const termos = tokenizar(filtros.termo);

    const itens = this.redes
      .filter((rede) => filtros.uf === null || rede.uf === filtros.uf)
      .filter((rede) => filtros.status === null || rede.status === filtros.status)
      .filter((rede) => {
        if (termos.length === 0) return true;
        const corpo = normalizar(
          [rede.rede, rede.municipio, rede.uf, rede.responsavel, rede.cargo].join(' '),
        );
        return termos.every((termo) => corpo.includes(termo));
      })
      .sort((a, b) => a.rede.localeCompare(b.rede, 'pt-BR'));

    const datas = this.redes.map((rede) => rede.ultimaAtualizacao).sort();
    const ultimaSincronizacao = datas.at(-1) ?? '';

    return {
      itens,
      total: itens.length,
      ultimaSincronizacao,
      aviso: 'Base de demonstração: os contatos abaixo são fictícios e existem apenas para validar o protótipo.',
    };
  }

  /** Unidades da federação presentes na base interna, para o seletor de filtro. */
  get ufsAtendidas(): string[] {
    return [...new Set(this.redes.map((rede) => rede.uf))].sort();
  }
}

const ROTULOS_MODALIDADE: Record<Modalidade, string> = {
  online: 'Online',
  presencial: 'Presencial',
  hibrido: 'Híbrido',
};

const ROTULOS_CATEGORIA: Record<CategoriaPublicacao, string> = {
  levantamento: 'Levantamento',
  guia: 'Guia',
  plataforma: 'Plataforma',
  artigo: 'Artigo',
};

const ROTULOS_TIPO: Record<ItemAcervo['tipo'], string> = {
  formacao: 'Formação',
  publicacao: 'Publicação',
};

function rotular<K extends string>(contagem: Map<string, number>, rotulos: Record<K, string>): Faceta[] {
  return [...contagem.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
    .map(([valor, total]) => ({
      valor,
      rotulo: rotulos[valor as K] ?? valor,
      total,
    }));
}

function contador(valores: string[]): Map<string, number> {
  const mapa = new Map<string, number>();
  for (const valor of valores) {
    mapa.set(valor, (mapa.get(valor) ?? 0) + 1);
  }
  return mapa;
}

/** Texto que entra na busca: título já é pontuado à parte, então aqui vai o resto. */
function corpoDoItem(item: ItemAcervo): string {
  const partes = [item.resumo, ...item.temas, ...item.publicosAlvo, String(item.ano)];

  if (item.tipo === 'formacao') {
    partes.push(item.modalidade, item.formato, ...item.ementa);
  } else {
    partes.push(item.categoria);
  }

  return partes.join(' ');
}

function casaFiltros(item: ItemAcervo, filtros: FiltrosAcervo): boolean {
  if (filtros.tipo !== null && item.tipo !== filtros.tipo) return false;
  if (filtros.tema !== null && !item.temas.includes(filtros.tema)) return false;
  if (filtros.publico !== null && !item.publicosAlvo.includes(filtros.publico)) return false;
  if (filtros.ano !== null && item.ano !== filtros.ano) return false;
  if (filtros.modalidade !== null) {
    if (item.tipo !== 'formacao' || item.modalidade !== filtros.modalidade) return false;
  }
  if (filtros.categoria !== null) {
    if (item.tipo !== 'publicacao' || item.categoria !== filtros.categoria) return false;
  }
  return true;
}

/**
 * Lê e valida um arquivo de coleção.
 *
 * A validação é deliberadamente estrita: se o JSON estiver corrompido ou com um
 * campo no formato errado, o servidor falha na inicialização em vez de servir
 * dados inconsistentes para a instituição.
 */
function lerColecao<T extends { id: string }>(caminho: string): T[] {
  const bruto: unknown = JSON.parse(readFileSync(caminho, 'utf8'));

  if (!Array.isArray(bruto)) {
    throw new Error(`${path.basename(caminho)}: esperava uma lista de registros`);
  }

  return bruto.map((registro, indice) => {
    if (typeof registro !== 'object' || registro === null) {
      throw new Error(`${path.basename(caminho)}: registro ${indice} não é um objeto`);
    }
    const campos = registro as Record<string, unknown>;
    if (typeof campos['id'] !== 'string' || campos['id'] === '') {
      throw new Error(`${path.basename(caminho)}: registro ${indice} sem id`);
    }
    return campos as unknown as T;
  });
}

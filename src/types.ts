/**
 * Tipos do domínio do Acervo Vozes.
 *
 * O acervo tem dois tipos de registro — formações (o que a ONG oferece às redes
 * de ensino) e publicações (o conhecimento que ela produz). A área interna tem
 * um terceiro tipo, restrito: as redes atendidas e seus contatos.
 */

export type TipoAcervo = 'formacao' | 'publicacao';

export type Modalidade = 'online' | 'presencial' | 'hibrido';

export type FormatoFormacao = 'pontual' | 'continuada';

export type CategoriaPublicacao = 'levantamento' | 'guia' | 'plataforma' | 'artigo';

/** Campos comuns aos dois tipos de registro do catálogo público. */
export interface ItemAcervoBase {
  id: string;
  tipo: TipoAcervo;
  titulo: string;
  resumo: string;
  temas: string[];
  publicosAlvo: string[];
  ano: number;
}

export interface Formacao extends ItemAcervoBase {
  tipo: 'formacao';
  modalidade: Modalidade;
  formato: FormatoFormacao;
  cargaHoraria: number;
  /** Tópicos trabalhados na formação, exibidos na ficha detalhada. */
  ementa: string[];
  link: string | null;
}

export interface Publicacao extends ItemAcervoBase {
  tipo: 'publicacao';
  categoria: CategoriaPublicacao;
  paginas: number | null;
  link: string | null;
}

export type ItemAcervo = Formacao | Publicacao;

/**
 * Rede/escola atendida pela ONG. Dado interno: só é serializado em respostas da
 * área autenticada, nunca pelas rotas públicas do catálogo.
 */
export interface RedeAtendida {
  id: string;
  rede: string;
  uf: string;
  municipio: string;
  responsavel: string;
  cargo: string;
  email: string;
  telefone: string;
  status: 'ativo' | 'negociacao' | 'concluida';
  ultimaAtualizacao: string;
}

/** Filtros aceitos na consulta do acervo, já validados. */
export interface FiltrosAcervo {
  tipo: TipoAcervo | null;
  termo: string;
  tema: string | null;
  publico: string | null;
  modalidade: Modalidade | null;
  categoria: CategoriaPublicacao | null;
  ano: number | null;
}

export interface Paginacao {
  pagina: number;
  tamanho: number;
}

export interface ResultadoConsulta {
  itens: ItemAcervo[];
  total: number;
  pagina: number;
  tamanho: number;
  totalPaginas: number;
}

export interface Faceta {
  valor: string;
  rotulo: string;
  total: number;
}

export interface FacetasAcervo {
  temas: Faceta[];
  publicos: Faceta[];
  modalidades: Faceta[];
  categorias: Faceta[];
  anos: Faceta[];
  tipos: Faceta[];
}

export interface RedeInternaPublica {
  id: string;
  rede: string;
  uf: string;
  municipio: string;
  responsavel: string;
  cargo: string;
  email: string;
  telefone: string;
  status: RedeAtendida['status'];
  ultimaAtualizacao: string;
}

export interface ResultadoRedes {
  itens: RedeInternaPublica[];
  total: number;
  ultimaSincronizacao: string;
  aviso: string;
}

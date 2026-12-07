/**
 * Cliente do Acervo Vozes.
 *
 * Roda no navegador e conversa com o servidor apenas por HTTPS, na mesma origem.
 * Todo texto vindo da API é inserido com textContent — nunca com innerHTML —
 * então um registro com marcação no título não consegue injetar script na
 * página. A Content-Security-Policy do servidor fecha o cerco impedindo
 * qualquer script ou estilo externo.
 */

const ROTULOS_MODALIDADE = {
  online: 'Online',
  presencial: 'Presencial',
  hibrido: 'Híbrido',
};

const ROTULOS_CATEGORIA = {
  levantamento: 'Levantamento',
  guia: 'Guia',
  plataforma: 'Plataforma',
  artigo: 'Artigo',
};

const ROTULOS_STATUS = {
  ativo: 'Ativo',
  negociacao: 'Em negociação',
  concluida: 'Concluído',
};

const ROTULOS_FORMATO = {
  pontual: 'Pontual',
  continuada: 'Continuada',
};

const estado = {
  filtros: {
    tipo: null,
    termo: '',
    tema: null,
    publico: null,
    modalidade: null,
    categoria: null,
    ano: null,
    pagina: 1,
  },
  facetas: null,
  redes: { termo: '', uf: '', status: '' },
  sessao: { autenticado: false },
};

const principal = document.querySelector('#conteudo');

/* ------------------------------------------------------------------ */
/* utilidades                                                          */
/* ------------------------------------------------------------------ */

class ErroApi extends Error {
  constructor(mensagem, status, codigo) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

/** Cria elementos com atributos e filhos, sem usar innerHTML. */
function h(tag, atributos = {}, ...filhos) {
  const elemento = document.createElement(tag);

  for (const [chave, valor] of Object.entries(atributos)) {
    if (valor === null || valor === undefined || valor === false) continue;

    if (chave === 'classe') elemento.className = valor;
    else if (chave === 'texto') elemento.textContent = valor;
    else if (chave.startsWith('on')) elemento.addEventListener(chave.slice(2), valor);
    else if (chave === 'valor' && 'value' in elemento) elemento.value = valor;
    else elemento.setAttribute(chave, valor === true ? '' : valor);
  }

  for (const filho of filhos.flat(Infinity)) {
    if (filho === null || filho === undefined || filho === false) continue;
    elemento.append(filho instanceof Node ? filho : document.createTextNode(String(filho)));
  }

  return elemento;
}

function limpar(elemento) {
  elemento.replaceChildren();
}

async function api(caminho, opcoes = {}) {
  const resposta = await fetch(caminho, {
    method: opcoes.metodo ?? 'GET',
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(opcoes.corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
  });

  const dados = await resposta.json().catch(() => null);

  if (!resposta.ok) {
    throw new ErroApi(
      dados?.erro?.mensagem ?? `falha na comunicação com o servidor (${resposta.status})`,
      resposta.status,
      dados?.erro?.codigo ?? 'erro',
    );
  }

  return dados;
}

function rotaAtual() {
  const hash = location.hash.replace(/^#/, '') || '/';

  if (hash.startsWith('/item/')) {
    return { nome: 'item', id: decodeURIComponent(hash.slice('/item/'.length)) };
  }
  if (hash === '/interno') return { nome: 'interno' };
  return { nome: 'catalogo' };
}

function destacarNavegacao(rota) {
  const alvo = rota === 'interno' ? '/interno' : '/';
  for (const link of document.querySelectorAll('.navegacao__link')) {
    if (link.dataset.rota === alvo) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

/* ------------------------------------------------------------------ */
/* catálogo                                                            */
/* ------------------------------------------------------------------ */

let containerResultados = null;
let temporizadorBusca = null;

async function renderCatalogo() {
  document.title = 'Acervo Vozes — formações e publicações';
  limpar(principal);

  principal.append(
    h('h1', { classe: 'titulo-pagina', texto: 'Acervo de formações e publicações' }),
    h('p', {
      classe: 'subtitulo-pagina',
      texto:
        'Consulte o que a Vozes da Educação oferece às redes de ensino: formações, levantamentos, guias e materiais de apoio. Busque por palavra-chave ou combine os filtros.',
    }),
  );

  const painel = await montarPainelBusca();
  principal.append(painel);

  containerResultados = h('div', { classe: 'resultados', role: 'region', 'aria-live': 'polite' });
  principal.append(containerResultados);

  await atualizarResultados();
}

async function montarPainelBusca() {
  if (estado.facetas === null) {
    estado.facetas = await carregarFacetas();
  }

  const facetas = estado.facetas;

  const campoBusca = h('input', {
    type: 'search',
    id: 'campo-busca',
    name: 'q',
    placeholder: 'Busque por saúde mental, recomposição, alfabetização…',
    'aria-label': 'Buscar no acervo',
    autocomplete: 'off',
    valor: estado.filtros.termo,
  });

  campoBusca.addEventListener('input', () => {
    estado.filtros.termo = campoBusca.value;
    estado.filtros.pagina = 1;
    clearTimeout(temporizadorBusca);
    temporizadorBusca = setTimeout(() => void atualizarResultados(), 250);
  });

  const formulario = h(
    'form',
    {
      classe: 'campo-busca',
      role: 'search',
      onsubmit: (evento) => {
        evento.preventDefault();
        estado.filtros.pagina = 1;
        void atualizarResultados();
      },
    },
    campoBusca,
    h('button', { type: 'submit', classe: 'botao', texto: 'Buscar' }),
  );

  const abas = h(
    'div',
    { classe: 'abas', role: 'group', 'aria-label': 'Tipo de registro' },
    abaTipo(null, 'Tudo'),
    abaTipo('formacao', 'Formações'),
    abaTipo('publicacao', 'Publicações'),
  );

  const filtros = h(
    'div',
    { classe: 'filtros' },
    selecao('tema', 'Tema', facetas.temas),
    selecao('publico', 'Público-alvo', facetas.publicos),
    estado.filtros.tipo === 'publicacao' ? null : selecao('modalidade', 'Modalidade', facetas.modalidades),
    estado.filtros.tipo === 'formacao' ? null : selecao('categoria', 'Categoria', facetas.categorias),
    selecao('ano', 'Ano', facetas.anos),
  );

  return h('section', { classe: 'painel-busca' }, formulario, abas, filtros);
}

function abaTipo(tipo, rotulo) {
  const selecionada = estado.filtros.tipo === tipo;

  return h('button', {
    type: 'button',
    classe: 'aba',
    'aria-pressed': selecionada ? 'true' : 'false',
    texto: rotulo,
    onclick: async () => {
      estado.filtros = {
        ...estado.filtros,
        tipo,
        modalidade: null,
        categoria: null,
        pagina: 1,
      };
      estado.facetas = await carregarFacetas();
      await renderCatalogo();
    },
  });
}

function selecao(campo, rotulo, opcoes) {
  const select = h(
    'select',
    { id: `filtro-${campo}`, name: campo },
    h('option', { value: '', texto: `Todos` }),
    opcoes.map((opcao) =>
      h('option', {
        value: opcao.valor,
        texto: `${opcao.rotulo} (${opcao.total})`,
      }),
    ),
  );

  select.value = estado.filtros[campo] ?? '';

  select.addEventListener('change', () => {
    estado.filtros[campo] = select.value === '' ? null : select.value;
    estado.filtros.pagina = 1;
    void atualizarResultados();
  });

  return h('label', { for: `filtro-${campo}` }, rotulo, select);
}

async function carregarFacetas() {
  const tipo = estado.filtros.tipo;
  return api(tipo === null ? '/api/facetas' : `/api/facetas?tipo=${encodeURIComponent(tipo)}`);
}

function parametrosDeConsulta() {
  const parametros = new URLSearchParams();
  const { tipo, termo, tema, publico, modalidade, categoria, ano, pagina } = estado.filtros;

  if (tipo !== null) parametros.set('tipo', tipo);
  if (termo.trim() !== '') parametros.set('q', termo.trim());
  if (tema !== null) parametros.set('tema', tema);
  if (publico !== null) parametros.set('publico', publico);
  if (modalidade !== null) parametros.set('modalidade', modalidade);
  if (categoria !== null) parametros.set('categoria', categoria);
  if (ano !== null) parametros.set('ano', ano);
  parametros.set('pagina', String(pagina));

  return parametros;
}

async function atualizarResultados() {
  if (containerResultados === null) return;

  limpar(containerResultados);
  containerResultados.append(h('p', { classe: 'carregando', texto: 'Consultando o acervo…' }));

  try {
    const { itens, total, pagina, tamanho, totalPaginas } = await api(
      `/api/acervo?${parametrosDeConsulta().toString()}`,
    );

    limpar(containerResultados);
    containerResultados.append(
      linhaDeContagem(total, pagina, tamanho, totalPaginas),
      total === 0 ? resultadosVazios() : listaDeCartoes(itens),
      totalPaginas > 1 ? paginacao(pagina, totalPaginas) : '',
    );
  } catch (erro) {
    limpar(containerResultados);
    containerResultados.append(
      h('div', { classe: 'vazio' }, h('h2', { texto: 'Não foi possível consultar' }), h('p', { texto: erro.message })),
    );
  }
}

function linhaDeContagem(total, pagina, tamanho, totalPaginas) {
  if (total === 0) {
    return h('div', { classe: 'linha-resultado' }, h('p', { classe: 'contagem', texto: 'Nenhum registro encontrado.' }));
  }

  const primeiro = (pagina - 1) * tamanho + 1;
  const ultimo = Math.min(pagina * tamanho, total);

  return h(
    'div',
    { classe: 'linha-resultado' },
    h(
      'p',
      { classe: 'contagem' },
      h('strong', { texto: `${total}` }),
      total === 1 ? ' registro encontrado' : ' registros encontrados',
      totalPaginas > 1 ? ` — exibindo ${primeiro} a ${ultimo}` : '',
    ),
    h('button', {
      type: 'button',
      classe: 'botao botao--texto',
      texto: 'Limpar filtros',
      onclick: async () => {
        estado.filtros = {
          tipo: null,
          termo: '',
          tema: null,
          publico: null,
          modalidade: null,
          categoria: null,
          ano: null,
          pagina: 1,
        };
        estado.facetas = await carregarFacetas();
        await renderCatalogo();
      },
    }),
  );
}

function listaDeCartoes(itens) {
  const lista = h('ul', { classe: 'lista-resultados' });

  for (const item of itens) {
    const ehFormacao = item.tipo === 'formacao';
    const meta = ehFormacao
      ? [
          ROTULOS_MODALIDADE[item.modalidade] ?? item.modalidade,
          `${item.cargaHoraria}h`,
          ROTULOS_FORMATO[item.formato] ?? item.formato,
        ]
      : [
          ROTULOS_CATEGORIA[item.categoria] ?? item.categoria,
          item.paginas === null ? 'Online' : `${item.paginas} páginas`,
        ];

    lista.append(
      h(
        'li',
        {},
        h(
          'a',
          { classe: 'cartao', href: `#/item/${encodeURIComponent(item.id)}` },
          h(
            'div',
            { classe: 'cartao__topo' },
            h('span', {
              classe: `selo selo--${item.tipo}`,
              texto: ehFormacao ? 'Formação' : 'Publicação',
            }),
            h('span', { classe: 'cartao__ano', texto: String(item.ano) }),
          ),
          h('h2', { classe: 'cartao__titulo', texto: item.titulo }),
          h('p', { classe: 'cartao__resumo', texto: item.resumo }),
          h('div', { classe: 'cartao__meta' }, meta.map((valor) => h('span', { texto: valor }))),
        ),
      ),
    );
  }

  return lista;
}

function resultadosVazios() {
  return h(
    'div',
    { classe: 'vazio' },
    h('h2', { texto: 'Nenhum registro para esta combinação' }),
    h('p', { texto: 'Tente outro termo ou remova algum filtro.' }),
  );
}

function paginacao(pagina, totalPaginas) {
  return h(
    'div',
    { classe: 'paginacao' },
    h('button', {
      type: 'button',
      classe: 'botao botao--secundario',
      texto: 'Anterior',
      disabled: pagina <= 1,
      onclick: () => {
        estado.filtros.pagina = pagina - 1;
        void atualizarResultados();
        principal.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    }),
    h('span', { classe: 'paginacao__status', texto: `Página ${pagina} de ${totalPaginas}` }),
    h('button', {
      type: 'button',
      classe: 'botao botao--secundario',
      texto: 'Próxima',
      disabled: pagina >= totalPaginas,
      onclick: () => {
        estado.filtros.pagina = pagina + 1;
        void atualizarResultados();
        principal.scrollIntoView({ behavior: 'smooth', block: 'start' });
      },
    }),
  );
}

/* ------------------------------------------------------------------ */
/* ficha                                                               */
/* ------------------------------------------------------------------ */

async function renderFicha(id) {
  limpar(principal);
  principal.append(h('p', { classe: 'carregando', texto: 'Carregando registro…' }));

  try {
    const item = await api(`/api/acervo/${encodeURIComponent(id)}`);
    document.title = `${item.titulo} — Acervo Vozes`;

    const ehFormacao = item.tipo === 'formacao';
    const dados = ehFormacao
      ? [
          ['Tipo', 'Formação'],
          ['Modalidade', ROTULOS_MODALIDADE[item.modalidade] ?? item.modalidade],
          ['Formato', ROTULOS_FORMATO[item.formato] ?? item.formato],
          ['Carga horária', `${item.cargaHoraria} horas`],
          ['Ano', String(item.ano)],
        ]
      : [
          ['Tipo', 'Publicação'],
          ['Categoria', ROTULOS_CATEGORIA[item.categoria] ?? item.categoria],
          ['Páginas', item.paginas === null ? 'Não se aplica' : String(item.paginas)],
          ['Ano', String(item.ano)],
        ];

    limpar(principal);
    principal.append(
      h('a', { classe: 'voltar', href: '#/', texto: '← Voltar ao catálogo' }),
      h(
        'article',
        { classe: 'ficha' },
        h(
          'header',
          { classe: 'ficha__cabecalho' },
          h(
            'div',
            { classe: 'cartao__topo' },
            h('span', {
              classe: `selo selo--${item.tipo}`,
              texto: ehFormacao ? 'Formação' : 'Publicação',
            }),
          ),
          h('h1', { classe: 'ficha__titulo', texto: item.titulo }),
          h('p', { classe: 'ficha__resumo', texto: item.resumo }),
        ),
        h(
          'div',
          { classe: 'ficha__grade' },
          dados.map(([rotulo, valor]) =>
            h('div', {}, h('span', { classe: 'dado__rotulo', texto: rotulo }), h('span', { classe: 'dado__valor', texto: valor })),
          ),
        ),
        secao('Temas', listaEtiquetas(item.temas)),
        secao('Público-alvo', listaEtiquetas(item.publicosAlvo)),
        ehFormacao && item.ementa.length > 0
          ? secao(
              'Conteúdo trabalhado',
              h('ol', { classe: 'lista-topicos' }, item.ementa.map((topico) => h('li', { texto: topico }))),
            )
          : '',
        h(
          'div',
          { classe: 'ficha__acoes' },
          item.link
            ? h('a', {
                classe: 'botao botao--link',
                href: item.link,
                target: '_blank',
                rel: 'noopener noreferrer',
                texto: 'Acessar o material',
              })
            : h('p', {
                classe: 'contagem',
                texto: 'Este registro não tem material publicado — fale com a equipe da Vozes para receber o conteúdo.',
              }),
        ),
      ),
    );
  } catch (erro) {
    document.title = 'Registro não encontrado — Acervo Vozes';
    limpar(principal);
    principal.append(
      h('a', { classe: 'voltar', href: '#/', texto: '← Voltar ao catálogo' }),
      h(
        'div',
        { classe: 'vazio' },
        h('h2', { texto: erro.status === 404 ? 'Registro não encontrado' : 'Não foi possível abrir o registro' }),
        h('p', { texto: erro.message }),
      ),
    );
  }
}

function secao(titulo, conteudo) {
  return h('section', { classe: 'ficha__secao' }, h('h2', { texto: titulo }), conteudo);
}

function listaEtiquetas(valores) {
  return h('ul', { classe: 'lista-etiquetas' }, valores.map((valor) => h('li', { texto: valor })));
}

/* ------------------------------------------------------------------ */
/* área interna                                                        */
/* ------------------------------------------------------------------ */

async function renderInterno() {
  document.title = 'Área da instituição — Acervo Vozes';
  limpar(principal);

  try {
    estado.sessao = await api('/api/sessao');
  } catch {
    estado.sessao = { autenticado: false };
  }

  if (!estado.sessao.autenticado) {
    principal.append(telaLogin());
    return;
  }

  await telaPainel();
}

function telaLogin(mensagemErro = null) {
  const campoChave = h('input', {
    type: 'password',
    id: 'chave',
    name: 'chave',
    autocomplete: 'current-password',
    required: true,
    placeholder: 'Chave de acesso da instituição',
  });

  return h(
    'div',
    { classe: 'cartao-login' },
    h('h1', { texto: 'Área da instituição' }),
    h('p', {
      texto:
        'Os contatos das redes atendidas são informação restrita. Informe a chave de acesso para consultar a base interna.',
    }),
    mensagemErro === null ? '' : h('div', { classe: 'alerta alerta--erro', texto: mensagemErro }),
    h(
      'form',
      {
        classe: 'campos',
        onsubmit: async (evento) => {
          evento.preventDefault();

          try {
            await api('/api/sessao', { metodo: 'POST', corpo: { chave: campoChave.value } });
            estado.sessao = { autenticado: true };
            await renderInterno();
          } catch (erro) {
            limpar(principal);
            principal.append(telaLogin(erro.message));
          }
        },
      },
      h('label', { for: 'chave' }, 'Chave de acesso', campoChave),
      h('button', { type: 'submit', classe: 'botao', texto: 'Entrar' }),
    ),
  );
}

async function telaPainel() {
  limpar(principal);

  const busca = h('input', {
    type: 'search',
    placeholder: 'Buscar por rede, município ou responsável…',
    'aria-label': 'Buscar redes atendidas',
    valor: estado.redes.termo,
  });

  busca.addEventListener('input', () => {
    estado.redes.termo = busca.value;
    clearTimeout(temporizadorBusca);
    temporizadorBusca = setTimeout(() => void atualizarRedes(), 250);
  });

  const selectStatus = h(
    'select',
    { id: 'filtro-status' },
    h('option', { value: '', texto: 'Todos os status' }),
    Object.entries(ROTULOS_STATUS).map(([valor, rotulo]) => h('option', { value: valor, texto: rotulo })),
  );
  selectStatus.value = estado.redes.status;
  selectStatus.addEventListener('change', () => {
    estado.redes.status = selectStatus.value;
    void atualizarRedes();
  });

  principal.append(
    h(
      'div',
      { classe: 'painel-topo' },
      h(
        'div',
        {},
        h('h1', { texto: 'Redes atendidas' }),
        h('p', {
          classe: 'contagem',
          texto: 'Base interna com os contatos institucionais das redes acompanhadas pela Vozes da Educação.',
        }),
      ),
      h('button', {
        type: 'button',
        classe: 'botao botao--secundario',
        texto: 'Sair',
        onclick: async () => {
          try {
            await api('/api/sessao', { metodo: 'DELETE' });
          } finally {
            estado.sessao = { autenticado: false };
            await renderInterno();
          }
        },
      }),
    ),
    h(
      'section',
      { classe: 'painel-busca' },
      h('div', { classe: 'campo-busca' }, busca),
      h(
        'div',
        { classe: 'filtros' },
        h('label', { for: 'filtro-status' }, 'Status', selectStatus),
        h(
          'label',
          { for: 'filtro-uf' },
          'UF',
          h('select', { id: 'filtro-uf' }, h('option', { value: '', texto: 'Todas as UFs' })),
        ),
      ),
    ),
    h('div', { classe: 'redes', role: 'region', 'aria-live': 'polite' }),
  );

  await carregarUfs();
  await atualizarRedes();
}

async function carregarUfs() {
  const select = document.querySelector('#filtro-uf');
  if (select === null) return;

  try {
    const { ufs } = await api('/api/interno/ufs');

    for (const uf of ufs) {
      const opcao = h('option', { value: uf, texto: uf });
      if (uf === estado.redes.uf) opcao.selected = true;
      select.append(opcao);
    }

    select.addEventListener('change', () => {
      estado.redes.uf = select.value;
      void atualizarRedes();
    });
  } catch {
    /* sem a lista de UFs o painel continua funcionando com os outros filtros */
  }
}

async function atualizarRedes() {
  const destino = document.querySelector('.redes');
  if (destino === null) return;

  limpar(destino);
  destino.append(h('p', { classe: 'carregando', texto: 'Consultando a base interna…' }));

  const parametros = new URLSearchParams();
  if (estado.redes.termo.trim() !== '') parametros.set('q', estado.redes.termo.trim());
  if (estado.redes.uf !== '') parametros.set('uf', estado.redes.uf);
  if (estado.redes.status !== '') parametros.set('status', estado.redes.status);

  try {
    const { itens, total, ultimaSincronizacao, aviso } = await api(
      `/api/interno/redes?${parametros.toString()}`,
    );

    limpar(destino);
    destino.append(
      h('div', { classe: 'alerta alerta--aviso', texto: aviso }),
      h(
        'div',
        { classe: 'linha-resultado' },
        h('p', { classe: 'contagem' }, h('strong', { texto: String(total) }), total === 1 ? ' rede' : ' redes'),
        h('p', { classe: 'contagem', texto: `Última atualização da base: ${formatarData(ultimaSincronizacao)}` }),
      ),
    );

    if (total === 0) {
      destino.append(
        h('div', { classe: 'vazio' }, h('h2', { texto: 'Nenhuma rede encontrada' }), h('p', { texto: 'Ajuste a busca ou os filtros.' })),
      );
      return;
    }

    destino.append(tabelaRedes(itens));
  } catch (erro) {
    limpar(destino);

    if (erro.status === 401) {
      estado.sessao = { autenticado: false };
      await renderInterno();
      return;
    }

    destino.append(h('div', { classe: 'vazio' }, h('h2', { texto: 'Não foi possível consultar' }), h('p', { texto: erro.message })));
  }
}

function tabelaRedes(itens) {
  return h(
    'div',
    { classe: 'tabela-envolucro' },
    h(
      'table',
      {},
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          ['Rede', 'Município / UF', 'Responsável', 'Contato', 'Status'].map((titulo) => h('th', { scope: 'col', texto: titulo })),
        ),
      ),
      h(
        'tbody',
        {},
        itens.map((rede) =>
          h(
            'tr',
            {},
            h('td', { classe: 'celula-forte', texto: rede.rede }),
            h(
              'td',
              {},
              h('span', { texto: rede.municipio }),
              h('span', { classe: 'celula-suave', texto: rede.uf }),
            ),
            h(
              'td',
              {},
              h('span', { texto: rede.responsavel }),
              h('span', { classe: 'celula-suave', texto: rede.cargo }),
            ),
            h(
              'td',
              {},
              h('span', { texto: rede.email }),
              h('span', { classe: 'celula-suave', texto: rede.telefone }),
            ),
            h(
              'td',
              {},
              h('span', {
                classe: 'pilula-status',
                'data-status': rede.status,
                texto: ROTULOS_STATUS[rede.status] ?? rede.status,
              }),
            ),
          ),
        ),
      ),
    ),
  );
}

function formatarData(iso) {
  if (!iso) return '—';
  const [ano, mes, dia] = iso.split('-');
  return `${dia}/${mes}/${ano}`;
}

/* ------------------------------------------------------------------ */
/* roteamento                                                          */
/* ------------------------------------------------------------------ */

async function render() {
  const rota = rotaAtual();
  destacarNavegacao(rota.nome);

  try {
    if (rota.nome === 'item') return await renderFicha(rota.id);
    if (rota.nome === 'interno') return await renderInterno();
    return await renderCatalogo();
  } catch (erro) {
    limpar(principal);
    principal.append(
      h(
        'div',
        { classe: 'vazio' },
        h('h2', { texto: 'Não foi possível carregar a página' }),
        h('p', { texto: erro?.message ?? 'verifique se o servidor está no ar e tente novamente.' }),
      ),
    );
  }
}

window.addEventListener('hashchange', () => void render());
void render();

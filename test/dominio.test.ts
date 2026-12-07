import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';

import { AcervoRepositorio } from '../src/domain/repositorio.js';
import { normalizar, pontuar, tokenizar } from '../src/domain/texto.js';
import type { FiltrosAcervo } from '../src/types.js';

const RAIZ_APP = path.resolve(import.meta.dirname, '..', '..');
const repositorio = new AcervoRepositorio(path.join(RAIZ_APP, 'dados'));

function filtros(parcial: Partial<FiltrosAcervo>): FiltrosAcervo {
  return {
    tipo: null,
    termo: '',
    tema: null,
    publico: null,
    modalidade: null,
    categoria: null,
    ano: null,
    ...parcial,
  };
}

describe('normalização de texto', () => {
  it('ignora acento, caixa e pontuação', () => {
    assert.equal(normalizar('Saúde Mental!'), 'saude mental');
    assert.equal(normalizar('  Recomposição   das Aprendizagens '), 'recomposicao das aprendizagens');
  });

  it('quebra a busca em palavras', () => {
    assert.deepEqual(tokenizar('educação, climática'), ['educacao', 'climatica']);
    assert.deepEqual(tokenizar('   '), []);
  });

  it('pontua mais alto quando o termo está no título', () => {
    const noTitulo = pontuar(['mental'], 'Saúde mental escolar', 'resumo qualquer');
    const soNoCorpo = pontuar(['mental'], 'Outro título', 'texto sobre saúde mental');
    assert.ok(noTitulo > soNoCorpo);
  });
});

describe('consulta ao acervo', () => {
  it('pagina o resultado com dez registros por página', () => {
    const resultado = repositorio.consultar(filtros({}), { pagina: 1, tamanho: 10 });

    assert.equal(resultado.itens.length, 10);
    assert.equal(resultado.total, repositorio.totalItens);
    assert.equal(resultado.totalPaginas, Math.ceil(repositorio.totalItens / 10));
  });

  it('encontra registros mesmo sem acento no termo buscado', () => {
    const resultado = repositorio.consultar(filtros({ termo: 'saude mental' }), { pagina: 1, tamanho: 50 });

    assert.ok(resultado.total >= 3, 'esperava ao menos três registros sobre saúde mental');
    for (const item of resultado.itens) {
      const texto = normalizar([item.titulo, item.resumo, ...item.temas].join(' '));
      assert.ok(texto.includes('mental'), `registro fora do tema: ${item.titulo}`);
    }
  });

  it('coloca no topo o registro cujo título casa com a busca', () => {
    const resultado = repositorio.consultar(filtros({ termo: 'fluencia leitora' }), { pagina: 1, tamanho: 10 });

    assert.ok(resultado.total > 0);
    assert.match(resultado.itens[0]?.titulo ?? '', /Fluência leitora/i);
  });

  it('combina filtro de tipo, modalidade e público', () => {
    const resultado = repositorio.consultar(
      filtros({ tipo: 'formacao', modalidade: 'online', publico: 'Professores' }),
      { pagina: 1, tamanho: 50 },
    );

    assert.ok(resultado.total > 0);
    for (const item of resultado.itens) {
      assert.equal(item.tipo, 'formacao');
      assert.equal(item.tipo === 'formacao' && item.modalidade, 'online');
      assert.ok(item.publicosAlvo.includes('Professores'));
    }
  });

  it('filtra publicações por categoria', () => {
    const resultado = repositorio.consultar(filtros({ categoria: 'guia' }), { pagina: 1, tamanho: 50 });

    assert.ok(resultado.total >= 3);
    for (const item of resultado.itens) {
      assert.equal(item.tipo, 'publicacao');
      assert.equal(item.tipo === 'publicacao' && item.categoria, 'guia');
    }
  });

  it('devolve ficha por identificador e null quando não existe', () => {
    assert.equal(repositorio.obter('pub-004')?.titulo.includes('saúde mental'), true);
    assert.equal(repositorio.obter('nao-existe'), null);
  });

  it('monta facetas a partir do acervo, da mais frequente para a menos', () => {
    const facetas = repositorio.facetas();

    assert.ok(facetas.temas.length > 0);
    assert.equal(facetas.modalidades.length, 3);
    assert.equal(facetas.categorias.length, 4);

    const totais = facetas.temas.map((faceta) => faceta.total);
    assert.deepEqual(totais, [...totais].sort((a, b) => b - a));

    const apenasFormacoes = repositorio.facetas('formacao');
    assert.equal(apenasFormacoes.categorias.length, 0);
  });
});

describe('base interna de redes', () => {
  it('busca por município e por responsável', () => {
    const porMunicipio = repositorio.listarRedes({ termo: 'sobral', uf: null, status: null });
    assert.equal(porMunicipio.total, 1);
    assert.equal(porMunicipio.itens[0]?.uf, 'CE');

    const porResponsavel = repositorio.listarRedes({ termo: 'fernanda', uf: null, status: null });
    assert.equal(porResponsavel.total, 1);
  });

  it('filtra por UF e status', () => {
    const resultado = repositorio.listarRedes({ termo: '', uf: 'GO', status: 'ativo' });

    assert.equal(resultado.total, 1);
    assert.ok(resultado.itens.every((rede) => rede.uf === 'GO' && rede.status === 'ativo'));
  });

  it('sinaliza que a base é de demonstração', () => {
    const resultado = repositorio.listarRedes({ termo: '', uf: null, status: null });
    assert.match(resultado.aviso, /demonstra/i);
  });
});

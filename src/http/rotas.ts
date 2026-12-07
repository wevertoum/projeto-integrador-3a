import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { TLSSocket } from 'node:tls';

import type { Config } from '../config.js';
import { hashChave } from '../config.js';
import type { AcervoRepositorio } from '../domain/repositorio.js';
import {
  cookieDeSessao,
  cookieEncerrado,
  lerCookies,
  NOME_COOKIE_SESSAO,
} from '../security/cabecalhos.js';
import type { LimitadorTentativas } from '../security/limite.js';
import type { ArmazemSessoes, Sessao } from '../security/sessoes.js';
import { ErroHttp, ipDoCliente, lerCorpoJson, responderJson } from './resposta.js';
import { Roteador } from './router.js';
import { validarChave, validarConsulta, validarFiltrosRedes } from './validacao.js';

export interface Dependencias {
  repositorio: AcervoRepositorio;
  sessoes: ArmazemSessoes;
  config: Config;
  limiteLogin: LimitadorTentativas;
  inicioEm: number;
}

export function criarRotas(deps: Dependencias): Roteador {
  const router = new Roteador();

  router.registrar('GET', '/api/saude', async ({ req, res }) => {
    const socket = req.socket as TLSSocket;
    responderJson(res, 200, {
      servico: 'Acervo Vozes',
      estado: 'ok',
      versao: '1.0.0',
      itensNoAcervo: deps.repositorio.totalItens,
      sessoesAtivas: deps.sessoes.totalAtivas,
      tempoLigadoSegundos: Math.round((Date.now() - deps.inicioEm) / 1000),
      conexao: {
        protocolo: socket.getProtocol?.() ?? null,
        cifra: socket.getCipher?.()?.name ?? null,
      },
    });
  });

  router.registrar('GET', '/api/facetas', async ({ res, url }) => {
    const tipo = url.searchParams.get('tipo');
    if (tipo !== null && tipo !== 'formacao' && tipo !== 'publicacao') {
      throw new ErroHttp(400, 'filtro_invalido', 'tipo deve ser formacao ou publicacao');
    }
    responderJson(res, 200, deps.repositorio.facetas(tipo));
  });

  router.registrar('GET', '/api/acervo', async ({ res, url }) => {
    const facetas = deps.repositorio.facetas();
    const validacao = validarConsulta(url.searchParams, facetas);
    if (!validacao.ok) {
      throw new ErroHttp(400, 'filtro_invalido', validacao.mensagem);
    }

    const { filtros, paginacao } = validacao.valor;
    const resultado = deps.repositorio.consultar(filtros, paginacao);

    responderJson(res, 200, {
      ...resultado,
      filtrosAplicados: Object.fromEntries(
        Object.entries(filtros).filter(([, valor]) => valor !== null && valor !== ''),
      ),
    });
  });

  router.registrar('GET', '/api/acervo/:id', async ({ res, params }) => {
    const item = deps.repositorio.obter(params['id'] ?? '');
    if (item === null) {
      throw new ErroHttp(404, 'nao_encontrado', 'registro não existe no acervo');
    }
    responderJson(res, 200, item);
  });

  router.registrar('GET', '/api/sessao', async ({ req, res }) => {
    const sessao = sessaoDaRequisicao(req, deps);
    responderJson(res, 200, {
      autenticado: sessao !== null,
      expiraEm: sessao === null ? null : new Date(sessao.expiraEm).toISOString(),
    });
  });

  router.registrar('POST', '/api/sessao', async ({ req, res }) => {
    exigirMesmaOrigem(req);

    const limite = deps.limiteLogin.consumir(ipDoCliente(req));
    if (!limite.permitido) {
      throw new ErroHttp(
        429,
        'muitas_tentativas',
        `muitas tentativas de acesso. Tente novamente em ${limite.aguardarSegundos} segundos`,
        { 'Retry-After': String(limite.aguardarSegundos) },
      );
    }

    const corpo = await lerCorpoJson(req);
    const validacao = validarChave(corpo);
    if (!validacao.ok) {
      throw new ErroHttp(400, 'dados_invalidos', validacao.mensagem);
    }

    // Comparação em tempo constante sobre o SHA-256 das duas chaves: o tamanho
    // é sempre o mesmo, então o tempo de resposta não revela quantos caracteres
    // da chave estavam certos.
    const recebido = hashChave(validacao.valor);
    if (!timingSafeEqual(recebido, deps.config.hashChaveInterna)) {
      throw new ErroHttp(401, 'chave_invalida', 'chave de acesso incorreta');
    }

    deps.limiteLogin.limpar(ipDoCliente(req));
    deps.sessoes.revogar(lerCookies(req.headers.cookie)[NOME_COOKIE_SESSAO] ?? null);

    const sessao = deps.sessoes.criar();
    res.setHeader('Set-Cookie', cookieDeSessao(sessao.id, Math.round(deps.config.duracaoSessaoMs / 1000)));
    responderJson(res, 200, {
      autenticado: true,
      expiraEm: new Date(sessao.expiraEm).toISOString(),
    });
  });

  router.registrar('DELETE', '/api/sessao', async ({ req, res }) => {
    exigirMesmaOrigem(req);

    deps.sessoes.revogar(lerCookies(req.headers.cookie)[NOME_COOKIE_SESSAO] ?? null);
    res.setHeader('Set-Cookie', cookieEncerrado());
    responderJson(res, 200, { autenticado: false });
  });

  router.registrar('GET', '/api/interno/redes', async ({ req, res, url }) => {
    exigirSessao(req, deps);

    const validacao = validarFiltrosRedes(url.searchParams);
    if (!validacao.ok) {
      throw new ErroHttp(400, 'filtro_invalido', validacao.mensagem);
    }

    responderJson(res, 200, deps.repositorio.listarRedes(validacao.valor));
  });

  router.registrar('GET', '/api/interno/ufs', async ({ req, res }) => {
    exigirSessao(req, deps);
    responderJson(res, 200, { ufs: deps.repositorio.ufsAtendidas });
  });

  return router;
}

function sessaoDaRequisicao(req: IncomingMessage, deps: Dependencias): Sessao | null {
  const id = lerCookies(req.headers.cookie)[NOME_COOKIE_SESSAO] ?? null;
  return deps.sessoes.obter(id);
}

function exigirSessao(req: IncomingMessage, deps: Dependencias): Sessao {
  const sessao = sessaoDaRequisicao(req, deps);
  if (sessao === null) {
    throw new ErroHttp(401, 'nao_autenticado', 'é necessário entrar com a chave de acesso da instituição');
  }
  return sessao;
}

/**
 * Defesa adicional contra CSRF.
 *
 * O cookie já é SameSite=Strict, mas quando o navegador manda o cabeçalho Origin
 * ele precisa ser exatamente a origem servida por este servidor.
 */
function exigirMesmaOrigem(req: IncomingMessage): void {
  const origem = req.headers.origin;
  if (origem === undefined) return;

  const host = req.headers.host ?? '';
  const esperada = `https://${host}`;
  if (origem !== esperada) {
    throw new ErroHttp(403, 'origem_invalida', 'requisição de origem não autorizada');
  }
}

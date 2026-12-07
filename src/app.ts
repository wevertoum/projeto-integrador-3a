import { existsSync, readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

import type { Config } from './config.js';
import { AcervoRepositorio } from './domain/repositorio.js';
import { criarRotas } from './http/rotas.js';
import { enviar, ErroHttp, ipDoCliente, responderErro } from './http/resposta.js';
import type { Roteador } from './http/router.js';
import { aplicarCabecalhosDeSeguranca } from './security/cabecalhos.js';
import { LimitadorTentativas } from './security/limite.js';
import { ArmazemSessoes } from './security/sessoes.js';

export interface Aplicacao {
  manipulador: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
  repositorio: AcervoRepositorio;
  sessoes: ArmazemSessoes;
  limiteLogin: LimitadorTentativas;
  limiteApi: LimitadorTentativas;
}

/** Arquivos da interface entregues pelo servidor, com o tipo de conteúdo correto. */
const ARQUIVOS_ESTATICOS: Record<string, { arquivo: string; tipo: string }> = {
  '/': { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' },
  '/index.html': { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' },
  '/styles.css': { arquivo: 'styles.css', tipo: 'text/css; charset=utf-8' },
  '/app.js': { arquivo: 'app.js', tipo: 'text/javascript; charset=utf-8' },
  '/logo.png': { arquivo: 'logo.png', tipo: 'image/png' },
};

/** Identifica um navegador: recebe HTML; demais clientes recebem JSON. */
const ACEITA_HTML = /text\/html/;

export function criarAplicacao(config: Config): Aplicacao {
  const repositorio = new AcervoRepositorio(config.raizDados);
  const sessoes = new ArmazemSessoes(config.duracaoSessaoMs);
  const limiteLogin = new LimitadorTentativas(5, 5 * 60 * 1000);
  const limiteApi = new LimitadorTentativas(180, 60 * 1000);

  const rotas: Roteador = criarRotas({
    repositorio,
    sessoes,
    config,
    limiteLogin,
    inicioEm: Date.now(),
  });

  const estaticos = carregarEstaticos(config.raizPublica);

  async function manipulador(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const inicio = process.hrtime.bigint();
    const url = new URL(req.url ?? '/', `https://${req.headers.host ?? 'localhost'}`);

    try {
      aplicarCabecalhosDeSeguranca(res, false);

      if (url.pathname.startsWith('/api/')) {
        res.setHeader('Cache-Control', 'no-store');

        const limite = limiteApi.consumir(ipDoCliente(req));
        if (!limite.permitido) {
          res.setHeader('Retry-After', String(limite.aguardarSegundos));
          throw new ErroHttp(429, 'muitas_requisicoes', 'volume de requisições acima do permitido');
        }

        const { manipulador: tratar, params } = rotas.resolver(req.method ?? 'GET', url.pathname);
        await tratar({ req, res, url, params });
        return;
      }

      servirEstatico(req, res, url.pathname, estaticos);
    } catch (erro) {
      tratarErro(req, res, erro, url.pathname);
    } finally {
      registrarAcesso(req, url.pathname, res.statusCode, inicio);
    }
  }

  return { manipulador, repositorio, sessoes, limiteLogin, limiteApi };
}

type Estaticos = Map<string, { corpo: Buffer; tipo: string }>;

/**
 * Carrega os arquivos da interface em memória na inicialização.
 *
 * Servir por uma lista fechada de arquivos conhecidos elimina a possibilidade de
 * path traversal: não existe caminho que o cliente possa montar para ler algo
 * fora desta lista.
 */
function carregarEstaticos(raizPublica: string): Estaticos {
  const mapa: Estaticos = new Map();

  for (const [rota, { arquivo, tipo }] of Object.entries(ARQUIVOS_ESTATICOS)) {
    const caminho = path.join(raizPublica, arquivo);
    if (!existsSync(caminho)) {
      console.warn(`aviso: arquivo da interface não encontrado: ${caminho}`);
      continue;
    }
    mapa.set(rota, { corpo: readFileSync(caminho), tipo });
  }

  return mapa;
}

function servirEstatico(
  req: IncomingMessage,
  res: ServerResponse,
  caminho: string,
  estaticos: Estaticos,
): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    throw new ErroHttp(405, 'metodo_nao_permitido', 'este recurso aceita apenas GET', { Allow: 'GET' });
  }

  const arquivo = estaticos.get(caminho);
  if (arquivo === undefined) {
    throw new ErroHttp(404, 'nao_encontrado', 'página não encontrada');
  }

  const ehHtml = arquivo.tipo.startsWith('text/html');
  aplicarCabecalhosDeSeguranca(res, ehHtml);
  res.setHeader('Cache-Control', ehHtml ? 'no-cache' : 'public, max-age=300');
  enviar(res, 200, arquivo.tipo, arquivo.corpo);
}

function tratarErro(req: IncomingMessage, res: ServerResponse, erro: unknown, caminho: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }

  const aceitaHtml = ACEITA_HTML.test(req.headers.accept ?? '');
  const prefereApi = caminho.startsWith('/api/');

  if (erro instanceof ErroHttp) {
    for (const [nome, valor] of Object.entries(erro.extras)) {
      res.setHeader(nome, valor);
    }

    if (!prefereApi && aceitaHtml) {
      const titulo = `Erro ${erro.status}`;
      aplicarCabecalhosDeSeguranca(res, true);
      enviar(
        res,
        erro.status,
        'text/html; charset=utf-8',
        `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${titulo}</title>
         <body style="font-family:system-ui;padding:3rem;color:#2b2140">
         <h1>${titulo}</h1><p>${escaparHtml(erro.message)}</p>
         <p><a href="/">Voltar ao acervo</a></p></body></html>`,
      );
      return;
    }

    responderErro(res, erro.status, erro.codigo, erro.message);
    return;
  }

  // Erro não previsto: registra o detalhe no servidor e devolve uma mensagem
  // genérica, para não expor estrutura interna ao cliente.
  console.error('erro não tratado:', erro);
  responderErro(res, 500, 'erro_interno', 'erro interno ao processar a requisição');
}

function registrarAcesso(
  req: IncomingMessage,
  caminho: string,
  status: number,
  inicio: bigint,
): void {
  const duracaoMs = Number(process.hrtime.bigint() - inicio) / 1_000_000;
  // A query string não entra no log: ela pode conter o termo buscado pelo
  // usuário e não é necessária para operar a aplicação.
  console.log(
    `${new Date().toISOString()} ${req.method ?? '-'} ${caminho} ${status} ${duracaoMs.toFixed(1)}ms`,
  );
}

function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

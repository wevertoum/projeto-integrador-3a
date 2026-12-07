import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createServer, request as requisicaoHttps } from 'node:https';
import type { Server } from 'node:https';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { criarAplicacao } from '../src/app.js';
import { carregarConfig } from '../src/config.js';

const RAIZ_APP = path.resolve(import.meta.dirname, '..', '..');
const ARQUIVO_CERT = path.join(RAIZ_APP, 'certs', 'servidor.crt');

process.env['CHAVE_INTERNA'] = 'chave-de-teste-123';
process.env['ACERVO_DADOS_DIR'] = path.join(RAIZ_APP, 'dados');

interface Resposta {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  corpo: Record<string, unknown>;
}

interface Contexto {
  porta: number;
  pedir: (caminho: string, opcoes?: { metodo?: string; corpo?: unknown; cookie?: string }) => Promise<Resposta>;
}

let logOriginal: typeof console.log;

before(() => {
  logOriginal = console.log;
  console.log = () => {};

  if (!existsSync(ARQUIVO_CERT)) {
    execFileSync('bash', [path.join(RAIZ_APP, 'scripts', 'generate-cert.sh')], { stdio: 'pipe' });
  }
});

after(() => {
  console.log = logOriginal;
});

/**
 * Sobe uma instância nova do servidor para cada teste.
 *
 * Isolar a instância garante que o limitador de tentativas de login e o
 * armazém de sessões de um teste não interfiram no seguinte.
 */
async function comServidor(executar: (contexto: Contexto) => Promise<void>): Promise<void> {
  const config = carregarConfig();
  const aplicacao = criarAplicacao(config);

  const servidor: Server = createServer(
    {
      key: (await import('node:fs')).readFileSync(config.caminhoChave),
      cert: (await import('node:fs')).readFileSync(config.caminhoCertificado),
      minVersion: 'TLSv1.2',
    },
    (req, res) => {
      void aplicacao.manipulador(req, res);
    },
  );

  await new Promise<void>((resolver) => servidor.listen(0, '127.0.0.1', resolver));
  const porta = (servidor.address() as AddressInfo).port;

  const pedir: Contexto['pedir'] = (caminho, opcoes = {}) =>
    new Promise((resolver, rejeitar) => {
      const corpo = opcoes.corpo === undefined ? null : JSON.stringify(opcoes.corpo);
      const headers: Record<string, string> = { Accept: 'application/json' };

      if (corpo !== null) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = String(Buffer.byteLength(corpo));
      }
      if (opcoes.cookie !== undefined) headers['Cookie'] = opcoes.cookie;

      const requisicao = requisicaoHttps(
        {
          host: '127.0.0.1',
          port: porta,
          path: caminho,
          method: opcoes.metodo ?? 'GET',
          headers,
          rejectUnauthorized: false,
        },
        (resposta) => {
          const partes: Buffer[] = [];
          resposta.on('data', (parte: Buffer) => partes.push(parte));
          resposta.on('end', () => {
            const texto = Buffer.concat(partes).toString('utf8');
            let corpoResposta: Record<string, unknown> = {};
            try {
              corpoResposta = JSON.parse(texto) as Record<string, unknown>;
            } catch {
              corpoResposta = { texto };
            }
            resolver({ status: resposta.statusCode ?? 0, headers: resposta.headers, corpo: corpoResposta });
          });
        },
      );

      requisicao.on('error', rejeitar);
      if (corpo !== null) requisicao.write(corpo);
      requisicao.end();
    });

  try {
    await executar({ porta, pedir });
  } finally {
    await new Promise<void>((resolver) => servidor.close(() => resolver()));
  }
}

function cookieDaSessao(resposta: Resposta): string {
  const bruto = resposta.headers['set-cookie'];
  const valor = Array.isArray(bruto) ? (bruto[0] ?? '') : (bruto ?? '');
  assert.match(valor, /acervo_sessao=/);
  return valor.split(';')[0] ?? '';
}

describe('API pública do acervo', () => {
  it('entrega a primeira página do catálogo', async () => {
    await comServidor(async ({ pedir }) => {
      const resposta = await pedir('/api/acervo');

      assert.equal(resposta.status, 200);
      assert.equal((resposta.corpo['itens'] as unknown[]).length, 10);
      assert.ok(Number(resposta.corpo['total']) > 10);
    });
  });

  it('encontra registros por busca sem acento', async () => {
    await comServidor(async ({ pedir }) => {
      const resposta = await pedir('/api/acervo?q=emergencias%20climaticas&tamanho=50');

      assert.equal(resposta.status, 200);
      assert.ok(Number(resposta.corpo['total']) >= 3);
    });
  });

  it('recusa filtro fora do domínio com 400', async () => {
    await comServidor(async ({ pedir }) => {
      const resposta = await pedir('/api/acervo?modalidade=telepatia');

      assert.equal(resposta.status, 400);
      assert.equal((resposta.corpo['erro'] as Record<string, string>)['codigo'], 'filtro_invalido');
    });
  });

  it('devolve a ficha do registro e 404 para id inexistente', async () => {
    await comServidor(async ({ pedir }) => {
      const existente = await pedir('/api/acervo/pub-004');
      assert.equal(existente.status, 200);
      assert.equal(existente.corpo['tipo'], 'publicacao');

      const inexistente = await pedir('/api/acervo/pub-999');
      assert.equal(inexistente.status, 404);
    });
  });

  it('não expõe contatos institucionais no catálogo público', async () => {
    await comServidor(async ({ pedir }) => {
      const resposta = await pedir('/api/acervo?tamanho=50');
      const corpo = JSON.stringify(resposta.corpo);

      assert.equal(corpo.includes('email'), false);
      assert.equal(corpo.includes('telefone'), false);
      assert.equal(corpo.includes('responsavel'), false);
    });
  });

  it('aplica cabeçalhos de segurança e informa a versão de TLS', async () => {
    await comServidor(async ({ pedir }) => {
      const resposta = await pedir('/api/saude');

      assert.equal(resposta.status, 200);
      assert.match(String(resposta.headers['strict-transport-security']), /max-age=\d+/);
      assert.equal(resposta.headers['x-content-type-options'], 'nosniff');
      assert.equal(resposta.headers['cache-control'], 'no-store');

      const conexao = resposta.corpo['conexao'] as Record<string, string | null>;
      assert.match(String(conexao['protocolo']), /^TLSv1\.[23]$/);
      assert.ok(String(conexao['cifra']).length > 0);
    });
  });

  it('responde 405 quando o método não é aceito', async () => {
    await comServidor(async ({ pedir }) => {
      const resposta = await pedir('/api/acervo', { metodo: 'DELETE' });

      assert.equal(resposta.status, 405);
      assert.match(String(resposta.headers['allow']), /GET/);
    });
  });
});

describe('área interna', () => {
  it('bloqueia a base de contatos sem sessão', async () => {
    await comServidor(async ({ pedir }) => {
      const resposta = await pedir('/api/interno/redes');

      assert.equal(resposta.status, 401);
      assert.equal((resposta.corpo['erro'] as Record<string, string>)['codigo'], 'nao_autenticado');
    });
  });

  it('recusa chave incorreta e limita tentativas repetidas', async () => {
    await comServidor(async ({ pedir }) => {
      for (let tentativa = 1; tentativa <= 5; tentativa += 1) {
        const resposta = await pedir('/api/sessao', { metodo: 'POST', corpo: { chave: 'chave-errada-123' } });
        assert.equal(resposta.status, 401, `tentativa ${tentativa} deveria ser recusada`);
      }

      const bloqueada = await pedir('/api/sessao', { metodo: 'POST', corpo: { chave: 'chave-errada-123' } });
      assert.equal(bloqueada.status, 429);
      assert.ok(Number(bloqueada.headers['retry-after']) > 0);
    });
  });

  it('autentica com a chave correta e entrega os contatos', async () => {
    await comServidor(async ({ pedir }) => {
      const login = await pedir('/api/sessao', { metodo: 'POST', corpo: { chave: 'chave-de-teste-123' } });

      assert.equal(login.status, 200);
      assert.equal(login.corpo['autenticado'], true);

      const cookie = cookieDaSessao(login);
      assert.match(cookie, /^acervo_sessao=/);

      const cabecalhoCookie = String(login.headers['set-cookie']);
      assert.match(cabecalhoCookie, /HttpOnly/);
      assert.match(cabecalhoCookie, /Secure/);
      assert.match(cabecalhoCookie, /SameSite=Strict/);

      const redes = await pedir('/api/interno/redes', { cookie });
      assert.equal(redes.status, 200);
      assert.ok(Number(redes.corpo['total']) >= 8);
    });
  });

  it('encerra a sessão no logout', async () => {
    await comServidor(async ({ pedir }) => {
      const login = await pedir('/api/sessao', { metodo: 'POST', corpo: { chave: 'chave-de-teste-123' } });
      const cookie = cookieDaSessao(login);

      const logout = await pedir('/api/sessao', { metodo: 'DELETE', cookie });
      assert.equal(logout.status, 200);

      const depois = await pedir('/api/interno/redes', { cookie });
      assert.equal(depois.status, 401);
    });
  });
});

import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';

import type { Server } from 'node:https';

import { criarAplicacao } from './app.js';
import { carregarConfig } from './config.js';

/**
 * Ponto de entrada do servidor.
 *
 * Toda a comunicação passa por TLS: o módulo `node:https` recebe o certificado
 * gerado por `npm run cert` e recusa negociação abaixo de TLS 1.2. Não existe
 * porta HTTP aberta — se o cliente tentar falar sem criptografia, a conexão
 * simplesmente não é estabelecida.
 */
function principal(): void {
  const config = carregarConfig();

  if (!existsSync(config.caminhoCertificado) || !existsSync(config.caminhoChave)) {
    console.error('Certificado TLS não encontrado.');
    console.error(`  esperado em: ${config.caminhoCertificado}`);
    console.error(`  e:          ${config.caminhoChave}`);
    console.error('Gere o certificado com: npm run cert');
    process.exitCode = 1;
    return;
  }

  const aplicacao = criarAplicacao(config);

  const servidor: Server = createServer(
    {
      key: readFileSync(config.caminhoChave),
      cert: readFileSync(config.caminhoCertificado),
      minVersion: 'TLSv1.2',
      honorCipherOrder: true,
    },
    (req, res) => {
      void aplicacao.manipulador(req, res);
    },
  );

  servidor.on('tlsClientError', (erro, socket) => {
    console.warn(`conexão TLS recusada (${socket.remoteAddress ?? '?'}): ${erro.message}`);
  });

  servidor.on('error', (erro: NodeJS.ErrnoException) => {
    if (erro.code === 'EADDRINUSE') {
      console.error(`A porta ${config.porta} já está em uso. Encerre o processo anterior ou troque PORTA no .env.`);
    } else {
      console.error('falha no servidor:', erro);
    }
    process.exitCode = 1;
  });

  // Limpeza periódica das estruturas em memória.
  const manutencao = setInterval(() => {
    aplicacao.sessoes.revogarExpiradas();
    aplicacao.limiteLogin.limparAntigos();
    aplicacao.limiteApi.limparAntigos();
  }, 60_000);
  manutencao.unref();

  servidor.listen(config.porta, config.host, () => {
    const endereco = `https://${config.host}:${config.porta}`;
    console.log('');
    console.log('  Acervo Vozes — servidor no ar');
    console.log(`  endereço ........ ${endereco}`);
    console.log(`  TLS mínimo ...... TLS 1.2`);
    console.log(`  acervo .......... ${aplicacao.repositorio.totalItens} registros`);
    console.log(`  sessão .......... ${Math.round(config.duracaoSessaoMs / 60000)} minutos`);
    console.log('');
    console.log('  Na primeira visita o navegador avisa que o certificado é autoassinado.');
    console.log('  Isso é esperado: em "Avançado" escolha prosseguir para localhost.');
    console.log('');
  });

  const encerrar = (sinal: string) => {
    console.log(`\nrecebido ${sinal}, encerrando servidor...`);
    clearInterval(manutencao);
    servidor.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGINT', () => encerrar('SIGINT'));
  process.on('SIGTERM', () => encerrar('SIGTERM'));
}

principal();

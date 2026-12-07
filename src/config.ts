import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Configuração da aplicação.
 *
 * As variáveis vêm do arquivo `.env` (lido manualmente, sem dependência extra) e
 * podem ser sobrescritas pelo ambiente. Nenhum valor sensível é impresso nos
 * logs: da chave interna só circula o hash SHA-256.
 */
export interface Config {
  porta: number;
  host: string;
  caminhoCertificado: string;
  caminhoChave: string;
  /** SHA-256 da chave de acesso à área interna. */
  hashChaveInterna: Buffer;
  duracaoSessaoMs: number;
  raizPublica: string;
  raizDados: string;
}

const RAIZ_APP = path.resolve(import.meta.dirname, '..', '..');
const ARQUIVO_ENV = path.join(RAIZ_APP, '.env');

/** Lê o `.env` em pares chave=valor, ignorando comentários e linhas vazias. */
export function carregarEnv(caminho = ARQUIVO_ENV): void {
  if (!existsSync(caminho)) return;

  for (const linha of readFileSync(caminho, 'utf8').split('\n')) {
    const limpa = linha.trim();
    if (limpa === '' || limpa.startsWith('#')) continue;

    const separador = limpa.indexOf('=');
    if (separador <= 0) continue;

    const chave = limpa.slice(0, separador).trim();
    const valor = limpa
      .slice(separador + 1)
      .trim()
      .replace(/^["']|["']$/g, '');

    if (process.env[chave] === undefined) {
      process.env[chave] = valor;
    }
  }
}

export function hashChave(chave: string): Buffer {
  return createHash('sha256').update(chave, 'utf8').digest();
}

function inteiro(valor: string | undefined, padrao: number): number {
  const numero = Number.parseInt(valor ?? '', 10);
  return Number.isFinite(numero) ? numero : padrao;
}

export function carregarConfig(): Config {
  carregarEnv();

  const chave = process.env.CHAVE_INTERNA;
  if (!chave || chave.trim().length < 8) {
    throw new Error(
      'CHAVE_INTERNA ausente ou curta demais (mínimo 8 caracteres). Copie .env.example para .env e defina a chave da área interna.',
    );
  }

  const raizDados = process.env.ACERVO_DADOS_DIR
    ? path.resolve(process.env.ACERVO_DADOS_DIR)
    : path.join(RAIZ_APP, 'dados');

  return {
    porta: inteiro(process.env.PORTA, 8443),
    host: process.env.HOST ?? '127.0.0.1',
    caminhoCertificado: path.resolve(RAIZ_APP, process.env.TLS_CERT ?? 'certs/servidor.crt'),
    caminhoChave: path.resolve(RAIZ_APP, process.env.TLS_KEY ?? 'certs/servidor.key'),
    hashChaveInterna: hashChave(chave),
    duracaoSessaoMs: inteiro(process.env.SESSAO_MINUTOS, 30) * 60 * 1000,
    raizPublica: path.join(RAIZ_APP, 'public'),
    raizDados,
  };
}

import type { IncomingMessage, ServerResponse } from 'node:http';

/** Erro previsto, com status HTTP e código legível pelo cliente. */
export class ErroHttp extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
    readonly extras: Record<string, string> = {},
  ) {
    super(mensagem);
    this.name = 'ErroHttp';
  }
}

export function responderJson(res: ServerResponse, status: number, dados: unknown): void {
  const corpo = JSON.stringify(dados);
  enviar(res, status, 'application/json; charset=utf-8', corpo);
}

export function enviar(res: ServerResponse, status: number, tipoConteudo: string, corpo: string | Buffer): void {
  res.writeHead(status, {
    'Content-Type': tipoConteudo,
    'Content-Length': Buffer.byteLength(corpo),
  });
  res.end(corpo);
}

export function responderErro(res: ServerResponse, status: number, codigo: string, mensagem: string): void {
  responderJson(res, status, { erro: { codigo, mensagem } });
}

/**
 * Lê o corpo da requisição como JSON, com limite de tamanho.
 *
 * O limite existe para que um cliente malicioso não possa derrubar o servidor
 * enviando um corpo gigante: o stream é interrompido assim que passa do teto.
 */
export function lerCorpoJson(req: IncomingMessage, limiteBytes = 1024): Promise<unknown> {
  return new Promise((resolver, rejeitar) => {
    const partes: Buffer[] = [];
    let total = 0;

    req.on('data', (parte: Buffer) => {
      total += parte.length;
      if (total > limiteBytes) {
        rejeitar(new ErroHttp(413, 'corpo_grande', `corpo da requisição excede ${limiteBytes} bytes`));
        req.destroy();
        return;
      }
      partes.push(parte);
    });

    req.on('end', () => {
      const texto = Buffer.concat(partes).toString('utf8').trim();
      if (texto === '') {
        resolver({});
        return;
      }
      try {
        resolver(JSON.parse(texto));
      } catch {
        rejeitar(new ErroHttp(400, 'json_invalido', 'corpo da requisição não é um JSON válido'));
      }
    });

    req.on('error', () => {
      rejeitar(new ErroHttp(400, 'requisicao_invalida', 'falha ao ler a requisição'));
    });
  });
}

/** Endereço do cliente usado nos contadores de limite de tentativas. */
export function ipDoCliente(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? 'desconhecido';
}

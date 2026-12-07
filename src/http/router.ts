import type { IncomingMessage, ServerResponse } from 'node:http';

import { ErroHttp } from './resposta.js';

export type Metodo = 'GET' | 'POST' | 'DELETE';

export interface Contexto {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
}

export type Manipulador = (contexto: Contexto) => Promise<void>;

interface RotaRegistrada {
  metodo: Metodo;
  segmentos: string[];
  manipulador: Manipulador;
}

/**
 * Roteador mínimo, sem framework.
 *
 * Compara segmento a segmento do caminho; segmentos que começam com `:` viram
 * parâmetros. Se o caminho existe mas o método não, responde 405 com o cabeçalho
 * `Allow`, em vez de devolver 404 e esconder o erro do cliente.
 */
export class Roteador {
  private readonly rotas: RotaRegistrada[] = [];

  registrar(metodo: Metodo, caminho: string, manipulador: Manipulador): this {
    this.rotas.push({
      metodo,
      segmentos: caminho.split('/').filter((segmento) => segmento !== ''),
      manipulador,
    });
    return this;
  }

  /** Devolve o manipulador e os parâmetros, ou lança 404/405. */
  resolver(metodo: string, caminho: string): { manipulador: Manipulador; params: Record<string, string> } {
    const segmentos = caminho.split('/').filter((segmento) => segmento !== '');
    const metodosPermitidos = new Set<string>();

    for (const rota of this.rotas) {
      if (rota.segmentos.length !== segmentos.length) continue;

      const params: Record<string, string> = {};
      let casou = true;

      for (let indice = 0; indice < rota.segmentos.length; indice += 1) {
        const esperado = rota.segmentos[indice] ?? '';
        const recebido = segmentos[indice] ?? '';

        if (esperado.startsWith(':')) {
          params[esperado.slice(1)] = decodeURIComponent(recebido);
          continue;
        }
        if (esperado !== recebido) {
          casou = false;
          break;
        }
      }

      if (!casou) continue;

      metodosPermitidos.add(rota.metodo);
      if (rota.metodo === metodo) {
        return { manipulador: rota.manipulador, params };
      }
    }

    if (metodosPermitidos.size > 0) {
      throw new ErroHttp(405, 'metodo_nao_permitido', `método ${metodo} não é aceito neste recurso`, {
        Allow: [...metodosPermitidos].join(', '),
      });
    }

    throw new ErroHttp(404, 'nao_encontrado', 'recurso não encontrado');
  }
}

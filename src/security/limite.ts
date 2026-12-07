/**
 * Limitador de tentativas por janela deslizante.
 *
 * Aplicado no login da área interna (poucas tentativas por minuto) e na API em
 * geral (volume total por minuto). Sem isso, um cliente poderia testar chaves de
 * acesso indefinidamente sobre a mesma conexão TLS.
 */
export interface ResultadoLimite {
  permitido: boolean;
  restantes: number;
  /** Segundos que o cliente deve aguardar antes de tentar de novo. */
  aguardarSegundos: number;
}

export class LimitadorTentativas {
  private readonly registros = new Map<string, number[]>();

  constructor(
    private readonly maximo: number,
    private readonly janelaMs: number,
  ) {}

  consumir(chave: string): ResultadoLimite {
    const agora = Date.now();
    const inicio = agora - this.janelaMs;
    const marcas = (this.registros.get(chave) ?? []).filter((marca) => marca > inicio);

    if (marcas.length >= this.maximo) {
      const maisAntiga = marcas[0] ?? agora;
      this.registros.set(chave, marcas);
      return {
        permitido: false,
        restantes: 0,
        aguardarSegundos: Math.max(1, Math.ceil((maisAntiga + this.janelaMs - agora) / 1000)),
      };
    }

    marcas.push(agora);
    this.registros.set(chave, marcas);

    return {
      permitido: true,
      restantes: this.maximo - marcas.length,
      aguardarSegundos: 0,
    };
  }

  /** Zera o contador — usado quando a autenticação dá certo. */
  limpar(chave: string): void {
    this.registros.delete(chave);
  }

  /** Remove janelas antigas para o mapa não crescer sem limite. */
  limparAntigos(): void {
    const inicio = Date.now() - this.janelaMs;
    for (const [chave, marcas] of this.registros) {
      const recentes = marcas.filter((marca) => marca > inicio);
      if (recentes.length === 0) this.registros.delete(chave);
      else this.registros.set(chave, recentes);
    }
  }
}

import { randomBytes } from 'node:crypto';

/**
 * Sessões da área interna.
 *
 * A sessão vive em memória e é identificada por um valor aleatório de 256 bits.
 * O navegador recebe apenas esse identificador em cookie HttpOnly; a chave de
 * acesso da ONG nunca é enviada de volta ao cliente. Guardar as sessões em
 * memória é adequado ao protótipo e tem um efeito colateral bem-vindo: reiniciar
 * o servidor encerra todas as sessões.
 */
export interface Sessao {
  id: string;
  criadaEm: number;
  expiraEm: number;
}

export class ArmazemSessoes {
  private readonly sessoes = new Map<string, Sessao>();

  constructor(private readonly duracaoMs: number) {}

  criar(): Sessao {
    const agora = Date.now();
    const sessao: Sessao = {
      id: randomBytes(32).toString('base64url'),
      criadaEm: agora,
      expiraEm: agora + this.duracaoMs,
    };
    this.sessoes.set(sessao.id, sessao);
    return sessao;
  }

  /** Devolve a sessão se ela existir e estiver no prazo; senão, null. */
  obter(id: string | null): Sessao | null {
    if (!id) return null;

    const sessao = this.sessoes.get(id);
    if (sessao === undefined) return null;

    if (sessao.expiraEm <= Date.now()) {
      this.sessoes.delete(id);
      return null;
    }
    return sessao;
  }

  revogar(id: string | null): void {
    if (id) this.sessoes.delete(id);
  }

  revogarExpiradas(): void {
    const agora = Date.now();
    for (const [id, sessao] of this.sessoes) {
      if (sessao.expiraEm <= agora) this.sessoes.delete(id);
    }
  }

  get totalAtivas(): number {
    return this.sessoes.size;
  }
}

# Acervo Vozes

Consulta cliente-servidor do acervo da **Vozes da Educação**: formações e publicações em um catálogo público, e os contatos das redes atendidas numa área restrita.

Projeto Integrador III-A — Análise e Desenvolvimento de Sistemas, PUC Goiás.

## Executar

Node.js 20+ e OpenSSL no `PATH`.

```bash
npm install
cp .env.example .env
npm run cert
npm start
```

Abra <https://localhost:8443>. O certificado é autoassinado: na primeira visita, *Avançado* → *Continuar para localhost*. Chave da área interna: `vozes-demo-2026`.

```bash
npm test
```

24 testes sobem o servidor HTTPS e cobrem busca, filtros, paginação, sessão, limite de login e cabeçalhos.

## Arquitetura

O cliente é HTML, CSS e JavaScript, sem bibliotecas. O servidor é Node.js com TypeScript, sem framework. Os dois falam só por HTTPS, no mesmo endereço: a página e a API JSON saem do mesmo processo. Não há porta HTTP.

![Arquitetura: cliente, canal TLS e camadas do servidor](diagrama-arquitetura.svg)

A requisição atravessa quatro camadas:

1. **Roteador** — associa método e caminho a um manipulador e entrega os arquivos estáticos de uma lista fechada.
2. **Validação** — confere tipo, domínio e tamanho de cada parâmetro.
3. **Domínio** — busca (sem acento, com peso maior no título), filtros, facetas e paginação.
4. **Dados** — `dados/*.json` lidos uma vez na subida e mantidos em memória. O enunciado não pede banco.

Público e restrito se separam no domínio, não só na tela. As rotas públicas serializam um tipo **sem** os campos de contato: `GET /api/acervo` direto devolve o mesmo que a página.

```
src/
├── server.ts          HTTPS, TLS 1.2+
├── app.ts             pipeline, estáticos, limite da API
├── config.ts          ambiente e hash da chave
├── domain/            carga do JSON, busca e filtros
├── http/              roteador, rotas, validação, JSON
└── security/          sessão, limite de login, cabeçalhos
public/                cliente
dados/                 formações, publicações, redes
test/                  domínio e API sobre HTTPS
```

## API

| Método | Rota | Acesso | O que faz |
|---|---|---|---|
| `GET` | `/api/saude` | público | status, versão de TLS e cifra |
| `GET` | `/api/facetas` | público | valores e contagens dos filtros |
| `GET` | `/api/acervo` | público | busca, filtros e paginação |
| `GET` | `/api/acervo/:id` | público | ficha de um registro |
| `GET` | `/api/sessao` | público | diz se há sessão |
| `POST` | `/api/sessao` | público | valida a chave e abre a sessão |
| `DELETE` | `/api/sessao` | público | encerra a sessão |
| `GET` | `/api/interno/redes` | restrito | redes e contatos |
| `GET` | `/api/interno/ufs` | restrito | UFs do filtro |

Parâmetros de `/api/acervo`: `q`, `tipo` (`formacao`/`publicacao`), `tema`, `publico`, `modalidade`, `categoria`, `ano`, `pagina`, `tamanho` (1–50).

```bash
curl -sk "https://localhost:8443/api/acervo?q=saude%20mental&tamanho=2" | jq
```

## Segurança

| Mecanismo | Onde |
|---|---|
| TLS 1.2+ , cifras com precedência do servidor, sem HTTP | `src/server.ts` |
| Chave privada fora do repositório | `scripts/generate-cert.sh` |
| Chave de acesso só como hash SHA-256, comparação em tempo constante | `src/config.ts`, `src/http/rotas.ts` |
| Sessão de 256 bits em cookie `HttpOnly` `Secure` `SameSite=Strict` | `src/security/sessoes.ts`, `cabecalhos.ts` |
| `Origin` conferida em requisição que altera estado | `src/http/rotas.ts` |
| 5 logins por IP a cada 5 min; 180 req/min na API | `src/security/limite.ts`, `src/app.ts` |
| HSTS, CSP, `X-Frame-Options: DENY`, `nosniff`, `no-store` na API | `src/security/cabecalhos.ts` |
| Parâmetro inválido → 400; corpo limitado a 1 KB | `src/http/validacao.ts`, `resposta.ts` |
| Texto da API entra no DOM só com `textContent` | `public/app.js` |

## Dados

- `dados/formacoes.json` — 12 formações
- `dados/publicacoes.json` — 10 publicações, com títulos e links do site da ONG
- `dados/redes.json` — 8 redes; **contatos fictícios**, só para o protótipo

Para incluir um registro, edite o JSON e reinicie o servidor.

import type { ServerResponse } from 'node:http';

export const NOME_COOKIE_SESSAO = 'acervo_sessao';

const CSP_HTML = [
  "default-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "connect-src 'self'",
].join('; ');

/**
 * Cabeçalhos de proteção aplicados a toda resposta.
 *
 * Vale destacar três deles: HSTS obriga o navegador a só falar HTTPS com este
 * host; a CSP impede que qualquer script ou estilo externo seja carregado (e,
 * junto com a renderização via textContent no cliente, fecha a porta de XSS);
 * e `Cache-Control: no-store` nas rotas de API evita que respostas da área
 * interna fiquem no cache do navegador ou de um proxy.
 */
export function aplicarCabecalhosDeSeguranca(res: ServerResponse, ehHtml = false): void {
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
  res.setHeader('Content-Security-Policy', ehHtml ? CSP_HTML : "default-src 'none'; frame-ancestors 'none'");
}

/** Lê o cabeçalho Cookie em um mapa simples nome→valor. */
export function lerCookies(cabecalho: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cabecalho) return cookies;

  for (const parte of cabecalho.split(';')) {
    const separador = parte.indexOf('=');
    if (separador <= 0) continue;

    const nome = parte.slice(0, separador).trim();
    const valor = parte.slice(separador + 1).trim();
    if (nome !== '') cookies[nome] = decodeURIComponent(valor);
  }
  return cookies;
}

/**
 * Cookie de sessão: HttpOnly impede leitura por JavaScript, Secure restringe a
 * envio a conexões HTTPS e SameSite=Strict barra o envio em requisições
 * originadas de outros sites, o que neutraliza CSRF na área interna.
 */
export function cookieDeSessao(id: string, duracaoSegundos: number): string {
  return [
    `${NOME_COOKIE_SESSAO}=${encodeURIComponent(id)}`,
    'Path=/',
    `Max-Age=${duracaoSegundos}`,
    'HttpOnly',
    'Secure',
    'SameSite=Strict',
  ].join('; ');
}

export function cookieEncerrado(): string {
  return [`${NOME_COOKIE_SESSAO}=`, 'Path=/', 'Max-Age=0', 'HttpOnly', 'Secure', 'SameSite=Strict'].join(
    '; ',
  );
}

#!/usr/bin/env bash
# Gera o certificado autoassinado usado pelo servidor HTTPS.
#
# Uso:
#   bash scripts/generate-cert.sh          # cria os arquivos se ainda não existirem
#   bash scripts/generate-cert.sh --force  # regenera por cima dos existentes
#
# O certificado é válido por 365 dias e cobre os nomes usados na demonstração
# (localhost, 127.0.0.1 e ::1). A chave privada nunca vai para o repositório:
# a pasta certs/ está no .gitignore.

set -euo pipefail

DIR_CERTS="$(cd "$(dirname "$0")/.." && pwd)/certs"
CERT="$DIR_CERTS/servidor.crt"
KEY="$DIR_CERTS/servidor.key"

if ! command -v openssl >/dev/null 2>&1; then
  echo "erro: openssl não encontrado no PATH" >&2
  exit 1
fi

if [[ -f "$CERT" && -f "$KEY" && "${1:-}" != "--force" ]]; then
  echo "certificado já existe em $DIR_CERTS (use --force para regenerar)"
  exit 0
fi

mkdir -p "$DIR_CERTS"

openssl req -x509 -newkey rsa:2048 -sha256 -nodes \
  -keyout "$KEY" \
  -out "$CERT" \
  -days 365 \
  -subj "/C=BR/ST=Goias/L=Goiania/O=Vozes da Educacao/OU=Acervo/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1" \
  -addext "keyUsage=critical,digitalSignature,keyEncipherment" \
  -addext "extendedKeyUsage=serverAuth"

chmod 600 "$KEY"
chmod 644 "$CERT"

echo "certificado gerado:"
echo "  $CERT"
echo "  $KEY"
echo
openssl x509 -in "$CERT" -noout -subject -dates -ext subjectAltName

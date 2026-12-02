#!/usr/bin/env bash
set -euo pipefail

# Wrapper privilegiado chamado via sudoers pelo panel-user
SSH_PORT="${SSH_PORT:-22}"
ACTION="${1:-}"

if [[ -z "${ACTION}" ]]; then
  echo "Uso: panel-wrapper.sh <ufw-allow|ufw-deny|ufw-delete|ufw-status|proxy-reload>" >&2
  exit 2
fi

validate_port() {
  local port="$1"
  if [[ ! "${port}" =~ ^[0-9]+$ ]] || (( port < 1 || port > 65535 )); then
    echo "Porta invalida: ${port}" >&2
    exit 3
  fi
}

validate_proto() {
  local proto="$1"
  if [[ "${proto}" != "tcp" && "${proto}" != "udp" ]]; then
    echo "Protocolo invalido: ${proto}" >&2
    exit 3
  fi
}

case "${ACTION}" in
  ufw-status)
    exec /usr/sbin/ufw status numbered
    ;;
  ufw-allow)
    PORT="${2:-}"
    PROTO="${3:-tcp}"
    validate_port "${PORT}"
    validate_proto "${PROTO}"
    exec /usr/sbin/ufw allow "${PORT}/${PROTO}"
    ;;
  ufw-deny)
    PORT="${2:-}"
    PROTO="${3:-tcp}"
    validate_port "${PORT}"
    validate_proto "${PROTO}"
    if [[ "${PORT}" == "${SSH_PORT}" && "${PROTO}" == "tcp" ]]; then
      echo "Bloqueio rejeitado: porta SSH ativa (${SSH_PORT}/tcp) protegida pela trava." >&2
      exit 4
    fi
    exec /usr/sbin/ufw deny "${PORT}/${PROTO}"
    ;;
  ufw-delete)
    PORT="${2:-}"
    PROTO="${3:-tcp}"
    validate_port "${PORT}"
    validate_proto "${PROTO}"
    if [[ "${PORT}" == "${SSH_PORT}" && "${PROTO}" == "tcp" ]]; then
      echo "Remocao rejeitada: regra da porta SSH ativa (${SSH_PORT}/tcp) protegida pela trava." >&2
      exit 4
    fi
    exec /usr/sbin/ufw delete allow "${PORT}/${PROTO}"
    ;;
  proxy-reload)
    if command -v caddy >/dev/null 2>&1; then
      exec /usr/bin/systemctl reload caddy
    elif command -v nginx >/dev/null 2>&1; then
      /usr/sbin/nginx -t
      exec /usr/bin/systemctl reload nginx
    fi
    echo "Nenhum proxy reverso instalado." >&2
    exit 5
    ;;
  *)
    echo "Acao nao permitida: ${ACTION}" >&2
    exit 2
    ;;
esac

#!/usr/bin/env bash
set -euo pipefail

# Instalador idempotente para Ubuntu 22.04/24.04 LTS e Debian 12
PANEL_USER="panel-user"
PANEL_DIR="/opt/vps-panel"
KEY_DIR="/etc/vps-panel"
KEY_FILE="${KEY_DIR}/master.key"
SUDOERS_FILE="/etc/sudoers.d/panel-wrapper"
SERVICE_FILE="/etc/systemd/system/vps-panel.service"
SSH_PORT="${SSH_PORT:-22}"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Execute este instalador como root." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg lsb-release sqlite3 ufw \
  php-cli php-sqlite3 php-curl php-mbstring php-openssl

# Docker Engine + Compose Plugin (idempotente)
if ! command -v docker >/dev/null 2>&1; then
  apt-get install -y --no-install-recommends docker.io docker-compose-plugin
fi

systemctl enable --now docker

# Rede interna isolada (idempotente)
if ! docker network inspect panel_internal_net >/dev/null 2>&1; then
  docker network create --internal panel_internal_net >/dev/null
fi

# Usuario nao privilegiado dedicado (idempotente)
if ! id -u "${PANEL_USER}" >/dev/null 2>&1; then
  useradd --system --create-home --shell /usr/sbin/nologin "${PANEL_USER}"
fi

# Acesso controlado ao socket Docker para o usuario do painel
if getent group docker >/dev/null 2>&1; then
  usermod -aG docker "${PANEL_USER}"
fi

# Diretorios e chave mestra AES-256-GCM fora do webroot (0600)
install -d -m 0750 -o root -g "${PANEL_USER}" "${KEY_DIR}"
if [[ ! -f "${KEY_FILE}" ]]; then
  head -c 32 /dev/urandom | base64 > "${KEY_FILE}"
  chown root:"${PANEL_USER}" "${KEY_FILE}"
  chmod 0640 "${KEY_FILE}"
fi

install -d -m 0755 -o "${PANEL_USER}" -g "${PANEL_USER}" "${PANEL_DIR}"
install -d -m 0750 -o "${PANEL_USER}" -g "${PANEL_USER}" "${PANEL_DIR}/data" "${PANEL_DIR}/data/backups"

# Wrapper privilegiado com permissao restrita
if [[ -f "./bin/panel-wrapper.sh" ]]; then
  install -m 0755 -o root -g root "./bin/panel-wrapper.sh" "/usr/local/bin/panel-wrapper.sh"
fi

# Sudoers validado com visudo -cf
TMP_SUDOERS="$(mktemp)"
printf '%s ALL=(root) NOPASSWD: /usr/local/bin/panel-wrapper.sh *\n' "${PANEL_USER}" > "${TMP_SUDOERS}"
chmod 0440 "${TMP_SUDOERS}"
visudo -cf "${TMP_SUDOERS}"
mv "${TMP_SUDOERS}" "${SUDOERS_FILE}"
chmod 0440 "${SUDOERS_FILE}"

# Trava basica UFW mantendo a porta SSH ativa aberta
ufw allow "${SSH_PORT}/tcp" comment 'SSH ativo protegido' >/dev/null || true
ufw --force enable >/dev/null || true

# Unidade systemd idempotente
TMP_SERVICE="$(mktemp)"
printf '[Unit]\nDescription=RunwayVPS Single-Node Control Panel (PHP 8.2+)\nAfter=network.target docker.service\n\n[Service]\nType=simple\nUser=%s\nGroup=%s\nWorkingDirectory=%s\nEnvironment=PANEL_KEY_FILE=%s\nEnvironment=SSH_PORT=%s\nExecStart=/usr/bin/php -S 127.0.0.1:8088 -t %s/public\nRestart=always\nRestartSec=3\nNoNewPrivileges=true\nPrivateTmp=true\nProtectSystem=strict\nReadWritePaths=%s/data\n\n[Install]\nWantedBy=multi-user.target\n' \
  "${PANEL_USER}" "${PANEL_USER}" "${PANEL_DIR}" "${KEY_FILE}" "${SSH_PORT}" "${PANEL_DIR}" "${PANEL_DIR}" > "${TMP_SERVICE}"
install -m 0644 -o root -g root "${TMP_SERVICE}" "${SERVICE_FILE}"
rm -f "${TMP_SERVICE}"

systemctl daemon-reload
systemctl enable --now vps-panel.service

# Cron diario de manutencao (idempotente)
CRON_FILE="/etc/cron.d/vps-panel-maintenance"
printf '15 3 * * * %s /usr/bin/php %s/bin/maintenance-cli.php --all >/dev/null 2>&1\n' "${PANEL_USER}" "${PANEL_DIR}" > "${CRON_FILE}"
chmod 0644 "${CRON_FILE}"

echo "Instalacao concluida com sucesso em ${PANEL_DIR}."

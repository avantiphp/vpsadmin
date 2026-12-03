# Guia de Instalação Single-Node na VPS Linux

Este guia descreve como provisionar o pacote nativo em PHP 8.2+ e Bash (`/deploy`) em uma VPS Linux limpa (**Ubuntu 22.04 LTS**, **Ubuntu 24.04 LTS** ou **Debian 12**).

---

## 1. Pré-requisitos do Servidor

- Acesso `root` ou usuário com `sudo` via SSH.
- Arquitetura `amd64` ou `arm64` com pelo menos **1 GB de RAM**.
- Porta SSH ativa conhecida (padrão `22`, configurável via variável `SSH_PORT`).

---

## 2. O que o `deploy/install.sh` configura

O script `deploy/install.sh` é **idempotente** (pode ser reexecutado com segurança sem duplicar usuários, regras `sudoers`, cron jobs ou serviços `systemd`):

1. Atualiza índices APT e instala `sqlite3`, `ufw`, `php-cli`, `php-sqlite3`, `php-curl`, `php-mbstring`, `php-openssl`, `docker.io` e `docker-compose-plugin`.
2. Habilita o serviço `docker` e garante a existência da rede interna isolada `panel_internal_net` (`--internal`).
3. Cria o usuário de sistema sem privilégios `panel-user` (`nologin`) e o adiciona ao grupo `docker`.
4. Gera a chave mestra AES-256-GCM fora do webroot em `/etc/vps-panel/master.key` com permissão `0640` (`root:panel-user`).
5. Instala `/usr/local/bin/panel-wrapper.sh` (`0755`) e grava `/etc/sudoers.d/panel-wrapper` validando a sintaxe obrigatoriamente via `visudo -cf`.
6. Garante a regra de permissão da porta `SSH_PORT/tcp` no UFW antes de ativar o firewall.
7. Instala e inicia a unidade `systemd` `vps-panel.service` escutando em `127.0.0.1:8088`.
8. Configura a rotina diária de manutenção às `03:15` em `/etc/cron.d/vps-panel-maintenance`.

---

## 3. Link de Instalação e Execução

- **Repositório GitHub:** [https://github.com/avantiphp/vpsadmin](https://github.com/avantiphp/vpsadmin)
- **Link direto do instalador (GitHub):** [https://raw.githubusercontent.com/avantiphp/vpsadmin/main/deploy/install.sh](https://raw.githubusercontent.com/avantiphp/vpsadmin/main/deploy/install.sh)
- **Link direto do instalador (Instância App):** [https://ais-pre-bcegfdn3ibquelz6yypjto-110969285225.us-east1.run.app/install.sh](https://ais-pre-bcegfdn3ibquelz6yypjto-110969285225.us-east1.run.app/install.sh)
- **Link direto do wrapper UFW/Proxy:** [https://ais-pre-bcegfdn3ibquelz6yypjto-110969285225.us-east1.run.app/deploy/bin/panel-wrapper.sh](https://ais-pre-bcegfdn3ibquelz6yypjto-110969285225.us-east1.run.app/deploy/bin/panel-wrapper.sh)

### Instalação Direta do GitHub em Linha Única (`curl`)

```bash
# Instalação direta do GitHub com porta SSH padrão (22)
curl -fsSL https://raw.githubusercontent.com/avantiphp/vpsadmin/main/deploy/install.sh | sudo -E bash

# Ou informando porta SSH customizada
curl -fsSL https://raw.githubusercontent.com/avantiphp/vpsadmin/main/deploy/install.sh | sudo SSH_PORT=2222 bash
```

### Instalação via `git clone` (GitHub)

```bash
# 1. Clone o repositório na VPS
git clone https://github.com/avantiphp/vpsadmin.git /opt/vpsadmin

# 2A. Para rodar o kit nativo PHP + systemd (porta 8088):
cd /opt/vpsadmin/deploy
sudo SSH_PORT=22 bash install.sh

# 2B. Ou para rodar o painel web completo Node.js 22+ + React (porta 3000):
cd /opt/vpsadmin
npm install
npm run build
PANEL_MASTER_KEY="$(openssl rand -base64 32)" npm start
```

### Validação de Integridade

```bash
# Verificar sintaxe dos scripts Shell
bash -n install.sh
bash -n bin/panel-wrapper.sh

# Verificar sintaxe dos arquivos PHP 8.2+
php -l bin/maintenance-cli.php
php -l php/src/Security/EnvCipher.php
php -l php/src/Security/GateService.php

# Conferir serviço systemd e regras sudoers
systemctl status vps-panel.service
sudo visudo -cf /etc/sudoers.d/panel-wrapper
```

---

## 4. Manutenção Agendada (`bin/maintenance-cli.php`)

O utilitário CLI executa dumps compactados e limpeza Docker, registrando cada execução na tabela `audit_logs`:

```bash
# Gerar snapshots (.sql.gz / .rdb) dos bancos ativos e aplicar retenção de 7 dias
php bin/maintenance-cli.php --backup

# Remover containers parados (>24h) e imagens órfãs (dangling)
php bin/maintenance-cli.php --prune

# Executar backup completo e prune em sequência
php bin/maintenance-cli.php --all
```

---

## 5. Trava da Porta SSH (`bin/panel-wrapper.sh`)

Todas as mutações de firewall no host passam pelo wrapper privilegiado:

- `ufw-status`: lista regras numeradas do UFW.
- `ufw-allow <porta> <tcp|udp>`: libera porta validada entre `1` e `65535`.
- `ufw-deny <porta> <tcp|udp>`: rejeita com código de saída `4` se `<porta>` coincidir com `SSH_PORT/tcp`.
- `ufw-delete <porta> <tcp|udp>`: rejeita com código de saída `4` ao tentar remover a regra da porta `SSH_PORT/tcp`.
- `proxy-reload`: recarrega `caddy` ou valida (`nginx -t`) e recarrega `nginx`.

# RunwayVPS — Painel Administrativo Single-Node

Painel de controle single-node para servidores VPS Linux (Ubuntu 22.04/24.04 LTS e Debian 12), focado em baixo consumo de memória, operação direta sobre Docker e segurança operacional por padrão.

---

## Sumário

1. [Link de Instalação na VPS](#link-de-instalação-na-vps)
2. [Arquitetura e Diretórios](#arquitetura-e-diretórios)
3. [Variáveis de Ambiente](#variáveis-de-ambiente)
4. [Execução em Desenvolvimento e Produção](#execução-em-desenvolvimento-e-produção)
5. [Módulos do Painel](#módulos-do-painel)
6. [Segurança, RBAC e Auditoria](#segurança-rbac-e-auditoria)
7. [Documentação Complementar](#documentação-complementar)

---

## Link de Instalação na VPS

- **Repositório GitHub:** [https://github.com/avantiphp/vpsadmin](https://github.com/avantiphp/vpsadmin)
- **Instalador direto do GitHub (`install.sh`):** [https://raw.githubusercontent.com/avantiphp/vpsadmin/main/deploy/install.sh](https://raw.githubusercontent.com/avantiphp/vpsadmin/main/deploy/install.sh)
- **Link alternativo da instância hospedada:** [https://ais-pre-bcegfdn3ibquelz6yypjto-110969285225.us-east1.run.app/install.sh](https://ais-pre-bcegfdn3ibquelz6yypjto-110969285225.us-east1.run.app/install.sh)
- **Arquivo local no repositório:** [`deploy/install.sh`](deploy/install.sh)
- **Guia completo passo a passo:** [`docs/INSTALACAO_VPS.md`](docs/INSTALACAO_VPS.md)

### Instalação rápida via GitHub (`Ubuntu 22.04/24.04 LTS` ou `Debian 12`)

```bash
# Opção 1: Instalador idempotente direto do GitHub (kit nativo PHP + systemd + Docker + UFW)
curl -fsSL https://raw.githubusercontent.com/avantiphp/vpsadmin/main/deploy/install.sh | sudo -E bash

# Para preservar uma porta SSH customizada (diferente da porta 22), defina SSH_PORT:
curl -fsSL https://raw.githubusercontent.com/avantiphp/vpsadmin/main/deploy/install.sh | sudo SSH_PORT=2222 bash
```

```bash
# Opção 2: Clonar o repositório completo do GitHub e rodar o painel web (Node 22+ na porta 3000)
git clone https://github.com/avantiphp/vpsadmin.git /opt/vpsadmin
cd /opt/vpsadmin
npm install
npm run build
PANEL_MASTER_KEY="$(openssl rand -base64 32)" npm start
```

---

## Arquitetura e Diretórios

O projeto combina uma aplicação web completa (Express + SQLite nativo do Node.js + React + Tailwind CSS + `xterm.js`) com o pacote de implantação single-node em PHP 8.2+ e Bash para provisionamento direto na VPS.

```text
.
├── server.ts                  # Servidor Express, rotas /api/* e middleware Vite
├── server/
│   ├── db.ts                  # Esquema SQLite (WAL) sem prefixos e seed inicial UFW/Docker
│   ├── crypto.ts              # EnvCipher (AES-256-GCM), scrypt e tokens timing-safe
│   ├── rbac.ts                # GateService (admin / operator), sessão e proteção CSRF
│   ├── telemetry.ts           # Leitura de CPU, RAM, Swap, Disco, Load Avg e serviços
│   ├── presets.ts             # Geradores Docker Compose e Caddyfile com SSL
│   ├── docker.ts              # Gerenciador Docker (/var/run/docker.sock + catálogo SQLite)
│   ├── console.ts             # Executor de comandos em lista branca para xterm.js
│   └── deployKit.ts           # Leitor confinado dos artefatos de /deploy
├── src/
│   ├── App.tsx                # Layout Runway dark-first e navegação RBAC
│   ├── api.ts                 # Cliente HTTP com token em memória e cabeçalho CSRF
│   ├── types.ts               # Interfaces TypeScript compartilhadas
│   └── components/            # Telas de Telemetria, Apps, Docker, Bancos, UFW, Console, etc.
├── deploy/
│   ├── install.sh             # Instalador idempotente (Ubuntu 22.04/24.04 & Debian 12)
│   ├── bin/
│   │   ├── panel-wrapper.sh   # Wrapper sudoers com trava rígida na porta SSH ativa
│   │   └── maintenance-cli.php# CLI de backup (.sql.gz / .rdb) e prune Docker
│   ├── php/
│   │   ├── database/schema.sql
│   │   └── src/Security/      # EnvCipher.php e GateService.php (PHP 8.2+ PSR-4)
│   └── systemd/
│       └── vps-panel.service  # Serviço systemd executado como panel-user (não-root)
└── docs/
    ├── INSTALACAO_VPS.md      # Guia de instalação single-node na VPS Linux
    └── API_ENDPOINTS.md       # Referência completa das rotas REST e permissões
```

---

## Variáveis de Ambiente

Consulte `.env.example` para a lista oficial de variáveis do servidor:

| Variável | Obrigatória | Descrição |
| :--- | :--- | :--- |
| `PANEL_MASTER_KEY` | Recomendada | Chave mestra server-side usada para derivar a chave AES-256-GCM do `EnvCipher` (arquivos `.env` e senhas de bancos). Se omitida em desenvolvimento, uma chave efêmera é gerada em memória a cada inicialização. |
| `SSH_PORT` | Não (padrão `22`) | Porta SSH ativa protegida pela trava do firewall UFW contra regras `deny` ou exclusão. |
| `APP_URL` | Ambiente | URL pública onde a instância está hospedada. |

---

## Execução em Desenvolvimento e Produção

### Pré-requisitos
- Node.js 22+ (utiliza `node:sqlite` nativo com `DatabaseSync`)
- Docker Engine opcional para execução direta via `/var/run/docker.sock` (caso ausente, o painel opera em catálogo local sincronizado no SQLite)

### Comandos

```bash
# Instalar dependências
npm install

# Iniciar servidor de desenvolvimento (Express + Vite na porta 3000)
npm run dev

# Verificar tipagem TypeScript
npm run lint

# Gerar build de produção e iniciar
npm run build
npm run start
```

No primeiro acesso sem usuários cadastrados na tabela `users`, o painel exibe o formulário de **Configuração Inicial do Administrador** (`POST /api/auth/setup`).

---

## Módulos do Painel

1. **Telemetria (`TelemetryView`)**: Coleta CPU (%), RAM (MB/%), Swap (MB/%), Disco raiz (GB/%) e Load Average (1m/5m/15m) com polling a cada 4 segundos, gráfico histórico de 24h (`metric_samples`), alertas visuais quando RAM ou disco atingem `>= 80%`, estado de serviços core (`docker`, `caddy`/`nginx`, `ufw`) e exportação de diagnóstico em JSON.
2. **Aplicações (`AppsView`)**: Wizard em 3 etapas suportando `compose`, `proxy` e `static_php`, com 4 presets (`php-frankenphp`, `node-api`, `python-asgi`, `queue-worker`), geração de Caddyfile com TLS automático e cofre `.env` criptografado em repouso (AES-256-GCM) com revelação auditada.
3. **Gerenciador Docker (`DockerManagerView`)**: Gestão unificada de **Containers** (`start`, `pause`, `unpause`, `stop`, `restart`, `rm`, criação avulsa, `inspect` com segredos mascarados e logs), **Imagens** (`pull`, atalho **Criar Container** direto da imagem, `prune` e remoção), **Redes** (com proteção à rede isolada `panel_internal_net`) e **Volumes**.
4. **Bancos Docker (`DatabasesView`)**: Provisionamento em 1 clique de **PostgreSQL 16**, **MySQL 8.4** e **Redis 7.4** anexados exclusivamente à rede `panel_internal_net`, com volume persistente, senha aleatória criptografada e snippet Compose.
5. **Firewall UFW e Chaves SSH (`SecurityView`)**: Gestão de regras `allow`/`deny` com trava que impede bloquear ou remover a porta SSH ativa (`SSH_PORT`), além de cadastro de chaves públicas SSH com cálculo de fingerprint SHA256 e revogação confirmada.
6. **Logs (`LogsView`)**: Visualizador unificado de `syslog`, `auth` e eventos de containers com filtro textual e classificação de severidade.
7. **Console Web (`WebConsoleView`)**: Terminal `xterm.js` protegido por reautenticação de senha (validade de 15 minutos) e lista branca estrita de comandos diagnósticos sem invocação de shell arbitrário.
8. **Manutenção & Deploy (`MaintenanceDeployView`)**: Execução de `--backup`, `--prune` e `--all` com dumps `.sql.gz`/`.rdb` e retenção de 7 dias, além de inspetor dos scripts em `/deploy`.
9. **Usuários & Auditoria (`UsersAuditView`)**: Cadastro e controle de contas `admin`/`operator` e trilha imutável `audit_logs`.

Todas as ações destrutivas de exclusão ou revogação exigem confirmação explícita via modal (`ConfirmModal`).

---

## Segurança, RBAC e Auditoria

### Perfis (`GateService`)

| Permissão | `admin` | `operator` |
| :--- | :---: | :---: |
| `telemetry.view`, `logs.view`, `app.save`, `container.control`, `maintenance.run` | Sim | Sim |
| `docker.manage`, `databases.manage`, `databases.reveal`, `app.env.reveal` | Sim | Não (`403`) |
| `firewall.manage`, `ssh.manage`, `users.manage`, `diagnostic.export`, `console.exec` | Sim | Não (`403`) |

### Controles Técnicos
- **Senhas:** Hash `scrypt` com salt aleatório de 16 bytes e comparação em tempo constante (`crypto.timingSafeEqual`).
- **Sessão e CSRF:** Tokens aleatórios persistidos via hash SHA-256 em `sessions`; todas as mutações (`POST`, `PUT`, `PATCH`, `DELETE`) exigem cabeçalho `X-CSRF-Token` válido e verificação de `Origin`/`Host`.
- **SQLite e Subprocessos:** Todas as queries usam prepared statements parametrizados; comandos do sistema (`docker`, `ufw`, diagnósticos) utilizam `execFile` com `shell: false` e validação estrita de argumentos.

---

## Documentação Complementar

- [Guia de Instalação na VPS Linux (`docs/INSTALACAO_VPS.md`)](docs/INSTALACAO_VPS.md)
- [Referência da API REST (`docs/API_ENDPOINTS.md`)](docs/API_ENDPOINTS.md)

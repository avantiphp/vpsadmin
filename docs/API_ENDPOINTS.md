# Referência da API REST (`/api/*`)

Todas as rotas abaixo (exceto `/api/auth/status`, `/api/auth/setup` e `/api/auth/login`) exigem sessão autenticada (`Authorization: Bearer` ou cookie `panel_session`).  
Todas as mutações (`POST`, `PUT`, `PATCH`, `DELETE`) exigem o cabeçalho `X-CSRF-Token` correspondente à sessão ativa.

---

## 1. Autenticação e Sessão

| Método | Rota | Permissão | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/status` | Pública | Retorna `needsSetup`, estado da sessão, permissões do usuário e porta SSH ativa. |
| `POST` | `/api/auth/setup` | Bootstrap | Cria o primeiro usuário `admin` (bloqueado com `409` após existir 1 usuário). |
| `POST` | `/api/auth/login` | Pública | Autentica usuário via `scrypt`, cria sessão SQLite e retorna token + `csrfToken`. |
| `POST` | `/api/auth/logout` | Autenticada | Encerra a sessão atual no SQLite e limpa o cookie. |

---

## 2. Telemetria e Diagnóstico

| Método | Rota | Permissão | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/telemetry` | `telemetry.view` | Coleta métricas reais do host, estado de serviços core e histórico 24h (`metric_samples`). |
| `GET` | `/api/diagnostics/export` | `diagnostic.export` | Baixa pacote diagnóstico JSON sem segredos em texto claro. |

---

## 3. Aplicações, Proxy/SSL e Cofre `.env`

| Método | Rota | Permissão | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/apps` | `telemetry.view` | Lista aplicações cadastradas (nunca retorna `.env` descriptografado). |
| `POST` | `/api/apps/preview` | `app.save` | Gera prévia do `Caddyfile` e `docker-compose.yml` para o wizard. |
| `POST` | `/api/apps` | `app.save` | Publica aplicação e criptografa `.env` com `AES-256-GCM`. |
| `POST` | `/api/apps/:id/action` | `container.control` | Executa `start`, `stop`, `restart` ou `delete` na aplicação. |
| `POST` | `/api/apps/:id/env/reveal` | `app.env.reveal` | Descriptografa `.env` da aplicação e grava evento em `audit_logs`. |
| `PUT` | `/api/apps/:id/env` | `app.save` | Atualiza e recriptografa `.env` com `AES-256-GCM`. |

---

## 4. Gerenciador Docker

| Método | Rota | Permissão | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/docker/overview` | `telemetry.view` | Lista contêineres, imagens, redes e volumes do nó. |
| `GET` | `/api/docker/containers/:name/inspect` | `telemetry.view` | Retorna JSON de inspeção (variáveis de ambiente mascaradas) e logs recentes. |
| `POST` | `/api/docker/containers` | `docker.manage` | Inicia contêiner avulso com limites de memória, rede e política de reinício. |
| `POST` | `/api/docker/containers/:name/action` | `container.control` (`delete`: `docker.manage`) | Executa `start`, `stop`, `restart`, `pause`, `unpause` ou `delete`. |
| `POST` | `/api/docker/images/pull` | `docker.manage` | Baixa/registra imagem OCI validada. |
| `POST` | `/api/docker/images/prune` | `docker.manage` | Remove imagens não vinculadas a contêineres. |
| `DELETE` | `/api/docker/images/:id` | `docker.manage` | Remove imagem específica se não estiver em uso. |
| `POST` | `/api/docker/networks` | `docker.manage` | Cria rede bridge (com suporte a `--internal`). |
| `DELETE` | `/api/docker/networks/:name` | `docker.manage` | Remove rede customizada (bloqueia `panel_internal_net` e redes em uso). |
| `POST` | `/api/docker/volumes` | `docker.manage` | Cria volume local persistente. |
| `DELETE` | `/api/docker/volumes/:name` | `docker.manage` | Remove volume não anexado a bancos/contêineres. |

---

## 5. Bancos Docker, Firewall UFW e Chaves SSH

| Método | Rota | Permissão | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/databases` | `telemetry.view` | Lista bancos provisionados na `panel_internal_net` + snippet Compose. |
| `POST` | `/api/databases` | `databases.manage` | Provisiona PostgreSQL, MySQL ou Redis com senha aleatória criptografada. |
| `POST` | `/api/databases/:id/reveal` | `databases.reveal` | Descriptografa senha e connection string e registra em `audit_logs`. |
| `POST` | `/api/databases/:id/action` | `databases.manage` | Executa `start`, `stop` ou `delete` no banco. |
| `GET` | `/api/firewall` | `telemetry.view` | Lista regras UFW e porta SSH protegida. |
| `POST` | `/api/firewall` | `firewall.manage` | Cria regra `allow`/`deny` (retorna `409` ao tentar negar a porta SSH ativa). |
| `DELETE` | `/api/firewall/:id` | `firewall.manage` | Remove regra (retorna `409` para a regra protegida da porta SSH ativa). |
| `GET` | `/api/ssh-keys` | `ssh.manage` | Lista chaves SSH cadastradas e fingerprints SHA256. |
| `POST` | `/api/ssh-keys` | `ssh.manage` | Valida e cadastra chave pública (`ssh-ed25519`, `ssh-rsa`, `ecdsa-sha2-*`). |
| `DELETE` | `/api/ssh-keys/:id` | `ssh.manage` | Revoga chave SSH cadastrada. |

---

## 6. Logs, Console Web, Manutenção e Auditoria

| Método | Rota | Permissão | Descrição |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/logs` | `logs.view` | Consulta registros de `syslog`, `auth` e `docker` com filtro `q`. |
| `GET` | `/api/console/status` | `console.exec` | Verifica janela de reautenticação (15 min) e lista comandos permitidos. |
| `POST` | `/api/console/reauth` | `console.exec` | Valida senha atual e libera o console `xterm.js` por 15 minutos. |
| `POST` | `/api/console/exec` | `console.exec` | Executa comando pertencente exclusivamente à lista branca auditada. |
| `GET` | `/api/maintenance` | `maintenance.run` | Lista backups em `data/backups/` e execuções recentes. |
| `POST` | `/api/maintenance/run` | `maintenance.run` | Executa `backup`, `prune` ou `all` e registra em `audit_logs`. |
| `GET` | `/api/deploy-kit` | `telemetry.view` | Lista os artefatos de `/deploy` com verificação estrita de caminho. |
| `GET` | `/api/users` | `users.manage` | Lista usuários RBAC (sem `password_hash`). |
| `POST` | `/api/users` | `users.manage` | Cria novo usuário `admin` ou `operator`. |
| `PATCH` | `/api/users/:id` | `users.manage` | Ativa/desativa usuário ou altera perfil RBAC. |
| `GET` | `/api/audit` | `telemetry.view` | Retorna os últimos 100 eventos de `audit_logs`. |

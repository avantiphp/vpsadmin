import React, { useState } from 'react';
import { BookOpen, Check, Copy, ExternalLink, Lock, Server, ShieldCheck, Terminal } from 'lucide-react';

type DocTab = 'overview' | 'security' | 'vps' | 'api';

export const DocsView: React.FC = () => {
  const [tab, setTab] = useState<DocTab>('overview');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://ais-pre-bcegfdn3ibquelz6yypjto-110969285225.us-east1.run.app';
  const repoUrl = 'https://github.com/avantiphp/vpsadmin';
  const githubInstallUrl = 'https://raw.githubusercontent.com/avantiphp/vpsadmin/main/deploy/install.sh';
  const githubInstallCmd = `curl -fsSL ${githubInstallUrl} | sudo -E bash`;
  const installUrl = `${origin}/install.sh`;
  const installCmd = `curl -fsSL ${installUrl} | sudo -E bash`;

  function copyValue(key: string, value: string) {
    navigator.clipboard?.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#10141C] border border-[#1F2735] rounded-lg">
          {(
            [
              { id: 'overview', label: 'Visão Geral & Módulos' },
              { id: 'security', label: 'RBAC & Segurança' },
              { id: 'vps', label: 'Instalação na VPS' },
              { id: 'api', label: 'Referência API' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id ? 'bg-[#1B2332] text-white' : 'text-[#8A94A6] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="text-xs font-mono text-[#64748B]">
          README.md · docs/INSTALACAO_VPS.md · docs/API_ENDPOINTS.md
        </div>
      </div>

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
              <BookOpen className="w-4 h-4 text-[#3B82F6]" />
              Arquitetura Single-Node RunwayVPS
            </div>
            <p className="text-sm text-[#CBD5E1] leading-relaxed">
              Painel administrativo enxuto projetado para operar diretamente em uma única VPS Linux (Ubuntu 22.04/24.04 LTS ou Debian 12) com baixo consumo de memória, persistência SQLite em modo WAL e isolamento de aplicações e bancos na rede interna <code className="text-[#6EE7B7]">panel_internal_net</code>.
            </p>
            <div className="pt-2 border-t border-[#1F2735] flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[#94A3B8]">
                  GitHub oficial:{' '}
                  <a
                    href={repoUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[#38BDF8] hover:underline inline-flex items-center gap-1"
                  >
                    {repoUrl}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue('overview-gh-cmd', githubInstallCmd)}
                  className="px-3 py-1.5 rounded-lg bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] text-xs text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'overview-gh-cmd' ? (
                    <Check className="w-3.5 h-3.5 text-[#10B981]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  Copiar comando GitHub
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[#94A3B8]">
                  Espelho direto do painel:{' '}
                  <a
                    href="/install.sh"
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[#6EE7B7] hover:underline inline-flex items-center gap-1"
                  >
                    {installUrl}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <button
                  type="button"
                  onClick={() => copyValue('overview-cmd', installCmd)}
                  className="px-3 py-1.5 rounded-lg bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] text-xs text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {copiedKey === 'overview-cmd' ? (
                    <Check className="w-3.5 h-3.5 text-[#10B981]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  Copiar comando espelho
                </button>
              </div>
            </div>
          </div>

          <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1F2735] text-sm font-semibold text-white">
              Guia dos Módulos
            </div>
            <div className="divide-y divide-[#18202C] text-sm">
              {[
                {
                  name: 'Telemetria',
                  desc: 'Leitura em polling de 4s de CPU, RAM, Swap, Disco e Load Average, histórico 24h em SQLite, alertas >= 80%, status de serviços core e exportação JSON.',
                },
                {
                  name: 'Aplicações',
                  desc: 'Wizard em 3 etapas para compose, proxy e static_php com presets (php-frankenphp, node-api, python-asgi, queue-worker), Caddyfile SSL e cofre .env AES-256-GCM.',
                },
                {
                  name: 'Gerenciador Docker',
                  desc: 'Gestão de Contêineres (start/pause/stop/restart/inspect/logs), Imagens (pull, atalho Criar Container, prune), Redes e Volumes com confirmação em ações destrutivas.',
                },
                {
                  name: 'Bancos Docker',
                  desc: 'Provisionamento em 1 clique de PostgreSQL 16, MySQL 8.4 e Redis 7.4 na rede panel_internal_net com senha aleatória criptografada e volume persistente.',
                },
                {
                  name: 'Firewall UFW & Chaves SSH',
                  desc: 'Regras allow/deny com trava rígida impedindo bloqueio ou remoção da porta SSH ativa; cadastro e revogação de chaves públicas com fingerprint SHA256.',
                },
                {
                  name: 'Console Web (xterm.js)',
                  desc: 'Reautenticação de senha válida por 15 minutos e execução estrita por lista branca de comandos diagnósticos sem invocação de shell arbitrário.',
                },
                {
                  name: 'Manutenção & Deploy',
                  desc: 'Execução de --backup, --prune e --all com retenção de 7 dias e acesso completo aos scripts PHP 8.2+ e Bash do diretório /deploy.',
                },
              ].map((m) => (
                <div key={m.name} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-6">
                  <span className="font-medium text-white sm:w-48 shrink-0">{m.name}</span>
                  <span className="text-xs text-[#94A3B8] leading-relaxed">{m.desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="space-y-4">
          <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
              <ShieldCheck className="w-4 h-4 text-[#10B981]" />
              Controles de Segurança e Variáveis
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-[#94A3B8] leading-relaxed">
              <div className="p-4 rounded-lg bg-[#090B0F] border border-[#1F2735] space-y-1.5">
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#3B82F6]" />
                  Criptografia e Senhas
                </div>
                <p>
                  Arquivos <code className="text-[#CBD5E1]">.env</code> e credenciais de bancos utilizam <code className="text-[#CBD5E1]">AES-256-GCM</code> derivado de <code className="text-[#CBD5E1]">PANEL_MASTER_KEY</code>. Senhas de usuários utilizam <code className="text-[#CBD5E1]">scrypt</code> com salt aleatório de 16 bytes.
                </p>
              </div>
              <div className="p-4 rounded-lg bg-[#090B0F] border border-[#1F2735] space-y-1.5">
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-[#38BDF8]" />
                  CSRF, SQLite e Subprocessos
                </div>
                <p>
                  Todas as mutações exigem cabeçalho <code className="text-[#CBD5E1]">X-CSRF-Token</code> verificado em tempo constante. Consultas SQLite usam prepared statements e chamadas ao Docker usam <code className="text-[#CBD5E1]">execFile</code> sem shell.
                </p>
              </div>
            </div>
          </div>

          <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1F2735] text-sm font-semibold text-white">
              Matriz de Permissões RBAC (GateService)
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1F2735] text-[#64748B]">
                  <th className="py-3 px-6 font-medium">Permissão / Recurso</th>
                  <th className="py-3 px-6 font-medium">admin</th>
                  <th className="py-3 px-6 font-medium">operator</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18202C] font-mono">
                {[
                  { perm: 'telemetry.view · logs.view · app.save · container.control · maintenance.run', admin: 'Permitido', op: 'Permitido' },
                  { perm: 'docker.manage (criar/excluir container, pull/prune imagens, redes, volumes)', admin: 'Permitido', op: '403 Negado' },
                  { perm: 'databases.manage · databases.reveal · app.env.reveal', admin: 'Permitido', op: '403 Negado' },
                  { perm: 'firewall.manage · ssh.manage · users.manage · diagnostic.export · console.exec', admin: 'Permitido', op: '403 Negado' },
                ].map((row) => (
                  <tr key={row.perm}>
                    <td className="py-3 px-6 text-[#CBD5E1]">{row.perm}</td>
                    <td className="py-3 px-6 text-[#10B981]">{row.admin}</td>
                    <td className={`py-3 px-6 ${row.op === 'Permitido' ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                      {row.op}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'vps' && (
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
              <Terminal className="w-4 h-4 text-[#3B82F6]" />
              Provisionamento em Ubuntu 22.04/24.04 LTS ou Debian 12
            </div>
            <div className="flex items-center gap-2">
              <a
                href="/install.sh"
                download="install.sh"
                className="px-3 py-1.5 rounded-lg bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] text-xs font-medium text-[#38BDF8] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                Baixar install.sh
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                onClick={() => copyValue('vps-cmd', githubInstallCmd)}
                className="px-3 py-1.5 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {copiedKey === 'vps-cmd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                Copiar comando GitHub
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-[#090B0F] border border-[#1F2735] space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#94A3B8]">Repositório GitHub:</span>
              <a
                href={repoUrl}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-[#38BDF8] hover:underline break-all"
              >
                {repoUrl}
              </a>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#94A3B8]">Instalador direto (GitHub):</span>
              <a
                href={githubInstallUrl}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-[#38BDF8] hover:underline break-all"
              >
                {githubInstallUrl}
              </a>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#94A3B8]">Espelho local (/install.sh):</span>
              <a
                href="/install.sh"
                target="_blank"
                rel="noreferrer"
                className="font-mono text-[#6EE7B7] hover:underline break-all"
              >
                {installUrl}
              </a>
            </div>
          </div>

          <p className="text-xs text-[#94A3B8] leading-relaxed">
            O instalador <code className="text-[#CBD5E1]">deploy/install.sh</code> é idempotente: instala dependências PHP 8.2+ e Docker, cria o usuário não privilegiado <code className="text-[#CBD5E1]">panel-user</code>, valida <code className="text-[#CBD5E1]">/etc/sudoers.d/panel-wrapper</code> via <code className="text-[#CBD5E1]">visudo -cf</code>, ativa a trava SSH no UFW e registra a unidade <code className="text-[#CBD5E1]">vps-panel.service</code>.
          </p>
          <pre className="p-4 rounded-lg bg-[#090B0F] border border-[#1F2735] font-mono text-xs text-[#6EE7B7] overflow-x-auto">
{`# Instalação remota direta do GitHub (Ubuntu 22.04/24.04 LTS ou Debian 12)
${githubInstallCmd}

# Ou informando porta SSH customizada (ex: 2222)
curl -fsSL ${githubInstallUrl} | sudo SSH_PORT=2222 bash

# Ou clonando o repositório completo para rodar o painel Node.js (porta 3000)
git clone ${repoUrl}.git /opt/vpsadmin
cd /opt/vpsadmin && npm install && npm run build
PANEL_MASTER_KEY="$(openssl rand -base64 32)" npm start

# Validação de sintaxe dos artefatos
bash -n deploy/install.sh
bash -n deploy/bin/panel-wrapper.sh
php -l deploy/bin/maintenance-cli.php`}
          </pre>
        </div>
      )}

      {tab === 'api' && (
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1F2735] text-sm font-semibold text-white">
            Principais Endpoints REST (<code className="text-xs text-[#94A3B8]">docs/API_ENDPOINTS.md</code>)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1F2735] text-[#64748B]">
                  <th className="py-3 px-6 font-medium">Rota</th>
                  <th className="py-3 px-6 font-medium">Permissão</th>
                  <th className="py-3 px-6 font-medium">Função</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18202C]">
                {[
                  { route: 'GET / POST /api/auth/{status,setup,login,logout}', perm: 'Pública / Sessão', desc: 'Setup inicial admin, login scrypt, sessão SQLite e emissão CSRF.' },
                  { route: 'GET /api/telemetry · /api/diagnostics/export', perm: 'telemetry.view / diagnostic.export', desc: 'Métricas do host Linux, serviços core e exportação JSON.' },
                  { route: 'GET / POST / PUT /api/apps/*', perm: 'app.save · container.control · app.env.reveal', desc: 'Wizard Compose/Proxy/SSL e cofre .env AES-256-GCM.' },
                  { route: 'GET / POST / DELETE /api/docker/*', perm: 'container.control · docker.manage', desc: 'Contêineres, inspect, imagens, redes e volumes Docker.' },
                  { route: 'GET / POST /api/databases/*', perm: 'databases.manage · databases.reveal', desc: 'PostgreSQL, MySQL e Redis isolados em panel_internal_net.' },
                  { route: 'GET / POST / DELETE /api/firewall · /api/ssh-keys', perm: 'firewall.manage · ssh.manage', desc: 'Regras UFW com trava SSH e chaves públicas SHA256.' },
                  { route: 'GET / POST /api/console/{status,reauth,exec}', perm: 'console.exec', desc: 'Terminal xterm.js com reauth 15m e comandos em lista branca.' },
                  { route: 'GET / POST /api/maintenance/run · /api/users · /api/audit', perm: 'maintenance.run · users.manage', desc: 'Backups .sql.gz/.rdb, prune, usuários RBAC e audit_logs.' },
                ].map((item) => (
                  <tr key={item.route} className="hover:bg-[#141A24]">
                    <td className="py-3 px-6 font-mono text-white whitespace-nowrap">{item.route}</td>
                    <td className="py-3 px-6 font-mono text-[#38BDF8] whitespace-nowrap">{item.perm}</td>
                    <td className="py-3 px-6 text-[#94A3B8]">{item.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

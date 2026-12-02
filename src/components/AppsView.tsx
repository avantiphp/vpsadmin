import React, { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Play, Plus, RotateCw, Square, Trash2, X } from 'lucide-react';
import { apiRequest } from '../api';
import type { ComposePreset, DeployMode, PanelApp } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface AppsViewProps {
  canRevealEnv: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const PRESETS: Array<{ id: ComposePreset; label: string; desc: string; defaultPort: number }> = [
  { id: 'php-frankenphp', label: 'PHP / FrankenPHP', desc: 'Worker PHP 8.3 leve com Caddy embarcado', defaultPort: 8080 },
  { id: 'node-api', label: 'Node.js API', desc: 'Runtime Node 22 Alpine conectado à rede interna', defaultPort: 3001 },
  { id: 'python-asgi', label: 'Python ASGI', desc: 'Uvicorn/FastAPI com 2 workers gerenciados', defaultPort: 8000 },
  { id: 'queue-worker', label: 'Queue Worker', desc: 'Processador em background sem exposição HTTP', defaultPort: 9000 },
];

export const AppsView: React.FC<AppsViewProps> = ({ canRevealEnv, onNotify }) => {
  const [apps, setApps] = useState<PanelApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  // Wizard state
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [deployMode, setDeployMode] = useState<DeployMode>('compose');
  const [preset, setPreset] = useState<ComposePreset>('node-api');
  const [internalPort, setInternalPort] = useState(3001);
  const [sslEnabled, setSslEnabled] = useState(true);
  const [envPlaintext, setEnvPlaintext] = useState('APP_ENV=production\nPORT=3001');
  const [proxyPreview, setProxyPreview] = useState('');
  const [composePreview, setComposePreview] = useState('');
  const [saving, setSaving] = useState(false);

  // .env drawer modal
  const [envModalApp, setEnvModalApp] = useState<PanelApp | null>(null);
  const [revealedEnv, setRevealedEnv] = useState<string>('');
  const [envVisible, setEnvVisible] = useState(false);
  const [loadingEnv, setLoadingEnv] = useState(false);

  // Config viewer modal
  const [configApp, setConfigApp] = useState<PanelApp | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PanelApp | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadApps = useCallback(async () => {
    try {
      const data = await apiRequest<{ apps: PanelApp[] }>('/api/apps');
      setApps(data.apps);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao listar aplicações.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadApps();
  }, [loadApps]);

  async function refreshPreview() {
    try {
      const data = await apiRequest<{ proxyConfig: string; composeYaml: string }>('/api/apps/preview', {
        method: 'POST',
        body: { name: name || 'minha-app', domain: domain || 'app.seudominio.com', deployMode, preset, internalPort, sslEnabled },
      });
      setProxyPreview(data.proxyConfig);
      setComposePreview(data.composeYaml);
    } catch {
      // Ignore preview generation failure before validation
    }
  }

  async function handleNextStep() {
    if (step === 1) {
      await refreshPreview();
      setStep(2);
    } else if (step === 2) {
      await refreshPreview();
      setStep(3);
    }
  }

  async function handleCreateApp(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/api/apps', {
        method: 'POST',
        body: {
          name,
          domain,
          deployMode,
          preset,
          internalPort,
          sslEnabled,
          envPlaintext,
          proxyConfig: proxyPreview,
          composeYaml: composePreview,
        },
      });
      onNotify(`Aplicação "${name}" publicada com .env criptografado (AES-256-GCM).`);
      setWizardOpen(false);
      setStep(1);
      setName('');
      setDomain('');
      await loadApps();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao salvar aplicação.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleContainerAction(app: PanelApp, action: 'start' | 'stop' | 'restart' | 'delete') {
    try {
      await apiRequest(`/api/apps/${app.id}/action`, {
        method: 'POST',
        body: { action },
      });
      onNotify(
        action === 'delete'
          ? `Aplicação "${app.name}" removida.`
          : `Ação "${action}" executada em "${app.name}".`
      );
      await loadApps();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao controlar container.', 'error');
    }
  }

  async function openEnvModal(app: PanelApp) {
    setEnvModalApp(app);
    setRevealedEnv('');
    setEnvVisible(false);
  }

  async function handleRevealEnv() {
    if (!envModalApp) return;
    setLoadingEnv(true);
    try {
      const data = await apiRequest<{ envPlaintext: string }>(`/api/apps/${envModalApp.id}/env/reveal`, {
        method: 'POST',
      });
      setRevealedEnv(data.envPlaintext);
      setEnvVisible(true);
      onNotify('Segredos .env descriptografados e evento registrado em auditoria.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Permissão negada para revelar .env.', 'error');
    } finally {
      setLoadingEnv(false);
    }
  }

  async function handleSaveEnv(e: React.FormEvent) {
    e.preventDefault();
    if (!envModalApp) return;
    try {
      await apiRequest(`/api/apps/${envModalApp.id}/env`, {
        method: 'PUT',
        body: { envPlaintext: revealedEnv },
      });
      onNotify(`Arquivo .env de "${envModalApp.name}" recriptografado com AES-256-GCM.`);
      setEnvModalApp(null);
      await loadApps();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar .env.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-[#94A3B8]">
            Publicação via Docker Compose, Proxy Reverso Caddy/SSL e cofre <code className="text-[#E6EDF5]">.env</code> em AES-256-GCM.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setStep(1);
            setWizardOpen(true);
          }}
          className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Nova Aplicação
        </button>
      </div>

      {/* Apps Table */}
      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#64748B]">Carregando catálogo de aplicações...</div>
        ) : apps.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-[#94A3B8]">Nenhuma aplicação implantada neste nó VPS.</p>
            <button
              type="button"
              onClick={() => {
                setStep(1);
                setWizardOpen(true);
              }}
              className="px-4 py-2 rounded-lg bg-[#161D29] border border-[#263144] hover:border-[#3B82F6] text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Implantar Primeira Aplicação
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                  <th className="py-3 px-6 font-medium">Aplicação</th>
                  <th className="py-3 px-6 font-medium">Domínio / SSL</th>
                  <th className="py-3 px-6 font-medium">Modo · Preset</th>
                  <th className="py-3 px-6 font-medium">Porta</th>
                  <th className="py-3 px-6 font-medium">Estado</th>
                  <th className="py-3 px-6 font-medium text-right">Operações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18202C] text-sm">
                {apps.map((app) => (
                  <tr key={app.id} className="hover:bg-[#141A24] transition-colors">
                    <td className="py-3.5 px-6 font-medium text-white whitespace-nowrap">{app.name}</td>
                    <td className="py-3.5 px-6 font-mono text-xs text-[#CBD5E1] whitespace-nowrap">
                      {app.domain}{' '}
                      <span className="text-[#64748B]">· {app.sslEnabled ? 'TLS Auto' : 'HTTP'}</span>
                    </td>
                    <td className="py-3.5 px-6 text-xs text-[#94A3B8] whitespace-nowrap">
                      {app.deployMode} · {app.preset}
                    </td>
                    <td className="py-3.5 px-6 font-mono tabular-nums text-xs text-[#CBD5E1]">
                      127.0.0.1:{app.internalPort}
                    </td>
                    <td className="py-3.5 px-6 font-mono text-xs whitespace-nowrap">
                      {app.status === 'running' ? (
                        <span className="text-[#10B981]">Em execução</span>
                      ) : (
                        <span className="text-[#94A3B8]">Parado</span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfigApp(app)}
                          className="px-2.5 py-1 rounded bg-[#161D29] hover:bg-[#1E2738] text-xs text-[#CBD5E1] transition-colors cursor-pointer"
                        >
                          Manifestos
                        </button>
                        <button
                          type="button"
                          onClick={() => openEnvModal(app)}
                          className="px-2.5 py-1 rounded bg-[#161D29] hover:bg-[#1E2738] text-xs text-[#CBD5E1] transition-colors inline-flex items-center gap-1 cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3 text-[#3B82F6]" />
                          .env
                        </button>
                        {app.status === 'running' ? (
                          <button
                            type="button"
                            onClick={() => handleContainerAction(app, 'stop')}
                            title="Parar container"
                            className="p-1.5 rounded bg-[#161D29] hover:bg-[#1E2738] text-[#F59E0B] transition-colors cursor-pointer"
                          >
                            <Square className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleContainerAction(app, 'start')}
                            title="Iniciar container"
                            className="p-1.5 rounded bg-[#161D29] hover:bg-[#1E2738] text-[#10B981] transition-colors cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleContainerAction(app, 'restart')}
                          title="Reiniciar container"
                          className="p-1.5 rounded bg-[#161D29] hover:bg-[#1E2738] text-[#CBD5E1] transition-colors cursor-pointer"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(app)}
                          title="Remover aplicação"
                          className="p-1.5 rounded bg-[#161D29] hover:bg-[#EF4444]/20 text-[#EF4444] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 3-Step Deploy Wizard Modal */}
      {wizardOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-[#10141C] border border-[#242E3F] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1F2735] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">Wizard de Implantação</h3>
                <p className="text-xs text-[#8A94A6]">
                  Etapa {step} de 3 · {step === 1 ? 'Identidade e Preset' : step === 2 ? 'Segredos .env e Manifestos' : 'Revisão Final'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWizardOpen(false)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#18202C] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateApp} className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
              {step === 1 && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                        Slug da Aplicação
                      </label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="api-pagamentos"
                        className="w-full px-3.5 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-sm text-white focus:outline-none focus:border-[#3B82F6]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                        Domínio FQDN
                      </label>
                      <input
                        type="text"
                        required
                        value={domain}
                        onChange={(e) => setDomain(e.target.value)}
                        placeholder="api.seudominio.com"
                        className="w-full px-3.5 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-sm text-white focus:outline-none focus:border-[#3B82F6]"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-[#94A3B8] mb-2">Modo de Publicação</span>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'compose', label: 'Docker Compose' },
                          { id: 'proxy', label: 'Proxy Reverso' },
                          { id: 'static_php', label: 'Static / PHP' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setDeployMode(m.id)}
                          className={`px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                            deployMode === m.id
                              ? 'bg-[#3B82F6]/15 border-[#3B82F6] text-white'
                              : 'bg-[#090B0F] border-[#1F2735] text-[#94A3B8] hover:text-white'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {deployMode === 'compose' && (
                    <div>
                      <span className="block text-xs font-medium text-[#94A3B8] mb-2">
                        Preset Compose (rede <code className="text-[#CBD5E1]">panel_internal_net</code>)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {PRESETS.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setPreset(p.id);
                              setInternalPort(p.defaultPort);
                            }}
                            className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                              preset === p.id
                                ? 'bg-[#3B82F6]/15 border-[#3B82F6]'
                                : 'bg-[#090B0F] border-[#1F2735] hover:border-[#334155]'
                            }`}
                          >
                            <div className="text-xs font-semibold text-white">{p.label}</div>
                            <div className="text-xs text-[#8A94A6] mt-0.5">{p.desc}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div>
                      <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                        Porta Interna (127.0.0.1)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={65535}
                        value={internalPort}
                        onChange={(e) => setInternalPort(Number(e.target.value))}
                        className="w-full px-3.5 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-sm font-mono tabular-nums text-white focus:outline-none focus:border-[#3B82F6]"
                      />
                    </div>
                    <label className="flex items-center gap-2.5 pt-5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={sslEnabled}
                        onChange={(e) => setSslEnabled(e.target.checked)}
                        className="w-4 h-4 accent-[#3B82F6]"
                      />
                      <span className="text-sm text-[#CBD5E1]">Habilitar SSL automático (TLS/ACME)</span>
                    </label>
                  </div>
                </>
              )}

              {step === 2 && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                      Variáveis de Ambiente <code className="text-[#E6EDF5]">.env</code> (criptografadas com AES-256-GCM)
                    </label>
                    <textarea
                      rows={5}
                      value={envPlaintext}
                      onChange={(e) => setEnvPlaintext(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-[#E6EDF5] focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                      Configuração de Proxy Reverso Gerada (Caddyfile)
                    </label>
                    <textarea
                      rows={6}
                      value={proxyPreview}
                      onChange={(e) => setProxyPreview(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-[#93C5FD] focus:outline-none focus:border-[#3B82F6]"
                    />
                  </div>

                  {deployMode === 'compose' && (
                    <div>
                      <label className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                        docker-compose.yml (Rede <code className="text-[#CBD5E1]">panel_internal_net</code>)
                      </label>
                      <textarea
                        rows={8}
                        value={composePreview}
                        onChange={(e) => setComposePreview(e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-[#6EE7B7] focus:outline-none focus:border-[#3B82F6]"
                      />
                    </div>
                  )}
                </>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <div className="bg-[#090B0F] border border-[#1F2735] rounded-lg p-4 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#8A94A6]">Aplicação</span>
                      <span className="font-mono text-white">{name || '(não informado)'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8A94A6]">Domínio</span>
                      <span className="font-mono text-white">{domain || '(não informado)'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8A94A6]">Modo / Preset</span>
                      <span className="font-mono text-white">
                        {deployMode} · {preset}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8A94A6]">Proxy & SSL</span>
                      <span className="font-mono text-white">
                        127.0.0.1:{internalPort} · {sslEnabled ? 'TLS Automático' : 'Somente HTTP'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8A94A6]">Cofre .env</span>
                      <span className="font-mono text-[#10B981]">
                        {envPlaintext.trim() ? 'Criptografado em repouso (AES-256-GCM)' : 'Sem variáveis definidas'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-[#1F2735] flex items-center justify-between">
                <div>
                  {step > 1 && (
                    <button
                      type="button"
                      onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                      className="px-4 py-2 rounded-lg bg-[#161D29] hover:bg-[#1E2738] text-xs font-medium text-[#CBD5E1] cursor-pointer"
                    >
                      Voltar
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setWizardOpen(false)}
                    className="px-4 py-2 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    Cancelar
                  </button>
                  {step < 3 ? (
                    <button
                      type="button"
                      onClick={handleNextStep}
                      className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white cursor-pointer"
                    >
                      Avançar
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-4 py-2 rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
                    >
                      {saving ? 'Publicando...' : 'Confirmar e Publicar'}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* .env AES-256-GCM Vault Modal */}
      {envModalApp && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#10141C] border border-[#242E3F] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1F2735] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">Cofre .env · {envModalApp.name}</h3>
                <p className="text-xs text-[#8A94A6]">Criptografia AES-256-GCM com leitura auditada</p>
              </div>
              <button
                type="button"
                onClick={() => setEnvModalApp(null)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEnv} className="p-6 space-y-4">
              {!envVisible ? (
                <div className="bg-[#090B0F] border border-[#1F2735] rounded-lg p-5 space-y-3">
                  <div className="font-mono text-xs text-[#64748B] select-none">
                    ••••••••••••••••••••••••••••••••••••••••<br />
                    ••••••••••••••••••••••••••••
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-xs text-[#94A3B8]">
                      {envModalApp.hasEnv ? 'Segredos protegidos por AES-256-GCM.' : 'Nenhum .env salvo ainda.'}
                    </span>
                    <button
                      type="button"
                      onClick={handleRevealEnv}
                      disabled={loadingEnv}
                      className="px-3 py-1.5 rounded-lg bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#3B82F6]" />
                      {loadingEnv ? 'Descriptografando...' : canRevealEnv ? 'Revelar .env' : 'Solicitar Revelação (Admin)'}
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs text-[#94A3B8]">Conteúdo descriptografado</span>
                    <button
                      type="button"
                      onClick={() => setEnvVisible(false)}
                      className="text-xs text-[#94A3B8] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      Ocultar
                    </button>
                  </div>
                  <textarea
                    rows={7}
                    value={revealedEnv}
                    onChange={(e) => setRevealedEnv(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-[#E6EDF5] focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEnvModalApp(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium text-[#94A3B8] hover:text-white cursor-pointer"
                >
                  Fechar
                </button>
                {envVisible && (
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white cursor-pointer"
                  >
                    Salvar e Recriptografar
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Config Manifest Viewer Modal */}
      {configApp && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-[#10141C] border border-[#242E3F] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1F2735] flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Manifestos · {configApp.name}</h3>
              <button
                type="button"
                onClick={() => setConfigApp(null)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              <div>
                <div className="text-xs font-medium text-[#94A3B8] mb-1.5">Configuração de Proxy Reverso</div>
                <pre className="p-3.5 rounded-lg bg-[#090B0F] border border-[#1F2735] font-mono text-xs text-[#93C5FD] overflow-x-auto">
                  {configApp.proxyConfig}
                </pre>
              </div>
              {configApp.composeYaml && (
                <div>
                  <div className="text-xs font-medium text-[#94A3B8] mb-1.5">docker-compose.yml</div>
                  <pre className="p-3.5 rounded-lg bg-[#090B0F] border border-[#1F2735] font-mono text-xs text-[#6EE7B7] overflow-x-auto">
                    {configApp.composeYaml}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={deleteTarget !== null}
        title="Excluir Aplicação"
        description="A aplicação, sua configuração de proxy reverso e o cofre .env associado serão removidos permanentemente."
        targetLabel={deleteTarget ? `${deleteTarget.name} (${deleteTarget.domain})` : undefined}
        confirmLabel="Excluir Aplicação"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await handleContainerAction(deleteTarget, 'delete');
            setDeleteTarget(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};

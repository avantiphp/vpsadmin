import React, { useCallback, useEffect, useState } from 'react';
import {
  Container,
  Download,
  Eye,
  HardDrive,
  Lock,
  Network,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import type { DockerContainerItem, DockerOverview } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface DockerManagerViewProps {
  isAdmin: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type DockerTab = 'containers' | 'images' | 'networks' | 'volumes';

export const DockerManagerView: React.FC<DockerManagerViewProps> = ({ isAdmin, onNotify }) => {
  const [tab, setTab] = useState<DockerTab>('containers');
  const [overview, setOverview] = useState<DockerOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Standalone container creation modal
  const [createOpen, setCreateOpen] = useState(false);
  const [cName, setCName] = useState('');
  const [cImage, setCImage] = useState('nginx:alpine');
  const [cNetwork, setCNetwork] = useState('panel_internal_net');
  const [cPorts, setCPorts] = useState('127.0.0.1:8090:80');
  const [cMem, setCMem] = useState(256);
  const [cRestart, setCRestart] = useState<'unless-stopped' | 'always' | 'on-failure' | 'no'>('unless-stopped');

  // Inspect & logs modal
  const [inspectModal, setInspectModal] = useState<{
    container: DockerContainerItem;
    inspectJson: Record<string, unknown>;
    logs: string[];
  } | null>(null);

  // Pull image input
  const [imageRef, setImageRef] = useState('');

  // Create network form
  const [netName, setNetName] = useState('');
  const [netSubnet, setNetSubnet] = useState('172.29.0.0/16');
  const [netInternal, setNetInternal] = useState(true);

  // Create volume input
  const [volName, setVolName] = useState('');

  // Confirmation modal state
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    targetLabel?: string;
    confirmLabel?: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  async function executeConfirm() {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiRequest<DockerOverview>('/api/docker/overview');
      setOverview(data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao consultar runtime Docker.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  async function handleContainerAction(
    name: string,
    action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause' | 'delete'
  ) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/docker/containers/${encodeURIComponent(name)}/action`, {
        method: 'POST',
        body: { action },
      });
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao controlar container.', 'error');
    }
  }

  async function handleInspect(container: DockerContainerItem) {
    try {
      const data = await apiRequest<{ inspectJson: Record<string, unknown>; logs: string[] }>(
        `/api/docker/containers/${encodeURIComponent(container.name)}/inspect`
      );
      setInspectModal({ container, ...data });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao inspecionar container.', 'error');
    }
  }

  async function handleCreateContainer(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/docker/containers', {
        method: 'POST',
        body: {
          name: cName,
          image: cImage,
          network: cNetwork,
          portMapping: cPorts,
          memoryLimitMb: cMem,
          restartPolicy: cRestart,
        },
      });
      onNotify(res.message);
      setCreateOpen(false);
      setCName('');
      setTab('containers');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao iniciar container.', 'error');
    }
  }

  function openCreateFromImage(repository: string, tag: string) {
    const baseName = repository.split('/').pop() || 'container';
    const cleanBase = baseName.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'app';
    const suffix = String(Date.now()).slice(-4);
    setCImage(`${repository}:${tag}`);
    setCName(`${cleanBase}-${suffix}`);
    setCPorts('');
    setCreateOpen(true);
  }

  async function handlePullImage(e: React.FormEvent) {
    e.preventDefault();
    if (!imageRef.trim()) return;
    try {
      const res = await apiRequest<{ message: string }>('/api/docker/images/pull', {
        method: 'POST',
        body: { imageRef },
      });
      onNotify(res.message);
      setImageRef('');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao baixar imagem.', 'error');
    }
  }

  async function handlePruneImages() {
    try {
      const res = await apiRequest<{ removedCount: number }>('/api/docker/images/prune', { method: 'POST' });
      onNotify(`${res.removedCount} imagem(ns) não utilizada(s) removida(s).`);
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao limpar imagens.', 'error');
    }
  }

  async function handleDeleteImage(id: number) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/docker/images/${id}`, { method: 'DELETE' });
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Imagem não pode ser removida.', 'error');
    }
  }

  async function handleCreateNetwork(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/docker/networks', {
        method: 'POST',
        body: { name: netName, driver: 'bridge', subnet: netSubnet, internal: netInternal },
      });
      onNotify(res.message);
      setNetName('');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar rede.', 'error');
    }
  }

  async function handleDeleteNetwork(name: string) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/docker/networks/${encodeURIComponent(name)}`, {
        method: 'DELETE',
      });
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível remover a rede.', 'error');
    }
  }

  async function handleCreateVolume(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/docker/volumes', {
        method: 'POST',
        body: { name: volName },
      });
      onNotify(res.message);
      setVolName('');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar volume.', 'error');
    }
  }

  async function handleDeleteVolume(name: string) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/docker/volumes/${encodeURIComponent(name)}`, {
        method: 'DELETE',
      });
      onNotify(res.message);
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível remover o volume.', 'error');
    }
  }

  if (loading && !overview) {
    return <div className="p-8 text-sm text-[#64748B]">Carregando runtime Docker...</div>;
  }

  const containers = overview?.containers || [];
  const images = overview?.images || [];
  const networks = overview?.networks || [];
  const volumes = overview?.volumes || [];

  const q = search.trim().toLowerCase();
  const filteredContainers = q
    ? containers.filter((c) => c.name.toLowerCase().includes(q) || c.image.toLowerCase().includes(q))
    : containers;

  const runningCount = containers.filter((c) => c.status === 'running').length;

  return (
    <div className="space-y-6">
      {/* Top 4-metric Docker summary */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-4">
          <div className="text-xs text-[#8A94A6] mb-1">Containers</div>
          <div className="text-xl font-semibold text-white font-mono tabular-nums">
            {runningCount} / {containers.length}
          </div>
          <div className="text-xs text-[#64748B] mt-1">Em execução / Total</div>
        </div>
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-4">
          <div className="text-xs text-[#8A94A6] mb-1">Imagens OCI</div>
          <div className="text-xl font-semibold text-white font-mono tabular-nums">{images.length}</div>
          <div className="text-xs text-[#64748B] mt-1">
            {images.filter((i) => !i.inUse).length} sem uso ativo
          </div>
        </div>
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-4">
          <div className="text-xs text-[#8A94A6] mb-1">Redes Bridge</div>
          <div className="text-xl font-semibold text-white font-mono tabular-nums">{networks.length}</div>
          <div className="text-xs text-[#64748B] mt-1">Rede interna panel_internal_net</div>
        </div>
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-4">
          <div className="text-xs text-[#8A94A6] mb-1">Volumes Locais</div>
          <div className="text-xl font-semibold text-white font-mono tabular-nums">{volumes.length}</div>
          <div className="text-xs text-[#64748B] mt-1">
            {overview?.socketAvailable ? 'Socket /var/run/docker.sock ativo' : 'Catálogo sincronizado SQLite'}
          </div>
        </div>
      </div>

      {/* Navigation Tabs + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#10141C] border border-[#1F2735] rounded-lg">
          {(
            [
              { id: 'containers', label: `Containers (${containers.length})` },
              { id: 'images', label: `Imagens (${images.length})` },
              { id: 'networks', label: `Redes (${networks.length})` },
              { id: 'volumes', label: `Volumes (${volumes.length})` },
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

        <div className="flex items-center gap-2">
          {tab === 'containers' && (
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar containers..."
              className="px-3 py-1.5 rounded-lg bg-[#10141C] border border-[#1F2735] text-xs text-white placeholder:text-[#4B5565] focus:outline-none focus:border-[#3B82F6]"
            />
          )}
          <button
            type="button"
            onClick={loadOverview}
            className="px-3 py-1.5 rounded-lg bg-[#10141C] border border-[#1F2735] hover:border-[#334155] text-xs text-[#CBD5E1] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sincronizar
          </button>
          {tab === 'containers' && isAdmin && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-3.5 py-1.5 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Novo Container
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: CONTAINERS */}
      {tab === 'containers' && (
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
          {filteredContainers.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#94A3B8]">
              Nenhum container encontrado. Crie um container avulso ou publique uma Aplicação / Banco Docker.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                    <th className="py-3 px-6 font-medium">Container · Origem</th>
                    <th className="py-3 px-6 font-medium">Imagem</th>
                    <th className="py-3 px-6 font-medium">Rede · Portas</th>
                    <th className="py-3 px-6 font-medium">Limite RAM</th>
                    <th className="py-3 px-6 font-medium">Estado</th>
                    <th className="py-3 px-6 font-medium text-right">Ciclo de Vida</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18202C] text-sm">
                  {filteredContainers.map((c) => (
                    <tr key={`${c.sourceKind}-${c.name}`} className="hover:bg-[#141A24] transition-colors">
                      <td className="py-3.5 px-6 whitespace-nowrap">
                        <div className="font-medium text-white flex items-center gap-2">
                          <Container className="w-3.5 h-3.5 text-[#3B82F6]" />
                          {c.name}
                        </div>
                        <div className="text-xs font-mono text-[#64748B] mt-0.5">
                          {c.uid.slice(0, 12)} · {c.sourceKind}
                        </div>
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs text-[#CBD5E1] whitespace-nowrap">{c.image}</td>
                      <td className="py-3.5 px-6 font-mono text-xs text-[#94A3B8] whitespace-nowrap">
                        {c.network} · {c.ports}
                      </td>
                      <td className="py-3.5 px-6 font-mono tabular-nums text-xs text-[#CBD5E1] whitespace-nowrap">
                        {c.memoryLimitMb} MB
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs whitespace-nowrap">
                        {c.status === 'running' ? (
                          <span className="text-[#10B981]">Ativo</span>
                        ) : c.status === 'paused' ? (
                          <span className="text-[#F59E0B]">Pausado</span>
                        ) : (
                          <span className="text-[#94A3B8]">Parado</span>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleInspect(c)}
                            className="px-2.5 py-1 rounded bg-[#161D29] hover:bg-[#1E2738] text-xs text-[#CBD5E1] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3 h-3 text-[#38BDF8]" />
                            Inspect & Logs
                          </button>
                          {c.status !== 'running' ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleContainerAction(c.name, c.status === 'paused' ? 'unpause' : 'start')
                              }
                              className="p-1.5 rounded bg-[#161D29] hover:bg-[#1E2738] text-[#10B981] cursor-pointer"
                              title="Iniciar / Retomar"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleContainerAction(c.name, 'pause')}
                                className="p-1.5 rounded bg-[#161D29] hover:bg-[#1E2738] text-[#F59E0B] cursor-pointer"
                                title="Pausar"
                              >
                                <Pause className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleContainerAction(c.name, 'stop')}
                                className="p-1.5 rounded bg-[#161D29] hover:bg-[#1E2738] text-[#F59E0B] cursor-pointer"
                                title="Parar"
                              >
                                <Square className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => handleContainerAction(c.name, 'restart')}
                            className="p-1.5 rounded bg-[#161D29] hover:bg-[#1E2738] text-[#CBD5E1] cursor-pointer"
                            title="Reiniciar"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>
                          {c.sourceKind === 'standalone' && isAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmState({
                                  title: 'Excluir Container Docker',
                                  description:
                                    'O container será interrompido e removido definitivamente deste nó.',
                                  targetLabel: `${c.name} (${c.image})`,
                                  confirmLabel: 'Excluir Container',
                                  onConfirm: () => handleContainerAction(c.name, 'delete'),
                                })
                              }
                              className="p-1.5 rounded bg-[#161D29] hover:bg-[#EF4444]/20 text-[#EF4444] cursor-pointer"
                              title="Remover container"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: IMAGES */}
      {tab === 'images' && (
        <div className="space-y-4">
          {isAdmin && (
            <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <form onSubmit={handlePullImage} className="flex flex-wrap items-center gap-2 flex-1">
                <input
                  type="text"
                  required
                  value={imageRef}
                  onChange={(e) => setImageRef(e.target.value)}
                  placeholder="Ex: caddy:2-alpine ou valkey/valkey:8-alpine"
                  className="flex-1 min-w-[240px] max-w-md px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-white focus:outline-none focus:border-[#3B82F6]"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Pull Imagem
                </button>
              </form>

              <button
                type="button"
                onClick={() =>
                  setConfirmState({
                    title: 'Limpar Imagens Sem Uso',
                    description:
                      'Todas as imagens OCI que não possuem containers vinculados serão removidas do cache local.',
                    confirmLabel: 'Confirmar Prune',
                    onConfirm: handlePruneImages,
                  })
                }
                className="px-3.5 py-2 rounded-lg bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] text-xs font-medium text-[#CBD5E1] whitespace-nowrap cursor-pointer"
              >
                Limpar Imagens Sem Uso (Prune)
              </button>
            </div>
          )}

          <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
            {images.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#94A3B8]">Nenhuma imagem OCI registrada.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                      <th className="py-3 px-6 font-medium">Repositório</th>
                      <th className="py-3 px-6 font-medium">Tag</th>
                      <th className="py-3 px-6 font-medium">ID</th>
                      <th className="py-3 px-6 font-medium">Tamanho</th>
                      <th className="py-3 px-6 font-medium">Vínculo</th>
                      <th className="py-3 px-6 font-medium text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#18202C] text-sm">
                    {images.map((img) => (
                      <tr key={img.id} className="hover:bg-[#141A24]">
                        <td className="py-3 px-6 font-mono text-xs text-white">{img.repository}</td>
                        <td className="py-3 px-6 font-mono text-xs text-[#38BDF8]">{img.tag}</td>
                        <td className="py-3 px-6 font-mono text-xs text-[#64748B]">{img.uid.slice(0, 14)}</td>
                        <td className="py-3 px-6 font-mono tabular-nums text-xs text-[#CBD5E1]">
                          {img.sizeMb.toFixed(1)} MB
                        </td>
                        <td className="py-3 px-6 font-mono text-xs">
                          {img.inUse ? (
                            <span className="text-[#10B981]">Em uso</span>
                          ) : (
                            <span className="text-[#64748B]">Sem container</span>
                          )}
                        </td>
                        <td className="py-3 px-6 text-right whitespace-nowrap">
                          {isAdmin && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openCreateFromImage(img.repository, img.tag)}
                                className="px-2.5 py-1 rounded bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] hover:border-[#3B82F6] text-xs text-[#E6EDF5] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                                title="Criar container a partir desta imagem"
                              >
                                <Plus className="w-3 h-3 text-[#3B82F6]" />
                                Criar Container
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmState({
                                    title: 'Excluir Imagem Docker',
                                    description:
                                      'Esta imagem OCI será removida do nó local caso não esteja em uso.',
                                    targetLabel: `${img.repository}:${img.tag}`,
                                    confirmLabel: 'Excluir Imagem',
                                    onConfirm: () => handleDeleteImage(img.id),
                                  })
                                }
                                className="p-1.5 rounded bg-[#161D29] hover:bg-[#EF4444]/20 text-[#EF4444] cursor-pointer"
                                title="Remover imagem"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: NETWORKS */}
      {tab === 'networks' && (
        <div className="space-y-4">
          {isAdmin && (
            <form
              onSubmit={handleCreateNetwork}
              className="bg-[#10141C] border border-[#1F2735] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
            >
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Nome da Rede</label>
                <input
                  type="text"
                  required
                  value={netName}
                  onChange={(e) => setNetName(e.target.value)}
                  placeholder="app_workers_net"
                  className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs text-white focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Sub-rede CIDR</label>
                <input
                  type="text"
                  value={netSubnet}
                  onChange={(e) => setNetSubnet(e.target.value)}
                  placeholder="172.29.0.0/16"
                  className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-white focus:outline-none focus:border-[#3B82F6]"
                />
              </div>
              <label className="flex items-center gap-2 pb-2 text-xs text-[#CBD5E1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={netInternal}
                  onChange={(e) => setNetInternal(e.target.checked)}
                  className="w-4 h-4 accent-[#3B82F6]"
                />
                Rede interna isolada (--internal)
              </label>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white cursor-pointer"
              >
                Criar Rede Docker
              </button>
            </form>
          )}

          <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                    <th className="py-3 px-6 font-medium">Rede</th>
                    <th className="py-3 px-6 font-medium">Driver</th>
                    <th className="py-3 px-6 font-medium">Sub-rede</th>
                    <th className="py-3 px-6 font-medium">Escopo</th>
                    <th className="py-3 px-6 font-medium">Containers</th>
                    <th className="py-3 px-6 font-medium text-right">Remover</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18202C] text-sm">
                  {networks.map((n) => (
                    <tr key={n.name} className="hover:bg-[#141A24]">
                      <td className="py-3.5 px-6 font-mono text-xs text-white flex items-center gap-2">
                        <Network className="w-3.5 h-3.5 text-[#38BDF8]" />
                        {n.name}
                        {n.lockedSystem && <Lock className="w-3 h-3 text-[#10B981]" />}
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs text-[#94A3B8]">{n.driver}</td>
                      <td className="py-3.5 px-6 font-mono tabular-nums text-xs text-[#CBD5E1]">{n.subnet || '—'}</td>
                      <td className="py-3.5 px-6 font-mono text-xs text-[#94A3B8]">
                        {n.internal ? 'Interna (isolada)' : 'Bridge externa'}
                      </td>
                      <td className="py-3.5 px-6 font-mono tabular-nums text-xs text-white">{n.containerCount}</td>
                      <td className="py-3.5 px-6 text-right">
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmState({
                                title: 'Excluir Rede Docker',
                                description:
                                  'A rede bridge será removida caso não seja protegida pelo sistema nem possua containers conectados.',
                                targetLabel: n.name,
                                confirmLabel: 'Excluir Rede',
                                onConfirm: () => handleDeleteNetwork(n.name),
                              })
                            }
                            className="p-1.5 rounded bg-[#161D29] hover:bg-[#EF4444]/20 text-[#EF4444] cursor-pointer"
                            title="Remover rede"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: VOLUMES */}
      {tab === 'volumes' && (
        <div className="space-y-4">
          {isAdmin && (
            <form
              onSubmit={handleCreateVolume}
              className="bg-[#10141C] border border-[#1F2735] rounded-xl p-4 flex flex-wrap items-center gap-3"
            >
              <input
                type="text"
                required
                value={volName}
                onChange={(e) => setVolName(e.target.value)}
                placeholder="Nome do volume (ex: uploads_shared)"
                className="flex-1 min-w-[240px] max-w-md px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-white focus:outline-none focus:border-[#3B82F6]"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white cursor-pointer"
              >
                Criar Volume Local
              </button>
            </form>
          )}

          <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
            {volumes.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#94A3B8]">Nenhum volume persistente criado ainda.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                      <th className="py-3 px-6 font-medium">Volume</th>
                      <th className="py-3 px-6 font-medium">Driver</th>
                      <th className="py-3 px-6 font-medium">Mountpoint no Host</th>
                      <th className="py-3 px-6 font-medium">Anexado a</th>
                      <th className="py-3 px-6 font-medium text-right">Remover</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#18202C] text-sm">
                    {volumes.map((v) => (
                      <tr key={v.name} className="hover:bg-[#141A24]">
                        <td className="py-3.5 px-6 font-mono text-xs text-white flex items-center gap-2">
                          <HardDrive className="w-3.5 h-3.5 text-[#3B82F6]" />
                          {v.name}
                        </td>
                        <td className="py-3.5 px-6 font-mono text-xs text-[#94A3B8]">{v.driver}</td>
                        <td className="py-3.5 px-6 font-mono text-xs text-[#64748B]">{v.mountpoint}</td>
                        <td className="py-3.5 px-6 font-mono text-xs">
                          {v.attachedTo ? (
                            <span className="text-[#10B981]">{v.attachedTo}</span>
                          ) : (
                            <span className="text-[#64748B]">Livre</span>
                          )}
                        </td>
                        <td className="py-3.5 px-6 text-right">
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmState({
                                  title: 'Excluir Volume Docker',
                                  description:
                                    'Os dados persistidos neste volume local serão removidos permanentemente.',
                                  targetLabel: v.name,
                                  confirmLabel: 'Excluir Volume',
                                  onConfirm: () => handleDeleteVolume(v.name),
                                })
                              }
                              className="p-1.5 rounded bg-[#161D29] hover:bg-[#EF4444]/20 text-[#EF4444] cursor-pointer"
                              title="Remover volume"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Create Standalone Container */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#10141C] border border-[#242E3F] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1F2735] flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Novo Container Docker</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateContainer} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#94A3B8] mb-1">Nome do Container</label>
                  <input
                    type="text"
                    required
                    value={cName}
                    onChange={(e) => setCName(e.target.value)}
                    placeholder="cache-edge"
                    className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs text-white focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#94A3B8] mb-1">Imagem OCI</label>
                  <input
                    type="text"
                    required
                    value={cImage}
                    onChange={(e) => setCImage(e.target.value)}
                    placeholder="nginx:alpine"
                    className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-white focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#94A3B8] mb-1">Rede</label>
                  <select
                    value={cNetwork}
                    onChange={(e) => setCNetwork(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-white focus:outline-none focus:border-[#3B82F6]"
                  >
                    {networks.map((n) => (
                      <option key={n.name} value={n.name}>
                        {n.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#94A3B8] mb-1">Mapeamento de Porta</label>
                  <input
                    type="text"
                    value={cPorts}
                    onChange={(e) => setCPorts(e.target.value)}
                    placeholder="127.0.0.1:8090:80"
                    className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-white focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[#94A3B8] mb-1">Limite de Memória (MB)</label>
                  <input
                    type="number"
                    min={64}
                    max={8192}
                    value={cMem}
                    onChange={(e) => setCMem(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono tabular-nums text-xs text-white focus:outline-none focus:border-[#3B82F6]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#94A3B8] mb-1">Política de Reinício</label>
                  <select
                    value={cRestart}
                    onChange={(e) =>
                      setCRestart(e.target.value as 'unless-stopped' | 'always' | 'on-failure' | 'no')
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-white focus:outline-none focus:border-[#3B82F6]"
                  >
                    <option value="unless-stopped">unless-stopped</option>
                    <option value="always">always</option>
                    <option value="on-failure">on-failure</option>
                    <option value="no">no</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#1F2735]">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs text-[#94A3B8] hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white cursor-pointer"
                >
                  Executar Container
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Container Inspect & Logs */}
      {inspectModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-[#10141C] border border-[#242E3F] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1F2735] flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">
                  Inspect & Logs · {inspectModal.container.name}
                </h3>
                <p className="text-xs font-mono text-[#8A94A6]">{inspectModal.container.image}</p>
              </div>
              <button
                type="button"
                onClick={() => setInspectModal(null)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 max-h-[78vh] overflow-y-auto">
              <div>
                <div className="text-xs font-medium text-[#94A3B8] mb-1.5">Saída Recente do Container</div>
                <pre className="p-3.5 rounded-lg bg-[#090B0F] border border-[#1F2735] font-mono text-xs text-[#CBD5E1] max-h-44 overflow-y-auto">
                  {inspectModal.logs.join('\n')}
                </pre>
              </div>
              <div>
                <div className="text-xs font-medium text-[#94A3B8] mb-1.5">docker inspect (segredos omitidos)</div>
                <pre className="p-3.5 rounded-lg bg-[#090B0F] border border-[#1F2735] font-mono text-xs text-[#6EE7B7] max-h-64 overflow-y-auto">
                  {JSON.stringify(inspectModal.inspectJson, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmState !== null}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        targetLabel={confirmState?.targetLabel}
        confirmLabel={confirmState?.confirmLabel}
        busy={confirmBusy}
        onCancel={() => setConfirmState(null)}
        onConfirm={executeConfirm}
      />
    </div>
  );
};

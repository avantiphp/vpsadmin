import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Check, Copy, Play, Terminal } from 'lucide-react';
import { apiRequest } from '../api';
import type { BackupFileItem, DeployArtifact, MaintenanceRun } from '../types';

interface MaintenanceDeployViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const MaintenanceDeployView: React.FC<MaintenanceDeployViewProps> = ({ onNotify }) => {
  const [runs, setRuns] = useState<MaintenanceRun[]>([]);
  const [backups, setBackups] = useState<BackupFileItem[]>([]);
  const [artifacts, setArtifacts] = useState<DeployArtifact[]>([]);
  const [selectedArtifactId, setSelectedArtifactId] = useState<string>('install.sh');
  const [runningMode, setRunningMode] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [mData, dData] = await Promise.all([
        apiRequest<{ runs: MaintenanceRun[]; backups: BackupFileItem[] }>('/api/maintenance'),
        apiRequest<{ artifacts: DeployArtifact[] }>('/api/deploy-kit'),
      ]);
      setRuns(mData.runs);
      setBackups(mData.backups);
      setArtifacts(dData.artifacts);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar manutenção e pacote VPS.', 'error');
    }
  }, [onNotify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleRun(mode: 'backup' | 'prune' | 'all') {
    setRunningMode(mode);
    try {
      const res = await apiRequest<{
        ok: boolean;
        createdFiles: string[];
        prunedContainers: number;
        prunedImages: number;
      }>('/api/maintenance/run', {
        method: 'POST',
        body: { mode },
      });
      onNotify(
        `Rotina "${mode}" concluída: ${res.createdFiles.length} backup(s), ${res.prunedContainers} container(s) parado(s).`
      );
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro na execução da manutenção.', 'error');
    } finally {
      setRunningMode(null);
    }
  }

  const activeArtifact = artifacts.find((a) => a.id === selectedArtifactId) || artifacts[0];

  function copyArtifact() {
    if (!activeArtifact) return;
    navigator.clipboard?.writeText(activeArtifact.content);
    setCopiedId(activeArtifact.id);
    setTimeout(() => setCopiedId(null), 1500);
    onNotify(`Arquivo ${activeArtifact.label} copiado.`);
  }

  return (
    <div className="space-y-6">
      {/* Maintenance CLI Controls */}
      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-white">Manutenção Agendada (CLI & Cron)</h3>
          <p className="text-xs text-[#8A94A6]">
            Executa dumps compactados (<code className="text-[#CBD5E1]">.sql.gz</code> / <code className="text-[#CBD5E1]">.rdb</code>) com retenção de 7 dias e limpeza de containers/amostras antigas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => handleRun('backup')}
            className="px-3.5 py-2 rounded-lg bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5 text-[#38BDF8]" />
            {runningMode === 'backup' ? 'Executando...' : 'Executar --backup'}
          </button>
          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => handleRun('prune')}
            className="px-3.5 py-2 rounded-lg bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-[#F59E0B]" />
            {runningMode === 'prune' ? 'Executando...' : 'Executar --prune'}
          </button>
          <button
            type="button"
            disabled={runningMode !== null}
            onClick={() => handleRun('all')}
            className="px-3.5 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {runningMode === 'all' ? 'Executando...' : 'Executar --all'}
          </button>
        </div>
      </div>

      {/* Backups & Recent Maintenance Runs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1F2735] text-xs font-semibold text-white">
            Arquivos de Backup (Retenção 7 dias)
          </div>
          {backups.length === 0 ? (
            <div className="p-6 text-xs text-[#64748B]">
              Nenhum snapshot gerado ainda. Provisione um banco Docker e execute <code className="text-[#CBD5E1]">--backup</code>.
            </div>
          ) : (
            <div className="divide-y divide-[#18202C] max-h-56 overflow-y-auto">
              {backups.map((b) => (
                <div key={b.name} className="px-5 py-2.5 flex items-center justify-between text-xs font-mono">
                  <span className="text-[#CBD5E1] truncate">{b.name}</span>
                  <span className="text-[#64748B] tabular-nums shrink-0">{b.sizeBytes} B</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1F2735] text-xs font-semibold text-white">
            Histórico de Execuções
          </div>
          {runs.length === 0 ? (
            <div className="p-6 text-xs text-[#64748B]">Nenhuma execução registrada.</div>
          ) : (
            <div className="divide-y divide-[#18202C] max-h-56 overflow-y-auto">
              {runs.map((r) => (
                <div key={r.id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                  <div className="font-mono text-white">
                    --{r.mode} <span className="text-[#64748B]">por {r.executed_by}</span>
                  </div>
                  <div className="font-mono tabular-nums text-[#94A3B8]">
                    {r.created_at.slice(0, 16)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Single-Node PHP 8.2+ & Bash Deploy Kit */}
      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1F2735] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Pacote de Instalação Single-Node (Ubuntu 22.04/24.04 & Debian 12)
            </h3>
            <p className="text-xs text-[#8A94A6]">
              Artefatos PHP 8.2+ PSR-4, instalador idempotente <code className="text-[#CBD5E1]">install.sh</code>, wrapper sudoers e CLI de manutenção.
            </p>
          </div>
          {activeArtifact && (
            <button
              type="button"
              onClick={copyArtifact}
              className="px-3 py-1.5 rounded-lg bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] text-xs text-white flex items-center gap-1.5 cursor-pointer"
            >
              {copiedId === activeArtifact.id ? (
                <Check className="w-3.5 h-3.5 text-[#10B981]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              Copiar {activeArtifact.label}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4">
          <div className="border-b lg:border-b-0 lg:border-r border-[#1F2735] p-3 space-y-1">
            {artifacts.map((art) => (
              <button
                key={art.id}
                type="button"
                onClick={() => setSelectedArtifactId(art.id)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-mono transition-colors cursor-pointer ${
                  selectedArtifactId === art.id
                    ? 'bg-[#3B82F6]/15 text-white border border-[#3B82F6]/40'
                    : 'text-[#94A3B8] hover:text-white hover:bg-[#161D29]'
                }`}
              >
                {art.label}
              </button>
            ))}
          </div>

          <div className="lg:col-span-3 p-4 space-y-3">
            {activeArtifact && (
              <>
                <div className="text-xs text-[#94A3B8]">{activeArtifact.description}</div>
                <pre className="p-4 rounded-lg bg-[#090B0F] border border-[#1F2735] font-mono text-xs text-[#CBD5E1] max-h-96 overflow-auto">
                  {activeArtifact.content}
                </pre>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

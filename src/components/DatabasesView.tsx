import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Database, Eye, Play, Square, Trash2, X } from 'lucide-react';
import { apiRequest } from '../api';
import type { PanelDatabase } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface DatabasesViewProps {
  isAdmin: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const DatabasesView: React.FC<DatabasesViewProps> = ({ isAdmin, onNotify }) => {
  const [databases, setDatabases] = useState<PanelDatabase[]>([]);
  const [loading, setLoading] = useState(true);
  const [customName, setCustomName] = useState('');
  const [provisioning, setProvisioning] = useState<string | null>(null);
  const [secretModal, setSecretModal] = useState<{
    db: PanelDatabase;
    password: string;
    connectionUri: string;
  } | null>(null);
  const [snippetDb, setSnippetDb] = useState<PanelDatabase | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PanelDatabase | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadDatabases = useCallback(async () => {
    try {
      const data = await apiRequest<{ databases: PanelDatabase[] }>('/api/databases');
      setDatabases(data.databases);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao listar bancos de dados.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadDatabases();
  }, [loadDatabases]);

  async function handleProvision(engine: 'postgres' | 'mysql' | 'redis') {
    setProvisioning(engine);
    try {
      const name = customName.trim() || `${engine}-${Date.now().toString().slice(-4)}`;
      await apiRequest('/api/databases', {
        method: 'POST',
        body: { engine, name },
      });
      setCustomName('');
      onNotify(`Instância ${engine.toUpperCase()} "${name}" provisionada na rede isolada panel_internal_net.`);
      await loadDatabases();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao provisionar banco.', 'error');
    } finally {
      setProvisioning(null);
    }
  }

  async function handleReveal(db: PanelDatabase) {
    try {
      const data = await apiRequest<{ password: string; connectionUri: string }>(
        `/api/databases/${db.id}/reveal`,
        { method: 'POST' }
      );
      setSecretModal({ db, ...data });
      onNotify('Credenciais descriptografadas e evento registrado em auditoria.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Acesso negado para revelar credenciais.', 'error');
    }
  }

  async function handleAction(db: PanelDatabase, action: 'start' | 'stop' | 'delete') {
    try {
      await apiRequest(`/api/databases/${db.id}/action`, {
        method: 'POST',
        body: { action },
      });
      onNotify(`Operação "${action}" executada em "${db.name}".`);
      await loadDatabases();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao executar operação.', 'error');
    }
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text);
    onNotify('Copiado para a área de transferência.');
  }

  return (
    <div className="space-y-6">
      {/* 1-Click Provisioning Bar */}
      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-white">Provisionamento em 1 Clique (Rede Isolada)</h3>
          <p className="text-xs text-[#8A94A6]">
            Containers anexados exclusivamente à rede <code className="text-[#CBD5E1]">panel_internal_net</code> com volume persistente e senha aleatória AES-256-GCM.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="nome-opcional (ex: pg-core)"
            className="px-3 py-1.5 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs text-white placeholder:text-[#4B5565] focus:outline-none focus:border-[#3B82F6]"
          />
          <button
            type="button"
            disabled={!isAdmin || provisioning !== null}
            onClick={() => handleProvision('postgres')}
            className="px-3.5 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {provisioning === 'postgres' ? 'Provisionando...' : '+ PostgreSQL 16'}
          </button>
          <button
            type="button"
            disabled={!isAdmin || provisioning !== null}
            onClick={() => handleProvision('mysql')}
            className="px-3.5 py-2 rounded-lg bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] disabled:opacity-50 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {provisioning === 'mysql' ? 'Provisionando...' : '+ MySQL 8.4'}
          </button>
          <button
            type="button"
            disabled={!isAdmin || provisioning !== null}
            onClick={() => handleProvision('redis')}
            className="px-3.5 py-2 rounded-lg bg-[#161D29] hover:bg-[#1E2738] border border-[#263144] disabled:opacity-50 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {provisioning === 'redis' ? 'Provisionando...' : '+ Redis 7.4'}
          </button>
        </div>
      </div>

      {/* Databases Table */}
      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-sm text-[#64748B]">Carregando instâncias de banco...</div>
        ) : databases.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#94A3B8]">
            Nenhum banco Docker provisionado. Utilize os botões acima para criar PostgreSQL, MySQL ou Redis.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                  <th className="py-3 px-6 font-medium">Instância</th>
                  <th className="py-3 px-6 font-medium">Engine · Versão</th>
                  <th className="py-3 px-6 font-medium">Host Interno</th>
                  <th className="py-3 px-6 font-medium">Volume Persistente</th>
                  <th className="py-3 px-6 font-medium">Estado</th>
                  <th className="py-3 px-6 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18202C] text-sm">
                {databases.map((db) => (
                  <tr key={db.id} className="hover:bg-[#141A24] transition-colors">
                    <td className="py-3.5 px-6 font-medium text-white whitespace-nowrap flex items-center gap-2">
                      <Database className="w-3.5 h-3.5 text-[#3B82F6]" />
                      {db.name}
                    </td>
                    <td className="py-3.5 px-6 text-xs text-[#CBD5E1] font-mono whitespace-nowrap">
                      {db.engine}:{db.version}
                    </td>
                    <td className="py-3.5 px-6 font-mono tabular-nums text-xs text-[#94A3B8] whitespace-nowrap">
                      {db.host_internal}:{db.port}
                    </td>
                    <td className="py-3.5 px-6 font-mono text-xs text-[#64748B] whitespace-nowrap">
                      {db.volume_name}
                    </td>
                    <td className="py-3.5 px-6 font-mono text-xs whitespace-nowrap">
                      {db.status === 'running' ? (
                        <span className="text-[#10B981]">Ativo</span>
                      ) : (
                        <span className="text-[#94A3B8]">Parado</span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSnippetDb(db)}
                          className="px-2.5 py-1 rounded bg-[#161D29] hover:bg-[#1E2738] text-xs text-[#CBD5E1] cursor-pointer"
                        >
                          Compose
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReveal(db)}
                          className="px-2.5 py-1 rounded bg-[#161D29] hover:bg-[#1E2738] text-xs text-[#CBD5E1] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3 text-[#3B82F6]" />
                          Credenciais
                        </button>
                        {db.status === 'running' ? (
                          <button
                            type="button"
                            onClick={() => handleAction(db, 'stop')}
                            className="p-1.5 rounded bg-[#161D29] hover:bg-[#1E2738] text-[#F59E0B] cursor-pointer"
                            title="Parar instância"
                          >
                            <Square className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleAction(db, 'start')}
                            className="p-1.5 rounded bg-[#161D29] hover:bg-[#1E2738] text-[#10B981] cursor-pointer"
                            title="Iniciar instância"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(db)}
                          className="p-1.5 rounded bg-[#161D29] hover:bg-[#EF4444]/20 text-[#EF4444] cursor-pointer"
                          title="Remover instância"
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

      {/* Credentials Modal */}
      {secretModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#10141C] border border-[#242E3F] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1F2735] flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Credenciais · {secretModal.db.name}</h3>
              <button
                type="button"
                onClick={() => setSecretModal(null)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <div className="text-xs text-[#94A3B8] mb-1">Senha Descriptografada</div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-3 py-2 rounded-lg bg-[#090B0F] border border-[#1F2735] font-mono text-xs text-white break-all">
                    {secretModal.password}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(secretModal.password)}
                    className="p-2 rounded-lg bg-[#161D29] hover:bg-[#1E2738] text-[#CBD5E1] cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div>
                <div className="text-xs text-[#94A3B8] mb-1">Connection String (Rede Interna Docker)</div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-3 py-2 rounded-lg bg-[#090B0F] border border-[#1F2735] font-mono text-xs text-[#6EE7B7] break-all">
                    {secretModal.connectionUri}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(secretModal.connectionUri)}
                    className="p-2 rounded-lg bg-[#161D29] hover:bg-[#1E2738] text-[#CBD5E1] cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Compose Snippet Modal */}
      {snippetDb && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-[#10141C] border border-[#242E3F] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1F2735] flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Docker Compose · {snippetDb.name}</h3>
              <button
                type="button"
                onClick={() => setSnippetDb(null)}
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6">
              <pre className="p-4 rounded-lg bg-[#090B0F] border border-[#1F2735] font-mono text-xs text-[#6EE7B7] overflow-x-auto">
                {snippetDb.composeSnippet}
              </pre>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={deleteTarget !== null}
        title="Excluir Banco Docker"
        description="A instância do banco de dados e suas credenciais criptografadas serão removidas do catálogo."
        targetLabel={deleteTarget ? `${deleteTarget.name} (${deleteTarget.engine}:${deleteTarget.version})` : undefined}
        confirmLabel="Excluir Banco"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setDeleting(true);
          try {
            await handleAction(deleteTarget, 'delete');
            setDeleteTarget(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};

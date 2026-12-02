import React, { useCallback, useEffect, useState } from 'react';
import { Key, Lock, Plus, Shield, Trash2 } from 'lucide-react';
import { apiRequest } from '../api';
import type { FirewallRule, SshKeyItem } from '../types';
import { ConfirmModal } from './ConfirmModal';

interface SecurityViewProps {
  mode: 'firewall' | 'ssh';
  isAdmin: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const SecurityView: React.FC<SecurityViewProps> = ({ mode, isAdmin, onNotify }) => {
  // Firewall state
  const [rules, setRules] = useState<FirewallRule[]>([]);
  const [sshPort, setSshPort] = useState<number>(22);
  const [action, setAction] = useState<'allow' | 'deny'>('allow');
  const [port, setPort] = useState<string>('8080');
  const [protocol, setProtocol] = useState<'tcp' | 'udp' | 'any'>('tcp');
  const [sourceIp, setSourceIp] = useState('Anywhere');
  const [comment, setComment] = useState('');

  // SSH keys state
  const [keys, setKeys] = useState<SshKeyItem[]>([]);
  const [keyLabel, setKeyLabel] = useState('');
  const [publicKey, setPublicKey] = useState('');

  // Confirmation modal state
  const [confirmRule, setConfirmRule] = useState<FirewallRule | null>(null);
  const [confirmKey, setConfirmKey] = useState<SshKeyItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadFirewall = useCallback(async () => {
    try {
      const data = await apiRequest<{ rules: FirewallRule[]; sshPort: number }>('/api/firewall');
      setRules(data.rules);
      setSshPort(data.sshPort);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar regras UFW.', 'error');
    }
  }, [onNotify]);

  const loadSshKeys = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const data = await apiRequest<{ keys: SshKeyItem[] }>('/api/ssh-keys');
      setKeys(data.keys);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar chaves SSH.', 'error');
    }
  }, [isAdmin, onNotify]);

  useEffect(() => {
    if (mode === 'firewall') {
      loadFirewall();
    } else {
      loadSshKeys();
    }
  }, [mode, loadFirewall, loadSshKeys]);

  async function handleAddRule(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/firewall', {
        method: 'POST',
        body: { action, port: Number(port), protocol, sourceIp, comment },
      });
      setComment('');
      onNotify(`Regra UFW ${action.toUpperCase()} ${port}/${protocol} registrada.`);
      await loadFirewall();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Regra rejeitada.', 'error');
    }
  }

  async function handleDeleteRule(rule: FirewallRule) {
    try {
      await apiRequest(`/api/firewall/${rule.id}`, { method: 'DELETE' });
      onNotify(`Regra ${rule.port}/${rule.protocol} removida.`);
      await loadFirewall();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Remoção bloqueada.', 'error');
    }
  }

  async function handleAddKey(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/ssh-keys', {
        method: 'POST',
        body: { label: keyLabel, publicKey },
      });
      setKeyLabel('');
      setPublicKey('');
      onNotify('Chave pública SSH adicionada ao authorized_keys gerenciado.');
      await loadSshKeys();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao adicionar chave SSH.', 'error');
    }
  }

  async function handleDeleteKey(item: SshKeyItem) {
    try {
      await apiRequest(`/api/ssh-keys/${item.id}`, { method: 'DELETE' });
      onNotify(`Chave "${item.label}" revogada.`);
      await loadSshKeys();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao revogar chave.', 'error');
    }
  }

  if (mode === 'firewall') {
    return (
      <div className="space-y-6">
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Shield className="w-5 h-5 text-[#10B981]" />
            <div>
              <div className="text-sm font-semibold text-white">
                Trava de Proteção SSH Ativa (Porta {sshPort}/tcp)
              </div>
              <div className="text-xs text-[#94A3B8]">
                Qualquer tentativa de negar ou remover a regra da porta SSH ativa é rejeitada tanto no painel quanto em <code className="text-[#CBD5E1]">bin/panel-wrapper.sh</code>.
              </div>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleAddRule}
          className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
        >
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Ação</label>
            <select
              value={action}
              onChange={(e) => setAction(e.target.value as 'allow' | 'deny')}
              className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs text-white focus:outline-none focus:border-[#3B82F6]"
            >
              <option value="allow">ALLOW</option>
              <option value="deny">DENY</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Porta</label>
            <input
              type="number"
              min={1}
              max={65535}
              required
              value={port}
              onChange={(e) => setPort(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs font-mono tabular-nums text-white focus:outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Protocolo</label>
            <select
              value={protocol}
              onChange={(e) => setProtocol(e.target.value as 'tcp' | 'udp' | 'any')}
              className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs text-white focus:outline-none focus:border-[#3B82F6]"
            >
              <option value="tcp">TCP</option>
              <option value="udp">UDP</option>
              <option value="any">ANY</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Origem</label>
            <input
              type="text"
              value={sourceIp}
              onChange={(e) => setSourceIp(e.target.value)}
              placeholder="Anywhere"
              className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs font-mono text-white focus:outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Comentário</label>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Opcional"
              className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs text-white focus:outline-none focus:border-[#3B82F6]"
            />
          </div>
          <button
            type="submit"
            disabled={!isAdmin}
            className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-xs font-medium text-white transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Aplicar Regra
          </button>
        </form>

        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                  <th className="py-3 px-6 font-medium">Porta / Proto</th>
                  <th className="py-3 px-6 font-medium">Ação</th>
                  <th className="py-3 px-6 font-medium">Origem</th>
                  <th className="py-3 px-6 font-medium">Comentário</th>
                  <th className="py-3 px-6 font-medium text-right">Remover</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18202C] text-sm">
                {rules.map((r) => (
                  <tr key={r.id} className="hover:bg-[#141A24] transition-colors">
                    <td className="py-3.5 px-6 font-mono tabular-nums text-xs text-white whitespace-nowrap">
                      {r.port}/{r.protocol}
                      {r.locked_ssh === 1 && (
                        <span className="ml-2 text-[#10B981] inline-flex items-center gap-1">
                          <Lock className="w-3 h-3" /> Trava SSH
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 font-mono text-xs whitespace-nowrap">
                      <span className={r.action === 'allow' ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                        {r.action.toUpperCase()} {r.direction}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 font-mono text-xs text-[#94A3B8]">{r.source_ip}</td>
                    <td className="py-3.5 px-6 text-xs text-[#94A3B8]">{r.comment || '—'}</td>
                    <td className="py-3.5 px-6 text-right">
                      <button
                        type="button"
                        onClick={() => setConfirmRule(r)}
                        className="p-1.5 rounded bg-[#161D29] hover:bg-[#EF4444]/20 text-[#EF4444] transition-colors cursor-pointer"
                        title="Remover regra UFW"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <ConfirmModal
          open={confirmRule !== null}
          title="Remover Regra do Firewall UFW"
          description="A regra será removida da política ativa do firewall."
          targetLabel={confirmRule ? `${confirmRule.action.toUpperCase()} ${confirmRule.port}/${confirmRule.protocol} (${confirmRule.source_ip})` : undefined}
          confirmLabel="Remover Regra"
          busy={deleting}
          onCancel={() => setConfirmRule(null)}
          onConfirm={async () => {
            if (!confirmRule) return;
            setDeleting(true);
            try {
              await handleDeleteRule(confirmRule);
              setConfirmRule(null);
            } finally {
              setDeleting(false);
            }
          }}
        />
      </div>
    );
  }

  // SSH Keys mode
  if (!isAdmin) {
    return (
      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-8 text-sm text-[#FCA5A5]">
        Acesso restrito (403): apenas administradores podem visualizar ou alterar chaves públicas SSH.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleAddKey} className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Key className="w-4 h-4 text-[#3B82F6]" />
          Cadastrar Chave Pública SSH (authorized_keys)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-[#94A3B8] mb-1">Rótulo</label>
            <input
              type="text"
              required
              value={keyLabel}
              onChange={(e) => setKeyLabel(e.target.value)}
              placeholder="macbook-engenharia"
              className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs text-white focus:outline-none focus:border-[#3B82F6]"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs text-[#94A3B8] mb-1">Chave Pública (ssh-ed25519 / ssh-rsa)</label>
            <input
              type="text"
              required
              value={publicKey}
              onChange={(e) => setPublicKey(e.target.value)}
              placeholder="ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI..."
              className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] font-mono text-xs text-white focus:outline-none focus:border-[#3B82F6]"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white cursor-pointer"
          >
            Adicionar Chave SSH
          </button>
        </div>
      </form>

      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
        {keys.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#94A3B8]">
            Nenhuma chave pública cadastrada via painel.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                  <th className="py-3 px-6 font-medium">Rótulo</th>
                  <th className="py-3 px-6 font-medium">Algoritmo</th>
                  <th className="py-3 px-6 font-medium">Fingerprint SHA256</th>
                  <th className="py-3 px-6 font-medium">Autor</th>
                  <th className="py-3 px-6 font-medium text-right">Revogar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#18202C] text-sm">
                {keys.map((k) => (
                  <tr key={k.id} className="hover:bg-[#141A24] transition-colors">
                    <td className="py-3.5 px-6 font-medium text-white">{k.label}</td>
                    <td className="py-3.5 px-6 font-mono text-xs text-[#94A3B8]">{k.key_type}</td>
                    <td className="py-3.5 px-6 font-mono text-xs text-[#6EE7B7]">{k.fingerprint}</td>
                    <td className="py-3.5 px-6 text-xs text-[#94A3B8]">{k.added_by}</td>
                    <td className="py-3.5 px-6 text-right">
                      <button
                        type="button"
                        onClick={() => setConfirmKey(k)}
                        className="p-1.5 rounded bg-[#161D29] hover:bg-[#EF4444]/20 text-[#EF4444] cursor-pointer"
                        title="Revogar chave"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmKey !== null}
        title="Revogar Chave Pública SSH"
        description="Esta chave pública perderá imediatamente o acesso SSH ao servidor."
        targetLabel={confirmKey ? `${confirmKey.label} (${confirmKey.fingerprint})` : undefined}
        confirmLabel="Revogar Chave"
        busy={deleting}
        onCancel={() => setConfirmKey(null)}
        onConfirm={async () => {
          if (!confirmKey) return;
          setDeleting(true);
          try {
            await handleDeleteKey(confirmKey);
            setConfirmKey(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};

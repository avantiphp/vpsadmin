import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { apiRequest } from '../api';
import type { AuditLogRow, PanelUserRow, UserRole } from '../types';

interface UsersAuditViewProps {
  isAdmin: boolean;
  currentUserId: number;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const UsersAuditView: React.FC<UsersAuditViewProps> = ({ isAdmin, currentUserId, onNotify }) => {
  const [users, setUsers] = useState<PanelUserRow[]>([]);
  const [audits, setAudits] = useState<AuditLogRow[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('operator');

  const loadAll = useCallback(async () => {
    try {
      const auditData = await apiRequest<{ logs: AuditLogRow[] }>('/api/audit');
      setAudits(auditData.logs);

      if (isAdmin) {
        const userData = await apiRequest<{ users: PanelUserRow[] }>('/api/users');
        setUsers(userData.users);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao carregar usuários e auditoria.', 'error');
    }
  }, [isAdmin, onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/users', {
        method: 'POST',
        body: { username, password, role },
      });
      setUsername('');
      setPassword('');
      onNotify(`Conta "${username}" (${role}) criada com sucesso.`);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao criar usuário.', 'error');
    }
  }

  async function handleToggleActive(user: PanelUserRow) {
    try {
      await apiRequest(`/api/users/${user.id}`, {
        method: 'PATCH',
        body: { active: user.active !== 1 },
      });
      onNotify(`Estado da conta "${user.username}" atualizado.`);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao atualizar usuário.', 'error');
    }
  }

  return (
    <div className="space-y-6">
      {isAdmin ? (
        <>
          <form
            onSubmit={handleCreateUser}
            className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Usuário</label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="operador-plantao"
                className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs text-white focus:outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Senha (mín. 8)</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs text-white focus:outline-none focus:border-[#3B82F6]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Perfil RBAC</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 rounded-lg bg-[#090B0F] border border-[#242E3F] text-xs text-white focus:outline-none focus:border-[#3B82F6]"
              >
                <option value="operator">operator (operação diária)</option>
                <option value="admin">admin (irrestrito)</option>
              </select>
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-xs font-medium text-white flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Criar Conta
            </button>
          </form>

          <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-[#1F2735] text-sm font-semibold text-white">
              Contas RBAC Cadastradas
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                    <th className="py-3 px-6 font-medium">Usuário</th>
                    <th className="py-3 px-6 font-medium">Perfil</th>
                    <th className="py-3 px-6 font-medium">Estado</th>
                    <th className="py-3 px-6 font-medium">Criado em</th>
                    <th className="py-3 px-6 font-medium text-right">Controle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18202C] text-sm">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-[#141A24]">
                      <td className="py-3 px-6 font-medium text-white">{u.username}</td>
                      <td className="py-3 px-6 font-mono text-xs text-[#CBD5E1]">{u.role}</td>
                      <td className="py-3 px-6 font-mono text-xs">
                        {u.active === 1 ? (
                          <span className="text-[#10B981]">Ativo</span>
                        ) : (
                          <span className="text-[#EF4444]">Desativado</span>
                        )}
                      </td>
                      <td className="py-3 px-6 font-mono tabular-nums text-xs text-[#64748B]">{u.created_at}</td>
                      <td className="py-3 px-6 text-right">
                        {u.id !== currentUserId ? (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className="px-2.5 py-1 rounded bg-[#161D29] hover:bg-[#1E2738] text-xs text-[#CBD5E1] cursor-pointer"
                          >
                            {u.active === 1 ? 'Desativar' : 'Reativar'}
                          </button>
                        ) : (
                          <span className="text-xs text-[#64748B]">Sessão atual</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5 text-xs text-[#94A3B8]">
          Perfil <code className="text-white">operator</code>: gestão de contas restrita a administradores. Abaixo está a trilha recente de auditoria operacional.
        </div>
      )}

      {/* Audit Trail */}
      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1F2735] text-sm font-semibold text-white">
          Trilha de Auditoria (audit_logs)
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                <th className="py-3 px-6 font-medium">Data / Hora</th>
                <th className="py-3 px-6 font-medium">Usuário</th>
                <th className="py-3 px-6 font-medium">Ação</th>
                <th className="py-3 px-6 font-medium">Alvo</th>
                <th className="py-3 px-6 font-medium">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#18202C] text-xs font-mono">
              {audits.map((a) => (
                <tr key={a.id} className="hover:bg-[#141A24]">
                  <td className="py-2.5 px-6 text-[#64748B] tabular-nums whitespace-nowrap">{a.created_at}</td>
                  <td className="py-2.5 px-6 text-white whitespace-nowrap">{a.username}</td>
                  <td
                    className={`py-2.5 px-6 whitespace-nowrap ${
                      a.action.includes('forbidden') || a.action.includes('blocked') || a.action.includes('failed')
                        ? 'text-[#EF4444]'
                        : 'text-[#38BDF8]'
                    }`}
                  >
                    {a.action}
                  </td>
                  <td className="py-2.5 px-6 text-[#CBD5E1]">{a.target}</td>
                  <td className="py-2.5 px-6 text-[#64748B] tabular-nums">{a.ip_address}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

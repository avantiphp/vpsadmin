import React, { useState } from 'react';
import { Lock, Server, ShieldCheck } from 'lucide-react';
import { apiRequest, setAuthTokens } from '../api';
import type { AuthUser } from '../types';

interface AuthScreenProps {
  needsSetup: boolean;
  onAuthenticated: (payload: { user: AuthUser; permissions: string[]; csrfToken: string }) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ needsSetup, onAuthenticated }) => {
  const [username, setUsername] = useState(needsSetup ? 'admin' : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (needsSetup && password !== confirmPassword) {
      setError('As senhas informadas não conferem.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const data = await apiRequest<{
        token: string;
        csrfToken: string;
        user: AuthUser;
        permissions: string[];
      }>(endpoint, {
        method: 'POST',
        body: { username, password },
      });

      setAuthTokens(data.token, data.csrfToken);
      onAuthenticated({
        user: data.user,
        permissions: data.permissions,
        csrfToken: data.csrfToken,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na autenticação.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#090B0F] text-[#E6EDF5] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-[#10141C] border border-[#1F2735] rounded-xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-9 h-9 rounded-lg bg-[#161D29] border border-[#263144] flex items-center justify-center text-[#3B82F6]">
            <Server className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-white">RunwayVPS</h1>
            <p className="text-xs text-[#8A94A6]">Painel Administrativo Single-Node</p>
          </div>
        </div>

        <div className="mb-6 pb-5 border-b border-[#1F2735]">
          <h2 className="text-base font-semibold text-white mb-1">
            {needsSetup ? 'Configuração Inicial do Administrador' : 'Autenticação no Nó VPS'}
          </h2>
          <p className="text-sm text-[#94A3B8] leading-relaxed">
            {needsSetup
              ? 'Nenhuma conta cadastrada no SQLite local. Crie o administrador principal para assumir o controle do servidor.'
              : 'Informe suas credenciais de administrador ou operador para acessar o painel.'}
          </p>
        </div>

        {error && (
          <div className="mb-5 px-3.5 py-2.5 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 text-sm text-[#FCA5A5]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="auth-user" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Usuário
            </label>
            <input
              id="auth-user"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#090B0F] border border-[#242E3F] text-sm text-white placeholder:text-[#4B5565] focus:outline-none focus:border-[#3B82F6]"
            />
          </div>

          <div>
            <label htmlFor="auth-pass" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Senha {needsSetup && <span className="text-[#64748B]">(mínimo 8 caracteres)</span>}
            </label>
            <input
              id="auth-pass"
              type="password"
              required
              minLength={needsSetup ? 8 : 1}
              autoComplete={needsSetup ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#090B0F] border border-[#242E3F] text-sm text-white placeholder:text-[#4B5565] focus:outline-none focus:border-[#3B82F6]"
            />
          </div>

          {needsSetup && (
            <div>
              <label htmlFor="auth-pass-confirm" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Confirmar senha
              </label>
              <input
                id="auth-pass-confirm"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#090B0F] border border-[#242E3F] text-sm text-white placeholder:text-[#4B5565] focus:outline-none focus:border-[#3B82F6]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full mt-2 px-4 py-2.5 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-sm font-medium text-white transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {needsSetup ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            {submitting
              ? 'Processando...'
              : needsSetup
                ? 'Criar Conta Administrador'
                : 'Entrar no Painel'}
          </button>
        </form>

        <div className="mt-6 pt-4 border-t border-[#1F2735] flex items-center justify-between text-xs text-[#64748B]">
          <span>Sessão SQLite · Proteção CSRF</span>
          <span>RBAC admin / operator</span>
        </div>
      </div>
    </div>
  );
};

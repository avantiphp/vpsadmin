import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Box,
  Container,
  Database,
  FileText,
  Key,
  LogOut,
  Menu,
  Server,
  Shield,
  TerminalSquare,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { apiRequest, clearAuthTokens } from './api';
import { AuthScreen } from './components/AuthScreen';
import { TelemetryView } from './components/TelemetryView';
import { AppsView } from './components/AppsView';
import { DockerManagerView } from './components/DockerManagerView';
import { DatabasesView } from './components/DatabasesView';
import { SecurityView } from './components/SecurityView';
import { LogsView } from './components/LogsView';
import { WebConsoleView } from './components/WebConsoleView';
import { MaintenanceDeployView } from './components/MaintenanceDeployView';
import { UsersAuditView } from './components/UsersAuditView';
import { DocsView } from './components/DocsView';
import type { AuthStatus, AuthUser } from './types';

type SectionId =
  | 'telemetry'
  | 'apps'
  | 'docker'
  | 'databases'
  | 'firewall'
  | 'ssh'
  | 'logs'
  | 'console'
  | 'maintenance'
  | 'users'
  | 'docs';

const NAV_ITEMS: Array<{
  id: SectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}> = [
  { id: 'telemetry', label: 'Telemetria', icon: Activity },
  { id: 'apps', label: 'Aplicações', icon: Box },
  { id: 'docker', label: 'Gerenciador Docker', icon: Container },
  { id: 'databases', label: 'Bancos Docker', icon: Database },
  { id: 'firewall', label: 'Firewall UFW', icon: Shield },
  { id: 'ssh', label: 'Chaves SSH', icon: Key, adminOnly: true },
  { id: 'logs', label: 'Logs', icon: FileText },
  { id: 'console', label: 'Console Web', icon: TerminalSquare, adminOnly: true },
  { id: 'maintenance', label: 'Manutenção & Deploy', icon: Wrench },
  { id: 'users', label: 'Usuários & Auditoria', icon: Users },
  { id: 'docs', label: 'Documentação', icon: BookOpen },
];

export default function App() {
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [activeSection, setActiveSection] = useState<SectionId>('telemetry');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const checkStatus = useCallback(async () => {
    try {
      const status = await apiRequest<AuthStatus>('/api/auth/status');
      setNeedsSetup(status.needsSetup);
      if (status.authenticated && status.user) {
        setUser(status.user);
        setPermissions(status.permissions);
        if (status.csrfToken) {
          // Ensure cookie-backed sessions also keep CSRF token in memory
          const { setAuthTokens } = await import('./api');
          setAuthTokens(null, status.csrfToken);
        }
      } else {
        setUser(null);
        setPermissions([]);
      }
    } catch {
      setUser(null);
    } finally {
      setLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    checkStatus();
  }, [checkStatus]);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network error
    }
    clearAuthTokens();
    setUser(null);
    setPermissions([]);
    setActiveSection('telemetry');
  }

  if (loadingAuth) {
    return (
      <div className="min-h-screen bg-[#090B0F] flex items-center justify-center text-sm text-[#64748B]">
        Inicializando painel single-node...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        needsSetup={needsSetup}
        onAuthenticated={(payload) => {
          setNeedsSetup(false);
          setUser(payload.user);
          setPermissions(payload.permissions);
        }}
      />
    );
  }

  const isAdmin = user.role === 'admin';
  const activeNav = NAV_ITEMS.find((item) => item.id === activeSection) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#090B0F] text-[#E6EDF5] flex">
      {/* Desktop Sidebar (248px) */}
      <aside className="hidden lg:flex lg:w-[248px] lg:flex-col border-r border-[#1F2735] bg-[#0B0E14] shrink-0">
        <div className="h-16 px-6 flex items-center gap-2.5 border-b border-[#1F2735]">
          <Server className="w-4 h-4 text-[#3B82F6] shrink-0" />
          <span className="text-base font-semibold tracking-tight text-white whitespace-nowrap">
            RunwayVPS
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const restricted = Boolean(item.adminOnly && !isAdmin);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center justify-between gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#161E2B] text-white'
                    : 'text-[#8A94A6] hover:text-white hover:bg-[#111620]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#3B82F6]' : 'text-[#64748B]'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {restricted && <span className="text-[11px] font-mono text-[#64748B]">Admin</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#1F2735] space-y-3">
          <div className="text-xs text-[#8A94A6]">
            <div className="text-white font-medium truncate">{user.username}</div>
            <div className="font-mono text-[#64748B]">Perfil: {user.role}</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full px-3 py-2 rounded-lg bg-[#10141C] border border-[#1F2735] hover:border-[#334155] text-xs font-medium text-[#CBD5E1] flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Encerrar Sessão
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#0B0E14] border-r border-[#1F2735] flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-[#1F2735]">
              <span className="text-base font-semibold text-white">RunwayVPS</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#94A3B8] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2.5 cursor-pointer ${
                      active ? 'bg-[#161E2B] text-white' : 'text-[#8A94A6] hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>
          <div className="flex-1 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-6 border-b border-[#1F2735] flex items-center justify-between gap-8 bg-[#090B0F] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg bg-[#10141C] border border-[#1F2735] text-[#CBD5E1] cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-[#64748B] flex items-center gap-2 truncate">
              <span className="hidden sm:inline">Nó Single-Node</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="text-white font-semibold truncate">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs text-[#94A3B8]">
            <span className="hidden sm:inline font-mono whitespace-nowrap">
              {user.username} · {user.role}
            </span>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1360px] w-full mx-auto">
          {toast && (
            <div
              className={`mb-5 px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-4 ${
                toast.type === 'error'
                  ? 'bg-[#EF4444]/10 border-[#EF4444]/30 text-[#FCA5A5]'
                  : 'bg-[#10B981]/10 border-[#10B981]/30 text-[#6EE7B7]'
              }`}
            >
              <span>{toast.message}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-current opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeSection === 'telemetry' && (
            <TelemetryView
              canExportDiagnostic={permissions.includes('diagnostic.export')}
              onNotify={notify}
            />
          )}
          {activeSection === 'apps' && (
            <AppsView
              canRevealEnv={permissions.includes('app.env.reveal')}
              onNotify={notify}
            />
          )}
          {activeSection === 'docker' && (
            <DockerManagerView isAdmin={isAdmin} onNotify={notify} />
          )}
          {activeSection === 'databases' && (
            <DatabasesView isAdmin={isAdmin} onNotify={notify} />
          )}
          {activeSection === 'firewall' && (
            <SecurityView mode="firewall" isAdmin={isAdmin} onNotify={notify} />
          )}
          {activeSection === 'ssh' && (
            <SecurityView mode="ssh" isAdmin={isAdmin} onNotify={notify} />
          )}
          {activeSection === 'logs' && <LogsView onNotify={notify} />}
          {activeSection === 'console' && (
            <WebConsoleView isAdmin={isAdmin} onNotify={notify} />
          )}
          {activeSection === 'maintenance' && (
            <MaintenanceDeployView onNotify={notify} />
          )}
          {activeSection === 'users' && (
            <UsersAuditView isAdmin={isAdmin} currentUserId={user.id} onNotify={notify} />
          )}
          {activeSection === 'docs' && <DocsView />}
        </main>
      </div>
    </div>
  );
}

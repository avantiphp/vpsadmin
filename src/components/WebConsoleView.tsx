import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { Lock, TerminalSquare } from 'lucide-react';
import { apiRequest } from '../api';

interface WebConsoleViewProps {
  isAdmin: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const WebConsoleView: React.FC<WebConsoleViewProps> = ({ isAdmin, onNotify }) => {
  const [unlocked, setUnlocked] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [allowlist, setAllowlist] = useState<Array<{ command: string; description: string }>>([]);
  const [password, setPassword] = useState('');
  const [reauthing, setReauthing] = useState(false);

  const termContainerRef = useRef<HTMLDivElement | null>(null);
  const xtermRef = useRef<XTerm | null>(null);
  const inputBufferRef = useRef<string>('');

  const loadStatus = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const data = await apiRequest<{
        unlocked: boolean;
        remainingSeconds: number;
        allowlist: Array<{ command: string; description: string }>;
      }>('/api/console/status');
      setUnlocked(data.unlocked);
      setRemainingSeconds(data.remainingSeconds);
      setAllowlist(data.allowlist);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao consultar status do console.', 'error');
    }
  }, [isAdmin, onNotify]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!unlocked || remainingSeconds <= 0) return;
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setUnlocked(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [unlocked, remainingSeconds]);

  const executeCommand = useCallback(
    async (cmd: string) => {
      const term = xtermRef.current;
      if (!term) return;
      const trimmed = cmd.trim();

      if (trimmed === 'clear') {
        term.clear();
        term.write('\x1b[38;5;75mpanel-node\x1b[0m:~$ ');
        return;
      }

      if (!trimmed) {
        term.write('\r\n\x1b[38;5;75mpanel-node\x1b[0m:~$ ');
        return;
      }

      try {
        const res = await apiRequest<{ ok: boolean; output: string }>('/api/console/exec', {
          method: 'POST',
          body: { command: trimmed },
        });
        const formatted = res.output.replace(/\n/g, '\r\n');
        term.write(`\r\n${res.ok ? formatted : `\x1b[31m${formatted}\x1b[0m`}\r\n\x1b[38;5;75mpanel-node\x1b[0m:~$ `);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha na execução.';
        term.write(`\r\n\x1b[31m${msg}\x1b[0m\r\n\x1b[38;5;75mpanel-node\x1b[0m:~$ `);
        if (msg.includes('Reautenticação expirada')) {
          setUnlocked(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!unlocked || !termContainerRef.current) return;

    const term = new XTerm({
      cursorBlink: true,
      fontFamily: 'JetBrains Mono, monospace',
      fontSize: 13,
      theme: {
        background: '#090B0F',
        foreground: '#E6EDF5',
        cursor: '#3B82F6',
        selectionBackground: 'rgba(59, 130, 246, 0.3)',
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(termContainerRef.current);
    fitAddon.fit();

    term.writeln('RunwayVPS Console Auditado (xterm.js)');
    term.writeln('Digite "help" para listar os comandos permitidos ou use os atalhos acima.');
    term.write('\x1b[38;5;75mpanel-node\x1b[0m:~$ ');

    xtermRef.current = term;
    inputBufferRef.current = '';

    const dataSub = term.onData((chunk) => {
      if (chunk === '\r') {
        const cmd = inputBufferRef.current;
        inputBufferRef.current = '';
        executeCommand(cmd);
      } else if (chunk === '\u007F') {
        if (inputBufferRef.current.length > 0) {
          inputBufferRef.current = inputBufferRef.current.slice(0, -1);
          term.write('\b \b');
        }
      } else if (chunk >= ' ' && chunk <= '~') {
        inputBufferRef.current += chunk;
        term.write(chunk);
      }
    });

    const onResize = () => fitAddon.fit();
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      dataSub.dispose();
      term.dispose();
      xtermRef.current = null;
    };
  }, [unlocked, executeCommand]);

  async function handleReauth(e: React.FormEvent) {
    e.preventDefault();
    setReauthing(true);
    try {
      const data = await apiRequest<{ unlocked: boolean; remainingSeconds: number }>('/api/console/reauth', {
        method: 'POST',
        body: { password },
      });
      setUnlocked(data.unlocked);
      setRemainingSeconds(data.remainingSeconds);
      setPassword('');
      onNotify('Console web desbloqueado por 15 minutos.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Senha inválida.', 'error');
    } finally {
      setReauthing(false);
    }
  }

  if (!isAdmin) {
    return (
      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-8 text-sm text-[#FCA5A5]">
        Acesso restrito (403): o console web auditado é exclusivo para administradores.
      </div>
    );
  }

  const mm = String(Math.floor(remainingSeconds / 60)).padStart(2, '0');
  const ss = String(remainingSeconds % 60).padStart(2, '0');

  return (
    <div className="space-y-4">
      {!unlocked ? (
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-8 max-w-lg mx-auto">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-lg bg-[#161D29] border border-[#263144] flex items-center justify-center text-[#3B82F6]">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">Reautenticação Obrigatória</h3>
              <p className="text-xs text-[#8A94A6]">
                Confirme sua senha para liberar o console xterm.js por 15 minutos.
              </p>
            </div>
          </div>

          <form onSubmit={handleReauth} className="space-y-4">
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Digite sua senha de administrador"
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#090B0F] border border-[#242E3F] text-sm text-white focus:outline-none focus:border-[#3B82F6]"
            />
            <button
              type="submit"
              disabled={reauthing}
              className="w-full px-4 py-2.5 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
            >
              {reauthing ? 'Validando...' : 'Desbloquear Console (15 min)'}
            </button>
          </form>
        </div>
      ) : (
        <>
          <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
              <TerminalSquare className="w-4 h-4 text-[#10B981]" />
              <span>Sessão auditada ativa · Lista branca estrita sem shell arbitrário</span>
            </div>
            <div className="text-xs font-mono tabular-nums text-[#38BDF8]">
              Expira em {mm}:{ss}
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {allowlist.map((item) => (
              <button
                key={item.command}
                type="button"
                title={item.description}
                onClick={() => {
                  if (xtermRef.current) {
                    xtermRef.current.write(item.command);
                    executeCommand(item.command);
                  }
                }}
                className="px-2.5 py-1 rounded bg-[#10141C] border border-[#1F2735] hover:border-[#3B82F6] font-mono text-xs text-[#CBD5E1] transition-colors cursor-pointer"
              >
                {item.command}
              </button>
            ))}
          </div>

          <div className="bg-[#090B0F] border border-[#1F2735] rounded-xl p-3">
            <div ref={termContainerRef} className="w-full h-[380px]" />
          </div>
        </>
      )}
    </div>
  );
};

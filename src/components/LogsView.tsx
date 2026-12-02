import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { apiRequest } from '../api';
import type { LogEntry } from '../types';

interface LogsViewProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const LogsView: React.FC<LogsViewProps> = ({ onNotify }) => {
  const [source, setSource] = useState<'all' | 'syslog' | 'auth' | 'docker'>('all');
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ source, q: query });
      const data = await apiRequest<{ entries: LogEntry[] }>(`/api/logs?${params.toString()}`);
      setEntries(data.entries);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao consultar logs.', 'error');
    } finally {
      setLoading(false);
    }
  }, [source, query, onNotify]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#10141C] border border-[#1F2735] rounded-lg">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'syslog', label: 'Syslog' },
              { id: 'auth', label: 'Auth' },
              { id: 'docker', label: 'Containers' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSource(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                source === tab.id ? 'bg-[#1B2332] text-white' : 'text-[#8A94A6] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-1 max-w-md justify-end">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrar por texto, IP ou usuário..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#10141C] border border-[#1F2735] text-xs text-white placeholder:text-[#4B5565] focus:outline-none focus:border-[#3B82F6]"
            />
          </div>
          <button
            type="button"
            onClick={loadLogs}
            className="px-3 py-1.5 rounded-lg bg-[#10141C] border border-[#1F2735] hover:border-[#334155] text-xs text-[#CBD5E1] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Recarregar
          </button>
        </div>
      </div>

      <div className="bg-[#090B0F] border border-[#1F2735] rounded-xl overflow-hidden">
        <div className="max-h-[540px] overflow-y-auto divide-y divide-[#131822] font-mono text-xs">
          {loading ? (
            <div className="p-6 text-[#64748B]">Consultando registros...</div>
          ) : entries.length === 0 ? (
            <div className="p-8 text-center text-[#64748B]">Nenhum evento correspondente ao filtro atual.</div>
          ) : (
            entries.map((entry, idx) => (
              <div key={idx} className="px-4 py-2.5 flex items-start gap-3 hover:bg-[#10141C]">
                <span className="text-[#475569] tabular-nums shrink-0 w-20">
                  {entry.timestamp.slice(11, 19)}
                </span>
                <span className="text-[#64748B] shrink-0 w-16">{entry.source}</span>
                <span
                  className={`shrink-0 w-12 font-semibold ${
                    entry.level === 'error'
                      ? 'text-[#EF4444]'
                      : entry.level === 'warn'
                        ? 'text-[#F59E0B]'
                        : 'text-[#10B981]'
                  }`}
                >
                  {entry.level.toUpperCase()}
                </span>
                <span className="text-[#CBD5E1] break-all">{entry.message}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

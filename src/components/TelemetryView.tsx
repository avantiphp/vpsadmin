import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Download, Pause, Play, RefreshCw } from 'lucide-react';
import { apiDownloadBlob, apiRequest } from '../api';
import type { HostTelemetry, MetricSample } from '../types';

interface TelemetryViewProps {
  canExportDiagnostic: boolean;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export const TelemetryView: React.FC<TelemetryViewProps> = ({ canExportDiagnostic, onNotify }) => {
  const [current, setCurrent] = useState<HostTelemetry | null>(null);
  const [history, setHistory] = useState<MetricSample[]>([]);
  const [polling, setPolling] = useState(true);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const loadTelemetry = useCallback(async () => {
    try {
      const data = await apiRequest<{ current: HostTelemetry; history: MetricSample[] }>('/api/telemetry');
      setCurrent(data.current);
      setHistory(data.history);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Falha ao coletar telemetria.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadTelemetry();
  }, [loadTelemetry]);

  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => {
      loadTelemetry();
    }, 4000);
    return () => clearInterval(timer);
  }, [polling, loadTelemetry]);

  async function handleExport() {
    setExporting(true);
    try {
      await apiDownloadBlob('/api/diagnostics/export', `vps-diagnostic-${Date.now()}.json`);
      onNotify('Diagnóstico JSON exportado com sucesso.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erro ao exportar diagnóstico.', 'error');
    } finally {
      setExporting(false);
    }
  }

  if (loading && !current) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-28 rounded-xl bg-[#10141C] border border-[#1F2735] animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-[#10141C] border border-[#1F2735] animate-pulse" />
      </div>
    );
  }

  if (!current) return null;

  const chartPoints = history.length > 0
    ? history
    : [
        {
          cpu_pct: current.cpuPct,
          ram_used_mb: current.ramUsedMb,
          ram_total_mb: current.ramTotalMb,
          ram_pct: current.ramPct,
          swap_pct: current.swapPct,
          disk_pct: current.diskPct,
          load_1m: current.loadAvg[0],
          created_at: current.sampledAt,
        },
      ];

  const svgWidth = 840;
  const svgHeight = 200;
  const padX = 12;
  const padY = 16;
  const usableW = svgWidth - padX * 2;
  const usableH = svgHeight - padY * 2;

  const buildPath = (accessor: (item: MetricSample) => number) => {
    if (chartPoints.length === 1) {
      const y = padY + usableH - (Math.min(100, Math.max(0, accessor(chartPoints[0]))) / 100) * usableH;
      return `M ${padX} ${y} L ${svgWidth - padX} ${y}`;
    }
    return chartPoints
      .map((pt, i) => {
        const x = padX + (i / (chartPoints.length - 1)) * usableW;
        const y = padY + usableH - (Math.min(100, Math.max(0, accessor(pt))) / 100) * usableH;
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const cpuPath = buildPath((p) => p.cpu_pct);
  const ramPath = buildPath((p) => p.ram_pct);

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="text-xs text-[#94A3B8] font-mono tabular-nums flex flex-wrap items-center gap-2">
          <span className="text-white font-medium">{current.hostname}</span>
          <span aria-hidden="true">·</span>
          <span>{current.arch}</span>
          <span aria-hidden="true">·</span>
          <span>{current.cpuCores} vCPU</span>
          <span aria-hidden="true">·</span>
          <span>Uptime {formatUptime(current.uptimeSeconds)}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPolling((p) => !p)}
            className="px-3 py-1.5 rounded-lg bg-[#10141C] border border-[#1F2735] hover:border-[#334155] text-xs font-medium text-[#CBD5E1] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {polling ? <Pause className="w-3.5 h-3.5 text-[#3B82F6]" /> : <Play className="w-3.5 h-3.5 text-[#94A3B8]" />}
            {polling ? 'Polling 4s ativo' : 'Polling pausado'}
          </button>

          <button
            type="button"
            onClick={loadTelemetry}
            className="px-3 py-1.5 rounded-lg bg-[#10141C] border border-[#1F2735] hover:border-[#334155] text-xs font-medium text-[#CBD5E1] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Atualizar
          </button>

          {canExportDiagnostic && (
            <button
              type="button"
              onClick={handleExport}
              disabled={exporting}
              className="px-3.5 py-1.5 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-xs font-medium text-white transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? 'Exportando...' : 'Exportar Diagnóstico JSON'}
            </button>
          )}
        </div>
      </div>

      {/* Threshold Alerts (>= 80%) */}
      {current.alerts.length > 0 && (
        <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 p-4 space-y-1.5">
          {current.alerts.map((alert) => (
            <div key={alert.resource} className="flex items-center gap-2.5 text-sm text-[#FCD34D]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="font-medium">
                {alert.level === 'critical' ? 'Crítico:' : 'Atenção (>= 80%):'}
              </span>
              <span>{alert.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5">
          <div className="text-xs text-[#8A94A6] mb-2">Uso de CPU</div>
          <div className="text-2xl font-semibold text-white font-mono tabular-nums">
            {current.cpuPct.toFixed(1)}%
          </div>
          <div className="mt-3 h-1.5 w-full bg-[#18202C] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#3B82F6] transition-all duration-300"
              style={{ width: `${Math.min(100, current.cpuPct)}%` }}
            />
          </div>
          <div className="mt-2 text-xs text-[#64748B] font-mono tabular-nums">
            {current.cpuCores} núcleos ativos
          </div>
        </div>

        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5">
          <div className="text-xs text-[#8A94A6] mb-2">Memória RAM</div>
          <div
            className={`text-2xl font-semibold font-mono tabular-nums ${
              current.ramPct >= 80 ? 'text-[#F59E0B]' : 'text-white'
            }`}
          >
            {current.ramPct.toFixed(1)}%
          </div>
          <div className="mt-3 h-1.5 w-full bg-[#18202C] rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                current.ramPct >= 80 ? 'bg-[#F59E0B]' : 'bg-[#10B981]'
              }`}
              style={{ width: `${Math.min(100, current.ramPct)}%` }}
            />
          </div>
          <div className="mt-2 text-xs text-[#64748B] font-mono tabular-nums">
            {current.ramUsedMb} MB / {current.ramTotalMb} MB
          </div>
        </div>

        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5">
          <div className="text-xs text-[#8A94A6] mb-2">Disco Raiz (/)</div>
          <div
            className={`text-2xl font-semibold font-mono tabular-nums ${
              current.diskPct >= 80 ? 'text-[#F59E0B]' : 'text-white'
            }`}
          >
            {current.diskPct.toFixed(1)}%
          </div>
          <div className="mt-3 h-1.5 w-full bg-[#18202C] rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                current.diskPct >= 80 ? 'bg-[#F59E0B]' : 'bg-[#38BDF8]'
              }`}
              style={{ width: `${Math.min(100, current.diskPct)}%` }}
            />
          </div>
          <div className="mt-2 text-xs text-[#64748B] font-mono tabular-nums">
            {current.diskUsedGb} GB / {current.diskTotalGb} GB
          </div>
        </div>

        <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-5">
          <div className="text-xs text-[#8A94A6] mb-2">Load Average & Swap</div>
          <div className="text-xl font-semibold text-white font-mono tabular-nums">
            {current.loadAvg[0].toFixed(2)} · {current.loadAvg[1].toFixed(2)} · {current.loadAvg[2].toFixed(2)}
          </div>
          <div className="mt-3 text-xs text-[#94A3B8] font-mono tabular-nums">
            1m / 5m / 15m
          </div>
          <div className="mt-2 text-xs text-[#64748B] font-mono tabular-nums">
            Swap: {current.swapUsedMb} MB / {current.swapTotalMb} MB ({current.swapPct}%)
          </div>
        </div>
      </div>

      {/* 24h Metric History Chart */}
      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Histórico de Telemetria (24h)</h3>
            <p className="text-xs text-[#8A94A6]">
              Amostragem compacta em SQLite (máximo 1 registro/min, retenção de 24 horas)
            </p>
          </div>
          <div className="flex items-center gap-5 text-xs font-mono tabular-nums text-[#94A3B8]">
            <span className="flex items-center gap-2">
              <span className="w-3 h-0.5 bg-[#3B82F6] inline-block" />
              CPU {current.cpuPct.toFixed(1)}%
            </span>
            <span className="flex items-center gap-2">
              <span className="w-3 h-0.5 bg-[#10B981] inline-block" />
              RAM {current.ramPct.toFixed(1)}%
            </span>
            <span className="text-[#64748B]">{history.length} amostras</span>
          </div>
        </div>

        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-48 block"
            role="img"
            aria-label="Gráfico de uso de CPU e Memória RAM nas últimas 24 horas"
          >
            {[25, 50, 75, 80].map((pct) => {
              const y = padY + usableH - (pct / 100) * usableH;
              const isThreshold = pct === 80;
              return (
                <g key={pct}>
                  <line
                    x1={padX}
                    y1={y}
                    x2={svgWidth - padX}
                    y2={y}
                    stroke={isThreshold ? 'rgba(245, 158, 11, 0.35)' : '#1B2230'}
                    strokeDasharray={isThreshold ? '4 4' : undefined}
                    strokeWidth="1"
                  />
                  <text
                    x={svgWidth - padX - 2}
                    y={y - 4}
                    textAnchor="end"
                    fill={isThreshold ? '#F59E0B' : '#475569'}
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {pct}%
                  </text>
                </g>
              );
            })}

            <path
              d={ramPath}
              fill="none"
              stroke="#10B981"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={cpuPath}
              fill="none"
              stroke="#3B82F6"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      {/* Core Services Status Table */}
      <div className="bg-[#10141C] border border-[#1F2735] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1F2735] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Serviços Core do Nó</h3>
            <p className="text-xs text-[#8A94A6]">Verificação direta de binários e sockets no sistema Linux</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1F2735] text-xs text-[#64748B]">
                <th className="py-3 px-6 font-medium">Serviço</th>
                <th className="py-3 px-6 font-medium">Estado</th>
                <th className="py-3 px-6 font-medium">Diagnóstico do Host</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#18202C] text-sm">
              {current.services.map((svc) => (
                <tr key={svc.id} className="hover:bg-[#141A24] transition-colors">
                  <td className="py-3.5 px-6 font-medium text-white whitespace-nowrap">{svc.name}</td>
                  <td className="py-3.5 px-6 whitespace-nowrap font-mono text-xs">
                    {svc.status === 'active' ? (
                      <span className="text-[#10B981]">Ativo</span>
                    ) : svc.status === 'inactive' ? (
                      <span className="text-[#F59E0B]">Inativo</span>
                    ) : (
                      <span className="text-[#94A3B8]">Não provisionado</span>
                    )}
                  </td>
                  <td className="py-3.5 px-6 text-[#94A3B8] text-xs">{svc.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

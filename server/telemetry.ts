import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { db } from './db.ts';

export interface HostTelemetry {
  hostname: string;
  platform: string;
  kernel: string;
  arch: string;
  uptimeSeconds: number;
  cpuCores: number;
  cpuPct: number;
  ramUsedMb: number;
  ramTotalMb: number;
  ramPct: number;
  swapUsedMb: number;
  swapTotalMb: number;
  swapPct: number;
  diskUsedGb: number;
  diskTotalGb: number;
  diskPct: number;
  loadAvg: [number, number, number];
  alerts: Array<{ resource: 'ram' | 'disk'; level: 'warning' | 'critical'; message: string; valuePct: number }>;
  services: Array<{
    id: string;
    name: string;
    status: 'active' | 'inactive' | 'unavailable';
    detail: string;
  }>;
  sampledAt: string;
}

let prevCpuTimes = readCpuAggregate();

function readCpuAggregate(): { idle: number; total: number } {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total +=
      cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

function measureCpuPct(): number {
  const current = readCpuAggregate();
  const deltaIdle = current.idle - prevCpuTimes.idle;
  const deltaTotal = current.total - prevCpuTimes.total;
  prevCpuTimes = current;
  if (deltaTotal <= 0) {
    const load1 = os.loadavg()[0] || 0;
    const cores = Math.max(1, os.cpus().length);
    return Math.min(100, Number(((load1 / cores) * 100).toFixed(1)));
  }
  const usage = ((deltaTotal - deltaIdle) / deltaTotal) * 100;
  return Math.max(0, Math.min(100, Number(usage.toFixed(1))));
}

function readMemAndSwap(): {
  ramTotalMb: number;
  ramUsedMb: number;
  ramPct: number;
  swapTotalMb: number;
  swapUsedMb: number;
  swapPct: number;
} {
  let ramTotalKb = Math.round(os.totalmem() / 1024);
  let ramAvailableKb = Math.round(os.freemem() / 1024);
  let swapTotalKb = 0;
  let swapFreeKb = 0;

  try {
    const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
    const lines = meminfo.split('\n');
    for (const line of lines) {
      const [key, rest] = line.split(':');
      if (!key || !rest) continue;
      const val = Number.parseInt(rest.trim().split(/\s+/)[0] || '0', 10);
      if (key === 'MemTotal') ramTotalKb = val;
      if (key === 'MemAvailable') ramAvailableKb = val;
      if (key === 'SwapTotal') swapTotalKb = val;
      if (key === 'SwapFree') swapFreeKb = val;
    }
  } catch {
    // Fallback to os.totalmem/os.freemem when /proc/meminfo is unavailable
  }

  const ramTotalMb = Math.max(1, Math.round(ramTotalKb / 1024));
  const ramUsedMb = Math.max(0, Math.round((ramTotalKb - ramAvailableKb) / 1024));
  const ramPct = Number(((ramUsedMb / ramTotalMb) * 100).toFixed(1));

  const swapTotalMb = Math.round(swapTotalKb / 1024);
  const swapUsedMb = Math.max(0, Math.round((swapTotalKb - swapFreeKb) / 1024));
  const swapPct = swapTotalMb > 0 ? Number(((swapUsedMb / swapTotalMb) * 100).toFixed(1)) : 0;

  return { ramTotalMb, ramUsedMb, ramPct, swapTotalMb, swapUsedMb, swapPct };
}

function readDiskRoot(): { diskUsedGb: number; diskTotalGb: number; diskPct: number } {
  try {
    const stats = fs.statfsSync('/');
    const totalBytes = stats.blocks * stats.bsize;
    const freeBytes = stats.bavail * stats.bsize;
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const diskTotalGb = Number((totalBytes / (1024 ** 3)).toFixed(1));
    const diskUsedGb = Number((usedBytes / (1024 ** 3)).toFixed(1));
    const diskPct = totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0;
    return { diskUsedGb, diskTotalGb, diskPct };
  } catch {
    return { diskUsedGb: 0, diskTotalGb: 0, diskPct: 0 };
  }
}

function binaryExists(name: string): boolean {
  try {
    execFileSync('which', [name], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function probeCoreServices(): HostTelemetry['services'] {
  const hasDockerSock = fs.existsSync('/var/run/docker.sock');
  const hasDockerBin = binaryExists('docker');
  const hasCaddy = binaryExists('caddy');
  const hasNginx = binaryExists('nginx');
  const hasUfw = binaryExists('ufw');

  return [
    {
      id: 'docker',
      name: 'Docker Engine',
      status: hasDockerSock ? 'active' : hasDockerBin ? 'inactive' : 'unavailable',
      detail: hasDockerSock
        ? 'Socket /var/run/docker.sock acessível'
        : hasDockerBin
          ? 'Binário instalado, daemon inativo'
          : 'Runtime isolado no nó gerenciado (modo catálogo local)',
    },
    {
      id: 'proxy',
      name: hasCaddy ? 'Caddy Proxy / TLS' : hasNginx ? 'Nginx Proxy / TLS' : 'Proxy Reverso (Caddy/Nginx)',
      status: hasCaddy || hasNginx ? 'active' : 'unavailable',
      detail: hasCaddy
        ? 'Caddy pronto com ACME SSL automático'
        : hasNginx
          ? 'Nginx pronto para vhosts SSL'
          : 'Gerador de configuração pronto; instalar via install.sh na VPS',
    },
    {
      id: 'ufw',
      name: 'Firewall UFW',
      status: hasUfw ? 'active' : 'unavailable',
      detail: hasUfw
        ? 'UFW presente com trava na porta SSH'
        : 'Política persistida no SQLite; aplicar via panel-wrapper.sh na VPS',
    },
  ];
}

export function collectHostTelemetry(persistSample = true): HostTelemetry {
  const cpuPct = measureCpuPct();
  const mem = readMemAndSwap();
  const disk = readDiskRoot();
  const load = os.loadavg();
  const loadAvg: [number, number, number] = [
    Number((load[0] || 0).toFixed(2)),
    Number((load[1] || 0).toFixed(2)),
    Number((load[2] || 0).toFixed(2)),
  ];

  const alerts: HostTelemetry['alerts'] = [];
  if (mem.ramPct >= 80) {
    alerts.push({
      resource: 'ram',
      level: mem.ramPct >= 92 ? 'critical' : 'warning',
      message: `Uso de memória RAM em ${mem.ramPct}% (${mem.ramUsedMb} MB de ${mem.ramTotalMb} MB).`,
      valuePct: mem.ramPct,
    });
  }
  if (disk.diskPct >= 80) {
    alerts.push({
      resource: 'disk',
      level: disk.diskPct >= 92 ? 'critical' : 'warning',
      message: `Uso de disco raiz (/) em ${disk.diskPct}% (${disk.diskUsedGb} GB de ${disk.diskTotalGb} GB).`,
      valuePct: disk.diskPct,
    });
  }

  if (persistSample) {
    const lastSample = db
      .prepare('SELECT created_at FROM metric_samples ORDER BY id DESC LIMIT 1')
      .get() as { created_at: string } | undefined;

    const shouldInsert =
      !lastSample ||
      Date.now() - new Date(lastSample.created_at + 'Z').getTime() >= 55_000;

    if (shouldInsert) {
      db.prepare(
        `INSERT INTO metric_samples (
          cpu_pct, ram_used_mb, ram_total_mb, ram_pct,
          swap_used_mb, swap_total_mb, swap_pct,
          disk_used_gb, disk_total_gb, disk_pct,
          load_1m, load_5m, load_15m
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        cpuPct,
        mem.ramUsedMb,
        mem.ramTotalMb,
        mem.ramPct,
        mem.swapUsedMb,
        mem.swapTotalMb,
        mem.swapPct,
        disk.diskUsedGb,
        disk.diskTotalGb,
        disk.diskPct,
        loadAvg[0],
        loadAvg[1],
        loadAvg[2]
      );
      db.prepare("DELETE FROM metric_samples WHERE created_at < datetime('now', '-24 hours')").run();
    }
  }

  return {
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    kernel: os.version() || os.release(),
    arch: os.arch(),
    uptimeSeconds: Math.floor(os.uptime()),
    cpuCores: os.cpus().length,
    cpuPct,
    ramUsedMb: mem.ramUsedMb,
    ramTotalMb: mem.ramTotalMb,
    ramPct: mem.ramPct,
    swapUsedMb: mem.swapUsedMb,
    swapTotalMb: mem.swapTotalMb,
    swapPct: mem.swapPct,
    diskUsedGb: disk.diskUsedGb,
    diskTotalGb: disk.diskTotalGb,
    diskPct: disk.diskPct,
    loadAvg,
    alerts,
    services: probeCoreServices(),
    sampledAt: new Date().toISOString(),
  };
}

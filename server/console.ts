import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { promisify } from 'node:util';
import { db, getActiveSshPort } from './db.ts';

const execFileAsync = promisify(execFile);

export interface ConsoleCommandSpec {
  command: string;
  description: string;
  run: () => Promise<string>;
}

async function safeExecFile(bin: string, args: string[]): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, { timeout: 4000 });
    const out = (stdout || stderr || '').trim();
    return out || '(sem saída)';
  } catch {
    return null;
  }
}

export const CONSOLE_ALLOWLIST: Record<string, ConsoleCommandSpec> = {
  help: {
    command: 'help',
    description: 'Lista os comandos auditados permitidos neste terminal',
    run: async () => {
      const lines = ['Comandos permitidos (lista branca auditada):', ''];
      for (const spec of Object.values(CONSOLE_ALLOWLIST)) {
        lines.push(`  ${spec.command.padEnd(28)} ${spec.description}`);
      }
      return lines.join('\n');
    },
  },
  'uname -a': {
    command: 'uname -a',
    description: 'Informações do kernel e arquitetura Linux',
    run: async () => {
      const real = await safeExecFile('uname', ['-a']);
      return real || `${os.type()} ${os.hostname()} ${os.release()} ${os.version()} ${os.arch()}`;
    },
  },
  uptime: {
    command: 'uptime',
    description: 'Tempo de atividade do nó e load average',
    run: async () => {
      const real = await safeExecFile('uptime', []);
      if (real) return real;
      const secs = Math.floor(os.uptime());
      const h = Math.floor(secs / 3600);
      const m = Math.floor((secs % 3600) / 60);
      const load = os.loadavg().map((n) => n.toFixed(2)).join(', ');
      return `up ${h}h ${m}m, load average: ${load}`;
    },
  },
  'free -m': {
    command: 'free -m',
    description: 'Uso detalhado de memória RAM e Swap em MB',
    run: async () => {
      const real = await safeExecFile('free', ['-m']);
      if (real) return real;
      const total = Math.round(os.totalmem() / 1048576);
      const free = Math.round(os.freemem() / 1048576);
      const used = Math.max(0, total - free);
      return [
        '               total        used        free',
        `Mem:           ${String(total).padStart(5)}       ${String(used).padStart(5)}       ${String(free).padStart(5)}`,
      ].join('\n');
    },
  },
  'df -h': {
    command: 'df -h',
    description: 'Ocupação dos sistemas de arquivos montados',
    run: async () => {
      const real = await safeExecFile('df', ['-h']);
      return real || 'Não foi possível consultar df no host.';
    },
  },
  'cat /etc/os-release': {
    command: 'cat /etc/os-release',
    description: 'Identificação da distribuição Linux do host',
    run: async () => {
      try {
        return fs.readFileSync('/etc/os-release', 'utf8').trim();
      } catch {
        return `${os.type()} ${os.release()}`;
      }
    },
  },
  id: {
    command: 'id',
    description: 'Identidade do usuário sem privilégios do processo web',
    run: async () => {
      const real = await safeExecFile('id', []);
      return real || `uid=${process.getuid?.() ?? 1000} gid=${process.getgid?.() ?? 1000}`;
    },
  },
  'docker ps': {
    command: 'docker ps',
    description: 'Lista containers ativos do painel e bancos Docker',
    run: async () => {
      if (fs.existsSync('/var/run/docker.sock')) {
        const real = await safeExecFile('docker', ['ps', '--format', 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}']);
        if (real) return real;
      }
      const apps = db.prepare('SELECT name, preset, deploy_mode, internal_port, status FROM apps ORDER BY id ASC').all() as Array<{
        name: string;
        preset: string;
        deploy_mode: string;
        internal_port: number;
        status: string;
      }>;
      const dbs = db.prepare('SELECT name, engine, version, port, status FROM databases ORDER BY id ASC').all() as Array<{
        name: string;
        engine: string;
        version: string;
        port: number;
        status: string;
      }>;
      const lines = ['NAME                 RUNTIME/IMAGE           STATUS      INTERNAL_PORT / NET'];
      for (const a of apps) {
        lines.push(`${a.name.padEnd(20)} ${a.preset.padEnd(23)} ${a.status.padEnd(11)} 127.0.0.1:${a.internal_port} (panel_internal_net)`);
      }
      for (const d of dbs) {
        lines.push(`${d.name.padEnd(20)} ${(d.engine + ':' + d.version).padEnd(23)} ${d.status.padEnd(11)} ${d.port}/tcp (panel_internal_net)`);
      }
      if (apps.length === 0 && dbs.length === 0) {
        lines.push('(nenhum container registrado no catálogo local)');
      }
      return lines.join('\n');
    },
  },
  'ufw status': {
    command: 'ufw status',
    description: 'Estado atual das regras UFW e trava da porta SSH',
    run: async () => {
      const rules = db.prepare('SELECT action, direction, port, protocol, source_ip, locked_ssh FROM firewall_rules ORDER BY id ASC').all() as Array<{
        action: string;
        direction: string;
        port: number;
        protocol: string;
        source_ip: string;
        locked_ssh: number;
      }>;
      const sshPort = getActiveSshPort();
      const lines = [`Status: active (SSH lock ativo na porta ${sshPort}/tcp)`, 'To                         Action      From', '--                         ------      ----'];
      for (const r of rules) {
        const target = `${r.port}/${r.protocol}`.padEnd(26);
        const act = `${r.action.toUpperCase()} ${r.direction}`.padEnd(11);
        const lockNote = r.locked_ssh ? ' [SSH LOCK]' : '';
        lines.push(`${target} ${act} ${r.source_ip}${lockNote}`);
      }
      return lines.join('\n');
    },
  },
  'ps aux': {
    command: 'ps aux',
    description: 'Top 12 processos ordenados por consumo de memória',
    run: async () => {
      const real = await safeExecFile('ps', ['aux', '--sort=-%mem']);
      if (real) {
        return real.split('\n').slice(0, 13).join('\n');
      }
      return `PID ${process.pid} node/panel RSS=${Math.round(process.memoryUsage().rss / 1048576)}MB`;
    },
  },
};

export function listAllowedCommands(): Array<{ command: string; description: string }> {
  return Object.values(CONSOLE_ALLOWLIST).map((s) => ({
    command: s.command,
    description: s.description,
  }));
}

export async function runAllowlistedCommand(rawInput: string): Promise<{ ok: boolean; output: string }> {
  const normalized = rawInput.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return { ok: true, output: '' };
  }
  const spec = CONSOLE_ALLOWLIST[normalized];
  if (!spec) {
    return {
      ok: false,
      output: `Comando bloqueado pela política de segurança: "${normalized}".\nDigite "help" para consultar os comandos permitidos.`,
    };
  }
  const output = await spec.run();
  return { ok: true, output };
}

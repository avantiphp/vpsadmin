import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { promisify } from 'node:util';
import { db } from './db.ts';

const execFileAsync = promisify(execFile);

export interface DockerContainerItem {
  uid: string;
  name: string;
  image: string;
  network: string;
  ports: string;
  memoryLimitMb: number;
  restartPolicy: string;
  status: 'running' | 'stopped' | 'paused';
  sourceKind: 'app' | 'database' | 'standalone';
  volumeMount: string;
  createdAt: string;
}

export interface DockerImageItem {
  id: number;
  uid: string;
  repository: string;
  tag: string;
  sizeMb: number;
  dangling: boolean;
  inUse: boolean;
  createdAt: string;
}

export interface DockerNetworkItem {
  uid: string;
  name: string;
  driver: string;
  subnet: string;
  internal: boolean;
  lockedSystem: boolean;
  containerCount: number;
  createdAt: string;
}

export interface DockerVolumeItem {
  name: string;
  driver: string;
  mountpoint: string;
  inUse: boolean;
  attachedTo: string | null;
  createdAt: string;
}

export function isValidDockerSlug(name: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,63}$/.test(name);
}

export function isValidImageRef(ref: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9._/-]{1,120}(:[a-zA-Z0-9._-]{1,40})?$/.test(ref);
}

export function hasDockerSocket(): boolean {
  return fs.existsSync('/var/run/docker.sock');
}

async function execDocker(args: string[]): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('docker', args, { timeout: 10000 });
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: (e.stdout || '').trim(),
      stderr: (e.stderr || e.message || 'Erro ao executar Docker').trim(),
    };
  }
}

function presetToImage(preset: string, deployMode: string): string {
  if (deployMode === 'static_php' || preset === 'php-frankenphp') return 'dunglas/frankenphp:1-php8.3-alpine';
  if (preset === 'python-asgi') return 'python:3.12-slim';
  if (preset === 'queue-worker' || preset === 'node-api') return 'node:22-alpine';
  return 'caddy:2-alpine';
}

function deterministicUid(prefix: string, seed: string): string {
  return prefix + crypto.createHash('sha256').update(seed).digest('hex').slice(0, 12);
}

export async function getDockerOverview(): Promise<{
  socketAvailable: boolean;
  containers: DockerContainerItem[];
  images: DockerImageItem[];
  networks: DockerNetworkItem[];
  volumes: DockerVolumeItem[];
}> {
  const socketAvailable = hasDockerSocket();

  if (socketAvailable) {
    const [psRes, imgRes, netRes, volRes] = await Promise.all([
      execDocker(['ps', '-a', '--format', '{{json .}}']),
      execDocker(['images', '--format', '{{json .}}']),
      execDocker(['network', 'ls', '--format', '{{json .}}']),
      execDocker(['volume', 'ls', '--format', '{{json .}}']),
    ]);

    if (psRes.ok && imgRes.ok && netRes.ok && volRes.ok) {
      const parseLines = <T>(raw: string): T[] =>
        raw
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => JSON.parse(l) as T);

      const rawContainers = parseLines<{
        ID: string;
        Names: string;
        Image: string;
        Networks: string;
        Ports: string;
        State: string;
        CreatedAt: string;
      }>(psRes.stdout);

      const containers: DockerContainerItem[] = rawContainers.map((c) => ({
        uid: c.ID.slice(0, 12),
        name: c.Names,
        image: c.Image,
        network: c.Networks || 'bridge',
        ports: c.Ports || '—',
        memoryLimitMb: 256,
        restartPolicy: 'unless-stopped',
        status: c.State === 'running' ? 'running' : c.State === 'paused' ? 'paused' : 'stopped',
        sourceKind: 'standalone',
        volumeMount: '—',
        createdAt: c.CreatedAt,
      }));

      const usedImages = new Set(containers.map((c) => c.image));
      const rawImages = parseLines<{
        ID: string;
        Repository: string;
        Tag: string;
        Size: string;
        CreatedAt: string;
      }>(imgRes.stdout);

      const images: DockerImageItem[] = rawImages.map((img, idx) => {
        const ref = `${img.Repository}:${img.Tag}`;
        const parsedMb = Number.parseFloat(img.Size) || 0;
        return {
          id: idx + 1,
          uid: img.ID.slice(0, 12),
          repository: img.Repository,
          tag: img.Tag,
          sizeMb: img.Size.includes('GB') ? parsedMb * 1024 : parsedMb,
          dangling: img.Repository === '<none>',
          inUse: usedImages.has(ref),
          createdAt: img.CreatedAt,
        };
      });

      const rawNetworks = parseLines<{ ID: string; Name: string; Driver: string }>(netRes.stdout);
      const networks: DockerNetworkItem[] = rawNetworks.map((n) => ({
        uid: n.ID.slice(0, 12),
        name: n.Name,
        driver: n.Driver,
        subnet: '—',
        internal: n.Name === 'panel_internal_net',
        lockedSystem: ['panel_internal_net', 'bridge', 'host', 'none'].includes(n.Name),
        containerCount: containers.filter((c) => c.network.split(',').includes(n.Name)).length,
        createdAt: '',
      }));

      const rawVolumes = parseLines<{ Name: string; Driver: string; Mountpoint: string }>(volRes.stdout);
      const volumes: DockerVolumeItem[] = rawVolumes.map((v) => ({
        name: v.Name,
        driver: v.Driver,
        mountpoint: v.Mountpoint || `/var/lib/docker/volumes/${v.Name}/_data`,
        inUse: false,
        attachedTo: null,
        createdAt: '',
      }));

      return { socketAvailable, containers, images, networks, volumes };
    }
  }

  // Managed local SQLite Docker catalog synchronized with Apps & Databases
  const apps = db
    .prepare('SELECT id, name, deploy_mode, preset, internal_port, status, created_at FROM apps ORDER BY id DESC')
    .all() as Array<{
    id: number;
    name: string;
    deploy_mode: string;
    preset: string;
    internal_port: number;
    status: 'running' | 'stopped';
    created_at: string;
  }>;

  const dbs = db
    .prepare('SELECT id, name, engine, version, port, volume_name, network_name, status, created_at FROM databases ORDER BY id DESC')
    .all() as Array<{
    id: number;
    name: string;
    engine: string;
    version: string;
    port: number;
    volume_name: string;
    network_name: string;
    status: 'running' | 'stopped';
    created_at: string;
  }>;

  const standalone = db
    .prepare('SELECT * FROM docker_containers ORDER BY id DESC')
    .all() as Array<{
    container_uid: string;
    name: string;
    image: string;
    network_name: string;
    port_mapping: string;
    memory_limit_mb: number;
    restart_policy: string;
    status: 'running' | 'stopped' | 'paused';
    created_at: string;
  }>;

  const containers: DockerContainerItem[] = [
    ...apps.map((a) => ({
      uid: deterministicUid('', `app:${a.name}`),
      name: a.name,
      image: presetToImage(a.preset, a.deploy_mode),
      network: 'panel_internal_net',
      ports: `127.0.0.1:${a.internal_port}`,
      memoryLimitMb: a.preset === 'node-api' || a.preset === 'python-asgi' ? 384 : 256,
      restartPolicy: 'unless-stopped',
      status: a.status,
      sourceKind: 'app' as const,
      volumeMount: `/opt/vps-panel/apps/${a.name}`,
      createdAt: a.created_at,
    })),
    ...dbs.map((d) => ({
      uid: deterministicUid('', `db:${d.name}`),
      name: d.name,
      image: `${d.engine}:${d.version}-alpine`,
      network: d.network_name,
      ports: `${d.port}/tcp (interno)`,
      memoryLimitMb: 512,
      restartPolicy: 'unless-stopped',
      status: d.status,
      sourceKind: 'database' as const,
      volumeMount: d.volume_name,
      createdAt: d.created_at,
    })),
    ...standalone.map((s) => ({
      uid: s.container_uid,
      name: s.name,
      image: s.image,
      network: s.network_name,
      ports: s.port_mapping || '—',
      memoryLimitMb: s.memory_limit_mb,
      restartPolicy: s.restart_policy,
      status: s.status,
      sourceKind: 'standalone' as const,
      volumeMount: '—',
      createdAt: s.created_at,
    })),
  ];

  // Ensure referenced images exist in catalog
  const upsertImage = db.prepare(
    'INSERT OR IGNORE INTO docker_images (image_uid, repository, tag, size_mb, dangling) VALUES (?, ?, ?, ?, 0)'
  );
  for (const c of containers) {
    const [repo, tag = 'latest'] = c.image.split(':');
    upsertImage.run(deterministicUid('sha256:', c.image), repo, tag, 64.5);
  }

  const usedImages = new Set(containers.map((c) => c.image));
  const rawImages = db.prepare('SELECT * FROM docker_images ORDER BY id DESC').all() as Array<{
    id: number;
    image_uid: string;
    repository: string;
    tag: string;
    size_mb: number;
    dangling: number;
    created_at: string;
  }>;

  const images: DockerImageItem[] = rawImages.map((img) => ({
    id: img.id,
    uid: img.image_uid,
    repository: img.repository,
    tag: img.tag,
    sizeMb: img.size_mb,
    dangling: img.dangling === 1,
    inUse: usedImages.has(`${img.repository}:${img.tag}`),
    createdAt: img.created_at,
  }));

  const rawNets = db.prepare('SELECT * FROM docker_networks ORDER BY locked_system DESC, id ASC').all() as Array<{
    network_uid: string;
    name: string;
    driver: string;
    subnet: string;
    internal: number;
    locked_system: number;
    created_at: string;
  }>;

  const networks: DockerNetworkItem[] = rawNets.map((n) => ({
    uid: n.network_uid,
    name: n.name,
    driver: n.driver,
    subnet: n.subnet,
    internal: n.internal === 1,
    lockedSystem: n.locked_system === 1,
    containerCount: containers.filter((c) => c.network === n.name).length,
    createdAt: n.created_at,
  }));

  // Merge database volumes & standalone volumes
  const upsertVolume = db.prepare(
    'INSERT OR IGNORE INTO docker_volumes (name, driver, mountpoint) VALUES (?, ?, ?)'
  );
  for (const d of dbs) {
    upsertVolume.run(d.volume_name, 'local', `/var/lib/docker/volumes/${d.volume_name}/_data`);
  }

  const rawVols = db.prepare('SELECT * FROM docker_volumes ORDER BY id DESC').all() as Array<{
    name: string;
    driver: string;
    mountpoint: string;
    created_at: string;
  }>;

  const volAttachments = new Map<string, string>();
  for (const d of dbs) {
    volAttachments.set(d.volume_name, d.name);
  }

  const volumes: DockerVolumeItem[] = rawVols.map((v) => {
    const attachedTo = volAttachments.get(v.name) || null;
    return {
      name: v.name,
      driver: v.driver,
      mountpoint: v.mountpoint,
      inUse: attachedTo !== null,
      attachedTo,
      createdAt: v.created_at,
    };
  });

  return { socketAvailable, containers, images, networks, volumes };
}

export async function controlDockerContainer(
  name: string,
  action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause' | 'delete'
): Promise<{ ok: boolean; message: string; status?: string }> {
  if (!isValidDockerSlug(name)) {
    return { ok: false, message: 'Nome de container inválido.' };
  }

  if (hasDockerSocket()) {
    const cmdMap: Record<string, string[]> = {
      start: ['start', name],
      stop: ['stop', name],
      restart: ['restart', name],
      pause: ['pause', name],
      unpause: ['unpause', name],
      delete: ['rm', '-f', name],
    };
    const res = await execDocker(cmdMap[action]);
    if (!res.ok) {
      return { ok: false, message: res.stderr || 'Falha na operação Docker.' };
    }
  }

  const nextStatus =
    action === 'stop'
      ? 'stopped'
      : action === 'pause'
        ? 'paused'
        : 'running';

  // Synchronize across standalone containers, apps, and databases
  const standalone = db.prepare('SELECT id FROM docker_containers WHERE name = ?').get(name) as
    | { id: number }
    | undefined;
  if (standalone) {
    if (action === 'delete') {
      db.prepare('DELETE FROM docker_containers WHERE id = ?').run(standalone.id);
      return { ok: true, message: `Container "${name}" removido.` };
    }
    db.prepare("UPDATE docker_containers SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
      nextStatus,
      standalone.id
    );
    return { ok: true, message: `Container "${name}" -> ${nextStatus}.`, status: nextStatus };
  }

  const app = db.prepare('SELECT id FROM apps WHERE name = ?').get(name) as { id: number } | undefined;
  if (app) {
    if (action === 'delete') {
      return {
        ok: false,
        message: 'Este container pertence a uma Aplicação gerenciada. Remova-o pela aba Aplicações.',
      };
    }
    const appStatus = nextStatus === 'paused' ? 'stopped' : nextStatus;
    db.prepare("UPDATE apps SET status = ?, updated_at = datetime('now') WHERE id = ?").run(appStatus, app.id);
    return { ok: true, message: `Container da aplicação "${name}" -> ${appStatus}.`, status: appStatus };
  }

  const database = db.prepare('SELECT id FROM databases WHERE name = ?').get(name) as { id: number } | undefined;
  if (database) {
    if (action === 'delete') {
      return {
        ok: false,
        message: 'Este container pertence a um Banco Docker. Remova-o pela aba Bancos Docker.',
      };
    }
    const dbStatus = nextStatus === 'paused' ? 'stopped' : nextStatus;
    db.prepare('UPDATE databases SET status = ? WHERE id = ?').run(dbStatus, database.id);
    return { ok: true, message: `Container do banco "${name}" -> ${dbStatus}.`, status: dbStatus };
  }

  if (hasDockerSocket()) {
    return { ok: true, message: `Operação "${action}" executada em "${name}".` };
  }
  return { ok: false, message: 'Container não encontrado.' };
}

export async function inspectDockerContainer(name: string): Promise<{
  inspectJson: Record<string, unknown>;
  logs: string[];
} | null> {
  if (!isValidDockerSlug(name)) return null;

  if (hasDockerSocket()) {
    const [insp, logsRes] = await Promise.all([
      execDocker(['inspect', name]),
      execDocker(['logs', '--tail', '50', name]),
    ]);
    if (insp.ok && insp.stdout) {
      try {
        const parsed = JSON.parse(insp.stdout) as Array<Record<string, unknown>>;
        const item = parsed[0] || {};
        // Strip Env array to avoid leaking container secrets in inspect output
        if (item.Config && typeof item.Config === 'object') {
          const cfg = { ...(item.Config as Record<string, unknown>) };
          if (Array.isArray(cfg.Env)) {
            cfg.Env = (cfg.Env as string[]).map((e) => `${e.split('=')[0]}=***`);
          }
          item.Config = cfg;
        }
        return {
          inspectJson: item,
          logs: (logsRes.stdout || logsRes.stderr || '(sem saída de log)').split('\n'),
        };
      } catch {
        // Fall through to SQLite inspect
      }
    }
  }

  const overview = await getDockerOverview();
  const container = overview.containers.find((c) => c.name === name);
  if (!container) return null;

  const relatedLogs = db
    .prepare(
      'SELECT created_at, username, action, details_json FROM audit_logs WHERE target = ? ORDER BY id DESC LIMIT 25'
    )
    .all(name) as Array<{ created_at: string; username: string; action: string; details_json: string }>;

  return {
    inspectJson: {
      Id: container.uid,
      Name: `/${container.name}`,
      SourceKind: container.sourceKind,
      State: {
        Status: container.status,
        Running: container.status === 'running',
        Paused: container.status === 'paused',
      },
      Config: {
        Image: container.image,
        Env: ['(variáveis protegidas pelo cofre AES-256-GCM)'],
      },
      HostConfig: {
        MemoryBytes: container.memoryLimitMb * 1024 * 1024,
        RestartPolicy: { Name: container.restartPolicy },
        PortBindings: container.ports,
      },
      NetworkSettings: {
        Networks: {
          [container.network]: {
            NetworkName: container.network,
            Internal: container.network === 'panel_internal_net',
          },
        },
      },
      Mounts: [{ Source: container.volumeMount, RW: true }],
    },
    logs:
      relatedLogs.length > 0
        ? relatedLogs.map((l) => `[${l.created_at}] ${l.username}: ${l.action} ${l.details_json}`)
        : [`[${container.createdAt}] Container ${container.name} inicializado (${container.image}).`],
  };
}

export async function runStandaloneContainer(params: {
  name: string;
  image: string;
  network: string;
  portMapping: string;
  memoryLimitMb: number;
  restartPolicy: 'no' | 'always' | 'unless-stopped' | 'on-failure';
}): Promise<{ ok: boolean; message: string }> {
  const { name, image, network, portMapping, memoryLimitMb, restartPolicy } = params;

  if (!isValidDockerSlug(name)) {
    return { ok: false, message: 'Nome de container inválido.' };
  }
  if (!isValidImageRef(image)) {
    return { ok: false, message: 'Referência de imagem OCI inválida.' };
  }
  if (!isValidDockerSlug(network)) {
    return { ok: false, message: 'Nome de rede inválido.' };
  }
  if (portMapping && !/^(127\.0\.0\.1:)?\d{1,5}:\d{1,5}$/.test(portMapping.trim())) {
    return { ok: false, message: 'Mapeamento de porta inválido (ex: 127.0.0.1:8090:80).' };
  }

  const existing = await getDockerOverview();
  if (existing.containers.some((c) => c.name === name)) {
    return { ok: false, message: `Já existe um container chamado "${name}".` };
  }

  if (hasDockerSocket()) {
    const args = [
      'run',
      '-d',
      '--name',
      name,
      '--network',
      network,
      '--memory',
      `${memoryLimitMb}m`,
      '--restart',
      restartPolicy,
    ];
    if (portMapping.trim()) {
      args.push('-p', portMapping.trim());
    }
    args.push(image);
    const res = await execDocker(args);
    if (!res.ok) {
      return { ok: false, message: res.stderr || 'Falha ao iniciar container Docker.' };
    }
  }

  const uid = deterministicUid('', `standalone:${name}:${Date.now()}`);
  db.prepare(
    `INSERT INTO docker_containers (container_uid, name, image, network_name, port_mapping, memory_limit_mb, restart_policy, status, source_kind)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'running', 'standalone')`
  ).run(uid, name, image, network, portMapping.trim(), memoryLimitMb, restartPolicy);

  const [repo, tag = 'latest'] = image.split(':');
  db.prepare(
    'INSERT OR IGNORE INTO docker_images (image_uid, repository, tag, size_mb, dangling) VALUES (?, ?, ?, ?, 0)'
  ).run(deterministicUid('sha256:', image), repo, tag, 42.0);

  return { ok: true, message: `Container "${name}" iniciado com sucesso.` };
}

export async function pullDockerImage(imageRef: string): Promise<{ ok: boolean; message: string }> {
  const clean = imageRef.trim();
  if (!isValidImageRef(clean)) {
    return { ok: false, message: 'Referência de imagem inválida (ex: nginx:alpine).' };
  }

  if (hasDockerSocket()) {
    const res = await execDocker(['pull', clean]);
    if (!res.ok) {
      return { ok: false, message: res.stderr || 'Falha no docker pull.' };
    }
  }

  const [repo, tag = 'latest'] = clean.split(':');
  db.prepare(
    'INSERT OR IGNORE INTO docker_images (image_uid, repository, tag, size_mb, dangling) VALUES (?, ?, ?, ?, 0)'
  ).run(deterministicUid('sha256:', clean), repo, tag, 54.8);

  return { ok: true, message: `Imagem "${clean}" pronta para uso.` };
}

export async function removeDockerImage(id: number): Promise<{ ok: boolean; message: string }> {
  const img = db.prepare('SELECT id, repository, tag FROM docker_images WHERE id = ?').get(id) as
    | { id: number; repository: string; tag: string }
    | undefined;
  if (!img) {
    return { ok: false, message: 'Imagem não encontrada.' };
  }

  const ref = `${img.repository}:${img.tag}`;
  const overview = await getDockerOverview();
  if (overview.containers.some((c) => c.image === ref)) {
    return { ok: false, message: `Imagem "${ref}" está em uso por um container ativo/parado.` };
  }

  if (hasDockerSocket()) {
    const res = await execDocker(['rmi', ref]);
    if (!res.ok) {
      return { ok: false, message: res.stderr || 'Falha ao remover imagem.' };
    }
  }

  db.prepare('DELETE FROM docker_images WHERE id = ?').run(id);
  return { ok: true, message: `Imagem "${ref}" removida.` };
}

export async function pruneUnusedDockerImages(): Promise<{ removedCount: number }> {
  if (hasDockerSocket()) {
    await execDocker(['image', 'prune', '-f']);
  }
  const overview = await getDockerOverview();
  const unused = overview.images.filter((img) => !img.inUse);
  const del = db.prepare('DELETE FROM docker_images WHERE id = ?');
  for (const img of unused) {
    del.run(img.id);
  }
  return { removedCount: unused.length };
}

export async function createDockerNetwork(params: {
  name: string;
  driver: 'bridge' | 'overlay';
  subnet: string;
  internal: boolean;
}): Promise<{ ok: boolean; message: string }> {
  const { name, driver, subnet, internal } = params;
  if (!isValidDockerSlug(name)) {
    return { ok: false, message: 'Nome de rede inválido.' };
  }
  if (subnet && !/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(subnet.trim())) {
    return { ok: false, message: 'Sub-rede CIDR inválida (ex: 172.29.0.0/16).' };
  }

  const exists = db.prepare('SELECT id FROM docker_networks WHERE name = ?').get(name);
  if (exists) {
    return { ok: false, message: `Rede "${name}" já existe.` };
  }

  if (hasDockerSocket()) {
    const args = ['network', 'create', '--driver', driver];
    if (internal) args.push('--internal');
    if (subnet.trim()) args.push('--subnet', subnet.trim());
    args.push(name);
    const res = await execDocker(args);
    if (!res.ok) {
      return { ok: false, message: res.stderr || 'Falha ao criar rede Docker.' };
    }
  }

  db.prepare(
    'INSERT INTO docker_networks (network_uid, name, driver, subnet, internal, locked_system) VALUES (?, ?, ?, ?, ?, 0)'
  ).run(deterministicUid('net_', name), name, driver, subnet.trim() || '172.29.0.0/16', internal ? 1 : 0);

  return { ok: true, message: `Rede "${name}" criada.` };
}

export async function removeDockerNetwork(name: string): Promise<{ ok: boolean; message: string }> {
  const net = db.prepare('SELECT id, locked_system FROM docker_networks WHERE name = ?').get(name) as
    | { id: number; locked_system: number }
    | undefined;
  if (!net) {
    return { ok: false, message: 'Rede não encontrada.' };
  }
  if (net.locked_system === 1 || ['panel_internal_net', 'bridge', 'host', 'none'].includes(name)) {
    return { ok: false, message: `A rede "${name}" é protegida pelo sistema.` };
  }

  const overview = await getDockerOverview();
  if (overview.containers.some((c) => c.network === name)) {
    return { ok: false, message: `A rede "${name}" ainda possui containers conectados.` };
  }

  if (hasDockerSocket()) {
    const res = await execDocker(['network', 'rm', name]);
    if (!res.ok) {
      return { ok: false, message: res.stderr || 'Falha ao remover rede.' };
    }
  }

  db.prepare('DELETE FROM docker_networks WHERE id = ?').run(net.id);
  return { ok: true, message: `Rede "${name}" removida.` };
}

export async function createDockerVolume(name: string): Promise<{ ok: boolean; message: string }> {
  if (!isValidDockerSlug(name)) {
    return { ok: false, message: 'Nome de volume inválido.' };
  }
  const exists = db.prepare('SELECT id FROM docker_volumes WHERE name = ?').get(name);
  if (exists) {
    return { ok: false, message: `Volume "${name}" já existe.` };
  }

  if (hasDockerSocket()) {
    const res = await execDocker(['volume', 'create', name]);
    if (!res.ok) {
      return { ok: false, message: res.stderr || 'Falha ao criar volume.' };
    }
  }

  db.prepare('INSERT INTO docker_volumes (name, driver, mountpoint) VALUES (?, ?, ?)').run(
    name,
    'local',
    `/var/lib/docker/volumes/${name}/_data`
  );
  return { ok: true, message: `Volume "${name}" criado.` };
}

export async function removeDockerVolume(name: string): Promise<{ ok: boolean; message: string }> {
  const overview = await getDockerOverview();
  const vol = overview.volumes.find((v) => v.name === name);
  if (!vol) {
    return { ok: false, message: 'Volume não encontrado.' };
  }
  if (vol.inUse) {
    return { ok: false, message: `Volume "${name}" está anexado ao container "${vol.attachedTo}".` };
  }

  if (hasDockerSocket()) {
    const res = await execDocker(['volume', 'rm', name]);
    if (!res.ok) {
      return { ok: false, message: res.stderr || 'Falha ao remover volume.' };
    }
  }

  db.prepare('DELETE FROM docker_volumes WHERE name = ?').run(name);
  return { ok: true, message: `Volume "${name}" removido.` };
}

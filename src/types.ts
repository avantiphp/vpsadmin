export type UserRole = 'admin' | 'operator';

export interface AuthUser {
  id: number;
  username: string;
  role: UserRole;
}

export interface AuthStatus {
  needsSetup: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  permissions: string[];
  csrfToken: string | null;
  cipherEphemeral: boolean;
  sshPort: number;
}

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
  alerts: Array<{
    resource: 'ram' | 'disk';
    level: 'warning' | 'critical';
    message: string;
    valuePct: number;
  }>;
  services: Array<{
    id: string;
    name: string;
    status: 'active' | 'inactive' | 'unavailable';
    detail: string;
  }>;
  sampledAt: string;
}

export interface MetricSample {
  cpu_pct: number;
  ram_used_mb: number;
  ram_total_mb: number;
  ram_pct: number;
  swap_pct: number;
  disk_pct: number;
  load_1m: number;
  created_at: string;
}

export type DeployMode = 'proxy' | 'compose' | 'static_php';
export type ComposePreset = 'php-frankenphp' | 'node-api' | 'python-asgi' | 'queue-worker';

export interface PanelApp {
  id: number;
  name: string;
  domain: string;
  deployMode: DeployMode;
  preset: string;
  internalPort: number;
  sslEnabled: boolean;
  proxyConfig: string;
  composeYaml: string;
  hasEnv: boolean;
  status: 'running' | 'stopped' | 'deploying';
  createdAt: string;
  updatedAt: string;
}

export interface PanelDatabase {
  id: number;
  name: string;
  engine: 'postgres' | 'mysql' | 'redis';
  version: string;
  host_internal: string;
  port: number;
  db_name: string;
  username: string;
  volume_name: string;
  network_name: string;
  status: 'running' | 'stopped';
  created_at: string;
  composeSnippet: string;
}

export interface FirewallRule {
  id: number;
  action: 'allow' | 'deny';
  direction: string;
  port: number;
  protocol: 'tcp' | 'udp' | 'any';
  source_ip: string;
  comment: string;
  locked_ssh: number;
  created_at: string;
}

export interface SshKeyItem {
  id: number;
  label: string;
  key_type: string;
  fingerprint: string;
  added_by: string;
  created_at: string;
}

export interface LogEntry {
  timestamp: string;
  source: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface MaintenanceRun {
  id: number;
  mode: 'backup' | 'prune' | 'all';
  backup_files_json: string;
  pruned_containers: number;
  pruned_images: number;
  status: string;
  executed_by: string;
  created_at: string;
}

export interface BackupFileItem {
  name: string;
  sizeBytes: number;
  mtime: string;
}

export interface DeployArtifact {
  id: string;
  path: string;
  label: string;
  language: string;
  description: string;
  content: string;
}

export interface PanelUserRow {
  id: number;
  username: string;
  role: UserRole;
  active: number;
  created_at: string;
}

export interface AuditLogRow {
  id: number;
  user_id: number | null;
  username: string;
  action: string;
  target: string;
  ip_address: string;
  details_json: string;
  created_at: string;
}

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

export interface DockerOverview {
  socketAvailable: boolean;
  containers: DockerContainerItem[];
  images: DockerImageItem[];
  networks: DockerNetworkItem[];
  volumes: DockerVolumeItem[];
}

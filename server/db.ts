import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
const DB_PATH = path.resolve(DATA_DIR, 'panel.db');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
}
if (!fs.existsSync(BACKUPS_DIR)) {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true, mode: 0o700 });
}

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'operator')),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL,
    csrf_token TEXT NOT NULL,
    console_reauth_until TEXT,
    ip_address TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    username TEXT NOT NULL DEFAULT 'sistema',
    action TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '',
    ip_address TEXT NOT NULL DEFAULT '',
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS apps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    domain TEXT NOT NULL,
    deploy_mode TEXT NOT NULL CHECK (deploy_mode IN ('proxy', 'compose', 'static_php')),
    preset TEXT NOT NULL,
    internal_port INTEGER NOT NULL DEFAULT 8080,
    ssl_enabled INTEGER NOT NULL DEFAULT 1,
    proxy_config TEXT NOT NULL DEFAULT '',
    compose_yaml TEXT NOT NULL DEFAULT '',
    env_encrypted TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('running', 'stopped', 'deploying')) DEFAULT 'running',
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS databases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    engine TEXT NOT NULL CHECK (engine IN ('postgres', 'mysql', 'redis')),
    version TEXT NOT NULL,
    host_internal TEXT NOT NULL,
    port INTEGER NOT NULL,
    db_name TEXT NOT NULL,
    username TEXT NOT NULL,
    password_encrypted TEXT NOT NULL,
    volume_name TEXT NOT NULL,
    network_name TEXT NOT NULL DEFAULT 'panel_internal_net',
    status TEXT NOT NULL CHECK (status IN ('running', 'stopped')) DEFAULT 'running',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS firewall_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action TEXT NOT NULL CHECK (action IN ('allow', 'deny')),
    direction TEXT NOT NULL DEFAULT 'IN',
    port INTEGER NOT NULL,
    protocol TEXT NOT NULL CHECK (protocol IN ('tcp', 'udp', 'any')),
    source_ip TEXT NOT NULL DEFAULT 'Anywhere',
    comment TEXT NOT NULL DEFAULT '',
    locked_ssh INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ssh_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    key_type TEXT NOT NULL,
    public_key TEXT NOT NULL UNIQUE,
    fingerprint TEXT NOT NULL,
    added_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS metric_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cpu_pct REAL NOT NULL,
    ram_used_mb INTEGER NOT NULL,
    ram_total_mb INTEGER NOT NULL,
    ram_pct REAL NOT NULL,
    swap_used_mb INTEGER NOT NULL,
    swap_total_mb INTEGER NOT NULL,
    swap_pct REAL NOT NULL,
    disk_used_gb REAL NOT NULL,
    disk_total_gb REAL NOT NULL,
    disk_pct REAL NOT NULL,
    load_1m REAL NOT NULL,
    load_5m REAL NOT NULL,
    load_15m REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS maintenance_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mode TEXT NOT NULL CHECK (mode IN ('backup', 'prune', 'all')),
    backup_files_json TEXT NOT NULL DEFAULT '[]',
    pruned_containers INTEGER NOT NULL DEFAULT 0,
    pruned_images INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'completed',
    executed_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS docker_containers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    container_uid TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL UNIQUE,
    image TEXT NOT NULL,
    network_name TEXT NOT NULL DEFAULT 'panel_internal_net',
    port_mapping TEXT NOT NULL DEFAULT '',
    memory_limit_mb INTEGER NOT NULL DEFAULT 256,
    restart_policy TEXT NOT NULL DEFAULT 'unless-stopped',
    status TEXT NOT NULL CHECK (status IN ('running', 'stopped', 'paused')) DEFAULT 'running',
    source_kind TEXT NOT NULL CHECK (source_kind IN ('standalone', 'app', 'database')) DEFAULT 'standalone',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS docker_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    image_uid TEXT NOT NULL UNIQUE,
    repository TEXT NOT NULL,
    tag TEXT NOT NULL DEFAULT 'latest',
    size_mb REAL NOT NULL DEFAULT 48.0,
    dangling INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(repository, tag)
  );

  CREATE TABLE IF NOT EXISTS docker_networks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    network_uid TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL UNIQUE,
    driver TEXT NOT NULL DEFAULT 'bridge',
    subnet TEXT NOT NULL DEFAULT '',
    internal INTEGER NOT NULL DEFAULT 0,
    locked_system INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS docker_volumes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    driver TEXT NOT NULL DEFAULT 'local',
    mountpoint TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

export function getActiveSshPort(): number {
  const parsed = Number.parseInt(process.env.SSH_PORT || '22', 10);
  if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
    return parsed;
  }
  return 22;
}

const ruleCount = db.prepare('SELECT COUNT(*) as total FROM firewall_rules').get() as { total: number };
if (ruleCount.total === 0) {
  const sshPort = getActiveSshPort();
  const insertRule = db.prepare(
    'INSERT INTO firewall_rules (action, direction, port, protocol, source_ip, comment, locked_ssh) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  insertRule.run('allow', 'IN', sshPort, 'tcp', 'Anywhere', 'Porta SSH ativa (protegida contra bloqueio)', 1);
  insertRule.run('allow', 'IN', 80, 'tcp', 'Anywhere', 'Proxy reverso HTTP (ACME/Redirect)', 0);
  insertRule.run('allow', 'IN', 443, 'tcp', 'Anywhere', 'Proxy reverso HTTPS / TLS', 0);
}

const netCount = db.prepare('SELECT COUNT(*) as total FROM docker_networks').get() as { total: number };
if (netCount.total === 0) {
  const insertNet = db.prepare(
    'INSERT INTO docker_networks (network_uid, name, driver, subnet, internal, locked_system) VALUES (?, ?, ?, ?, ?, ?)'
  );
  insertNet.run('net_panel_int', 'panel_internal_net', 'bridge', '172.28.0.0/16', 1, 1);
  insertNet.run('net_bridge_def', 'bridge', 'bridge', '172.17.0.0/16', 0, 1);
}

export function recordAudit(
  userId: number | null,
  username: string,
  action: string,
  target: string,
  ipAddress: string,
  details: Record<string, unknown> = {}
): void {
  db.prepare(
    'INSERT INTO audit_logs (user_id, username, action, target, ip_address, details_json) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(userId, username, action, target, ipAddress, JSON.stringify(details));
}

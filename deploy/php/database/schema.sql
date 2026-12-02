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
  status TEXT NOT NULL DEFAULT 'running',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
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
  status TEXT NOT NULL DEFAULT 'running',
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

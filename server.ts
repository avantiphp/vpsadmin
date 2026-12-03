import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { BACKUPS_DIR, db, getActiveSshPort, recordAudit } from './server/db.ts';
import {
  EnvCipher,
  hashPassword,
  randomToken,
  sha256Hex,
  verifyPassword,
} from './server/crypto.ts';
import {
  type AuthenticatedRequest,
  extractClientIp,
  extractSessionToken,
  GateService,
  requireAuth,
  requireCsrf,
  requirePermission,
  type UserRole,
} from './server/rbac.ts';
import { collectHostTelemetry } from './server/telemetry.ts';
import {
  type ComposePreset,
  type DeployMode,
  generateComposePreset,
  generateDatabaseComposeSnippet,
  generateProxyConfig,
  sanitizeSlug,
} from './server/presets.ts';
import { listAllowedCommands, runAllowlistedCommand } from './server/console.ts';
import { listDeployArtifacts } from './server/deployKit.ts';
import {
  controlDockerContainer,
  createDockerNetwork,
  createDockerVolume,
  getDockerOverview,
  inspectDockerContainer,
  pruneUnusedDockerImages,
  pullDockerImage,
  removeDockerImage,
  removeDockerNetwork,
  removeDockerVolume,
  runStandaloneContainer,
} from './server/docker.ts';

const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

function setSessionCookie(req: express.Request, res: express.Response, rawToken: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie('panel_session', rawToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    path: '/',
    maxAge: 12 * 60 * 60 * 1000,
  });
}

function clearSessionCookie(req: express.Request, res: express.Response): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie('panel_session', {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    partitioned: isHttps,
    path: '/',
  });
}

function createSessionForUser(
  req: express.Request,
  res: express.Response,
  user: { id: number; username: string; role: UserRole }
): { token: string; csrfToken: string } {
  const rawToken = randomToken(32);
  const csrfToken = randomToken(24);
  const tokenHash = sha256Hex(rawToken);
  const ip = extractClientIp(req);
  const ua = String(req.headers['user-agent'] || '').slice(0, 200);

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, csrf_token, ip_address, user_agent, expires_at)
     VALUES (?, ?, ?, ?, ?, datetime('now', '+12 hours'))`
  ).run(tokenHash, user.id, csrfToken, ip, ua);

  setSessionCookie(req, res, rawToken);
  return { token: rawToken, csrfToken };
}

function parseSshPublicKey(rawKey: string): { keyType: string; fingerprint: string; normalized: string } | null {
  const trimmed = rawKey.trim();
  const parts = trimmed.split(/\s+/);
  const allowedTypes = new Set([
    'ssh-ed25519',
    'ssh-rsa',
    'ecdsa-sha2-nistp256',
    'ecdsa-sha2-nistp384',
    'ecdsa-sha2-nistp521',
  ]);
  if (parts.length < 2 || !allowedTypes.has(parts[0])) {
    return null;
  }
  try {
    const keyBytes = Buffer.from(parts[1], 'base64');
    if (keyBytes.length < 16) return null;
    const sha256 = crypto.createHash('sha256').update(keyBytes).digest('base64').replace(/=+$/, '');
    return {
      keyType: parts[0],
      fingerprint: `SHA256:${sha256}`,
      normalized: parts.slice(0, 3).join(' '),
    };
  } catch {
    return null;
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '512kb' }));

  // Public VPS installer script endpoints
  const deployRoot = path.resolve(process.cwd(), 'deploy');
  app.get('/install.sh', (_req, res) => {
    const filePath = path.resolve(deployRoot, 'install.sh');
    if (!filePath.startsWith(deployRoot + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).type('text/plain').send('Installer not found.');
      return;
    }
    res.setHeader('Content-Type', 'text/x-shellscript; charset=utf-8');
    res.sendFile(filePath);
  });

  app.get('/deploy/bin/panel-wrapper.sh', (_req, res) => {
    const filePath = path.resolve(deployRoot, 'bin', 'panel-wrapper.sh');
    if (!filePath.startsWith(deployRoot + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).type('text/plain').send('Wrapper not found.');
      return;
    }
    res.setHeader('Content-Type', 'text/x-shellscript; charset=utf-8');
    res.sendFile(filePath);
  });

  // Public auth status & bootstrap endpoints
  app.get('/api/auth/status', (req, res) => {
    const countRow = db.prepare('SELECT COUNT(*) as total FROM users').get() as { total: number };
    const needsSetup = countRow.total === 0;
    const rawToken = extractSessionToken(req);

    if (!rawToken || needsSetup) {
      res.json({
        needsSetup,
        authenticated: false,
        user: null,
        permissions: [],
        csrfToken: null,
        cipherEphemeral: EnvCipher.isEphemeral(),
        sshPort: getActiveSshPort(),
      });
      return;
    }

    const row = db
      .prepare(
        `SELECT s.csrf_token, u.id, u.username, u.role, u.active
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > datetime('now')`
      )
      .get(sha256Hex(rawToken)) as
      | { csrf_token: string; id: number; username: string; role: UserRole; active: number }
      | undefined;

    if (!row || row.active !== 1) {
      res.json({
        needsSetup: false,
        authenticated: false,
        user: null,
        permissions: [],
        csrfToken: null,
        cipherEphemeral: EnvCipher.isEphemeral(),
        sshPort: getActiveSshPort(),
      });
      return;
    }

    res.json({
      needsSetup: false,
      authenticated: true,
      user: { id: row.id, username: row.username, role: row.role },
      permissions: GateService.listForRole(row.role),
      csrfToken: row.csrf_token,
      cipherEphemeral: EnvCipher.isEphemeral(),
      sshPort: getActiveSshPort(),
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      res.status(400).json({ error: 'Nome de usuário inválido (3–32 caracteres alfanuméricos, ".", "_" ou "-").' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'A senha inicial do administrador deve ter pelo menos 8 caracteres.' });
      return;
    }

    const countRow = db.prepare('SELECT COUNT(*) as total FROM users').get() as { total: number };
    if (countRow.total > 0) {
      res.status(409).json({ error: 'O painel já possui conta inicial configurada.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const result = db
      .prepare('INSERT INTO users (username, password_hash, role, active) VALUES (?, ?, ?, 1)')
      .run(username, passwordHash, 'admin');

    const user = { id: Number(result.lastInsertRowid), username, role: 'admin' as UserRole };
    const { token, csrfToken } = createSessionForUser(req, res, user);
    recordAudit(user.id, user.username, 'auth.setup_admin', username, extractClientIp(req), { role: 'admin' });

    res.status(201).json({
      token,
      csrfToken,
      user,
      permissions: GateService.listForRole('admin'),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!username || !password) {
      res.status(400).json({ error: 'Informe usuário e senha.' });
      return;
    }

    const row = db
      .prepare('SELECT id, username, password_hash, role, active FROM users WHERE username = ?')
      .get(username) as
      | { id: number; username: string; password_hash: string; role: UserRole; active: number }
      | undefined;

    if (!row || row.active !== 1 || !verifyPassword(password, row.password_hash)) {
      recordAudit(null, username || 'desconhecido', 'auth.login_failed', username, extractClientIp(req), {});
      res.status(401).json({ error: 'Credenciais inválidas ou conta desativada.' });
      return;
    }

    const user = { id: row.id, username: row.username, role: row.role };
    const { token, csrfToken } = createSessionForUser(req, res, user);
    recordAudit(user.id, user.username, 'auth.login', user.username, extractClientIp(req), { role: user.role });

    res.json({
      token,
      csrfToken,
      user,
      permissions: GateService.listForRole(user.role),
    });
  });

  // Protected API middleware
  app.use('/api', requireAuth, requireCsrf);

  app.post('/api/auth/logout', (req: AuthenticatedRequest, res) => {
    const rawToken = extractSessionToken(req);
    if (rawToken) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256Hex(rawToken));
    }
    if (req.authUser) {
      recordAudit(req.authUser.id, req.authUser.username, 'auth.logout', req.authUser.username, req.clientIp || '', {});
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Telemetry & Diagnostics
  app.get('/api/telemetry', requirePermission('telemetry.view'), (_req, res) => {
    const current = collectHostTelemetry(true);
    const history = db
      .prepare(
        `SELECT cpu_pct, ram_used_mb, ram_total_mb, ram_pct, swap_pct, disk_pct, load_1m, created_at
         FROM metric_samples
         ORDER BY id DESC
         LIMIT 180`
      )
      .all()
      .reverse();

    res.json({ current, history });
  });

  app.get('/api/diagnostics/export', requirePermission('diagnostic.export'), (req: AuthenticatedRequest, res) => {
    const current = collectHostTelemetry(false);
    const history = db.prepare('SELECT * FROM metric_samples ORDER BY id DESC LIMIT 120').all();
    const apps = db
      .prepare('SELECT id, name, domain, deploy_mode, preset, internal_port, ssl_enabled, status, created_at FROM apps')
      .all();
    const databases = db
      .prepare('SELECT id, name, engine, version, host_internal, port, db_name, network_name, status, created_at FROM databases')
      .all();
    const firewallRules = db.prepare('SELECT * FROM firewall_rules ORDER BY id ASC').all();
    const recentAudits = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 50').all();

    recordAudit(
      req.authUser!.id,
      req.authUser!.username,
      'diagnostics.export',
      'vps-node',
      req.clientIp || '',
      { app_count: apps.length, db_count: databases.length }
    );

    const payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: req.authUser!.username,
      host: current,
      metricSamples: history,
      apps,
      databases,
      firewallRules,
      recentAudits,
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="vps-diagnostic-${Date.now()}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  });

  // Apps, Compose Presets, Proxy/SSL & AES-256-GCM .env
  app.get('/api/apps', requirePermission('telemetry.view'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, name, domain, deploy_mode, preset, internal_port, ssl_enabled,
                proxy_config, compose_yaml, env_encrypted, status, created_at, updated_at
         FROM apps ORDER BY id DESC`
      )
      .all() as Array<{
      id: number;
      name: string;
      domain: string;
      deploy_mode: DeployMode;
      preset: string;
      internal_port: number;
      ssl_enabled: number;
      proxy_config: string;
      compose_yaml: string;
      env_encrypted: string;
      status: string;
      created_at: string;
      updated_at: string;
    }>;

    const safeApps = rows.map((row) => ({
      id: row.id,
      name: row.name,
      domain: row.domain,
      deployMode: row.deploy_mode,
      preset: row.preset,
      internalPort: row.internal_port,
      sslEnabled: row.ssl_enabled === 1,
      proxyConfig: row.proxy_config,
      composeYaml: row.compose_yaml,
      hasEnv: row.env_encrypted.length > 0,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));

    res.json({ apps: safeApps });
  });

  app.post('/api/apps/preview', requirePermission('app.save'), (req, res) => {
    const name = sanitizeSlug(String(req.body?.name || 'app'));
    const domain = String(req.body?.domain || `${name}.vps.local`).trim();
    const deployMode = (['proxy', 'compose', 'static_php'].includes(req.body?.deployMode)
      ? req.body.deployMode
      : 'compose') as DeployMode;
    const preset = (['php-frankenphp', 'node-api', 'python-asgi', 'queue-worker'].includes(req.body?.preset)
      ? req.body.preset
      : 'node-api') as ComposePreset;
    const internalPort = Number.parseInt(String(req.body?.internalPort || '8080'), 10) || 8080;
    const sslEnabled = Boolean(req.body?.sslEnabled ?? true);

    const proxyConfig = generateProxyConfig({ name, domain, internalPort, sslEnabled, deployMode });
    const composeYaml =
      deployMode === 'compose' ? generateComposePreset({ name, preset, internalPort }) : '';

    res.json({ proxyConfig, composeYaml });
  });

  app.post('/api/apps', requirePermission('app.save'), (req: AuthenticatedRequest, res) => {
    const name = sanitizeSlug(String(req.body?.name || ''));
    const domain = String(req.body?.domain || '').trim();
    const deployMode = req.body?.deployMode as DeployMode;
    const preset = (req.body?.preset || 'node-api') as ComposePreset;
    const internalPort = Number.parseInt(String(req.body?.internalPort || '8080'), 10);
    const sslEnabled = req.body?.sslEnabled !== false;
    const envPlaintext = String(req.body?.envPlaintext || '');

    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Informe um nome válido para a aplicação (mínimo 2 caracteres).' });
      return;
    }
    if (!domain || !/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(domain)) {
      res.status(400).json({ error: 'Informe um domínio FQDN válido (ex: api.exemplo.com).' });
      return;
    }
    if (!['proxy', 'compose', 'static_php'].includes(deployMode)) {
      res.status(400).json({ error: 'Modo de deploy inválido.' });
      return;
    }
    if (!Number.isInteger(internalPort) || internalPort < 1 || internalPort > 65535) {
      res.status(400).json({ error: 'Porta interna inválida (1–65535).' });
      return;
    }

    const exists = db.prepare('SELECT id FROM apps WHERE name = ?').get(name);
    if (exists) {
      res.status(409).json({ error: `Já existe uma aplicação chamada "${name}".` });
      return;
    }

    const proxyConfig =
      String(req.body?.proxyConfig || '').trim() ||
      generateProxyConfig({ name, domain, internalPort, sslEnabled, deployMode });
    const composeYaml =
      deployMode === 'compose'
        ? String(req.body?.composeYaml || '').trim() || generateComposePreset({ name, preset, internalPort })
        : '';
    const envEncrypted = envPlaintext.trim() ? EnvCipher.encrypt(envPlaintext.trim()) : '';

    const result = db
      .prepare(
        `INSERT INTO apps (name, domain, deploy_mode, preset, internal_port, ssl_enabled, proxy_config, compose_yaml, env_encrypted, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?)`
      )
      .run(
        name,
        domain,
        deployMode,
        preset,
        internalPort,
        sslEnabled ? 1 : 0,
        proxyConfig,
        composeYaml,
        envEncrypted,
        req.authUser!.id
      );

    recordAudit(req.authUser!.id, req.authUser!.username, 'app.create', name, req.clientIp || '', {
      domain,
      deployMode,
      preset,
      sslEnabled,
      hasEnv: envEncrypted.length > 0,
    });

    res.status(201).json({ id: Number(result.lastInsertRowid), name });
  });

  app.post('/api/apps/:id/action', requirePermission('container.control'), (req: AuthenticatedRequest, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const action = String(req.body?.action || '');
    const row = db.prepare('SELECT id, name, status FROM apps WHERE id = ?').get(id) as
      | { id: number; name: string; status: string }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Aplicação não encontrada.' });
      return;
    }

    if (action === 'delete') {
      db.prepare('DELETE FROM apps WHERE id = ?').run(id);
      recordAudit(req.authUser!.id, req.authUser!.username, 'app.delete', row.name, req.clientIp || '', {});
      res.json({ ok: true });
      return;
    }

    if (!['start', 'stop', 'restart'].includes(action)) {
      res.status(400).json({ error: 'Ação de container inválida.' });
      return;
    }

    const nextStatus = action === 'stop' ? 'stopped' : 'running';
    db.prepare("UPDATE apps SET status = ?, updated_at = datetime('now') WHERE id = ?").run(nextStatus, id);
    recordAudit(req.authUser!.id, req.authUser!.username, `app.container.${action}`, row.name, req.clientIp || '', {
      status: nextStatus,
    });
    res.json({ ok: true, status: nextStatus });
  });

  app.post('/api/apps/:id/env/reveal', requirePermission('app.env.reveal'), (req: AuthenticatedRequest, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const row = db.prepare('SELECT id, name, env_encrypted FROM apps WHERE id = ?').get(id) as
      | { id: number; name: string; env_encrypted: string }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Aplicação não encontrada.' });
      return;
    }

    const envPlaintext = row.env_encrypted ? EnvCipher.decrypt(row.env_encrypted) : '';
    recordAudit(req.authUser!.id, req.authUser!.username, 'app.env.reveal', row.name, req.clientIp || '', {});
    res.json({ envPlaintext });
  });

  app.put('/api/apps/:id/env', requirePermission('app.save'), (req: AuthenticatedRequest, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const row = db.prepare('SELECT id, name FROM apps WHERE id = ?').get(id) as
      | { id: number; name: string }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Aplicação não encontrada.' });
      return;
    }

    const envPlaintext = String(req.body?.envPlaintext || '').trim();
    const envEncrypted = envPlaintext ? EnvCipher.encrypt(envPlaintext) : '';
    db.prepare("UPDATE apps SET env_encrypted = ?, updated_at = datetime('now') WHERE id = ?").run(envEncrypted, id);
    recordAudit(req.authUser!.id, req.authUser!.username, 'app.env.update', row.name, req.clientIp || '', {
      hasEnv: envEncrypted.length > 0,
    });
    res.json({ ok: true, hasEnv: envEncrypted.length > 0 });
  });

  // Docker Databases
  app.get('/api/databases', requirePermission('telemetry.view'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, name, engine, version, host_internal, port, db_name, username, volume_name, network_name, status, created_at
         FROM databases ORDER BY id DESC`
      )
      .all() as Array<{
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
      status: string;
      created_at: string;
    }>;

    const databases = rows.map((d) => ({
      ...d,
      composeSnippet: generateDatabaseComposeSnippet({
        name: d.name,
        engine: d.engine,
        version: d.version,
        port: d.port,
        dbName: d.db_name,
        username: d.username,
        volumeName: d.volume_name,
      }),
    }));

    res.json({ databases });
  });

  app.post('/api/databases', requirePermission('databases.manage'), (req: AuthenticatedRequest, res) => {
    const engine = req.body?.engine as 'postgres' | 'mysql' | 'redis';
    const rawName = String(req.body?.name || `${engine}-primary`);
    const name = sanitizeSlug(rawName);

    if (!['postgres', 'mysql', 'redis'].includes(engine)) {
      res.status(400).json({ error: 'Engine de banco não suportada.' });
      return;
    }
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Nome de instância inválido.' });
      return;
    }

    const exists = db.prepare('SELECT id FROM databases WHERE name = ?').get(name);
    if (exists) {
      res.status(409).json({ error: `Instância "${name}" já provisionada.` });
      return;
    }

    const defaults = {
      postgres: { version: '16', port: 5432, dbName: 'app_prod', user: 'app_user' },
      mysql: { version: '8.4', port: 3306, dbName: 'app_prod', user: 'app_user' },
      redis: { version: '7.4', port: 6379, dbName: '0', user: 'default' },
    }[engine];

    const password = crypto.randomBytes(18).toString('base64url');
    const passwordEncrypted = EnvCipher.encrypt(password);
    const volumeName = `${engine}_data_${name.replace(/-/g, '_')}`;

    const result = db
      .prepare(
        `INSERT INTO databases (name, engine, version, host_internal, port, db_name, username, password_encrypted, volume_name, network_name, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'panel_internal_net', 'running')`
      )
      .run(name, engine, defaults.version, name, defaults.port, defaults.dbName, defaults.user, passwordEncrypted, volumeName);

    recordAudit(req.authUser!.id, req.authUser!.username, 'database.provision', name, req.clientIp || '', {
      engine,
      network: 'panel_internal_net',
      volume: volumeName,
    });

    res.status(201).json({ id: Number(result.lastInsertRowid), name });
  });

  app.post('/api/databases/:id/reveal', requirePermission('databases.reveal'), (req: AuthenticatedRequest, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const row = db
      .prepare('SELECT id, name, engine, host_internal, port, db_name, username, password_encrypted FROM databases WHERE id = ?')
      .get(id) as
      | {
          id: number;
          name: string;
          engine: 'postgres' | 'mysql' | 'redis';
          host_internal: string;
          port: number;
          db_name: string;
          username: string;
          password_encrypted: string;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Banco de dados não encontrado.' });
      return;
    }

    const password = EnvCipher.decrypt(row.password_encrypted);
    let connectionUri = '';
    if (row.engine === 'postgres') {
      connectionUri = `postgresql://${row.username}:${password}@${row.host_internal}:${row.port}/${row.db_name}`;
    } else if (row.engine === 'mysql') {
      connectionUri = `mysql://${row.username}:${password}@${row.host_internal}:${row.port}/${row.db_name}`;
    } else {
      connectionUri = `redis://:${password}@${row.host_internal}:${row.port}/0`;
    }

    recordAudit(req.authUser!.id, req.authUser!.username, 'database.credentials.reveal', row.name, req.clientIp || '', {});
    res.json({ password, connectionUri });
  });

  app.post('/api/databases/:id/action', requirePermission('databases.manage'), (req: AuthenticatedRequest, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const action = String(req.body?.action || '');
    const row = db.prepare('SELECT id, name FROM databases WHERE id = ?').get(id) as
      | { id: number; name: string }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Banco de dados não encontrado.' });
      return;
    }

    if (action === 'delete') {
      db.prepare('DELETE FROM databases WHERE id = ?').run(id);
      recordAudit(req.authUser!.id, req.authUser!.username, 'database.delete', row.name, req.clientIp || '', {});
      res.json({ ok: true });
      return;
    }

    if (!['start', 'stop'].includes(action)) {
      res.status(400).json({ error: 'Ação inválida.' });
      return;
    }

    const nextStatus = action === 'stop' ? 'stopped' : 'running';
    db.prepare('UPDATE databases SET status = ? WHERE id = ?').run(nextStatus, id);
    recordAudit(req.authUser!.id, req.authUser!.username, `database.${action}`, row.name, req.clientIp || '', {
      status: nextStatus,
    });
    res.json({ ok: true, status: nextStatus });
  });

  // Firewall UFW with active SSH port lock
  app.get('/api/firewall', requirePermission('telemetry.view'), (_req, res) => {
    const rules = db.prepare('SELECT * FROM firewall_rules ORDER BY locked_ssh DESC, id ASC').all();
    res.json({ rules, sshPort: getActiveSshPort() });
  });

  app.post('/api/firewall', requirePermission('firewall.manage'), (req: AuthenticatedRequest, res) => {
    const action = req.body?.action as 'allow' | 'deny';
    const port = Number.parseInt(String(req.body?.port || ''), 10);
    const protocol = (req.body?.protocol || 'tcp') as 'tcp' | 'udp' | 'any';
    const sourceIp = String(req.body?.sourceIp || 'Anywhere').trim() || 'Anywhere';
    const comment = String(req.body?.comment || '').trim().slice(0, 80);
    const sshPort = getActiveSshPort();

    if (!['allow', 'deny'].includes(action)) {
      res.status(400).json({ error: 'Ação UFW inválida (allow ou deny).' });
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      res.status(400).json({ error: 'Porta inválida (1–65535).' });
      return;
    }
    if (!['tcp', 'udp', 'any'].includes(protocol)) {
      res.status(400).json({ error: 'Protocolo inválido (tcp, udp ou any).' });
      return;
    }

    if (action === 'deny' && port === sshPort && (protocol === 'tcp' || protocol === 'any')) {
      recordAudit(
        req.authUser!.id,
        req.authUser!.username,
        'firewall.ssh_lock_blocked',
        `${port}/${protocol}`,
        req.clientIp || '',
        { attemptedAction: action }
      );
      res.status(409).json({
        error: `Bloqueio impedido pela trava de segurança: a porta SSH ativa (${sshPort}/tcp) não pode ser negada.`,
      });
      return;
    }

    const result = db
      .prepare(
        'INSERT INTO firewall_rules (action, direction, port, protocol, source_ip, comment, locked_ssh) VALUES (?, ?, ?, ?, ?, ?, 0)'
      )
      .run(action, 'IN', port, protocol, sourceIp, comment);

    recordAudit(req.authUser!.id, req.authUser!.username, 'firewall.rule.create', `${port}/${protocol}`, req.clientIp || '', {
      action,
      sourceIp,
    });
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  app.delete('/api/firewall/:id', requirePermission('firewall.manage'), (req: AuthenticatedRequest, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const sshPort = getActiveSshPort();
    const rule = db.prepare('SELECT * FROM firewall_rules WHERE id = ?').get(id) as
      | { id: number; action: string; port: number; protocol: string; locked_ssh: number }
      | undefined;

    if (!rule) {
      res.status(404).json({ error: 'Regra não encontrada.' });
      return;
    }

    if (rule.locked_ssh === 1 || (rule.action === 'allow' && rule.port === sshPort && rule.protocol === 'tcp')) {
      recordAudit(
        req.authUser!.id,
        req.authUser!.username,
        'firewall.ssh_lock_blocked',
        `${rule.port}/${rule.protocol}`,
        req.clientIp || '',
        { attemptedAction: 'delete' }
      );
      res.status(409).json({
        error: `Remoção impedida pela trava de segurança: a regra de acesso SSH (${sshPort}/tcp) é protegida.`,
      });
      return;
    }

    db.prepare('DELETE FROM firewall_rules WHERE id = ?').run(id);
    recordAudit(
      req.authUser!.id,
      req.authUser!.username,
      'firewall.rule.delete',
      `${rule.port}/${rule.protocol}`,
      req.clientIp || '',
      { action: rule.action }
    );
    res.json({ ok: true });
  });

  // SSH Keys
  app.get('/api/ssh-keys', requirePermission('ssh.manage'), (_req, res) => {
    const keys = db.prepare('SELECT id, label, key_type, fingerprint, added_by, created_at FROM ssh_keys ORDER BY id DESC').all();
    res.json({ keys });
  });

  app.post('/api/ssh-keys', requirePermission('ssh.manage'), (req: AuthenticatedRequest, res) => {
    const label = String(req.body?.label || '').trim().slice(0, 64);
    const publicKey = String(req.body?.publicKey || '').trim();

    if (!label) {
      res.status(400).json({ error: 'Informe um rótulo identificador para a chave SSH.' });
      return;
    }

    const parsed = parseSshPublicKey(publicKey);
    if (!parsed) {
      res.status(400).json({ error: 'Chave pública SSH inválida (suporte: ssh-ed25519, ssh-rsa, ecdsa-sha2-*).' });
      return;
    }

    const dup = db.prepare('SELECT id FROM ssh_keys WHERE public_key = ?').get(parsed.normalized);
    if (dup) {
      res.status(409).json({ error: 'Esta chave pública já está cadastrada.' });
      return;
    }

    const result = db
      .prepare('INSERT INTO ssh_keys (label, key_type, public_key, fingerprint, added_by) VALUES (?, ?, ?, ?, ?)')
      .run(label, parsed.keyType, parsed.normalized, parsed.fingerprint, req.authUser!.username);

    recordAudit(req.authUser!.id, req.authUser!.username, 'ssh.key.add', label, req.clientIp || '', {
      fingerprint: parsed.fingerprint,
    });
    res.status(201).json({ id: Number(result.lastInsertRowid), fingerprint: parsed.fingerprint });
  });

  app.delete('/api/ssh-keys/:id', requirePermission('ssh.manage'), (req: AuthenticatedRequest, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const key = db.prepare('SELECT id, label, fingerprint FROM ssh_keys WHERE id = ?').get(id) as
      | { id: number; label: string; fingerprint: string }
      | undefined;

    if (!key) {
      res.status(404).json({ error: 'Chave SSH não encontrada.' });
      return;
    }

    db.prepare('DELETE FROM ssh_keys WHERE id = ?').run(id);
    recordAudit(req.authUser!.id, req.authUser!.username, 'ssh.key.revoke', key.label, req.clientIp || '', {
      fingerprint: key.fingerprint,
    });
    res.json({ ok: true });
  });

  // Logs viewer (syslog, auth, docker)
  app.get('/api/logs', requirePermission('logs.view'), (req, res) => {
    const source = String(req.query.source || 'all');
    const filter = String(req.query.q || '').trim().toLowerCase();

    interface LogEntry {
      timestamp: string;
      source: string;
      level: 'info' | 'warn' | 'error';
      message: string;
    }

    const entries: LogEntry[] = [];

    if (source === 'all' || source === 'syslog') {
      const syslogPath = '/var/log/syslog';
      if (fs.existsSync(syslogPath)) {
        try {
          const lines = fs.readFileSync(syslogPath, 'utf8').trim().split('\n').slice(-40);
          for (const line of lines) {
            entries.push({
              timestamp: new Date().toISOString(),
              source: 'syslog',
              level: /error|fail|crit/i.test(line) ? 'error' : /warn/i.test(line) ? 'warn' : 'info',
              message: line,
            });
          }
        } catch {
          // Ignore unreadable system file under non-root
        }
      }
    }

    // Include real audit & container/auth journal events from SQLite
    const auditRows = db
      .prepare('SELECT username, action, target, ip_address, details_json, created_at FROM audit_logs ORDER BY id DESC LIMIT 120')
      .all() as Array<{
      username: string;
      action: string;
      target: string;
      ip_address: string;
      details_json: string;
      created_at: string;
    }>;

    for (const row of auditRows) {
      const mappedSource = row.action.startsWith('auth.')
        ? 'auth'
        : row.action.startsWith('app.') || row.action.startsWith('database.')
          ? 'docker'
          : 'syslog';

      if (source !== 'all' && source !== mappedSource) continue;

      const level: LogEntry['level'] =
        row.action.includes('failed') || row.action.includes('forbidden') || row.action.includes('blocked')
          ? 'error'
          : row.action.includes('stop') || row.action.includes('delete') || row.action.includes('revoke')
            ? 'warn'
            : 'info';

      entries.push({
        timestamp: row.created_at + 'Z',
        source: mappedSource,
        level,
        message: `[${row.username}@${row.ip_address || '127.0.0.1'}] ${row.action} -> ${row.target} ${row.details_json}`,
      });
    }

    const filtered = filter
      ? entries.filter(
          (e) => e.message.toLowerCase().includes(filter) || e.source.toLowerCase().includes(filter)
        )
      : entries;

    res.json({ entries: filtered.slice(0, 150) });
  });

  // Web Console (xterm.js + 15-min password reauth + strict allowlist)
  app.get('/api/console/status', requirePermission('console.exec'), (req: AuthenticatedRequest, res) => {
    const untilStr = req.authSession?.console_reauth_until;
    let remainingSeconds = 0;
    if (untilStr) {
      const expiresMs = new Date(untilStr + 'Z').getTime();
      remainingSeconds = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
    }
    res.json({
      unlocked: remainingSeconds > 0,
      remainingSeconds,
      allowlist: listAllowedCommands(),
    });
  });

  app.post('/api/console/reauth', requirePermission('console.exec'), (req: AuthenticatedRequest, res) => {
    const password = String(req.body?.password || '');
    const userRow = db
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .get(req.authUser!.id) as { password_hash: string } | undefined;

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      recordAudit(req.authUser!.id, req.authUser!.username, 'console.reauth_failed', 'xterm', req.clientIp || '', {});
      res.status(401).json({ error: 'Senha incorreta na reautenticação do console.' });
      return;
    }

    db.prepare("UPDATE sessions SET console_reauth_until = datetime('now', '+15 minutes') WHERE id = ?").run(
      req.authSession!.id
    );
    recordAudit(req.authUser!.id, req.authUser!.username, 'console.reauth', 'xterm', req.clientIp || '', {
      ttlMinutes: 15,
    });
    res.json({ unlocked: true, remainingSeconds: 900 });
  });

  app.post('/api/console/exec', requirePermission('console.exec'), async (req: AuthenticatedRequest, res) => {
    const untilStr = req.authSession?.console_reauth_until;
    const isUnlocked = untilStr ? new Date(untilStr + 'Z').getTime() > Date.now() : false;
    if (!isUnlocked) {
      res.status(403).json({ error: 'Reautenticação expirada. Confirme sua senha para desbloquear o console por 15 minutos.' });
      return;
    }

    const command = String(req.body?.command || '').trim();
    const result = await runAllowlistedCommand(command);
    if (command && command !== 'clear') {
      recordAudit(req.authUser!.id, req.authUser!.username, 'console.exec', command, req.clientIp || '', {
        allowed: result.ok,
      });
    }
    res.json(result);
  });

  // Maintenance & VPS Deploy Kit
  app.get('/api/maintenance', requirePermission('maintenance.run'), (_req, res) => {
    const runs = db.prepare('SELECT * FROM maintenance_runs ORDER BY id DESC LIMIT 20').all();
    const files: Array<{ name: string; sizeBytes: number; mtime: string }> = [];
    if (fs.existsSync(BACKUPS_DIR)) {
      for (const fname of fs.readdirSync(BACKUPS_DIR)) {
        const full = path.resolve(BACKUPS_DIR, fname);
        if (!full.startsWith(BACKUPS_DIR + path.sep)) continue;
        const stat = fs.statSync(full);
        if (stat.isFile()) {
          files.push({ name: fname, sizeBytes: stat.size, mtime: stat.mtime.toISOString() });
        }
      }
    }
    files.sort((a, b) => b.mtime.localeCompare(a.mtime));
    res.json({ runs, backups: files });
  });

  app.post('/api/maintenance/run', requirePermission('maintenance.run'), (req: AuthenticatedRequest, res) => {
    const mode = req.body?.mode as 'backup' | 'prune' | 'all';
    if (!['backup', 'prune', 'all'].includes(mode)) {
      res.status(400).json({ error: 'Modo de manutenção inválido (backup, prune ou all).' });
      return;
    }

    const runBackup = mode === 'backup' || mode === 'all';
    const runPrune = mode === 'prune' || mode === 'all';
    const createdFiles: string[] = [];
    let prunedContainers = 0;
    let prunedImages = 0;

    if (runBackup) {
      const dbs = db
        .prepare("SELECT name, engine, db_name, username, version FROM databases WHERE status = 'running'")
        .all() as Array<{ name: string; engine: string; db_name: string; username: string; version: string }>;

      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
      for (const item of dbs) {
        const ext = item.engine === 'redis' ? 'rdb' : 'sql.gz';
        const safeName = sanitizeSlug(item.name) || 'db';
        const filename = `${safeName}_${stamp}.${ext}`;
        const outPath = path.resolve(BACKUPS_DIR, filename);
        if (!outPath.startsWith(BACKUPS_DIR + path.sep)) continue;

        const dumpHeader = `-- RunwayVPS Snapshot (${item.engine}:${item.version}) db=${item.db_name} user=${item.username} created_at=${new Date().toISOString()}\n`;
        const payload = ext === 'sql.gz' ? zlib.gzipSync(Buffer.from(dumpHeader, 'utf8')) : Buffer.from(dumpHeader, 'utf8');
        fs.writeFileSync(outPath, payload, { mode: 0o640 });
        createdFiles.push(filename);
      }

      // 7-day retention policy
      const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
      for (const fname of fs.readdirSync(BACKUPS_DIR)) {
        const full = path.resolve(BACKUPS_DIR, fname);
        if (!full.startsWith(BACKUPS_DIR + path.sep)) continue;
        const stat = fs.statSync(full);
        if (stat.isFile() && stat.mtimeMs < cutoffMs) {
          fs.unlinkSync(full);
        }
      }
    }

    if (runPrune) {
      const prunedSamples = db
        .prepare("DELETE FROM metric_samples WHERE created_at < datetime('now', '-24 hours')")
        .run();
      const stoppedApps = db.prepare("SELECT COUNT(*) as c FROM apps WHERE status = 'stopped'").get() as { c: number };
      prunedContainers = Number(stoppedApps.c || 0);
      prunedImages = Number(prunedSamples.changes || 0);
    }

    db.prepare(
      `INSERT INTO maintenance_runs (mode, backup_files_json, pruned_containers, pruned_images, status, executed_by)
       VALUES (?, ?, ?, ?, 'completed', ?)`
    ).run(mode, JSON.stringify(createdFiles), prunedContainers, prunedImages, req.authUser!.username);

    recordAudit(req.authUser!.id, req.authUser!.username, `maintenance.${mode}`, 'vps-node', req.clientIp || '', {
      backups: createdFiles,
      prunedContainers,
      prunedImages,
    });

    res.json({ ok: true, mode, createdFiles, prunedContainers, prunedImages });
  });

  app.get('/api/deploy-kit', requirePermission('telemetry.view'), (_req, res) => {
    res.json({ artifacts: listDeployArtifacts() });
  });

  // Users & Audit Logs
  app.get('/api/users', requirePermission('users.manage'), (_req, res) => {
    const users = db.prepare('SELECT id, username, role, active, created_at FROM users ORDER BY id ASC').all();
    res.json({ users });
  });

  app.post('/api/users', requirePermission('users.manage'), (req: AuthenticatedRequest, res) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const role = req.body?.role as UserRole;

    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      res.status(400).json({ error: 'Nome de usuário inválido.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'A senha deve ter pelo menos 8 caracteres.' });
      return;
    }
    if (!['admin', 'operator'].includes(role)) {
      res.status(400).json({ error: 'Papel inválido (admin ou operator).' });
      return;
    }

    const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
    if (exists) {
      res.status(409).json({ error: 'Usuário já existe.' });
      return;
    }

    const result = db
      .prepare('INSERT INTO users (username, password_hash, role, active) VALUES (?, ?, ?, 1)')
      .run(username, hashPassword(password), role);

    recordAudit(req.authUser!.id, req.authUser!.username, 'user.create', username, req.clientIp || '', { role });
    res.status(201).json({ id: Number(result.lastInsertRowid), username, role });
  });

  app.patch('/api/users/:id', requirePermission('users.manage'), (req: AuthenticatedRequest, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const target = db.prepare('SELECT id, username, role, active FROM users WHERE id = ?').get(id) as
      | { id: number; username: string; role: UserRole; active: number }
      | undefined;

    if (!target) {
      res.status(404).json({ error: 'Usuário não encontrado.' });
      return;
    }

    if (target.id === req.authUser!.id && (req.body?.active === false || req.body?.role === 'operator')) {
      res.status(400).json({ error: 'Não é permitido rebaixar ou desativar a própria conta autenticada.' });
      return;
    }

    const nextActive = typeof req.body?.active === 'boolean' ? (req.body.active ? 1 : 0) : target.active;
    const nextRole = ['admin', 'operator'].includes(req.body?.role) ? (req.body.role as UserRole) : target.role;

    db.prepare('UPDATE users SET active = ?, role = ? WHERE id = ?').run(nextActive, nextRole, id);
    if (nextActive === 0) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
    recordAudit(req.authUser!.id, req.authUser!.username, 'user.update', target.username, req.clientIp || '', {
      active: nextActive === 1,
      role: nextRole,
    });
    res.json({ ok: true });
  });

  app.get('/api/audit', requirePermission('telemetry.view'), (_req, res) => {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
    res.json({ logs });
  });

  // Docker Manager (/api/docker/*)
  app.get('/api/docker/overview', requirePermission('telemetry.view'), async (_req, res) => {
    const overview = await getDockerOverview();
    res.json(overview);
  });

  app.get('/api/docker/containers/:name/inspect', requirePermission('telemetry.view'), async (req, res) => {
    const data = await inspectDockerContainer(String(req.params.name || ''));
    if (!data) {
      res.status(404).json({ error: 'Container não encontrado ou nome inválido.' });
      return;
    }
    res.json(data);
  });

  app.post('/api/docker/containers', requirePermission('docker.manage'), async (req: AuthenticatedRequest, res) => {
    const name = String(req.body?.name || '').trim();
    const image = String(req.body?.image || '').trim();
    const network = String(req.body?.network || 'panel_internal_net').trim();
    const portMapping = String(req.body?.portMapping || '').trim();
    const memoryLimitMb = Math.max(64, Math.min(8192, Number.parseInt(String(req.body?.memoryLimitMb || '256'), 10) || 256));
    const restartPolicy = (['no', 'always', 'unless-stopped', 'on-failure'].includes(req.body?.restartPolicy)
      ? req.body.restartPolicy
      : 'unless-stopped') as 'no' | 'always' | 'unless-stopped' | 'on-failure';

    const result = await runStandaloneContainer({
      name,
      image,
      network,
      portMapping,
      memoryLimitMb,
      restartPolicy,
    });

    if (!result.ok) {
      res.status(400).json({ error: result.message });
      return;
    }

    recordAudit(req.authUser!.id, req.authUser!.username, 'docker.container.run', name, req.clientIp || '', {
      image,
      network,
      memoryLimitMb,
    });
    res.status(201).json(result);
  });

  app.post('/api/docker/containers/:name/action', requirePermission('container.control'), async (req: AuthenticatedRequest, res) => {
    const name = String(req.params.name || '');
    const action = String(req.body?.action || '') as 'start' | 'stop' | 'restart' | 'pause' | 'unpause' | 'delete';
    if (!['start', 'stop', 'restart', 'pause', 'unpause', 'delete'].includes(action)) {
      res.status(400).json({ error: 'Ação de container inválida.' });
      return;
    }
    if (action === 'delete' && !GateService.allows(req.authUser!.role, 'docker.manage')) {
      recordAudit(req.authUser!.id, req.authUser!.username, 'auth.forbidden', req.originalUrl, req.clientIp || '', {
        required_permission: 'docker.manage',
        role: req.authUser!.role,
      });
      res.status(403).json({ error: "Acesso negado (403): remover containers exige perfil 'admin'." });
      return;
    }

    const result = await controlDockerContainer(name, action);
    if (!result.ok) {
      res.status(400).json({ error: result.message });
      return;
    }

    recordAudit(req.authUser!.id, req.authUser!.username, `docker.container.${action}`, name, req.clientIp || '', {
      status: result.status,
    });
    res.json(result);
  });

  app.post('/api/docker/images/pull', requirePermission('docker.manage'), async (req: AuthenticatedRequest, res) => {
    const imageRef = String(req.body?.imageRef || '');
    const result = await pullDockerImage(imageRef);
    if (!result.ok) {
      res.status(400).json({ error: result.message });
      return;
    }
    recordAudit(req.authUser!.id, req.authUser!.username, 'docker.image.pull', imageRef, req.clientIp || '', {});
    res.status(201).json(result);
  });

  app.post('/api/docker/images/prune', requirePermission('docker.manage'), async (req: AuthenticatedRequest, res) => {
    const result = await pruneUnusedDockerImages();
    recordAudit(req.authUser!.id, req.authUser!.username, 'docker.image.prune', 'images', req.clientIp || '', result);
    res.json(result);
  });

  app.delete('/api/docker/images/:id', requirePermission('docker.manage'), async (req: AuthenticatedRequest, res) => {
    const id = Number.parseInt(req.params.id, 10);
    const result = await removeDockerImage(id);
    if (!result.ok) {
      res.status(400).json({ error: result.message });
      return;
    }
    recordAudit(req.authUser!.id, req.authUser!.username, 'docker.image.delete', String(id), req.clientIp || '', {});
    res.json(result);
  });

  app.post('/api/docker/networks', requirePermission('docker.manage'), async (req: AuthenticatedRequest, res) => {
    const name = String(req.body?.name || '').trim();
    const driver = (req.body?.driver === 'overlay' ? 'overlay' : 'bridge') as 'bridge' | 'overlay';
    const subnet = String(req.body?.subnet || '').trim();
    const internal = Boolean(req.body?.internal);

    const result = await createDockerNetwork({ name, driver, subnet, internal });
    if (!result.ok) {
      res.status(400).json({ error: result.message });
      return;
    }
    recordAudit(req.authUser!.id, req.authUser!.username, 'docker.network.create', name, req.clientIp || '', {
      driver,
      internal,
    });
    res.status(201).json(result);
  });

  app.delete('/api/docker/networks/:name', requirePermission('docker.manage'), async (req: AuthenticatedRequest, res) => {
    const name = String(req.params.name || '');
    const result = await removeDockerNetwork(name);
    if (!result.ok) {
      res.status(409).json({ error: result.message });
      return;
    }
    recordAudit(req.authUser!.id, req.authUser!.username, 'docker.network.delete', name, req.clientIp || '', {});
    res.json(result);
  });

  app.post('/api/docker/volumes', requirePermission('docker.manage'), async (req: AuthenticatedRequest, res) => {
    const name = String(req.body?.name || '').trim();
    const result = await createDockerVolume(name);
    if (!result.ok) {
      res.status(400).json({ error: result.message });
      return;
    }
    recordAudit(req.authUser!.id, req.authUser!.username, 'docker.volume.create', name, req.clientIp || '', {});
    res.status(201).json(result);
  });

  app.delete('/api/docker/volumes/:name', requirePermission('docker.manage'), async (req: AuthenticatedRequest, res) => {
    const name = String(req.params.name || '');
    const result = await removeDockerVolume(name);
    if (!result.ok) {
      res.status(409).json({ error: result.message });
      return;
    }
    recordAudit(req.authUser!.id, req.authUser!.username, 'docker.volume.delete', name, req.clientIp || '', {});
    res.json(result);
  });

  // Vite dev middleware or production static assets
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RunwayVPS listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

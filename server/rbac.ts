import type { Request, Response, NextFunction } from 'express';
import { db, recordAudit } from './db.ts';
import { safeEqualStrings, sha256Hex } from './crypto.ts';

export type UserRole = 'admin' | 'operator';

export type Permission =
  | 'telemetry.view'
  | 'logs.view'
  | 'app.save'
  | 'container.control'
  | 'maintenance.run'
  | 'users.manage'
  | 'firewall.manage'
  | 'ssh.manage'
  | 'databases.manage'
  | 'databases.reveal'
  | 'app.env.reveal'
  | 'diagnostic.export'
  | 'console.exec'
  | 'docker.manage';

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  admin: new Set<Permission>([
    'telemetry.view',
    'logs.view',
    'app.save',
    'container.control',
    'maintenance.run',
    'users.manage',
    'firewall.manage',
    'ssh.manage',
    'databases.manage',
    'databases.reveal',
    'app.env.reveal',
    'diagnostic.export',
    'console.exec',
    'docker.manage',
  ]),
  operator: new Set<Permission>([
    'telemetry.view',
    'logs.view',
    'app.save',
    'container.control',
    'maintenance.run',
  ]),
};

export const GateService = {
  allows(role: UserRole, permission: Permission): boolean {
    return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
  },
  listForRole(role: UserRole): Permission[] {
    return Array.from(ROLE_PERMISSIONS[role] ?? []);
  },
};

export interface AuthUser {
  id: number;
  username: string;
  role: UserRole;
}

export interface AuthSession {
  id: number;
  csrf_token: string;
  console_reauth_until: string | null;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  authSession?: AuthSession;
  clientIp?: string;
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || '127.0.0.1';
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      map[k] = v;
    }
  }
  return map;
}

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.panel_session) {
    return cookies.panel_session;
  }
  return null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const rawToken = extractSessionToken(req);
  if (!rawToken) {
    res.status(401).json({ error: 'Sessão não autenticada.' });
    return;
  }

  const tokenHash = sha256Hex(rawToken);
  const row = db
    .prepare(
      `SELECT s.id as session_id, s.csrf_token, s.console_reauth_until, s.expires_at,
              u.id as user_id, u.username, u.role, u.active
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > datetime('now')`
    )
    .get(tokenHash) as
    | {
        session_id: number;
        csrf_token: string;
        console_reauth_until: string | null;
        expires_at: string;
        user_id: number;
        username: string;
        role: UserRole;
        active: number;
      }
    | undefined;

  if (!row || row.active !== 1) {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    return;
  }

  req.authUser = {
    id: row.user_id,
    username: row.username,
    role: row.role,
  };
  req.authSession = {
    id: row.session_id,
    csrf_token: row.csrf_token,
    console_reauth_until: row.console_reauth_until,
  };
  req.clientIp = extractClientIp(req);
  next();
}

export function requireCsrf(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }

  const session = req.authSession;
  if (!session) {
    res.status(401).json({ error: 'Sessão ausente para validação CSRF.' });
    return;
  }

  const csrfHeader = req.headers['x-csrf-token'];
  if (typeof csrfHeader !== 'string' || !safeEqualStrings(csrfHeader, session.csrf_token)) {
    res.status(403).json({ error: 'Token CSRF inválido ou ausente.' });
    return;
  }

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        res.status(403).json({ error: 'Origem da requisição não autorizada.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Cabeçalho Origin inválido.' });
      return;
    }
  }

  next();
}

export function requirePermission(permission: Permission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const user = req.authUser;
    if (!user) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }

    if (!GateService.allows(user.role, permission)) {
      recordAudit(
        user.id,
        user.username,
        'auth.forbidden',
        req.originalUrl,
        req.clientIp || extractClientIp(req),
        { required_permission: permission, role: user.role }
      );
      res.status(403).json({
        error: `Acesso negado (403): o perfil '${user.role}' não possui permissão '${permission}'.`,
      });
      return;
    }

    next();
  };
}

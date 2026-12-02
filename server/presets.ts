export type DeployMode = 'proxy' | 'compose' | 'static_php';
export type ComposePreset = 'php-frankenphp' | 'node-api' | 'python-asgi' | 'queue-worker';

export function sanitizeSlug(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function generateProxyConfig(params: {
  name: string;
  domain: string;
  internalPort: number;
  sslEnabled: boolean;
  deployMode: DeployMode;
}): string {
  const safeName = sanitizeSlug(params.name) || 'app';
  const domain = params.domain.trim() || `${safeName}.example.com`;
  const port = Math.max(1, Math.min(65535, params.internalPort || 8080));

  if (params.deployMode === 'static_php') {
    return [
      `${params.sslEnabled ? domain : `http://${domain}`} {`,
      `  root * /var/www/${safeName}/public`,
      `  encode zstd gzip`,
      `  php_fastcgi 127.0.0.1:${port}`,
      `  file_server`,
      `  header {`,
      `    X-Frame-Options "SAMEORIGIN"`,
      `    X-Content-Type-Options "nosniff"`,
      `    Referrer-Policy "strict-origin-when-cross-origin"`,
      `  }`,
      `}`,
    ].join('\n');
  }

  return [
    `${params.sslEnabled ? domain : `http://${domain}`} {`,
    `  encode zstd gzip`,
    `  reverse_proxy 127.0.0.1:${port} {`,
    `    header_up Host {host}`,
    `    header_up X-Real-IP {remote_host}`,
    `    header_up X-Forwarded-Proto {scheme}`,
    `  }`,
    `  header {`,
    `    X-Frame-Options "SAMEORIGIN"`,
    `    X-Content-Type-Options "nosniff"`,
    `    Referrer-Policy "strict-origin-when-cross-origin"`,
    `  }`,
    `}`,
  ].join('\n');
}

export function generateComposePreset(params: {
  name: string;
  preset: ComposePreset;
  internalPort: number;
}): string {
  const safeName = sanitizeSlug(params.name) || 'app';
  const port = Math.max(1, Math.min(65535, params.internalPort || 8080));

  switch (params.preset) {
    case 'php-frankenphp':
      return [
        'services:',
        `  ${safeName}:`,
        '    image: dunglas/frankenphp:1-php8.3-alpine',
        `    container_name: ${safeName}`,
        '    restart: unless-stopped',
        '    env_file:',
        '      - .env',
        '    ports:',
        `      - "127.0.0.1:${port}:80"`,
        '    volumes:',
        `      - ./src:/app/public:ro`,
        '    networks:',
        '      - panel_internal_net',
        '    deploy:',
        '      resources:',
        '        limits:',
        '          memory: 256M',
        '',
        'networks:',
        '  panel_internal_net:',
        '    external: true',
      ].join('\n');

    case 'node-api':
      return [
        'services:',
        `  ${safeName}:`,
        '    image: node:22-alpine',
        `    container_name: ${safeName}`,
        '    working_dir: /app',
        '    command: ["node", "dist/server.js"]',
        '    restart: unless-stopped',
        '    env_file:',
        '      - .env',
        '    ports:',
        `      - "127.0.0.1:${port}:${port}"`,
        '    volumes:',
        '      - ./app:/app',
        '    networks:',
        '      - panel_internal_net',
        '    deploy:',
        '      resources:',
        '        limits:',
        '          memory: 384M',
        '',
        'networks:',
        '  panel_internal_net:',
        '    external: true',
      ].join('\n');

    case 'python-asgi':
      return [
        'services:',
        `  ${safeName}:`,
        '    image: python:3.12-slim',
        `    container_name: ${safeName}`,
        '    working_dir: /app',
        `    command: ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "${port}", "--workers", "2"]`,
        '    restart: unless-stopped',
        '    env_file:',
        '      - .env',
        '    ports:',
        `      - "127.0.0.1:${port}:${port}"`,
        '    volumes:',
        '      - ./app:/app',
        '    networks:',
        '      - panel_internal_net',
        '    deploy:',
        '      resources:',
        '        limits:',
        '          memory: 384M',
        '',
        'networks:',
        '  panel_internal_net:',
        '    external: true',
      ].join('\n');

    case 'queue-worker':
      return [
        'services:',
        `  ${safeName}:`,
        '    image: node:22-alpine',
        `    container_name: ${safeName}`,
        '    working_dir: /app',
        '    command: ["node", "dist/worker.js"]',
        '    restart: unless-stopped',
        '    env_file:',
        '      - .env',
        '    volumes:',
        '      - ./app:/app',
        '    networks:',
        '      - panel_internal_net',
        '    deploy:',
        '      resources:',
        '        limits:',
        '          memory: 256M',
        '',
        'networks:',
        '  panel_internal_net:',
        '    external: true',
      ].join('\n');
  }
}

export function generateDatabaseComposeSnippet(params: {
  name: string;
  engine: 'postgres' | 'mysql' | 'redis';
  version: string;
  port: number;
  dbName: string;
  username: string;
  volumeName: string;
}): string {
  const safeName = sanitizeSlug(params.name) || 'db';
  if (params.engine === 'postgres') {
    return [
      'services:',
      `  ${safeName}:`,
      `    image: postgres:${params.version}-alpine`,
      `    container_name: ${safeName}`,
      '    restart: unless-stopped',
      '    environment:',
      `      POSTGRES_DB: ${params.dbName}`,
      `      POSTGRES_USER: ${params.username}`,
      '      POSTGRES_PASSWORD: ${DB_PASSWORD}',
      '    volumes:',
      `      - ${params.volumeName}:/var/lib/postgresql/data`,
      '    networks:',
      '      - panel_internal_net',
      '',
      'volumes:',
      `  ${params.volumeName}:`,
      '',
      'networks:',
      '  panel_internal_net:',
      '    external: true',
    ].join('\n');
  }

  if (params.engine === 'mysql') {
    return [
      'services:',
      `  ${safeName}:`,
      `    image: mysql:${params.version}`,
      `    container_name: ${safeName}`,
      '    restart: unless-stopped',
      '    environment:',
      `      MYSQL_DATABASE: ${params.dbName}`,
      `      MYSQL_USER: ${params.username}`,
      '      MYSQL_PASSWORD: ${DB_PASSWORD}',
      '      MYSQL_ROOT_PASSWORD: ${DB_PASSWORD}',
      '    volumes:',
      `      - ${params.volumeName}:/var/lib/mysql`,
      '    networks:',
      '      - panel_internal_net',
      '',
      'volumes:',
      `  ${params.volumeName}:`,
      '',
      'networks:',
      '  panel_internal_net:',
      '    external: true',
    ].join('\n');
  }

  return [
    'services:',
    `  ${safeName}:`,
    `    image: redis:${params.version}-alpine`,
    `    container_name: ${safeName}`,
    '    restart: unless-stopped',
    '    command: ["redis-server", "--appendonly", "yes", "--requirepass", "${DB_PASSWORD}"]',
    '    volumes:',
    `      - ${params.volumeName}:/data`,
    '    networks:',
    '      - panel_internal_net',
    '',
    'volumes:',
    `  ${params.volumeName}:`,
    '',
    'networks:',
    '  panel_internal_net:',
    '    external: true',
  ].join('\n');
}

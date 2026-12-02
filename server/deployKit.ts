import fs from 'node:fs';
import path from 'node:path';

const DEPLOY_DIR = path.resolve(process.cwd(), 'deploy');

export interface DeployArtifact {
  id: string;
  path: string;
  label: string;
  language: string;
  description: string;
}

const ARTIFACT_MANIFEST: DeployArtifact[] = [
  {
    id: 'install.sh',
    path: 'install.sh',
    label: 'install.sh',
    language: 'bash',
    description: 'Instalador idempotente para Ubuntu 22.04/24.04 LTS e Debian 12 (Docker, PHP 8.2+, UFW, sudoers e systemd).',
  },
  {
    id: 'panel-wrapper.sh',
    path: 'bin/panel-wrapper.sh',
    label: 'bin/panel-wrapper.sh',
    language: 'bash',
    description: 'Wrapper privilegiado sudoers com trava rígida de proteção para a porta SSH ativa.',
  },
  {
    id: 'maintenance-cli.php',
    path: 'bin/maintenance-cli.php',
    label: 'bin/maintenance-cli.php',
    language: 'php',
    description: 'CLI agendado (--backup, --prune, --all) para dumps .sql.gz/.rdb com retenção de 7 dias e limpeza Docker.',
  },
  {
    id: 'EnvCipher.php',
    path: 'php/src/Security/EnvCipher.php',
    label: 'php/src/Security/EnvCipher.php',
    language: 'php',
    description: 'Criptografia simétrica AES-256-GCM em repouso para arquivos .env e credenciais de banco.',
  },
  {
    id: 'GateService.php',
    path: 'php/src/Security/GateService.php',
    label: 'php/src/Security/GateService.php',
    language: 'php',
    description: 'Controle de acesso baseado em papéis (RBAC) para perfis admin e operator.',
  },
  {
    id: 'schema.sql',
    path: 'php/database/schema.sql',
    label: 'php/database/schema.sql',
    language: 'sql',
    description: 'Esquema SQLite limpo sem prefixos de tabela para persistência single-node.',
  },
  {
    id: 'vps-panel.service',
    path: 'systemd/vps-panel.service',
    label: 'systemd/vps-panel.service',
    language: 'ini',
    description: 'Unidade systemd endurecida executando o painel sob o usuário não privilegiado panel-user.',
  },
];

export function listDeployArtifacts(): Array<DeployArtifact & { content: string }> {
  return ARTIFACT_MANIFEST.map((item) => {
    const resolved = path.resolve(DEPLOY_DIR, item.path);
    if (!resolved.startsWith(DEPLOY_DIR + path.sep)) {
      throw new Error('Caminho fora do diretório de deploy.');
    }
    const content = fs.existsSync(resolved) ? fs.readFileSync(resolved, 'utf8') : '';
    return { ...item, content };
  });
}

<?php

declare(strict_types=1);

namespace Panel\Security;

final class GateService
{
    private const OPERATOR_PERMISSIONS = [
        'telemetry.view',
        'logs.view',
        'app.save',
        'container.control',
        'maintenance.run',
    ];

    private const ADMIN_PERMISSIONS = [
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
    ];

    public function allows(string $role, string $permission): bool
    {
        if ($role === 'admin') {
            return in_array($permission, self::ADMIN_PERMISSIONS, true);
        }
        if ($role === 'operator') {
            return in_array($permission, self::OPERATOR_PERMISSIONS, true);
        }
        return false;
    }
}

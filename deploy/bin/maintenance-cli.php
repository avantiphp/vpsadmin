<?php

declare(strict_types=1);

namespace Panel\Cli;

use PDO;

$options = getopt('', ['backup', 'prune', 'all']);
$runBackup = isset($options['backup']) || isset($options['all']);
$runPrune = isset($options['prune']) || isset($options['all']);

if (!$runBackup && !$runPrune) {
    fwrite(STDERR, "Uso: php bin/maintenance-cli.php [--backup] [--prune] [--all]\n");
    exit(1);
}

$baseDir = dirname(__DIR__);
$dbPath = $baseDir . '/data/panel.db';
$backupDir = $baseDir . '/data/backups';

if (!is_dir($backupDir)) {
    mkdir($backupDir, 0750, true);
}

$pdo = new PDO('sqlite:' . $dbPath, null, null, [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
]);

$createdFiles = [];
$prunedContainers = 0;
$prunedImages = 0;
$timestamp = gmdate('Ymd_His');

if ($runBackup) {
    $databases = $pdo->query('SELECT name, engine, db_name, username FROM databases WHERE status = "running"')->fetchAll();
    foreach ($databases as $row) {
        $safeName = preg_replace('/[^a-zA-Z0-9_-]/', '', (string) $row['name']);
        $engine = (string) $row['engine'];
        if ($engine === 'redis') {
            $outFile = $backupDir . '/' . $safeName . '_' . $timestamp . '.rdb';
            $cmd = sprintf('docker cp %s:/data/dump.rdb %s 2>/dev/null', escapeshellarg($safeName), escapeshellarg($outFile));
            exec($cmd, $out, $code);
            if ($code === 0 && file_exists($outFile)) {
                $createdFiles[] = basename($outFile);
            }
        } elseif ($engine === 'postgres') {
            $outFile = $backupDir . '/' . $safeName . '_' . $timestamp . '.sql.gz';
            $cmd = sprintf(
                'docker exec %s pg_dump -U %s %s | gzip > %s',
                escapeshellarg($safeName),
                escapeshellarg((string) $row['username']),
                escapeshellarg((string) $row['db_name']),
                escapeshellarg($outFile)
            );
            exec($cmd, $out, $code);
            if ($code === 0 && file_exists($outFile)) {
                $createdFiles[] = basename($outFile);
            }
        } elseif ($engine === 'mysql') {
            $outFile = $backupDir . '/' . $safeName . '_' . $timestamp . '.sql.gz';
            $cmd = sprintf(
                'docker exec %s mysqldump -u %s %s | gzip > %s',
                escapeshellarg($safeName),
                escapeshellarg((string) $row['username']),
                escapeshellarg((string) $row['db_name']),
                escapeshellarg($outFile)
            );
            exec($cmd, $out, $code);
            if ($code === 0 && file_exists($outFile)) {
                $createdFiles[] = basename($outFile);
            }
        }
    }

    // Retencao de 7 dias
    $cutoff = time() - (7 * 86400);
    $files = glob($backupDir . '/*.{sql.gz,rdb}', GLOB_BRACE) ?: [];
    foreach ($files as $file) {
        if (filemtime($file) < $cutoff) {
            unlink($file);
        }
    }
}

if ($runPrune) {
    exec('docker container prune -f --filter "until=24h" 2>/dev/null', $cOut, $cCode);
    if ($cCode === 0) {
        $prunedContainers = count($cOut);
    }
    exec('docker image prune -f 2>/dev/null', $iOut, $iCode);
    if ($iCode === 0) {
        $prunedImages = count($iOut);
    }
}

$mode = ($runBackup && $runPrune) ? 'all' : ($runBackup ? 'backup' : 'prune');
$details = json_encode([
    'mode' => $mode,
    'backups' => $createdFiles,
    'pruned_containers' => $prunedContainers,
    'pruned_images' => $prunedImages,
], JSON_THROW_ON_ERROR);

$stmt = $pdo->prepare(
    'INSERT INTO audit_logs (user_id, username, action, target, ip_address, details_json) VALUES (NULL, ?, ?, ?, ?, ?)'
);
$stmt->execute(['cli-cron', 'maintenance.' . $mode, 'vps-node', '127.0.0.1', $details]);

fwrite(STDOUT, "Manutencao concluida (" . $mode . ").\n");

<?php
declare(strict_types=1);

/*
 * Shared by the API and setup.php: where the config file lives, and database migrations.
 */

if (!defined('CRM')) { http_response_code(404); exit; }

/**
 * Places the config file may live, most private first:
 *  1. the CRM_CONFIG environment variable, if set
 *  2. crm-config.php one folder ABOVE the public web folder (never reachable from the web)
 *  3. api/config.php inside the web folder (fallback for hosts where 2 isn't writable)
 */
function config_candidates(): array
{
    $web = dirname(__DIR__, 2);
    $list = [];
    if (getenv('CRM_CONFIG')) $list[] = getenv('CRM_CONFIG');
    $list[] = dirname($web) . '/crm-config.php';
    $list[] = $web . '/api/config.php';
    return $list;
}

function find_config(): ?string
{
    foreach (config_candidates() as $f) if (is_file($f)) return $f;
    return null;
}

/** Where setup.php should write the config: the first location whose folder is writable. */
function config_target(): ?string
{
    foreach (config_candidates() as $f) if (is_writable(dirname($f))) return $f;
    return null;
}

/**
 * Apply every api/migrations/NNN_name.sql file that hasn't run yet, in order.
 * Each file runs once; its number is recorded in schema_migrations. Returns the numbers applied.
 */
function run_migrations(PDO $pdo): array
{
    $files = glob(dirname(__DIR__) . '/migrations/[0-9][0-9][0-9]_*.sql') ?: [];
    sort($files, SORT_STRING);
    $latest = $files ? (int) basename(end($files)) : 0;

    $pdo->exec('CREATE TABLE IF NOT EXISTS schema_migrations (
        version INT UNSIGNED PRIMARY KEY,
        name VARCHAR(190) NOT NULL,
        applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
    $current = (int) $pdo->query('SELECT COALESCE(MAX(version), 0) FROM schema_migrations')->fetchColumn();
    if ($current >= $latest) return [];

    // Only one request migrates at a time; others wait up to 30 seconds.
    if ((int) $pdo->query("SELECT GET_LOCK('crm_migrate', 30)")->fetchColumn() !== 1) {
        throw new RuntimeException('Database update is already running. Try again in a moment.');
    }
    $applied = [];
    try {
        $done = array_map('intval', $pdo->query('SELECT version FROM schema_migrations')->fetchAll(PDO::FETCH_COLUMN));
        foreach ($files as $file) {
            $version = (int) basename($file);
            if (in_array($version, $done, true)) continue;
            foreach (split_sql((string) file_get_contents($file)) as $sql) $pdo->exec($sql);
            $st = $pdo->prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)');
            $st->execute([$version, basename($file)]);
            $applied[] = $version;
        }
    } finally {
        $pdo->query("SELECT RELEASE_LOCK('crm_migrate')");
    }
    return $applied;
}

/** Split a .sql file into statements on semicolons at line ends; drops comment-only lines. */
function split_sql(string $sql): array
{
    $sql = preg_replace('/^\s*--.*$/m', '', $sql);
    $parts = preg_split('/;\s*(\r?\n|$)/', $sql);
    return array_values(array_filter(array_map('trim', $parts), fn($s) => $s !== ''));
}

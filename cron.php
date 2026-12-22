<?php
declare(strict_types=1);

/*
 * Scheduled job for reminders and email copies of notifications.
 * Run it every 15 minutes from the server's scheduler, for example:
 *   php /path/to/your/site/cron.php
 * It lives outside public_html, so nobody can open it from the web.
 */

if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
define('CRM', true);
$api = __DIR__ . '/public_html/api';
foreach (['core', 'auth', 'roles', 'connections', 'reminders'] as $f) require $api . "/lib/$f.php";

$made = run_reminders();
echo date('Y-m-d H:i:s') . ' reminders: ' . json_encode($made) . PHP_EOL;

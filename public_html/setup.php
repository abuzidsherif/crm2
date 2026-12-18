<?php
declare(strict_types=1);

/*
 * One-time setup: connects to MySQL, creates the tables and the super admin, and writes the config file
 * (outside the public folder when the host allows it). It refuses to run again once a config file exists.
 */

define('CRM', true);
require __DIR__ . '/api/lib/bootstrap.php';

$done = find_config() !== null;
$configFile = config_target();
$errors = [];
$ok = false;

function v(string $k, string $d = ''): string { return htmlspecialchars((string) ($_POST[$k] ?? $d), ENT_QUOTES); }

if (!$done && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $host = trim($_POST['db_host'] ?? 'localhost');
    $port = (int) ($_POST['db_port'] ?? 3306) ?: 3306;
    $name = trim($_POST['db_name'] ?? '');
    $user = trim($_POST['db_user'] ?? '');
    $pass = (string) ($_POST['db_pass'] ?? '');
    $company  = trim($_POST['company'] ?? '') ?: 'CRM';
    $currency = strtoupper(trim($_POST['currency'] ?? 'USD'));
    $aName  = trim($_POST['admin_name'] ?? '');
    $aEmail = strtolower(trim($_POST['admin_email'] ?? ''));
    $aPass  = (string) ($_POST['admin_pass'] ?? '');

    if ($name === '' || $user === '') $errors[] = 'Enter the database name and user.';
    if ($aName === '') $errors[] = 'Enter the super admin name.';
    if (!filter_var($aEmail, FILTER_VALIDATE_EMAIL)) $errors[] = 'Enter a valid super admin email.';
    if (strlen($aPass) < 10) $errors[] = 'The super admin password must be at least 10 characters.';
    if (!preg_match('/^[A-Z]{3}$/', $currency)) $errors[] = 'Currency must be a 3-letter code such as USD, EUR or GBP.';
    if ($configFile === null) $errors[] = 'No folder is writable for the config file. Make the folder above this site, or the api folder, writable and try again.';

    if (!$errors) {
        try {
            $pdo = new PDO("mysql:host=$host;port=$port;dbname=$name;charset=utf8mb4", $user, $pass,
                [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
            run_migrations($pdo);
            if ((int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() > 0) {
                $errors[] = 'This database already has users. Use a new, empty database, or restore your crm-config.php file.';
            } else {
                $st = $pdo->prepare("INSERT INTO users (name, email, role, password_hash) VALUES (?, ?, 'admin', ?)");
                $st->execute([$aName, $aEmail, password_hash($aPass, PASSWORD_DEFAULT)]);

                $config = "<?php\n// Created by setup.php. Keep this file private.\nreturn " . var_export([
                    'db_host' => $host,
                    'db_port' => $port,
                    'db_name' => $name,
                    'db_user' => $user,
                    'db_pass' => $pass,
                    'company_name' => $company,
                    'currency' => $currency,
                    // false: salespeople see only their own clients. true: they can view everyone's (but edit only their own).
                    'sales_see_all_clients' => false,
                    'session_idle_minutes' => 480,
                ], true) . ";\n";
                if (file_put_contents($configFile, $config, LOCK_EX) === false) {
                    $errors[] = 'Could not write the config file.';
                } else {
                    @chmod($configFile, 0640);
                    $ok = true;
                }
            }
        } catch (PDOException $e) {
            $errors[] = 'Database error: ' . $e->getMessage();
        }
    }
}
?><!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>CRM setup</title>
<style>
body{margin:0;background:#f3f5f8;color:#14202b;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:620px;margin:40px auto;padding:0 16px}
form,.box{background:#fff;border:1px solid #dde3ea;border-radius:14px;padding:24px;margin-bottom:20px}
h1{font-size:28px;margin:0 0 8px}h2{font-size:18px;margin:20px 0 10px}h2:first-child{margin-top:0}
label{display:block;font-weight:600;font-size:14px;margin:12px 0 4px}
input{width:100%;box-sizing:border-box;font:inherit;padding:10px 12px;border:1.5px solid #cfd8e1;border-radius:8px;min-height:44px}
.row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
button,.btn{display:inline-block;margin-top:20px;background:#1d4ed8;color:#fff;border:0;border-radius:8px;padding:12px 22px;font:600 16px system-ui,sans-serif;text-decoration:none;cursor:pointer}
.err{background:#fdecea;color:#8a1c12;padding:12px 16px;border-radius:8px;margin-bottom:16px}
.ok{background:#e7f3ec;color:#14532d;padding:12px 16px;border-radius:8px}
small{color:#5b6875}
</style>
</head>
<body>
<main>
<h1>CRM setup</h1>
<?php if ($ok): ?>
  <div class="box">
    <p class="ok"><b>Setup complete.</b> The tables and your super admin account were created.</p>
    <p>Settings were saved to <code><?= htmlspecialchars(basename(dirname($configFile)) . '/' . basename($configFile)) ?></code><?= str_starts_with($configFile, dirname(__DIR__) . '/crm-config.php') ? ', outside the public folder.' : '. Your host did not allow saving it outside the public folder, which is still safe but less ideal.' ?></p>
    <p><b>Important:</b> delete <code>setup.php</code> from your server now.</p>
    <a class="btn" href="./">Open the CRM and sign in</a>
  </div>
<?php elseif ($done): ?>
  <div class="box">
    <p>This CRM is already set up. For safety, setup can't run again.</p>
    <p>Delete <code>setup.php</code> from your server.</p>
    <a class="btn" href="./">Open the CRM</a>
  </div>
<?php else: ?>
  <p>Enter the MySQL database details from your hosting control panel, then create the super admin account.</p>
  <?php foreach ($errors as $e): ?><div class="err"><?= htmlspecialchars($e) ?></div><?php endforeach ?>
  <form method="post" autocomplete="off">
    <h2>Database</h2>
    <div class="row">
      <div><label for="db_host">Host</label><input id="db_host" name="db_host" value="<?= v('db_host', 'localhost') ?>"></div>
      <div><label for="db_port">Port</label><input id="db_port" name="db_port" value="<?= v('db_port', '3306') ?>" inputmode="numeric"></div>
    </div>
    <label for="db_name">Database name</label><input id="db_name" name="db_name" value="<?= v('db_name') ?>" required>
    <div class="row">
      <div><label for="db_user">Database user</label><input id="db_user" name="db_user" value="<?= v('db_user') ?>" required></div>
      <div><label for="db_pass">Database password</label><input id="db_pass" name="db_pass" type="password"></div>
    </div>

    <h2>Company</h2>
    <div class="row">
      <div><label for="company">Company name</label><input id="company" name="company" value="<?= v('company') ?>"></div>
      <div><label for="currency">Currency <small>(3 letters)</small></label><input id="currency" name="currency" value="<?= v('currency', 'USD') ?>" maxlength="3"></div>
    </div>

    <h2>Super admin account</h2>
    <label for="admin_name">Full name</label><input id="admin_name" name="admin_name" value="<?= v('admin_name') ?>" required>
    <label for="admin_email">Email (used to sign in)</label><input id="admin_email" name="admin_email" type="email" value="<?= v('admin_email') ?>" required>
    <label for="admin_pass">Password <small>(at least 10 characters)</small></label><input id="admin_pass" name="admin_pass" type="password" minlength="10" required>

    <button type="submit">Set up the CRM</button>
  </form>
<?php endif ?>
</main>
</body>
</html>

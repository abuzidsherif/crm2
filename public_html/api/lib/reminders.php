<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/*
 * Reminders and email copies of notifications.
 *
 * run_reminders() finds what is due and adds a notification for each person once
 * (reminders_sent remembers what went out), then emails every new notification to
 * people who have email copies on. It runs from the server's scheduled job
 * (php cron.php, every 15 minutes) and, as a backup, after an ordinary request
 * once 10 minutes have passed since the last run, after the reply has been sent.
 */

const REMINDER_SETTINGS = ['reminders_enabled', 'reminder_task_hours', 'reminder_project_hours', 'reminder_quote_days',
                           'reminder_invoices', 'reminder_followups', 'email_notifications'];

function rset(string $k, string $default): string
{
    $v = q('SELECT v FROM settings WHERE k = ?', [$k])->fetchColumn();
    return $v === false || $v === null || $v === '' ? $default : (string) $v;
}

/** When something is due, in its own time zone; a date with no time counts as the end of that day. */
function due_moment(?string $date, ?string $time, ?string $tz): ?DateTimeImmutable
{
    if (!$date) return null;
    try { $zone = new DateTimeZone($tz ?: date_default_timezone_get()); } catch (Throwable $e) { $zone = new DateTimeZone('UTC'); }
    $t = $time ? substr($time, 0, 5) : '23:59';
    $d = DateTimeImmutable::createFromFormat('Y-m-d H:i', "$date $t", $zone);
    return $d ?: null;
}

function when_text(DateTimeImmutable $due, DateTimeImmutable $now): string
{
    $secs = $due->getTimestamp() - $now->getTimestamp();
    $abs = abs($secs);
    $span = $abs < 3600 ? max(1, (int) round($abs / 60)) . ' min' : ($abs < 172800 ? round($abs / 3600) . ' h' : round($abs / 86400) . ' days');
    return $secs >= 0 ? "due in $span" : "overdue by $span";
}

/** Adds a reminder notification once per person; true if it was new. */
function remind(int $userId, string $kind, int $refId, string $stage, string $title, string $link, ?string $body = null): bool
{
    if ($userId <= 0) return false;
    $ins = q('INSERT IGNORE INTO reminders_sent (kind, ref_id, stage, user_id) VALUES (?, ?, ?, ?)', [$kind, $refId, $stage, $userId]);
    if ($ins->rowCount() !== 1) return false;
    q("INSERT INTO notifications (user_id, title, body, link, kind) SELECT id, ?, ?, ?, 'reminder' FROM users WHERE id = ? AND active = 1",
      [mb_substr($title, 0, 250), $body !== null ? mb_substr($body, 0, 500) : null, $link, $userId]);
    return true;
}

function run_reminders(): array
{
    $made = ['tasks' => 0, 'projects' => 0, 'followups' => 0, 'quotes' => 0, 'invoices' => 0];
    if (rset('reminders_enabled', '1') === '1') {
        $now = new DateTimeImmutable('now');
        $taskHours = max(1, (int) rset('reminder_task_hours', '24'));
        $projHours = max(1, (int) rset('reminder_project_hours', '24'));

        // Tasks: before the deadline and when it passes. Only deadlines from the last 3 days count as
        // newly overdue, so turning reminders on does not flood people about old work.
        $tasks = q("SELECT t.id, t.title, t.task_type, t.source_lang, t.target_lang, t.due_date, t.due_time, t.assignee_user_id,
                           p.id AS project_id, p.project_no, p.manager_id, p.time_zone, c.name AS client_name
                      FROM project_tasks t JOIN projects p ON p.id = t.project_id JOIN clients c ON c.id = p.client_id
                     WHERE t.status IN ('todo', 'in_progress', 'on_hold') AND t.due_date IS NOT NULL
                       AND t.due_date BETWEEN CURDATE() - INTERVAL 3 DAY AND CURDATE() + INTERVAL ? DAY", [(int) ceil($taskHours / 24) + 1])->fetchAll();
        foreach ($tasks as $t) {
            $due = due_moment($t['due_date'], $t['due_time'], $t['time_zone']);
            if (!$due) continue;
            $left = $due->getTimestamp() - $now->getTimestamp();
            $stage = $left <= 0 ? 'overdue' : ($left <= $taskHours * 3600 ? 'soon' : null);
            if (!$stage || ($stage === 'overdue' && $left < -3 * 86400)) continue;
            $name = trim(($t['title'] ?: $t['task_type']) . ($t['source_lang'] ? " {$t['source_lang']} → {$t['target_lang']}" : ''));
            $title = ($stage === 'overdue' ? 'Overdue task: ' : 'Task due soon: ') . "$name (project #{$t['project_no']})";
            $body = ucfirst(when_text($due, $now)) . ' · ' . $due->format('j M Y, H:i') . ' ' . ($t['time_zone'] ?: '') . ' · ' . $t['client_name'];
            foreach (array_unique(array_filter([(int) $t['assignee_user_id'], (int) $t['manager_id']])) as $who) {
                if (remind($who, 'task', (int) $t['id'], $stage, $title, '#/tasks/' . $t['id'], $body)) $made['tasks']++;
            }
        }

        // Projects: their manager (or the client's owner when there is none).
        $projects = q("SELECT p.id, p.project_no, p.title, p.due_date, p.due_time, p.time_zone, p.manager_id, c.owner_id, c.name AS client_name
                         FROM projects p JOIN clients c ON c.id = p.client_id
                        WHERE p.status IN ('new', 'in_progress', 'on_hold') AND p.due_date IS NOT NULL
                          AND p.due_date BETWEEN CURDATE() - INTERVAL 3 DAY AND CURDATE() + INTERVAL ? DAY", [(int) ceil($projHours / 24) + 1])->fetchAll();
        foreach ($projects as $p) {
            $due = due_moment($p['due_date'], $p['due_time'], $p['time_zone']);
            if (!$due) continue;
            $left = $due->getTimestamp() - $now->getTimestamp();
            $stage = $left <= 0 ? 'overdue' : ($left <= $projHours * 3600 ? 'soon' : null);
            if (!$stage || ($stage === 'overdue' && $left < -3 * 86400)) continue;
            $title = ($stage === 'overdue' ? 'Overdue project: #' : 'Project due soon: #') . $p['project_no'] . ($p['title'] ? ' ' . $p['title'] : '');
            $body = ucfirst(when_text($due, $now)) . ' · ' . $due->format('j M Y, H:i') . ' · ' . $p['client_name'];
            $who = (int) ($p['manager_id'] ?: $p['owner_id']);
            if (remind($who, 'project', (int) $p['id'], $stage, $title, '#/projects/' . $p['id'], $body)) $made['projects']++;
        }

        // Follow-ups whose time has come.
        if (rset('reminder_followups', '1') === '1') {
            $acts = q("SELECT a.id, a.subject, a.due_at, COALESCE(a.assigned_to, a.created_by) AS who, a.client_id, a.quote_id, a.project_id, a.vendor_id, c.name AS client_name
                         FROM activities a LEFT JOIN clients c ON c.id = a.client_id
                        WHERE a.done_at IS NULL AND a.due_at IS NOT NULL AND a.due_at <= NOW() AND a.due_at > NOW() - INTERVAL 3 DAY")->fetchAll();
            foreach ($acts as $a) {
                $link = $a['quote_id'] ? '#/quotes/' . $a['quote_id'] : ($a['project_id'] ? '#/projects/' . $a['project_id'] : ($a['client_id'] ? '#/clients/' . $a['client_id'] : ($a['vendor_id'] ? '#/vendors/' . $a['vendor_id'] : '#/follow-ups')));
                if (remind((int) $a['who'], 'followup', (int) $a['id'], 'due:' . $a['due_at'], 'Follow-up due: ' . $a['subject'] . ($a['client_name'] ? " ({$a['client_name']})" : ''),
                           $link, 'Due ' . date('j M Y, H:i', strtotime($a['due_at'])))) $made['followups']++;
            }
        }

        // Quotes about to expire, to the client's owner.
        $days = max(0, (int) rset('reminder_quote_days', '3'));
        if ($days > 0) {
            $quotes = q("SELECT q.id, q.quote_no, q.title, q.valid_until, q.total, q.currency, c.name AS client_name, COALESCE(c.owner_id, q.created_by) AS who
                           FROM quotes q JOIN clients c ON c.id = q.client_id
                          WHERE q.status IN ('sent', 'negotiation') AND q.valid_until BETWEEN CURDATE() AND CURDATE() + INTERVAL ? DAY", [$days])->fetchAll();
            foreach ($quotes as $qt) {
                $n = (int) ((strtotime($qt['valid_until']) - strtotime(date('Y-m-d'))) / 86400);
                if (remind((int) $qt['who'], 'quote', (int) $qt['id'], 'expiring:' . $qt['valid_until'],
                           "Quote {$qt['quote_no']} expires " . ($n === 0 ? 'today' : ($n === 1 ? 'tomorrow' : "in $n days")) . " ({$qt['client_name']})",
                           '#/quotes/' . $qt['id'], trim(($qt['title'] ?: '') . ' · ' . ($qt['currency'] ?: cfg('currency', 'USD')) . ' ' . number_format((float) $qt['total'], 2), ' ·'))) $made['quotes']++;
            }
        }

        // Client invoices past their due date (once, the day after), to whoever made them and the client's owner.
        if (rset('reminder_invoices', '1') === '1') {
            $inv = q("SELECT i.id, i.invoice_no, i.due_date, i.total, i.currency, i.created_by, c.owner_id, c.name AS client_name
                        FROM invoices i JOIN clients c ON c.id = i.client_id
                       WHERE i.kind = 'client' AND i.status = 'open' AND i.due_date < CURDATE() AND i.due_date >= CURDATE() - INTERVAL 30 DAY")->fetchAll();
            foreach ($inv as $i) {
                foreach (array_unique(array_filter([(int) $i['created_by'], (int) $i['owner_id']])) as $who) {
                    if (remind($who, 'invoice', (int) $i['id'], 'overdue:' . $i['due_date'], "Invoice {$i['invoice_no']} is overdue ({$i['client_name']})", '#/invoices/' . $i['id'],
                               'Due ' . date('j M Y', strtotime($i['due_date'])) . ' · ' . ($i['currency'] ?: cfg('currency', 'USD')) . ' ' . number_format((float) $i['total'], 2))) $made['invoices']++;
                }
            }
        }
        q('DELETE FROM reminders_sent WHERE sent_at < NOW() - INTERVAL 120 DAY');
    }
    $made['emails'] = send_notification_emails();
    q("INSERT INTO settings (k, v) VALUES ('reminder_last_run', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [date('Y-m-d H:i:s')]);
    return $made;
}

/** Emails new notifications (last 24 hours) to people with email copies on. At most 60 per run. */
function send_notification_emails(): int
{
    if (rset('email_notifications', '1') !== '1' || !email_ready() || reset_base_url() === '') return 0;
    $rows = q("SELECT n.id, n.title, n.body, n.link, n.kind, u.email, u.name, a.name AS actor_name
                 FROM notifications n JOIN users u ON u.id = n.user_id LEFT JOIN users a ON a.id = n.actor_id
                WHERE n.emailed_at IS NULL AND n.created_at > NOW() - INTERVAL 1 DAY AND u.active = 1 AND u.notify_email = 1
                ORDER BY n.id LIMIT 60")->fetchAll();
    // Skip anything older or for people who turned copies off, so the queue stays small.
    q('UPDATE notifications n JOIN users u ON u.id = n.user_id SET n.emailed_at = NOW()
        WHERE n.emailed_at IS NULL AND (n.created_at <= NOW() - INTERVAL 1 DAY OR u.notify_email = 0 OR u.active = 0)');
    $company = (string) cfg('company_name', 'CRM');
    $from = conn('email_from'); $fromName = conn('email_from_name', $company . ' CRM');
    $h = fn($s) => htmlspecialchars((string) $s, ENT_QUOTES);
    $sent = 0;
    foreach ($rows as $n) {
        // Claim it first, so two runs at once never send the same email twice.
        if (q('UPDATE notifications SET emailed_at = NOW() WHERE id = ? AND emailed_at IS NULL', [$n['id']])->rowCount() !== 1) continue;
        $url = reset_base_url() . ltrim((string) ($n['link'] ?: '#/'), '/');
        $html = '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111827">'
              . '<p style="margin:0 0 6px;font-size:13px;color:#6b7280">' . ($n['kind'] === 'reminder' ? 'Reminder' : 'Notification') . ' from ' . $h($company) . ' CRM</p>'
              . '<p style="margin:0 0 8px;font-size:17px"><b>' . $h($n['title']) . '</b></p>'
              . ($n['body'] ? '<p style="margin:0 0 14px;white-space:pre-line">' . $h($n['body']) . '</p>' : '')
              . '<p style="margin:0 0 22px"><a href="' . $h($url) . '" style="background:#2563eb;color:#fff;padding:9px 16px;border-radius:8px;text-decoration:none;display:inline-block">Open in the CRM</a></p>'
              . '<p style="margin:0;font-size:12.5px;color:#6b7280">You get these because email copies are on for your account. Turn them off on your account page in the CRM.</p></div>';
        try {
            ses_send(['from' => $from, 'from_name' => $fromName, 'to' => [$n['email']], 'subject' => $n['title'], 'html' => $html]);
            $sent++;
        } catch (Throwable $e) {
            error_log('[crm] notification email failed: ' . $e->getMessage());
            q('UPDATE notifications SET emailed_at = NULL WHERE id = ?', [$n['id']]);   // try again next run
            break;   // SES is refusing; stop for now
        }
    }
    return $sent;
}

/** Backup for hosts without a scheduled job: runs after the reply when 10 minutes have passed. */
function maybe_run_reminders(): void
{
    try {
        $claimed = q("UPDATE settings SET v = ? WHERE k = 'reminder_last_run' AND v < ?",
                     [date('Y-m-d H:i:s'), date('Y-m-d H:i:s', time() - 600)])->rowCount();
        if ($claimed !== 1) return;
        if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
        ignore_user_abort(true);
        set_time_limit(120);
        run_reminders();
    } catch (Throwable $e) {
        error_log('[crm] reminders failed: ' . $e->getMessage());
    }
}

/* ---------- Settings → Reminders, and each person's email choice ---------- */

function reminders_settings_get(): void
{
    require_perm('settings');
    $out = [];
    foreach (REMINDER_SETTINGS as $k) $out[$k] = rset($k, in_array($k, ['reminder_task_hours', 'reminder_project_hours'], true) ? '24' : ($k === 'reminder_quote_days' ? '3' : '1'));
    $out['last_run'] = rset('reminder_last_run', '');
    $out['email_ready'] = email_ready();
    $out['site_url'] = reset_base_url();
    $out['cron_path'] = realpath(dirname(__DIR__, 3)) . '/cron.php';
    $out['sent_7d'] = (int) q("SELECT COUNT(*) FROM notifications WHERE kind = 'reminder' AND created_at > NOW() - INTERVAL 7 DAY")->fetchColumn();
    $out['emailed_7d'] = (int) q('SELECT COUNT(*) FROM notifications WHERE emailed_at IS NOT NULL AND emailed_at <> created_at AND created_at > NOW() - INTERVAL 7 DAY')->fetchColumn();
    json_out($out);
}

function reminders_settings_update(): void
{
    require_perm('settings');
    $in = body();
    foreach (REMINDER_SETTINGS as $k) {
        if (!array_key_exists($k, $in)) continue;
        $v = (string) $in[$k];
        if (in_array($k, ['reminder_task_hours', 'reminder_project_hours'], true) && (!ctype_digit($v) || (int) $v < 1 || (int) $v > 168)) json_fail('Reminder times must be 1 to 168 hours.', 422);
        if ($k === 'reminder_quote_days' && (!ctype_digit($v) || (int) $v > 30)) json_fail('Quote reminders must be 0 to 30 days before expiry (0 turns them off).', 422);
        if (!in_array($k, ['reminder_task_hours', 'reminder_project_hours', 'reminder_quote_days'], true)) $v = $v === '1' || $v === 'true' ? '1' : '0';
        q('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$k, $v]);
    }
    audit('settings', 'Changed reminder settings');
    json_out(['ok' => true]);
}

function reminders_run_now(): void
{
    require_perm('settings');
    json_out(['ok' => true, 'made' => run_reminders()]);
}

function me_notify_email(): void
{
    $u = require_login();
    $on = !empty(body()['notify_email']) ? 1 : 0;
    q('UPDATE users SET notify_email = ? WHERE id = ?', [$on, $u['id']]);
    json_out(['ok' => true, 'notify_email' => $on]);
}

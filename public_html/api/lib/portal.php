<?php
if (!defined('CRM')) { http_response_code(404); exit; }

/* Vendor offers and the vendor portal.
   Staff offer a task to one or more vendors. Each vendor gets a private link (no password):
   they see their offers and jobs, accept or decline, read instructions, download source
   files, upload deliveries and print their PO. Only a hash of each link's token is stored. */

const OFFER_OPEN = ['pending', 'accepted'];

function portal_base_url(): string
{
    $set = rtrim(conn('site_url', ''), '/');
    if ($set !== '') return $set . '/';
    $https = ($_SERVER['HTTPS'] ?? '') === 'on' || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    $dir = rtrim(str_replace('\\', '/', dirname(dirname($_SERVER['SCRIPT_NAME'] ?? '/api/index.php'))), '/');
    return ($https ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost') . $dir . '/';
}

/** A new portal link for a vendor. Returns the full URL (the token is never stored). */
function portal_new_link(int $vendorId): array
{
    $token = rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');
    $days = max(1, min(365, (int) conn('portal_days', '30')));
    $exp = date('Y-m-d H:i:s', time() + $days * 86400);
    q('INSERT INTO vendor_portal_tokens (vendor_id, token_hash, expires_at, created_by) VALUES (?, ?, ?, ?)',
      [$vendorId, hash('sha256', $token), $exp, current_user()['id'] ?? null]);
    return ['url' => portal_base_url() . '#/portal/' . $token, 'expires_at' => $exp];
}

function offer_task(int $taskId): array
{
    $t = q('SELECT t.*, p.project_no, p.title AS project_title, p.manager_id, p.time_zone, p.client_id FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = ?', [$taskId])->fetch();
    if (!$t) json_fail('Task not found.', 404);
    return $t;
}

/** Client owner, admins, Project managers with projects.all, and the project's own manager may run offers. */
function offers_allowed(array $t): bool
{
    return can_edit_task_project($t) || (int) ($t['manager_id'] ?? 0) === current_user()['id'];
}

function task_label(array $t): string
{
    return trim(($t['title'] ?: $t['task_type']) . ($t['source_lang'] ? " {$t['source_lang']} → {$t['target_lang']}" : ''));
}

function offers_list(int $taskId): void
{
    require_login();
    $t = visible_task($taskId, true);
    $rows = q('SELECT o.*, v.name AS vendor_name, v.email AS vendor_email, u.name AS created_by_name
                 FROM task_offers o JOIN vendors v ON v.id = o.vendor_id LEFT JOIN users u ON u.id = o.created_by
                WHERE o.task_id = ? ORDER BY FIELD(o.status, "approved", "accepted", "pending", "declined", "not_selected", "withdrawn"), o.created_at', [$taskId])->fetchAll();
    json_out(['offers' => $rows, 'can_manage' => offers_allowed(offer_task($taskId)), 'email_ready' => email_ready()]);
}

/** Send a plain system email and log it; returns null on success or the error text. */
function system_email(array $to, string $subject, string $html, array $links, string $kind): ?string
{
    $u = current_user();
    $s = $u ? sender_for($u) : ['from' => conn('email_from'), 'from_name' => conn('email_from_name', (string) cfg('company_name', ''))];
    $log = ['to_addr' => mb_substr(implode(', ', $to), 0, 1000), 'from_addr' => $s['from'], 'subject' => mb_substr($subject, 0, 200), 'kind' => $kind,
            'attachments' => 0, 'sent_by' => $u['id'] ?? null] + array_intersect_key($links, array_flip(['vendor_id', 'project_id', 'task_id', 'client_id']));
    try {
        $id = ses_send($s + ['to' => $to, 'subject' => $subject, 'html' => $html]);
        $log += ['status' => 'sent', 'message_id' => mb_substr($id, 0, 200)];
        $err = null;
    } catch (Throwable $e) {
        $log += ['status' => 'failed', 'error' => mb_substr($e->getMessage(), 0, 500)];
        $err = $e->getMessage();
    }
    q('INSERT INTO emails (' . implode(', ', array_keys($log)) . ') VALUES (' . implode(', ', array_fill(0, count($log), '?')) . ')', array_values($log));
    return $err;
}

function offer_email_html(array $t, array $o, string $url, string $vendorName, string $message): string
{
    $h = fn($s) => htmlspecialchars((string) $s);
    $due = $t['due_date'] ? fmt_date($t['due_date']) . ($t['due_time'] ? ' ' . substr($t['due_time'], 0, 5) . ' (' . $h($t['time_zone'] ?: 'UTC') . ')' : '') : 'to be agreed';
    $first = trim(explode(' ', trim($vendorName))[0] ?? '');
    return '<p>Hello ' . $h($first) . ',</p>'
        . ($message !== '' ? '<p>' . nl2br($h($message)) . '</p>' : '<p>We have a new job that matches your language pair. Are you available?</p>')
        . '<table cellpadding="6" style="border-collapse:collapse;font-size:14px">'
        . '<tr><td><b>Job</b></td><td>' . $h(task_label($t)) . '</td></tr>'
        . '<tr><td><b>Volume</b></td><td>' . fmt_num($o['volume']) . ' ' . $h($o['unit']) . '</td></tr>'
        . '<tr><td><b>Rate</b></td><td>' . $h($o['currency']) . ' ' . fmt_num($o['rate']) . ' per ' . $h(strtolower($o['unit'])) . '</td></tr>'
        . '<tr><td><b>Total</b></td><td>' . fmt_money((float) $o['rate'] * (float) $o['volume'], $o['currency']) . '</td></tr>'
        . '<tr><td><b>Deadline</b></td><td>' . $due . '</td></tr>'
        . ($o['respond_by'] ? '<tr><td><b>Please reply by</b></td><td>' . $h(date('j M Y H:i', strtotime($o['respond_by']))) . '</td></tr>' : '')
        . '</table>'
        . '<p><a href="' . $h($url) . '" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Accept or decline</a></p>'
        . '<p style="color:#666;font-size:13px">This link is private to you. It opens your vendor page, where you also find instructions, files and your PO once the job is confirmed.</p>';
}

/** POST tasks/:id/offers {vendor_ids, rate, unit, volume, currency, message, respond_by, send_email} */
function offers_create(int $taskId): void
{
    $u = require_login();
    visible_task($taskId, true);
    $t = offer_task($taskId);
    if (!offers_allowed($t)) json_fail('Only the client owner or the project manager can offer this task to vendors.', 403);
    if (in_array($t['status'], ['done', 'cancelled'], true)) json_fail('This task is already delivered or cancelled.', 422);
    $in = body();
    $ids = array_values(array_unique(array_filter(array_map('intval', (array) ($in['vendor_ids'] ?? [])))));
    if (!$ids) json_fail('Choose at least one vendor.', 422);
    if (count($ids) > 20) json_fail('Offer to at most 20 vendors at a time.', 422);
    $rate = rate_field($in, 'rate', 'Rate') ?? '0';
    $volume = money_field($in, 'volume', 'Volume', false) ?? '0';
    $unit = str_field($in, 'unit', 'Unit', false, 30) ?: 'Word';
    $cur = currency_code_field($in, 'currency') ?: cfg('currency', 'USD');
    $message = str_field($in, 'message', 'Message', false, 5000) ?? '';
    $respondBy = !empty($in['respond_by']) ? date('Y-m-d H:i:s', strtotime((string) $in['respond_by']) ?: time() + 86400) : null;
    $send = !empty($in['send_email']);
    if ($send && !email_ready()) json_fail('Email sending is not set up yet. Untick “Email the vendors” to get links you can send yourself, or connect Amazon SES in Settings.', 422);

    $out = [];
    foreach ($ids as $vid) {
        $v = q('SELECT * FROM vendors WHERE id = ?', [$vid])->fetch();
        if (!$v) json_fail('Vendor not found.', 422);
        $per = $in['rates'][$vid] ?? null;   // optional per-vendor rate
        $r = $per !== null && $per !== '' && is_numeric($per) ? (string) round((float) $per, 4) : $rate;
        q('INSERT INTO task_offers (task_id, vendor_id, status, rate, unit, volume, currency, message, respond_by, created_by)
           VALUES (?, ?, "pending", ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE status = "pending", rate = VALUES(rate), unit = VALUES(unit), volume = VALUES(volume), currency = VALUES(currency),
                                   message = VALUES(message), respond_by = VALUES(respond_by), vendor_rate = NULL, vendor_note = NULL, responded_at = NULL, created_by = VALUES(created_by)',
          [$taskId, $vid, $r, $unit, $volume, $cur, $message ?: null, $respondBy, $u['id']]);
        $o = q('SELECT * FROM task_offers WHERE task_id = ? AND vendor_id = ?', [$taskId, $vid])->fetch();
        $link = portal_new_link($vid);
        $row = ['vendor_id' => $vid, 'vendor_name' => $v['name'], 'url' => $link['url'], 'emailed' => false, 'error' => null];
        if ($send) {
            if (!$v['email']) $row['error'] = 'No email address on file.';
            else {
                $row['error'] = system_email([$v['email']], 'New job offer: ' . task_label($t) . ' (project #' . $t['project_no'] . ')',
                    mail_wrap('', offer_email_html($t, $o, $link['url'], $v['name'], $message)), ['vendor_id' => $vid, 'project_id' => $t['project_id'], 'task_id' => $taskId], 'offer');
                if (!$row['error']) { $row['emailed'] = true; q('UPDATE task_offers SET emailed_at = NOW() WHERE id = ?', [$o['id']]); }
            }
        }
        log_event('Offered ' . task_label($t) . ' (project #' . $t['project_no'] . ') at ' . $cur . ' ' . fmt_num($r) . '/' . strtolower($unit), ['vendor_id' => $vid, 'project_id' => $t['project_id']]);
        $out[] = $row;
    }
    json_out(['sent' => $out], 201);
}

function offer_for_staff(int $offerId): array
{
    $o = q('SELECT * FROM task_offers WHERE id = ?', [$offerId])->fetch();
    if (!$o) json_fail('Offer not found.', 404);
    visible_task((int) $o['task_id'], true);
    if (!offers_allowed(offer_task((int) $o['task_id']))) json_fail('Only the client owner or the project manager can change offers.', 403);
    return $o;
}

/** Confirm one vendor for the task: they get the job, the others are told it is filled. */
function offers_approve(int $offerId): void
{
    $u = require_login();
    $o = offer_for_staff($offerId);
    if (!in_array($o['status'], ['pending', 'accepted'], true)) json_fail('This offer was ' . str_replace('_', ' ', $o['status']) . '. Offer the task again to use this vendor.', 422);
    $t = offer_task((int) $o['task_id']);
    $rate = $o['vendor_rate'] !== null ? $o['vendor_rate'] : $o['rate'];
    db()->beginTransaction();
    q('UPDATE task_offers SET status = "approved" WHERE id = ?', [$offerId]);
    $others = q('SELECT o.*, v.name, v.email FROM task_offers o JOIN vendors v ON v.id = o.vendor_id WHERE o.task_id = ? AND o.id <> ? AND o.status IN ("pending", "accepted")', [$o['task_id'], $offerId])->fetchAll();
    q('UPDATE task_offers SET status = "not_selected" WHERE task_id = ? AND id <> ? AND status IN ("pending", "accepted", "approved")', [$o['task_id'], $offerId]);
    // The task now belongs to this vendor at the agreed rate.
    q('UPDATE project_tasks SET vendor_id = ?, work_mode = "freelance", assignee_user_id = NULL, assignee_name = NULL,
                               status = IF(status = "todo", "in_progress", status) WHERE id = ?', [$o['vendor_id'], $o['task_id']]);
    $line = q('SELECT id FROM task_services WHERE task_id = ? AND kind = "vendor" ORDER BY position LIMIT 1', [$o['task_id']])->fetchColumn();
    $cost = round((float) $rate * (float) $o['volume'], 2);
    if ($line) q('UPDATE task_services SET rate = ?, volume = ?, unit = ?, cost = ? WHERE id = ?', [$rate, $o['volume'], $o['unit'], $cost, $line]);
    else q('INSERT INTO task_services (task_id, kind, position, source_lang, target_lang, service, unit, rate, volume, cost) VALUES (?, "vendor", 0, ?, ?, ?, ?, ?, ?, ?)',
           [$o['task_id'], $t['source_lang'], $t['target_lang'], $t['task_type'] ?: 'Translation', $o['unit'], $rate, $o['volume'], $cost]);
    task_refresh_cost((int) $o['task_id']);
    db()->commit();

    $v = q('SELECT * FROM vendors WHERE id = ?', [$o['vendor_id']])->fetch();
    log_event('Confirmed ' . $v['name'] . ' for ' . task_label($t) . ' (project #' . $t['project_no'] . ')', ['vendor_id' => $v['id'], 'project_id' => $t['project_id']]);
    $mailed = [];
    if (email_ready()) {
        $h = fn($s) => htmlspecialchars((string) $s);
        if ($v['email']) {
            $link = portal_new_link((int) $v['id']);
            $err = system_email([$v['email']], 'Confirmed: ' . task_label($t) . ' (project #' . $t['project_no'] . ')',
                mail_wrap('', '<p>Hello ' . $h(trim(explode(' ', $v['name'])[0])) . ',</p><p>You have the job: <b>' . $h(task_label($t)) . '</b>, ' . fmt_num($o['volume']) . ' ' . $h($o['unit'])
                . ' at ' . $h($o['currency']) . ' ' . fmt_num($rate) . '. Instructions, files and your PO are on your vendor page.</p><p><a href="' . $h($link['url']) . '">Open my vendor page</a></p>'),
                ['vendor_id' => $v['id'], 'project_id' => $t['project_id'], 'task_id' => $t['id']], 'offer');
            $mailed[] = ['vendor' => $v['name'], 'error' => $err];
        }
        foreach ($others as $x) {
            if (!$x['email']) continue;
            $err = system_email([$x['email']], 'Job filled: ' . task_label($t) . ' (project #' . $t['project_no'] . ')',
                mail_wrap('', '<p>Hello ' . $h(trim(explode(' ', $x['name'])[0])) . ',</p><p>Thank you for your reply. This job has now been given to another linguist. We will be in touch about the next one.</p>'),
                ['vendor_id' => $x['vendor_id'], 'project_id' => $t['project_id'], 'task_id' => $t['id']], 'offer');
            $mailed[] = ['vendor' => $x['name'], 'error' => $err];
        }
    }
    json_out(['ok' => true, 'emails' => $mailed]);
}

function offers_withdraw(int $offerId): void
{
    require_login();
    $o = offer_for_staff($offerId);
    if (!in_array($o['status'], OFFER_OPEN, true)) json_fail('Only open offers can be withdrawn.', 422);
    q('UPDATE task_offers SET status = "withdrawn" WHERE id = ?', [$offerId]);
    json_out(['ok' => true]);
}

/** POST vendors/:id/portal-link: a fresh link to send by hand. */
function vendors_portal_link(int $vendorId): void
{
    require_login();
    if (!q('SELECT 1 FROM vendors WHERE id = ?', [$vendorId])->fetch()) json_fail('Vendor not found.', 404);
    if (!can('vendors.manage') && !can('projects.all')) json_fail('You do not have permission to do this.', 403);
    json_out(portal_new_link($vendorId));
}

/** POST vendors/:id/portal-revoke: end every link this vendor has. */
function vendors_portal_revoke(int $vendorId): void
{
    require_perm('vendors.manage');
    q('UPDATE vendor_portal_tokens SET revoked_at = NOW() WHERE vendor_id = ? AND revoked_at IS NULL', [$vendorId]);
    json_out(['ok' => true]);
}

/* ---------- The portal itself (no login: the link's token is the key) ---------- */

function portal_vendor(): array
{
    $token = (string) ($_SERVER['HTTP_X_PORTAL_TOKEN'] ?? ($_GET['t'] ?? ''));
    if ($token === '' || strlen($token) > 100) json_fail('This link is not valid.', 401);
    $row = q('SELECT pt.id AS token_id, pt.expires_at, v.* FROM vendor_portal_tokens pt JOIN vendors v ON v.id = pt.vendor_id
               WHERE pt.token_hash = ? AND pt.revoked_at IS NULL', [hash('sha256', $token)])->fetch();
    if (!$row) json_fail('This link is not valid. Ask your project manager for a new one.', 401);
    if ($row['expires_at'] < date('Y-m-d H:i:s')) json_fail('This link has expired. Ask your project manager for a new one.', 401);
    if ($row['status'] === 'inactive') json_fail('This vendor account is not active.', 403);
    q('UPDATE vendor_portal_tokens SET last_used_at = NOW() WHERE id = ?', [$row['token_id']]);
    return $row;
}

const PORTAL_TASK_COLS = 't.id, t.task_type, t.title, t.source_lang, t.target_lang, t.status, t.start_date, t.start_time, t.due_date, t.due_time,
                          t.delivered_at, t.po_sent_at, p.project_no, p.title AS project_title, p.time_zone, pm.name AS manager_name, pm.email AS manager_email';

function portal_me(): void
{
    $v = portal_vendor();
    $offers = q('SELECT o.id, o.status, o.rate, o.unit, o.volume, o.currency, o.message, o.respond_by, o.vendor_rate, o.vendor_note, o.responded_at, o.created_at,
                        ' . str_replace(['t.id,', 't.status,'], ['t.id AS task_id,', 't.status AS task_status,'], PORTAL_TASK_COLS) . '
                   FROM task_offers o JOIN project_tasks t ON t.id = o.task_id JOIN projects p ON p.id = t.project_id LEFT JOIN users pm ON pm.id = p.manager_id
                  WHERE o.vendor_id = ? AND (o.status IN ("pending", "accepted") OR o.updated_at > NOW() - INTERVAL 60 DAY) AND o.status <> "approved"
                  ORDER BY o.status = "pending" DESC, o.created_at DESC LIMIT 100', [$v['id']])->fetchAll();
    $tasks = q('SELECT ' . PORTAL_TASK_COLS . ', t.vendor_cost,
                       (SELECT COUNT(*) FROM documents d WHERE d.task_id = t.id AND d.uploaded_by_vendor IS NULL) AS files
                  FROM project_tasks t JOIN projects p ON p.id = t.project_id LEFT JOIN users pm ON pm.id = p.manager_id
                 WHERE t.vendor_id = ? AND (t.status NOT IN ("done", "cancelled") OR t.completed_at > NOW() - INTERVAL 90 DAY)
                 ORDER BY t.status IN ("done", "cancelled"), t.due_date IS NULL, t.due_date, t.due_time LIMIT 200', [$v['id']])->fetchAll();
    $paid = q('SELECT COALESCE(SUM(vendor_cost), 0) FROM project_tasks WHERE vendor_id = ? AND status = "done" AND YEAR(completed_at) = YEAR(CURDATE())', [$v['id']])->fetchColumn();
    json_out([
        'vendor' => ['name' => $v['name'], 'email' => $v['email'], 'currency' => $v['currency'] ?: cfg('currency', 'USD')],
        'company' => cfg('company_name', ''), 'expires_at' => $v['expires_at'],
        'offers' => $offers, 'tasks' => $tasks, 'earned_this_year' => $paid,
    ]);
}

function portal_offer(array $v, int $offerId): array
{
    $o = q('SELECT o.*, t.status AS task_status FROM task_offers o JOIN project_tasks t ON t.id = o.task_id WHERE o.id = ? AND o.vendor_id = ?', [$offerId, $v['id']])->fetch();
    if (!$o) json_fail('Offer not found.', 404);
    return $o;
}

function portal_offer_reply(int $offerId, bool $accept): void
{
    $v = portal_vendor();
    $o = portal_offer($v, $offerId);
    if (!in_array($o['status'], ['pending', 'accepted', 'declined'], true)) json_fail('This offer is closed: ' . str_replace('_', ' ', $o['status']) . '.', 422);
    if ($o['respond_by'] && $o['respond_by'] < date('Y-m-d H:i:s') && $o['status'] === 'pending') json_fail('The time to reply to this offer has passed. Contact the project manager if you are still available.', 422);
    $in = body();
    $note = str_field($in, 'note', 'Note', false, 2000);
    $vrate = $accept && isset($in['rate']) && $in['rate'] !== '' ? rate_field($in, 'rate', 'Your rate') : null;
    if ($vrate !== null && (float) $vrate === (float) $o['rate']) $vrate = null;
    q('UPDATE task_offers SET status = ?, vendor_rate = ?, vendor_note = ?, responded_at = NOW() WHERE id = ?', [$accept ? 'accepted' : 'declined', $vrate, $note, $offerId]);
    $t = offer_task((int) $o['task_id']);
    $what = $accept ? ($vrate !== null ? 'accepted at a different rate (' . $o['currency'] . ' ' . fmt_num($vrate) . ')' : 'accepted') : 'declined';
    $title = "{$v['name']} $what: " . task_label($t) . " (project #{$t['project_no']})";
    $owner = (int) q('SELECT owner_id FROM clients WHERE id = ?', [$t['client_id']])->fetchColumn();
    foreach (array_unique(array_filter([(int) $o['created_by'], (int) $t['manager_id'], $owner])) as $who) notify($who, $title, '#/tasks/' . $t['id'], $note);
    log_event("{$v['name']} $what the offer for " . task_label($t), ['vendor_id' => $v['id'], 'project_id' => $t['project_id']], $note);
    json_out(['ok' => true]);
}

function portal_task(array $v, int $taskId): array
{
    $t = q('SELECT t.*, p.project_no, p.title AS project_title, p.time_zone, p.manager_id, p.client_id, pm.name AS manager_name, pm.email AS manager_email
              FROM project_tasks t JOIN projects p ON p.id = t.project_id LEFT JOIN users pm ON pm.id = p.manager_id WHERE t.id = ?', [$taskId])->fetch();
    if (!$t) json_fail('Job not found.', 404);
    $mine = (int) $t['vendor_id'] === (int) $v['id'];
    $offered = q('SELECT status FROM task_offers WHERE task_id = ? AND vendor_id = ?', [$taskId, $v['id']])->fetchColumn();
    if (!$mine && !in_array($offered, ['pending', 'accepted'], true)) json_fail('Job not found.', 404);
    $t['is_mine'] = $mine;
    return $t;
}

function portal_task_get(int $taskId): void
{
    $v = portal_vendor();
    $t = portal_task($v, $taskId);
    $out = array_intersect_key($t, array_flip(['id', 'task_type', 'title', 'source_lang', 'target_lang', 'status', 'start_date', 'start_time', 'due_date', 'due_time',
                                                 'project_no', 'project_title', 'time_zone', 'manager_name', 'manager_email', 'delivered_at', 'delivery_note', 'po_sent_at', 'is_mine']));
    // Instructions and files only once the job is theirs; an open offer shows the summary.
    $out['instructions'] = $t['is_mine'] ? $t['instructions'] : null;
    $out['lines'] = $t['is_mine'] ? q('SELECT source_lang, target_lang, service, unit, rate, volume, cost FROM task_services WHERE task_id = ? AND kind = "vendor" ORDER BY position', [$taskId])->fetchAll() : [];
    $out['files'] = $t['is_mine'] ? q('SELECT id, title, file_name, size, doc_type, created_at, uploaded_by_vendor IS NOT NULL AS from_me
                                          FROM documents WHERE task_id = ? AND (uploaded_by_vendor IS NULL OR uploaded_by_vendor = ?) ORDER BY created_at DESC', [$taskId, $v['id']])->fetchAll() : [];
    $out['currency'] = $v['currency'] ?: cfg('currency', 'USD');
    $out['can_deliver'] = $t['is_mine'] && !in_array($t['status'], ['cancelled'], true);
    json_out($out);
}

/** POST portal/tasks/:id/deliver (multipart: file[], note, final=1) */
function portal_deliver(int $taskId): void
{
    $v = portal_vendor();
    $t = portal_task($v, $taskId);
    if (!$t['is_mine'] || $t['status'] === 'cancelled') json_fail('You can only deliver jobs confirmed for you.', 403);
    $note = mb_substr(trim((string) ($_POST['note'] ?? '')), 0, 2000) ?: null;
    $final = !empty($_POST['final']);
    $ids = [];
    $files = $_FILES['file'] ?? null;
    if ($files) {
        $list = is_array($files['name']) ? array_map(fn($i) => array_combine(array_keys($files), array_column($files, $i)), array_keys($files['name'])) : [$files];
        foreach ($list as $f) $ids[] = save_upload($f, ['task_id' => $taskId, 'uploaded_by_vendor' => $v['id']], null, 'Delivery');
    }
    if (!$ids && !$final) json_fail('Choose the files to upload.', 422);
    if ($final) {
        q('UPDATE project_tasks SET status = "done", completed_at = COALESCE(completed_at, NOW()), delivered_at = NOW(), delivery_note = ? WHERE id = ?', [$note, $taskId]);
    }
    $owner = (int) q('SELECT owner_id FROM clients WHERE id = ?', [$t['client_id']])->fetchColumn();
    $title = $v['name'] . ($final ? ' delivered ' : ' uploaded ' . count($ids) . ' file' . (count($ids) === 1 ? '' : 's') . ' for ') . task_label($t) . " (project #{$t['project_no']})";
    foreach (array_unique(array_filter([(int) $t['manager_id'], $owner, (int) $t['created_by']])) as $who) notify($who, $title, '#/tasks/' . $taskId, $note);
    if ($final) log_event($title, ['vendor_id' => $v['id'], 'project_id' => $t['project_id']], $note);
    json_out(['ids' => $ids, 'delivered' => $final], 201);
}

function portal_file(int $docId): void
{
    $v = portal_vendor();
    $d = q('SELECT * FROM documents WHERE id = ?', [$docId])->fetch();
    if (!$d || !$d['task_id']) json_fail('File not found.', 404);
    $t = portal_task($v, (int) $d['task_id']);
    if (!$t['is_mine'] || ($d['uploaded_by_vendor'] && (int) $d['uploaded_by_vendor'] !== (int) $v['id'])) json_fail('File not found.', 404);
    document_stream($d, false);
}

function portal_po(int $taskId): void
{
    $v = portal_vendor();
    $t = portal_task($v, $taskId);
    if (!$t['is_mine']) json_fail('Your PO appears once the job is confirmed for you.', 404);
    header('Content-Type: text/html; charset=utf-8');
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:");
    echo '<!DOCTYPE html><html><head><meta charset="utf-8"><title>' . htmlspecialchars(po_number($t, ['project_no' => $t['project_no']])) . '</title></head><body style="margin:0;padding:24px;background:#f3f4f6">'
       . '<div style="max-width:800px;margin:0 auto;background:#fff;padding:32px;font-family:system-ui,sans-serif">' . po_doc_html($t) . '</div></body></html>';
    exit;
}

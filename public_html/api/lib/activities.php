<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/*
 * Activity timeline and follow-ups.
 * - Calls, emails, meetings and notes are logged by people.
 * - Follow-ups are to-dos with a due date and an assignee; they are ticked off when done.
 * - Events are written by the CRM itself (quote sent, invoice paid, lead converted...).
 * An activity hangs off a client or a vendor, and optionally a quote, project or invoice of it.
 * Who may see it follows the client (vendor activities: everyone; vendor invoice events: admins).
 */

const ACTIVITY_KINDS = ['call', 'email', 'meeting', 'note', 'follow_up'];

/** Record something the CRM did. $links: client_id, vendor_id, quote_id, project_id, invoice_id. */
function log_event(string $subject, array $links, ?string $body = null): void
{
    $u = current_user();
    $f = array_intersect_key($links, array_flip(['client_id', 'vendor_id', 'quote_id', 'project_id', 'invoice_id']));
    $f = array_filter($f, fn($v) => $v !== null && $v !== '' && $v !== 0);
    $f += ['kind' => 'event', 'subject' => mb_substr($subject, 0, 200), 'body' => $body, 'created_by' => $u['id'] ?? null];
    q('INSERT INTO activities (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
}

const ACTIVITY_SELECT = 'SELECT a.*, c.name AS client_name, c.owner_id, v.name AS vendor_name, qt.quote_no, p.project_no, p.title AS project_title,
                                i.invoice_no, i.kind AS invoice_kind, au.name AS assigned_name, cu.name AS created_by_name
                           FROM activities a
                           LEFT JOIN clients c ON c.id = a.client_id
                           LEFT JOIN vendors v ON v.id = a.vendor_id
                           LEFT JOIN quotes qt ON qt.id = a.quote_id
                           LEFT JOIN projects p ON p.id = a.project_id
                           LEFT JOIN invoices i ON i.id = a.invoice_id
                           LEFT JOIN users au ON au.id = a.assigned_to
                           LEFT JOIN users cu ON cu.id = a.created_by';

function activity_row(array $a): array
{
    $me = current_user()['id'];
    $mine = is_admin() || (int) $a['created_by'] === $me || (int) $a['assigned_to'] === $me;
    $a['can_edit'] = $a['kind'] !== 'event' && $mine;
    $a['can_delete'] = $a['kind'] !== 'event' && (is_admin() || (int) $a['created_by'] === $me);
    $a['overdue'] = !$a['done_at'] && $a['due_at'] && $a['due_at'] < date('Y-m-d H:i:s');
    unset($a['owner_id']);
    return $a;
}

/** Timeline of one record, or the follow-up list (view=followups). */
function activities_list(): void
{
    $u = require_login();
    $me = (int) $u['id'];
    $id = fn(string $k) => !empty($_GET[$k]) && ctype_digit((string) $_GET[$k]) ? (int) $_GET[$k] : null;

    if (($_GET['view'] ?? '') === 'followups') {
        $where = ['a.due_at IS NOT NULL'];
        $args = [];
        if (($_GET['scope'] ?? 'mine') !== 'all') { $where[] = 'a.assigned_to = ?'; $args[] = $me; }
        elseif (!is_admin()) {
            $where[] = '(a.assigned_to = ? OR a.created_by = ? OR ' . (sees_all() ? 'a.client_id IS NOT NULL' : 'c.owner_id = ?') . ')';
            array_push($args, $me, $me);
            if (!sees_all()) $args[] = $me;
        }
        if ($user = $id('user')) { $where[] = 'a.assigned_to = ?'; $args[] = $user; }
        $when = $_GET['when'] ?? 'open';
        $where[] = match ($when) {
            'overdue'  => 'a.done_at IS NULL AND a.due_at < NOW()',
            'today'    => 'a.done_at IS NULL AND DATE(a.due_at) = CURDATE()',
            'upcoming' => 'a.done_at IS NULL AND a.due_at >= CURDATE() + INTERVAL 1 DAY',
            'done'     => 'a.done_at IS NOT NULL',
            'all'      => '1 = 1',
            default    => 'a.done_at IS NULL',
        };
        $order = $when === 'done' ? 'a.done_at DESC' : 'a.due_at ASC';
        $limit = $id('limit') ? min($id('limit'), 500) : 500;
        $rows = q(ACTIVITY_SELECT . ' WHERE ' . implode(' AND ', $where) . " ORDER BY $order LIMIT $limit", $args)->fetchAll();
        $counts = q('SELECT SUM(due_at < NOW()) overdue, SUM(DATE(due_at) = CURDATE()) today, COUNT(*) open
                       FROM activities WHERE assigned_to = ? AND due_at IS NOT NULL AND done_at IS NULL', [$me])->fetch();
        json_out(['items' => array_map('activity_row', $rows), 'mine' => array_map('intval', $counts)]);
    }

    if ($cid = $id('client')) {
        visible_client($cid);
        $rows = q(ACTIVITY_SELECT . ' WHERE a.client_id = ? ORDER BY COALESCE(a.done_at IS NULL AND a.due_at IS NOT NULL, 0) DESC, a.created_at DESC, a.id DESC LIMIT 500', [$cid])->fetchAll();
    } elseif ($vid = $id('vendor')) {
        q('SELECT id FROM vendors WHERE id = ?', [$vid])->fetch() ?: json_fail('Vendor not found.', 404);
        $rows = q(ACTIVITY_SELECT . ' WHERE a.vendor_id = ?' . (is_admin() ? '' : ' AND a.invoice_id IS NULL') . ' ORDER BY a.created_at DESC, a.id DESC LIMIT 500', [$vid])->fetchAll();
    } elseif ($qid = $id('quote')) {
        visible_quote($qid);
        $rows = q(ACTIVITY_SELECT . ' WHERE a.quote_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 500', [$qid])->fetchAll();
    } elseif ($pid = $id('project')) {
        visible_project($pid, false);
        $rows = q(ACTIVITY_SELECT . ' WHERE a.project_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 500', [$pid])->fetchAll();
    } elseif ($iid = $id('invoice')) {
        visible_invoice($iid);
        $rows = q(ACTIVITY_SELECT . ' WHERE a.invoice_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 500', [$iid])->fetchAll();
    } else {
        json_fail('Say which record (client, vendor, quote, project or invoice).', 422);
    }
    json_out(array_map('activity_row', $rows));
}

function due_at_field(array $in, bool $required): ?string
{
    $v = trim((string) ($in['due_at'] ?? ''));
    if ($v === '') {
        if ($required) json_fail('Choose a due date for the follow-up.', 422);
        return null;
    }
    $v = str_replace('T', ' ', $v);
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) $v .= ' 09:00';
    $d = DateTime::createFromFormat('Y-m-d H:i', substr($v, 0, 16));
    if (!$d) json_fail('Due date is not valid.', 422);
    return $d->format('Y-m-d H:i:00');
}

function assignee_field(array $in, ?int $default): ?int
{
    if (!array_key_exists('assigned_to', $in) || $in['assigned_to'] === '' || $in['assigned_to'] === null) return $default;
    $uid = (int) $in['assigned_to'];
    if (!q('SELECT 1 FROM users WHERE id = ? AND active = 1', [$uid])->fetch()) json_fail('Choose an active team member.', 422);
    return $uid;
}

function activities_create(): void
{
    $u = require_login();
    $in = body();
    $kind = enum_field($in, 'kind', ACTIVITY_KINDS, 'Type', 'note');
    $f = ['kind' => $kind, 'subject' => str_field($in, 'subject', 'Subject', true, 200), 'body' => str_field($in, 'body', 'Details', false, 5000),
          'created_by' => $u['id']];
    $num = fn(string $k) => isset($in[$k]) && $in[$k] !== '' && $in[$k] !== null ? (int) $in[$k] : null;

    // Find the record it belongs to, check access, and fill in the client it hangs off.
    if ($qid = $num('quote_id')) {
        $q = visible_quote($qid);
        $f += ['quote_id' => $qid, 'client_id' => (int) $q['client_id']];
    } elseif ($pid = $num('project_id')) {
        $p = visible_project($pid, false);
        $f += ['project_id' => $pid, 'client_id' => (int) $p['client_id']];
    } elseif ($iid = $num('invoice_id')) {
        $i = visible_invoice($iid);
        $f += ['invoice_id' => $iid, 'client_id' => $i['client_id'] ? (int) $i['client_id'] : null, 'vendor_id' => $i['vendor_id'] ? (int) $i['vendor_id'] : null];
    } elseif ($cid = $num('client_id')) {
        visible_client($cid);
        $f['client_id'] = $cid;
    } elseif ($vid = $num('vendor_id')) {
        q('SELECT id FROM vendors WHERE id = ?', [$vid])->fetch() ?: json_fail('Vendor not found.', 404);
        $f['vendor_id'] = $vid;
    } else {
        json_fail('Say which client, vendor, quote, project or invoice this is about.', 422);
    }

    if ($kind === 'follow_up') {
        $f['due_at'] = due_at_field($in, true);
        $f['assigned_to'] = assignee_field($in, (int) $u['id']);
    } else {
        // A logged call, email, meeting or note happened already; it may still carry a reminder.
        $f['due_at'] = due_at_field($in, false);
        $f['assigned_to'] = $f['due_at'] ? assignee_field($in, (int) $u['id']) : null;
        if (!$f['due_at']) $f['done_at'] = date('Y-m-d H:i:s');
    }
    $f = array_filter($f, fn($v) => $v !== null);
    q('INSERT INTO activities (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
    $newId = (int) db()->lastInsertId();
    if (!empty($f['assigned_to'])) notify_activity($newId);
    json_out(['id' => $newId], 201);
}

function visible_activity(int $id): array
{
    $a = q('SELECT a.*, c.owner_id FROM activities a LEFT JOIN clients c ON c.id = a.client_id WHERE a.id = ?', [$id])->fetch();
    if (!$a) json_fail('Activity not found.', 404);
    $me = current_user()['id'];
    $own = is_admin() || (int) $a['created_by'] === $me || (int) $a['assigned_to'] === $me;
    if (!$own) json_fail('Only the person who added it, the person it is assigned to, or an admin can change this.', 403);
    if ($a['kind'] === 'event') json_fail('Automatic history cannot be changed.', 403);
    return $a;
}

function activities_update(int $id): void
{
    require_login();
    $a = visible_activity($id);
    $in = body();
    $f = [];
    if (array_key_exists('done', $in)) $f['done_at'] = $in['done'] ? ($a['done_at'] ?: date('Y-m-d H:i:s')) : null;
    if (array_key_exists('subject', $in)) $f['subject'] = str_field($in, 'subject', 'Subject', true, 200);
    if (array_key_exists('body', $in)) $f['body'] = str_field($in, 'body', 'Details', false, 5000);
    if (array_key_exists('due_at', $in)) {
        $f['due_at'] = due_at_field($in, $a['kind'] === 'follow_up');
        if ($f['due_at'] && !$a['assigned_to']) $f['assigned_to'] = (int) current_user()['id'];
    }
    if (array_key_exists('assigned_to', $in)) $f['assigned_to'] = assignee_field($in, $a['assigned_to'] ? (int) $a['assigned_to'] : null);
    if (!$f) json_fail('Nothing to change.', 422);
    q('UPDATE activities SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($f))) . ' WHERE id = ?', [...array_values($f), $id]);
    if (!empty($f['assigned_to']) && (int) $f['assigned_to'] !== (int) $a['assigned_to']) notify_activity($id);
    json_out(['ok' => true]);
}

function notify_activity(int $id): void
{
    $a = q(ACTIVITY_SELECT . ' WHERE a.id = ?', [$id])->fetch();
    if (!$a || !$a['assigned_to']) return;
    $link = $a['quote_id'] ? '#/quotes/' . $a['quote_id'] : ($a['project_id'] ? '#/projects/' . $a['project_id'] : ($a['client_id'] ? '#/clients/' . $a['client_id'] : ($a['vendor_id'] ? '#/vendors/' . $a['vendor_id'] : '#/follow-ups')));
    notify((int) $a['assigned_to'], current_user()['name'] . ' gave you a follow-up: ' . $a['subject'] . ($a['client_name'] ? ' (' . $a['client_name'] . ')' : ''), $link,
           $a['due_at'] ? 'Due ' . date('j M Y, H:i', strtotime($a['due_at'])) : null);
}

function activities_delete(int $id): void
{
    require_login();
    $a = visible_activity($id);
    if (!is_admin() && (int) $a['created_by'] !== current_user()['id']) json_fail('Only the person who added it or an admin can delete this.', 403);
    q('DELETE FROM activities WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/* ---------- Search across the CRM ---------- */

function like_term(string $s): string
{
    return '%' . addcslashes($s, '\\%_') . '%';
}

function search(): void
{
    $u = require_login();
    $me = (int) $u['id'];
    $term = trim((string) ($_GET['q'] ?? ''));
    if (mb_strlen($term) < 2 && !ctype_digit($term)) json_out(['clients' => [], 'quotes' => [], 'projects' => [], 'invoices' => [], 'vendors' => [], 'cases' => []]);
    $l = like_term($term);
    $num = ltrim(preg_replace('/\D/', '', $term), '0');
    $seeAll = sees_all();
    $own = $seeAll ? '1 = 1' : 'c.owner_id = ' . $me;

    $clients = q("SELECT c.id, c.name, c.company, c.lead_status, c.email,
                         (SELECT ct.name FROM client_contacts ct WHERE ct.client_id = c.id AND (ct.name LIKE ? OR ct.email LIKE ?) LIMIT 1) AS contact
                    FROM clients c
                   WHERE $own AND (c.name LIKE ? OR c.company LIKE ? OR c.email LIKE ? OR c.websites LIKE ? OR c.phone LIKE ?
                         OR EXISTS (SELECT 1 FROM client_contacts ct WHERE ct.client_id = c.id AND (ct.name LIKE ? OR ct.email LIKE ?)))
                   ORDER BY (c.name LIKE ?) DESC, c.name LIMIT 6", [$l, $l, $l, $l, $l, $l, $l, $l, $l, addcslashes($term, '\\%_') . '%'])->fetchAll();

    $quotes = q("SELECT qt.id, qt.quote_no, qt.title, qt.status, qt.total, qt.currency, c.name AS client_name
                   FROM quotes qt JOIN clients c ON c.id = qt.client_id
                  WHERE $own AND (qt.quote_no LIKE ? OR qt.title LIKE ? OR c.name LIKE ?)
                  ORDER BY qt.updated_at DESC LIMIT 6", [$l, $l, $l])->fetchAll();

    $projWho = $seeAll ? '1 = 1' : "(c.owner_id = $me OR p.manager_id = $me OR EXISTS (SELECT 1 FROM project_tasks t WHERE t.project_id = p.id AND t.assignee_user_id = $me))";
    $projects = q("SELECT p.id, p.project_no, p.title, p.status, p.purchase_order, c.name AS client_name
                     FROM projects p JOIN clients c ON c.id = p.client_id
                    WHERE $projWho AND (p.title LIKE ? OR p.purchase_order LIKE ? OR c.name LIKE ?" . ($num !== '' ? ' OR p.project_no = ' . (int) $num : '') . ")
                    ORDER BY p.created_at DESC LIMIT 6", [$l, $l, $l])->fetchAll();

    $invKind = can('vendor_invoices') ? '1 = 1' : "i.kind = 'client'";
    $invOwn = $seeAll || can('invoices.all') ? '1 = 1' : 'c.owner_id = ' . $me;
    $invoices = q("SELECT i.id, i.kind, i.invoice_no, i.status, i.total, i.currency, COALESCE(c.name, v.name) AS party
                     FROM invoices i LEFT JOIN clients c ON c.id = i.client_id LEFT JOIN vendors v ON v.id = i.vendor_id
                    WHERE $invKind AND (i.kind = 'vendor' OR $invOwn) AND (i.invoice_no LIKE ? OR i.vendor_ref LIKE ? OR c.name LIKE ? OR v.name LIKE ?)
                    ORDER BY i.issue_date DESC LIMIT 6", [$l, $l, $l, $l])->fetchAll();

    $vendors = q("SELECT v.id, v.name, v.company, v.status, v.native_language
                    FROM vendors v WHERE v.name LIKE ? OR v.company LIKE ? OR v.email LIKE ?
                   ORDER BY v.name LIMIT 6", [$l, $l, $l])->fetchAll();

    $caseWho = can('cases.all') ? '1 = 1' : "(k.assigned_to = $me OR k.created_by = $me OR " . ($seeAll ? 'k.client_id IS NOT NULL' : "c.owner_id = $me") . ')';
    $cases = q("SELECT k.id, k.case_no, k.title, k.status, COALESCE(c.name, v.name) AS party
                  FROM cases k LEFT JOIN clients c ON c.id = k.client_id LEFT JOIN vendors v ON v.id = k.vendor_id
                 WHERE $caseWho AND (k.title LIKE ? OR c.name LIKE ? OR v.name LIKE ?" . ($num !== '' ? ' OR k.case_no = ' . (int) $num : '') . ")
                 ORDER BY k.case_date DESC LIMIT 6", [$l, $l, $l])->fetchAll();

    $main = cfg('currency', 'USD');
    foreach ($quotes as &$r) $r['currency'] = $r['currency'] ?: $main;
    foreach ($invoices as &$r) $r['currency'] = $r['currency'] ?: $main;
    json_out(compact('clients', 'quotes', 'projects', 'invoices', 'vendors', 'cases'));
}

/* ---------- Duplicate check before adding a client ---------- */

function web_host(string $url): string
{
    $h = parse_url(preg_match('~^https?://~i', $url) ? $url : 'https://' . $url, PHP_URL_HOST) ?: '';
    return preg_replace('/^www\./', '', strtolower($h));
}

function clients_duplicates(): void
{
    require_login();
    $except = !empty($_GET['except']) && ctype_digit((string) $_GET['except']) ? (int) $_GET['except'] : 0;
    $conds = []; $args = [];
    $name = trim((string) ($_GET['name'] ?? ''));
    $company = trim((string) ($_GET['company'] ?? ''));
    $email = strtolower(trim((string) ($_GET['email'] ?? '')));
    $site = web_host(trim((string) ($_GET['website'] ?? '')));
    foreach (array_filter([$name, $company], fn($s) => mb_strlen($s) >= 3) as $n) {
        $conds[] = '(LOWER(c.name) = LOWER(?) OR LOWER(c.company) = LOWER(?))'; array_push($args, $n, $n);
    }
    if ($email !== '' && str_contains($email, '@')) {
        $conds[] = '(LOWER(c.email) = ? OR EXISTS (SELECT 1 FROM client_contacts ct WHERE ct.client_id = c.id AND LOWER(ct.email) = ?))';
        array_push($args, $email, $email);
        $domain = substr($email, strpos($email, '@') + 1);
        $free = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'live.com', 'icloud.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com'];
        if ($domain && !in_array($domain, $free, true) && $site === '') $site = $domain;
    }
    if ($site !== '' && str_contains($site, '.')) { $conds[] = 'c.websites LIKE ?'; $args[] = like_term($site); }
    if (!$conds) json_out([]);
    // Everyone sees that a match exists (so nobody adds the same company twice), but not its details unless they may open it.
    $rows = q('SELECT c.id, c.name, c.company, c.email, c.websites, c.lead_status, c.owner_id, u.name AS owner_name
                 FROM clients c LEFT JOIN users u ON u.id = c.owner_id
                WHERE c.id <> ? AND (' . implode(' OR ', $conds) . ') ORDER BY c.name LIMIT 5', [$except, ...$args])->fetchAll();
    $me = current_user()['id'];
    $out = [];
    foreach ($rows as $r) {
        $why = [];
        foreach ([$name, $company] as $n) if ($n !== '' && (strcasecmp($n, (string) $r['name']) === 0 || strcasecmp($n, (string) $r['company']) === 0)) $why['name'] = 'same name';
        if ($email !== '' && strcasecmp($email, (string) $r['email']) === 0) $why['email'] = 'same email';
        if ($site !== '' && stripos((string) $r['websites'], $site) !== false) $why['site'] = 'same website';
        if (!$why && $email !== '') $why['email'] = 'a contact has this email';
        $open = is_admin() || (int) $r['owner_id'] === $me || sees_all();
        $out[] = ['id' => $open ? (int) $r['id'] : null, 'name' => $r['company'] ?: $r['name'], 'lead' => $r['lead_status'] !== 'converted',
                  'owner_name' => $r['owner_name'], 'reasons' => array_values($why)];
    }
    json_out($out);
}

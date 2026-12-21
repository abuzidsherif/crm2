<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

function client_fields(array $in, bool $partial): array
{
    $map = [
        'name'    => fn() => str_field($in, 'name', 'Client name', true, 160),
        'company' => fn() => str_field($in, 'company', 'Company', false, 160),
        'email'   => fn() => email_field($in, 'email', 'Email'),
        'phone'   => fn() => str_field($in, 'phone', 'Phone', false, 60),
        'country' => fn() => str_field($in, 'country', 'Country', false, 80),
        'notes'   => fn() => str_field($in, 'notes', 'Notes', false, 5000),
        'client_type' => fn() => client_type_field($in),
        'websites'    => fn() => websites_field($in),
        'lead_status'     => fn() => enum_field($in, 'lead_status', LEAD_STATUSES, 'Lead status', 'pipeline'),
        'lead_source_id'  => fn() => lookup_field($in, 'lead_source_id', 'lead_source'),
        'company_type_id' => fn() => lookup_field($in, 'company_type_id', 'company_type'),
        'industry_id'     => fn() => lookup_field($in, 'industry_id', 'industry'),
        'company_class_id'=> fn() => lookup_field($in, 'company_class_id', 'company_class'),
        'company_size'    => fn() => enum_field($in, 'company_size', COMPANY_SIZES, 'Company size'),
        'region'          => fn() => enum_field($in, 'region', REGIONS, 'Region'),
        'address'         => fn() => str_field($in, 'address', 'Address', false, 500),
        'billing_address' => fn() => str_field($in, 'billing_address', 'Billing address', false, 500),
        'currency'        => fn() => currency_code_field($in, 'currency'),
        'linkedin'        => fn() => url_field($in, 'linkedin', 'LinkedIn'),
        'facebook'        => fn() => url_field($in, 'facebook', 'Facebook'),
        'twitter'         => fn() => url_field($in, 'twitter', 'X / Twitter'),
    ];
    $out = [];
    foreach ($map as $k => $f) {
        if (!$partial || array_key_exists($k, $in)) $out[$k] = $f();
    }
    return $out;
}

const CLIENT_TYPES = ['lsp', 'direct'];

function client_type_field(array $in): ?string
{
    $v = $in['client_type'] ?? null;
    if ($v === null || $v === '') return null;
    if (!in_array($v, CLIENT_TYPES, true)) json_fail('Client type must be LSP or Direct client.', 422);
    return $v;
}

/** One or more websites, one per line (commas and spaces also separate). Adds https:// when missing. */
function websites_field(array $in): ?string
{
    $raw = trim((string) ($in['websites'] ?? ''));
    if ($raw === '') return null;
    $out = [];
    foreach (preg_split('/[\s,]+/', $raw) as $w) {
        if ($w === '') continue;
        if (!preg_match('~^https?://~i', $w)) $w = 'https://' . $w;
        $host = parse_url($w, PHP_URL_HOST);
        if (!filter_var($w, FILTER_VALIDATE_URL) || !$host || !str_contains($host, '.')) {
            json_fail('"' . mb_substr($w, 0, 80) . '" is not a valid website address.', 422);
        }
        $out[strtolower($w)] = $w;
    }
    if (count($out) > 10) json_fail('Enter at most 10 websites.', 422);
    $joined = implode("\n", array_values($out));
    if (mb_strlen($joined) > 1000) json_fail('The websites list is too long.', 422);
    return $joined;
}

/** Language pairs from input, or null when the request doesn't include them (keep existing). */
function language_pairs_field(array $in): ?array
{
    if (!array_key_exists('language_pairs', $in)) return null;
    if (!is_array($in['language_pairs'])) json_fail('Language pairs are invalid.', 422);
    $pairs = [];
    foreach ($in['language_pairs'] as $p) {
        $clean = fn($x) => trim(preg_replace('/[\x00-\x1F\x7F]+/u', ' ', (string) $x));
        $from = $clean($p['source'] ?? '');
        $to   = $clean($p['target'] ?? '');
        if ($from === '' && $to === '') continue;          // empty row in the form
        if ($from === '' || $to === '') json_fail('Each language pair needs both a source and a target language.', 422);
        if (mb_strlen($from) > 60 || mb_strlen($to) > 60) json_fail('Language names are too long.', 422);
        if (mb_strtolower($from) === mb_strtolower($to)) json_fail("Source and target can't be the same language ($from).", 422);
        $service = $clean($p['service'] ?? '');
        $unit = $clean($p['unit'] ?? '');
        if (mb_strlen($service) > 80 || mb_strlen($unit) > 30) json_fail('Service or unit name is too long.', 422);
        $rate = null;
        if (($p['rate'] ?? '') !== '' && $p['rate'] !== null) {
            $r = str_replace([',', ' '], '', (string) $p['rate']);
            if (!is_numeric($r) || (float) $r < 0 || (float) $r > 99999999) json_fail("The rate for $from → $to isn't a valid amount.", 422);
            $rate = round((float) $r, 4);
        }
        $cur = strtoupper(trim((string) ($p['currency'] ?? '')));
        if ($cur !== '' && !preg_match('/^[A-Z]{3}$/', $cur)) json_fail('Currency must be a 3-letter code, like USD or EUR.', 422);
        $key = mb_strtolower("$from\t$to\t$service");
        if (isset($pairs[$key])) json_fail("$from → $to" . ($service !== '' ? " ($service)" : '') . ' is listed twice.', 422);
        $pairs[$key] = [$from, $to, $service, $unit !== '' ? $unit : null, $rate, $cur !== '' ? $cur : null];
    }
    if (count($pairs) > 100) json_fail('Enter at most 100 language pairs.', 422);
    return array_values($pairs);
}

function save_language_pairs(int $clientId, array $pairs): void
{
    q('DELETE FROM client_language_pairs WHERE client_id = ?', [$clientId]);
    foreach ($pairs as $p) {
        q('INSERT INTO client_language_pairs (client_id, source_lang, target_lang, service, unit, rate, currency)
           VALUES (?, ?, ?, ?, ?, ?, ?)', [$clientId, ...$p]);
    }
}

/** Owner for a new or edited client: admins may choose anyone active; salespeople always own their own. */
function owner_from_input(array $in, ?int $fallback): ?int
{
    $u = current_user();
    $scope = perm('clients', 'edit');
    if (scope_rank($scope) < scope_rank('team')) return $fallback ?? $u['id'];
    if (!array_key_exists('owner_id', $in)) return $fallback ?? $u['id'];
    if ($in['owner_id'] === null || $in['owner_id'] === '') { if ($scope !== 'all') json_fail('Choose an owner from your team.', 422); return null; }
    $id = (int) $in['owner_id'];
    if (!q('SELECT 1 FROM users WHERE id = ? AND active = 1', [$id])->fetch()) json_fail('Choose an active user as owner.', 422);
    if ($scope === 'team' && !in_array($id, team_ids(), true)) json_fail('You can only give clients to people in your team.', 403);
    return $id;
}

function clients_list(): void
{
    $u = require_login();
    $where = [];
    $args = [];
    $where[] = client_scope_sql('c');
    $kind = (string) ($_GET['kind'] ?? '');
    if ($kind === 'leads') $where[] = 'c.lead_status <> "converted"';
    if ($kind === 'clients') $where[] = 'c.lead_status = "converted"';
    $search = trim((string) ($_GET['q'] ?? ''));
    if ($search !== '') {
        $where[] = '(c.name LIKE ? OR c.company LIKE ? OR c.email LIKE ? OR c.websites LIKE ?
                     OR EXISTS (SELECT 1 FROM client_language_pairs lp WHERE lp.client_id = c.id AND (lp.source_lang LIKE ? OR lp.target_lang LIKE ? OR lp.service LIKE ?)))';
        $like = '%' . addcslashes($search, '%_\\') . '%';
        array_push($args, $like, $like, $like, $like, $like, $like, $like);
    }
    $sql = 'SELECT c.id, c.name, c.company, c.client_type, c.lead_status, c.converted_at, c.lead_source_id, c.company_type_id,
                   c.industry_id, c.company_class_id, c.region, c.created_by, cb.name AS created_by_name, c.websites, c.email, c.phone, c.country, c.owner_id, c.created_at,
                   u.name AS owner_name, lp.pairs AS language_pairs,
                   COALESCE(p.total, 0) AS total_value, COALESCE(p.cnt, 0) AS projects, p.last_date AS last_project,
                   COALESCE(d.open_cnt, 0) AS open_quotes, COALESCE(d.open_value, 0) AS open_value
              FROM clients c
              LEFT JOIN users u ON u.id = c.owner_id
              LEFT JOIN users cb ON cb.id = c.created_by
              LEFT JOIN (SELECT pr.client_id, SUM(ROUND(COALESCE(s.total, 0) * pr.exchange_rate, 2)) total, COUNT(*) cnt,
                                MAX(COALESCE(pr.start_date, DATE(pr.created_at))) last_date
                           FROM projects pr
                           LEFT JOIN (SELECT project_id, SUM(cost) total FROM project_services GROUP BY project_id) s ON s.project_id = pr.id
                          WHERE pr.status <> "cancelled" GROUP BY pr.client_id) p ON p.client_id = c.id
              LEFT JOIN (SELECT client_id, COUNT(*) open_cnt, ROUND(SUM(subtotal * exchange_rate), 2) open_value
                           FROM quotes WHERE status IN ("draft","sent","negotiation") GROUP BY client_id) d ON d.client_id = c.id
              LEFT JOIN (SELECT client_id, GROUP_CONCAT(DISTINCT CONCAT(source_lang, CHAR(9), target_lang)
                                  ORDER BY source_lang, target_lang SEPARATOR "\n") pairs
                           FROM client_language_pairs GROUP BY client_id) lp ON lp.client_id = c.id'
         . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
         . ' ORDER BY c.name LIMIT 2000';
    $rows = q($sql, $args)->fetchAll();
    $services = [];
    foreach (q('SELECT DISTINCT client_id, service FROM client_language_pairs WHERE service <> "" ORDER BY service')->fetchAll() as $sv) {
        $services[(int) $sv['client_id']][] = $sv['service'];
    }
    foreach ($rows as &$r) {
        $r['language_pairs'] = pairs_from_concat($r['language_pairs']);
        $r['services'] = $services[(int) $r['id']] ?? [];
    }
    json_out($rows);
}

/** "English<TAB>French\nEnglish<TAB>German" -> [{source, target}, ...] */
function pairs_from_concat(?string $s): array
{
    if ($s === null || $s === '') return [];
    return array_map(function ($line) {
        [$from, $to] = array_pad(explode("\t", $line, 2), 2, '');
        return ['source' => $from, 'target' => $to];
    }, explode("\n", $s));
}

function clients_get(int $id): void
{
    require_login();
    $c = visible_client($id);
    $c['owner_name'] = $c['owner_id'] ? q('SELECT name FROM users WHERE id = ?', [$c['owner_id']])->fetchColumn() : null;
    $c['language_pairs'] = q('SELECT source_lang AS source, target_lang AS target, service, unit, rate, currency FROM client_language_pairs
                               WHERE client_id = ? ORDER BY source_lang, target_lang, service', [$id])->fetchAll();
    $c['created_by_name'] = $c['created_by'] ? q('SELECT name FROM users WHERE id = ?', [$c['created_by']])->fetchColumn() : null;
    $c['contacts'] = q('SELECT * FROM client_contacts WHERE client_id = ? ORDER BY is_primary DESC, name', [$id])->fetchAll();
    $c['client_notes'] = q('SELECT n.*, u.name AS author_name FROM client_notes n LEFT JOIN users u ON u.id = n.author_id
                             WHERE n.client_id = ? ORDER BY n.created_at DESC, n.id DESC', [$id])->fetchAll();
    $me = current_user()['id'];
    foreach ($c['client_notes'] as &$n) $n['can_delete'] = is_admin() || (int) $n['author_id'] === $me;
    unset($n);
    $c['quotes'] = array_map(fn($r) => quote_row($r, (int) $me),
        q(QUOTE_SELECT . ' WHERE q.client_id = ? ORDER BY FIELD(q.status,"draft","sent","negotiation","accepted","rejected"), q.issue_date DESC, q.id DESC', [$id])->fetchAll());
    $c['projects'] = array_map('project_row',
        q(project_select() . ' WHERE p.client_id = ? ORDER BY p.project_no DESC', [$id])->fetchAll());
    $c['payment_methods'] = q('SELECT p.*, u.name AS created_by_name FROM client_payment_methods p LEFT JOIN users u ON u.id = p.created_by
                                 WHERE p.client_id = ? ORDER BY p.is_default DESC, p.id', [$id])->fetchAll();
    $c['main_currency'] = cfg('currency', 'USD');
    $people = [$c['owner_id'], $c['created_by']];
    $c['can_edit'] = in_scope(perm('clients', 'edit'), $people) || share_ok('client', $id, true);
    $c['can_delete'] = in_scope(perm('clients', 'delete'), $people);
    $c['can_share'] = $c['can_edit'];
    $c['can_assign'] = scope_rank(perm('clients', 'edit')) >= scope_rank('team');
    json_out($c);
}

function clients_create(): void
{
    require_create('clients');
    $in = body();
    $f = client_fields($in, false);
    $f['owner_id'] = owner_from_input($in, null);
    $f['created_by'] = current_user()['id'];
    if ($f['lead_status'] === 'converted') $f['converted_at'] = date('Y-m-d H:i:s');
    $pairs = language_pairs_field($in) ?? [];
    db()->beginTransaction();
    $cols = implode(', ', array_keys($f));
    $marks = implode(', ', array_fill(0, count($f), '?'));
    q("INSERT INTO clients ($cols) VALUES ($marks)", array_values($f));
    $id = (int) db()->lastInsertId();
    save_language_pairs($id, $pairs);
    log_event('Added to the CRM', ['client_id' => $id]);
    db()->commit();
    if (!empty($f['owner_id'])) notify((int) $f['owner_id'], current_user()['name'] . ' gave you ' . ($f['lead_status'] === 'converted' ? 'a new client: ' : 'a new lead: ') . $f['name'], '#/clients/' . $id);
    json_out(['id' => $id], 201);
}

function clients_update(int $id): void
{
    require_login();
    $c  = visible_client($id, true);
    $in = body();
    $f  = client_fields($in, true);
    if (array_key_exists('owner_id', $in) && scope_rank(perm('clients', 'edit')) >= scope_rank('team')) $f['owner_id'] = owner_from_input($in, $c['owner_id'] ? (int) $c['owner_id'] : null);
    $pairs = language_pairs_field($in);
    if (isset($f['lead_status']) && $f['lead_status'] !== $c['lead_status']) {
        $f['converted_at'] = $f['lead_status'] === 'converted' ? date('Y-m-d H:i:s') : null;
    }
    db()->beginTransaction();
    if ($f) {
        $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
        q("UPDATE clients SET $sets WHERE id = ?", [...array_values($f), $id]);
    }
    if ($pairs !== null) save_language_pairs($id, $pairs);
    db()->commit();
    if (!empty($f['owner_id']) && (int) $f['owner_id'] !== (int) $c['owner_id']) {
        notify((int) $f['owner_id'], current_user()['name'] . ' gave you ' . ($c['lead_status'] === 'converted' ? 'the client ' : 'the lead ') . $c['name'], '#/clients/' . $id);
    }
    json_out(['ok' => true]);
}

function clients_delete(int $id): void
{
    require_login();
    $c = visible_client($id);
    if (!in_scope(perm('clients', 'delete'), [$c['owner_id'], $c['created_by']])) json_fail('Your role cannot delete this client.', 403);
    q('DELETE FROM clients WHERE id = ?', [$id]);
    q('DELETE FROM record_shares WHERE record_type = "client" AND record_id = ?', [$id]);
    audit('delete', "Deleted the client {$c['name']}");
    documents_sweep();
    json_out(['ok' => true]);
}


/* ---------- How a client pays (bank transfer, PayPal and so on, with details) ---------- */

function client_payments_create(int $clientId): void
{
    visible_client($clientId, true);
    $in = body();
    $method = str_field($in, 'method', 'Payment method', true, 120);
    $details = str_field($in, 'details', 'Details', false, 2000);
    $default = !empty($in['is_default']) || !q('SELECT 1 FROM client_payment_methods WHERE client_id = ?', [$clientId])->fetchColumn();
    db()->beginTransaction();
    if ($default) q('UPDATE client_payment_methods SET is_default = 0 WHERE client_id = ?', [$clientId]);
    q('INSERT INTO client_payment_methods (client_id, method, details, is_default, created_by) VALUES (?, ?, ?, ?, ?)',
      [$clientId, $method, $details, $default ? 1 : 0, current_user()['id']]);
    $id = (int) db()->lastInsertId();
    db()->commit();
    json_out(['id' => $id], 201);
}

function client_payment_row(int $id): array
{
    $p = q('SELECT * FROM client_payment_methods WHERE id = ?', [$id])->fetch();
    if (!$p) json_fail('Not found.', 404);
    visible_client((int) $p['client_id'], true);
    return $p;
}

function client_payments_update(int $id): void
{
    $p = client_payment_row($id);
    $in = body();
    $method = array_key_exists('method', $in) ? str_field($in, 'method', 'Payment method', true, 120) : $p['method'];
    $details = array_key_exists('details', $in) ? str_field($in, 'details', 'Details', false, 2000) : $p['details'];
    db()->beginTransaction();
    if (!empty($in['is_default'])) q('UPDATE client_payment_methods SET is_default = 0 WHERE client_id = ?', [$p['client_id']]);
    q('UPDATE client_payment_methods SET method = ?, details = ?, is_default = ? WHERE id = ?',
      [$method, $details, !empty($in['is_default']) ? 1 : (int) $p['is_default'], $id]);
    db()->commit();
    json_out(['ok' => true]);
}

function client_payments_delete(int $id): void
{
    $p = client_payment_row($id);
    q('DELETE FROM client_payment_methods WHERE id = ?', [$id]);
    if ((int) $p['is_default']) q('UPDATE client_payment_methods SET is_default = 1 WHERE client_id = ? ORDER BY id LIMIT 1', [$p['client_id']]);
    json_out(['ok' => true]);
}

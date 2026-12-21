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
        $pairs[mb_strtolower("$from\t$to")] = [$from, $to];
    }
    if (count($pairs) > 100) json_fail('Enter at most 100 language pairs.', 422);
    return array_values($pairs);
}

function save_language_pairs(int $clientId, array $pairs): void
{
    q('DELETE FROM client_language_pairs WHERE client_id = ?', [$clientId]);
    foreach ($pairs as [$from, $to]) {
        q('INSERT INTO client_language_pairs (client_id, source_lang, target_lang) VALUES (?, ?, ?)', [$clientId, $from, $to]);
    }
}

/** Owner for a new or edited client: admins may choose anyone active; salespeople always own their own. */
function owner_from_input(array $in, ?int $fallback): ?int
{
    $u = current_user();
    if (!is_admin()) return $u['id'];
    if (!array_key_exists('owner_id', $in)) return $fallback ?? $u['id'];
    if ($in['owner_id'] === null || $in['owner_id'] === '') return null;
    $id = (int) $in['owner_id'];
    if (!q('SELECT 1 FROM users WHERE id = ? AND active = 1', [$id])->fetch()) json_fail('Choose an active user as owner.', 422);
    return $id;
}

function clients_list(): void
{
    $u = require_login();
    $where = [];
    $args = [];
    if (!sees_all()) { $where[] = 'c.owner_id = ?'; $args[] = $u['id']; }
    $search = trim((string) ($_GET['q'] ?? ''));
    if ($search !== '') {
        $where[] = '(c.name LIKE ? OR c.company LIKE ? OR c.email LIKE ? OR c.websites LIKE ?
                     OR EXISTS (SELECT 1 FROM client_language_pairs lp WHERE lp.client_id = c.id AND (lp.source_lang LIKE ? OR lp.target_lang LIKE ?)))';
        $like = '%' . addcslashes($search, '%_\\') . '%';
        array_push($args, $like, $like, $like, $like, $like, $like);
    }
    $sql = 'SELECT c.id, c.name, c.company, c.client_type, c.websites, c.email, c.phone, c.country, c.owner_id, c.created_at,
                   u.name AS owner_name, lp.pairs AS language_pairs,
                   COALESCE(p.total, 0) AS total_value, COALESCE(p.cnt, 0) AS projects, p.last_date AS last_project,
                   COALESCE(d.open_cnt, 0) AS open_deals, COALESCE(d.open_value, 0) AS open_value
              FROM clients c
              LEFT JOIN users u ON u.id = c.owner_id
              LEFT JOIN (SELECT pr.client_id, SUM(ROUND(COALESCE(s.total, 0) * pr.exchange_rate, 2)) total, COUNT(*) cnt,
                                MAX(COALESCE(pr.start_date, DATE(pr.created_at))) last_date
                           FROM projects pr
                           LEFT JOIN (SELECT project_id, SUM(cost) total FROM project_services GROUP BY project_id) s ON s.project_id = pr.id
                          WHERE pr.status <> "cancelled" GROUP BY pr.client_id) p ON p.client_id = c.id
              LEFT JOIN (SELECT client_id, COUNT(*) open_cnt, SUM(value) open_value
                           FROM deals WHERE stage NOT IN ("won","lost") GROUP BY client_id) d ON d.client_id = c.id
              LEFT JOIN (SELECT client_id, GROUP_CONCAT(CONCAT(source_lang, CHAR(9), target_lang)
                                  ORDER BY source_lang, target_lang SEPARATOR "\n") pairs
                           FROM client_language_pairs GROUP BY client_id) lp ON lp.client_id = c.id'
         . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
         . ' ORDER BY c.name LIMIT 2000';
    $rows = q($sql, $args)->fetchAll();
    foreach ($rows as &$r) $r['language_pairs'] = pairs_from_concat($r['language_pairs']);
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
    $c['language_pairs'] = q('SELECT source_lang AS source, target_lang AS target FROM client_language_pairs
                               WHERE client_id = ? ORDER BY source_lang, target_lang', [$id])->fetchAll();
    $c['deals'] = q('SELECT * FROM deals WHERE client_id = ? ORDER BY FIELD(stage,"lead","contacted","quote_sent","negotiation","won","lost"), updated_at DESC', [$id])->fetchAll();
    $c['projects'] = array_map('project_row',
        q(project_select() . ' WHERE p.client_id = ? ORDER BY p.project_no DESC', [$id])->fetchAll());
    $c['main_currency'] = cfg('currency', 'USD');
    $c['can_edit'] = is_admin() || (int) $c['owner_id'] === current_user()['id'];
    json_out($c);
}

function clients_create(): void
{
    require_login();
    $in = body();
    $f = client_fields($in, false);
    $f['owner_id'] = owner_from_input($in, null);
    $pairs = language_pairs_field($in) ?? [];
    db()->beginTransaction();
    $cols = implode(', ', array_keys($f));
    $marks = implode(', ', array_fill(0, count($f), '?'));
    q("INSERT INTO clients ($cols) VALUES ($marks)", array_values($f));
    $id = (int) db()->lastInsertId();
    save_language_pairs($id, $pairs);
    db()->commit();
    json_out(['id' => $id], 201);
}

function clients_update(int $id): void
{
    require_login();
    $c  = visible_client($id, true);
    $in = body();
    $f  = client_fields($in, true);
    if (is_admin() && array_key_exists('owner_id', $in)) $f['owner_id'] = owner_from_input($in, $c['owner_id'] ? (int) $c['owner_id'] : null);
    $pairs = language_pairs_field($in);
    db()->beginTransaction();
    if ($f) {
        $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
        q("UPDATE clients SET $sets WHERE id = ?", [...array_values($f), $id]);
    }
    if ($pairs !== null) save_language_pairs($id, $pairs);
    db()->commit();
    json_out(['ok' => true]);
}

function clients_delete(int $id): void
{
    require_admin();
    visible_client($id, true);
    q('DELETE FROM clients WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

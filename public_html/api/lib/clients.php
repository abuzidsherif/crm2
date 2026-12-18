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
    ];
    $out = [];
    foreach ($map as $k => $f) {
        if (!$partial || array_key_exists($k, $in)) $out[$k] = $f();
    }
    return $out;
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
        $where[] = '(c.name LIKE ? OR c.company LIKE ? OR c.email LIKE ?)';
        $like = '%' . addcslashes($search, '%_\\') . '%';
        array_push($args, $like, $like, $like);
    }
    $sql = 'SELECT c.id, c.name, c.company, c.email, c.phone, c.country, c.owner_id, c.created_at,
                   u.name AS owner_name,
                   COALESCE(p.total, 0) AS total_spent, COALESCE(p.cnt, 0) AS purchases, p.last_date AS last_purchase,
                   COALESCE(d.open_cnt, 0) AS open_deals, COALESCE(d.open_value, 0) AS open_value
              FROM clients c
              LEFT JOIN users u ON u.id = c.owner_id
              LEFT JOIN (SELECT client_id, SUM(amount) total, COUNT(*) cnt, MAX(purchase_date) last_date
                           FROM purchases GROUP BY client_id) p ON p.client_id = c.id
              LEFT JOIN (SELECT client_id, COUNT(*) open_cnt, SUM(value) open_value
                           FROM deals WHERE stage NOT IN ("won","lost") GROUP BY client_id) d ON d.client_id = c.id'
         . ($where ? ' WHERE ' . implode(' AND ', $where) : '')
         . ' ORDER BY c.name LIMIT 2000';
    json_out(q($sql, $args)->fetchAll());
}

function clients_get(int $id): void
{
    require_login();
    $c = visible_client($id);
    $c['owner_name'] = $c['owner_id'] ? q('SELECT name FROM users WHERE id = ?', [$c['owner_id']])->fetchColumn() : null;
    $c['deals'] = q('SELECT * FROM deals WHERE client_id = ? ORDER BY FIELD(stage,"lead","contacted","quote_sent","negotiation","won","lost"), updated_at DESC', [$id])->fetchAll();
    $c['purchases'] = q(
        'SELECT p.*, u.name AS created_by_name, d.title AS deal_title
           FROM purchases p
           LEFT JOIN users u ON u.id = p.created_by
           LEFT JOIN deals d ON d.id = p.deal_id
          WHERE p.client_id = ? ORDER BY p.purchase_date DESC, p.id DESC', [$id])->fetchAll();
    $c['can_edit'] = is_admin() || (int) $c['owner_id'] === current_user()['id'];
    json_out($c);
}

function clients_create(): void
{
    require_login();
    $in = body();
    $f = client_fields($in, false);
    $f['owner_id'] = owner_from_input($in, null);
    q('INSERT INTO clients (name, company, email, phone, country, notes, owner_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [$f['name'], $f['company'], $f['email'], $f['phone'], $f['country'], $f['notes'], $f['owner_id']]);
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function clients_update(int $id): void
{
    require_login();
    $c  = visible_client($id, true);
    $in = body();
    $f  = client_fields($in, true);
    if (is_admin() && array_key_exists('owner_id', $in)) $f['owner_id'] = owner_from_input($in, $c['owner_id'] ? (int) $c['owner_id'] : null);
    if (!$f) json_out(['ok' => true]);
    $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
    q("UPDATE clients SET $sets WHERE id = ?", [...array_values($f), $id]);
    json_out(['ok' => true]);
}

function clients_delete(int $id): void
{
    require_admin();
    visible_client($id, true);
    q('DELETE FROM clients WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

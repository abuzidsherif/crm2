<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

const LEAD_STATUSES = ['pipeline', 'in_contact', 'not_interested', 'contracted', 'lost', 'converted'];
const COMPANY_SIZES = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'];
const REGIONS = ['africa', 'asia', 'europe', 'north_america', 'south_america', 'middle_east', 'oceania', 'other'];
const LOOKUP_KINDS = ['lead_source', 'company_type', 'industry', 'company_class', 'lost_reason', 'case_category', 'expense_category',
    'language', 'service', 'price_unit', 'country', 'currency', 'region', 'work_type', 'payment_method'];
/** Lists whose entries carry a second value: a service's default unit, a currency's code, a region's key. */
const LOOKUP_EXTRA = ['service' => 'Default unit', 'currency' => 'Code', 'region' => 'Key'];

/** A value from a fixed list. Empty -> $default (null unless given). */
function enum_field(array $in, string $key, array $allowed, string $label, ?string $default = null): ?string
{
    $v = $in[$key] ?? null;
    if ($v === null || $v === '') return $default;
    if (!in_array($v, $allowed, true)) json_fail("$label is not one of the allowed values.", 422);
    return $v;
}

/** The id of an entry in one of the admin-managed lists, or null. */
function lookup_field(array $in, string $key, string $kind): ?int
{
    $v = $in[$key] ?? null;
    if ($v === null || $v === '') return null;
    if (!ctype_digit((string) $v) || !q('SELECT 1 FROM lookups WHERE id = ? AND kind = ?', [(int) $v, $kind])->fetch()) {
        json_fail('That ' . str_replace('_', ' ', $kind) . ' no longer exists. Reload the page and choose again.', 422);
    }
    return (int) $v;
}

function currency_code_field(array $in, string $key): ?string
{
    $v = strtoupper(trim((string) ($in[$key] ?? '')));
    if ($v === '') return null;
    if (!preg_match('/^[A-Z]{3}$/', $v)) json_fail('Currency must be a 3-letter code, like USD or EUR.', 422);
    return $v;
}

/** A web address; adds https:// when missing. */
function url_field(array $in, string $key, string $label): ?string
{
    $v = trim((string) ($in[$key] ?? ''));
    if ($v === '') return null;
    if (!preg_match('~^https?://~i', $v)) $v = 'https://' . $v;
    $host = parse_url($v, PHP_URL_HOST);
    if (mb_strlen($v) > 255 || !filter_var($v, FILTER_VALIDATE_URL) || !$host || !str_contains($host, '.')) {
        json_fail("$label must be a web address, like linkedin.com/company/example.", 422);
    }
    return $v;
}

/* ---------- Admin-managed lists ---------- */

function lookups_list(): void
{
    require_login();
    $rows = q('SELECT l.id, l.kind, l.name, l.extra, l.position,
                      (SELECT COUNT(*) FROM clients c WHERE c.lead_source_id = l.id OR c.company_type_id = l.id
                                                         OR c.industry_id = l.id OR c.company_class_id = l.id) AS used
                 FROM lookups l ORDER BY l.kind, l.position, l.name')->fetchAll();
    $out = array_fill_keys(LOOKUP_KINDS, []);
    foreach ($rows as $r) if (isset($out[$r['kind']])) $out[$r['kind']][] = ['id' => (int) $r['id'], 'name' => $r['name'], 'extra' => $r['extra'], 'used' => (int) $r['used']];
    json_out($out);
}

function lookup_name(array $in, string $kind, ?int $exceptId = null): string
{
    $name = str_field($in, 'name', 'Name', true, 120);
    $dup = q('SELECT id FROM lookups WHERE kind = ? AND name = ?', [$kind, $name])->fetchColumn();
    if ($dup && (int) $dup !== $exceptId) json_fail("\"$name\" is already in the list.", 422);
    return $name;
}

/** The second value of a list entry, checked for the lists that have one. */
function lookup_extra(array $in, string $kind, string $name): ?string
{
    if ($kind === 'region') return trim(preg_replace('/[^a-z0-9]+/', '_', strtolower($name)), '_') ?: null;
    if (!isset(LOOKUP_EXTRA[$kind])) return null;
    $v = trim((string) ($in['extra'] ?? ''));
    if ($kind === 'currency') {
        $v = strtoupper($v);
        if (!preg_match('/^[A-Z]{3}$/', $v)) json_fail('A currency needs its 3-letter code, like EUR.', 422);
        $dup = q("SELECT name FROM lookups WHERE kind = 'currency' AND extra = ? AND name <> ?", [$v, $name])->fetchColumn();
        if ($dup) json_fail("$v is already in the list as \"$dup\".", 422);
    }
    return $v === '' ? null : mb_substr($v, 0, 60);
}

function lookups_create(): void
{
    require_perm('lists');
    $in = body();
    $kind = enum_field($in, 'kind', LOOKUP_KINDS, 'List');
    if ($kind === null) json_fail('Choose a list.', 422);
    $name = lookup_name($in, $kind);
    $pos = (int) q('SELECT COALESCE(MAX(position), 0) + 1 FROM lookups WHERE kind = ?', [$kind])->fetchColumn();
    q('INSERT INTO lookups (kind, name, extra, position) VALUES (?, ?, ?, ?)', [$kind, $name, lookup_extra($in, $kind, $name), $pos]);
    audit('list.add', $kind, $name);
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function lookups_update(int $id): void
{
    require_perm('lists');
    $row = q('SELECT * FROM lookups WHERE id = ?', [$id])->fetch();
    if (!$row) json_fail('Not found.', 404);
    $in = body();
    $name = lookup_name($in, $row['kind'], $id);
    $extra = $row['kind'] === 'region' ? $row['extra'] : (array_key_exists('extra', $in) ? lookup_extra($in, $row['kind'], $name) : $row['extra']);
    q('UPDATE lookups SET name = ?, extra = ? WHERE id = ?', [$name, $extra, $id]);
    if ($name !== $row['name']) audit('list.rename', $row['kind'], "{$row['name']} → $name");
    json_out(['ok' => true]);
}

function lookups_delete(int $id): void
{
    require_perm('lists');
    $row = q('SELECT * FROM lookups WHERE id = ?', [$id])->fetch();
    q('DELETE FROM lookups WHERE id = ?', [$id]);
    if ($row) audit('list.delete', $row['kind'], $row['name']);   // clients using it keep everything else; the field becomes empty
    json_out(['ok' => true]);
}

/* ---------- Converting a lead ---------- */

function clients_convert(int $id): void
{
    require_login();
    $c = visible_client($id, true);
    if ($c['lead_status'] !== 'converted') {
        q('UPDATE clients SET lead_status = "converted", converted_at = NOW() WHERE id = ?', [$id]);
        log_event('Lead converted to client', ['client_id' => $id]);
    }
    json_out(['ok' => true]);
}

/** Accepting a quote makes a lead a client. */
function convert_on_win(int $clientId): void
{
    if (q('UPDATE clients SET lead_status = "converted", converted_at = NOW() WHERE id = ? AND lead_status <> "converted"', [$clientId])->rowCount()) {
        log_event('Lead converted to client', ['client_id' => $clientId]);
    }
}

/* ---------- Contacts ---------- */

function contact_fields(array $in): array
{
    return [
        'name'         => str_field($in, 'name', 'Name', true, 160),
        'job_title'    => str_field($in, 'job_title', 'Job title', false, 120),
        'email'        => email_field($in, 'email', 'Email'),
        'mobile_phone' => str_field($in, 'mobile_phone', 'Mobile phone', false, 60),
        'office_phone' => str_field($in, 'office_phone', 'Office phone', false, 60),
        'country'      => str_field($in, 'country', 'Country', false, 80),
        'linkedin'     => url_field($in, 'linkedin', 'LinkedIn'),
        'skype'        => str_field($in, 'skype', 'Skype / Teams', false, 120),
        'is_primary'   => !empty($in['is_primary']) ? 1 : 0,
    ];
}

function contacts_create(int $clientId): void
{
    require_login();
    visible_client($clientId, true);
    $f = contact_fields(body());
    db()->beginTransaction();
    if ($f['is_primary']) q('UPDATE client_contacts SET is_primary = 0 WHERE client_id = ?', [$clientId]);
    $f['client_id'] = $clientId;
    $f['created_by'] = current_user()['id'];
    $cols = implode(', ', array_keys($f));
    q("INSERT INTO client_contacts ($cols) VALUES (" . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
    $id = (int) db()->lastInsertId();
    db()->commit();
    json_out(['id' => $id], 201);
}

function visible_contact(int $id): array
{
    $ct = q('SELECT * FROM client_contacts WHERE id = ?', [$id])->fetch();
    if (!$ct) json_fail('Not found.', 404);
    visible_client((int) $ct['client_id'], true);
    return $ct;
}

function contacts_update(int $id): void
{
    require_login();
    $ct = visible_contact($id);
    $f = contact_fields(body());
    db()->beginTransaction();
    if ($f['is_primary']) q('UPDATE client_contacts SET is_primary = 0 WHERE client_id = ?', [$ct['client_id']]);
    $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
    q("UPDATE client_contacts SET $sets WHERE id = ?", [...array_values($f), $id]);
    db()->commit();
    json_out(['ok' => true]);
}

function contacts_delete(int $id): void
{
    require_login();
    visible_contact($id);
    q('DELETE FROM client_contacts WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/* ---------- Notes ---------- */

function notes_create(int $clientId): void
{
    require_login();
    visible_client($clientId);              // anyone who can see the client may add a note
    $in = body();
    $title = str_field($in, 'title', 'Title', true, 200);
    $text = str_field($in, 'body', 'Note', false, 10000);
    q('INSERT INTO client_notes (client_id, title, body, author_id) VALUES (?, ?, ?, ?)',
      [$clientId, $title, $text, current_user()['id']]);
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function notes_delete(int $id): void
{
    require_login();
    $n = q('SELECT * FROM client_notes WHERE id = ?', [$id])->fetch();
    if (!$n) json_fail('Not found.', 404);
    visible_client((int) $n['client_id']);
    if (!is_admin() && (int) $n['author_id'] !== current_user()['id']) json_fail('Only the person who wrote a note, or an admin, can delete it.', 403);
    q('DELETE FROM client_notes WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

/** A per-unit rate, kept to 4 decimals (0.065). */
function rate_field(array $in, string $key, string $label): ?string
{
    $v = $in[$key] ?? null;
    if ($v === null || $v === '') return null;
    $v = str_replace([',', ' '], '', (string) $v);
    if (!is_numeric($v) || (float) $v < 0 || (float) $v > 99999999) json_fail("$label must be a positive number.", 422);
    return number_format((float) $v, 4, '.', '');
}

<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/*
 * Quotes (they replace deals). A quote is priced in lines (language pair,
 * service, unit, rate, volume) for a lead or client. Who may see or change it
 * follows the client. Accepting a quote turns it into a project with the same
 * lines, and makes a lead a client.
 */

const QUOTE_STATUSES = ['draft', 'sent', 'negotiation', 'accepted', 'rejected'];
const QUOTE_OPEN = ['draft', 'sent', 'negotiation'];

/** Sent or in negotiation, and past its valid-until date. */
function quote_expired(array $q): bool
{
    return in_array($q['status'], ['sent', 'negotiation'], true) && $q['valid_until'] && $q['valid_until'] < date('Y-m-d');
}

function visible_quote(int $id, bool $forWrite = false): array
{
    $q = q('SELECT q.*, c.owner_id FROM quotes q JOIN clients c ON c.id = q.client_id WHERE q.id = ?', [$id])->fetch();
    if (!$q) json_fail('Quote not found.', 404);
    if (!quote_allowed($q, $forWrite ? 'edit' : 'view')) json_fail('Quote not found.', 404);
    unset($q['owner_id']);
    return $q;
}

/** $q needs owner_id (the client's owner), created_by, id and client_id. */
function quote_allowed(array $q, string $action): bool
{
    $people = [$q['owner_id'], $q['created_by']];
    $scope = $action === 'view' ? view_scope('quotes') : perm('quotes', $action);
    if (in_scope($scope, $people)) return true;
    if ($action === 'delete') return false;
    $w = $action === 'edit';
    return share_ok('quote', (int) $q['id'], $w) || share_ok('client', (int) $q['client_id'], $w);
}

function quote_scope_sql(): string
{
    return '(' . scope_sql(view_scope('quotes'), ['c.owner_id', 'q.created_by']) . ' OR ' . shared_sql('quote', 'q.id') . ' OR ' . shared_sql('client', 'q.client_id') . ')';
}

function quote_row(array $r, int $uid): array
{
    $r['currency'] = $r['currency'] ?: cfg('currency', 'USD');
    $r['expired'] = quote_expired($r);
    $r['can_edit'] = quote_allowed($r, 'edit');
    $r['can_delete'] = quote_allowed($r, 'delete');
    return $r;
}

const QUOTE_SELECT = 'SELECT q.*, ROUND(q.subtotal * q.exchange_rate, 2) AS value_base,
                             c.name AS client_name, c.company AS client_company, c.owner_id, c.lead_status,
                             u.name AS owner_name, ct.name AS contact_name, ct.email AS contact_email, ct.job_title AS contact_job,
                             p.id AS project_id, p.project_no
                        FROM quotes q
                        JOIN clients c ON c.id = q.client_id
                        LEFT JOIN users u ON u.id = c.owner_id
                        LEFT JOIN client_contacts ct ON ct.id = q.contact_id
                        LEFT JOIN projects p ON p.quote_id = q.id';

function quotes_list(): void
{
    $u = require_login();
    $where = []; $args = [];
    $where[] = quote_scope_sql();
    if (!empty($_GET['owner']) && ctype_digit((string) $_GET['owner'])) { $where[] = 'c.owner_id = ?'; $args[] = (int) $_GET['owner']; }
    if (!empty($_GET['client']) && ctype_digit((string) $_GET['client'])) { $where[] = 'q.client_id = ?'; $args[] = (int) $_GET['client']; }
    // The board shows accepted and rejected quotes from the last 90 days only; the list (all=1) shows everything.
    if (empty($_GET['all']) && empty($_GET['client'])) $where[] = '(q.status IN ("draft","sent","negotiation") OR q.closed_at > (NOW() - INTERVAL 90 DAY))';
    $rows = q(QUOTE_SELECT . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . ' ORDER BY q.updated_at DESC LIMIT 5000', $args)->fetchAll();
    json_out(array_map(fn($r) => quote_row($r, (int) $u['id']), $rows));
}

function quotes_get(int $id): void
{
    $u = require_login();
    visible_quote($id);
    $q = q(QUOTE_SELECT . ' WHERE q.id = ?', [$id])->fetch();
    $q = quote_row($q, (int) $u['id']);
    $extra = q('SELECT c.address, c.billing_address, c.country, c.email, cb.name AS created_by_name
                  FROM clients c LEFT JOIN users cb ON cb.id = ? WHERE c.id = ?', [$q['created_by'], $q['client_id']])->fetch();
    $q += ['client_address' => $extra['billing_address'] ?: $extra['address'], 'client_country' => $extra['country'],
           'client_email' => $extra['email'], 'created_by_name' => $extra['created_by_name']];
    $q['lines'] = q('SELECT * FROM quote_lines WHERE quote_id = ? ORDER BY position, id', [$id])->fetchAll();
    $q['company'] = settings_all();
    if ($q['can_edit']) $q['client_contacts'] = q('SELECT id, name, job_title, email FROM client_contacts WHERE client_id = ? ORDER BY is_primary DESC, name', [$q['client_id']])->fetchAll();
    json_out($q);
}

function next_quote_no(): string
{
    $prefix = 'Q-' . date('Y') . '-';
    $nos = q('SELECT quote_no FROM quotes WHERE quote_no LIKE ?', [$prefix . '%'])->fetchAll(PDO::FETCH_COLUMN);
    $max = 0;
    foreach ($nos as $no) if (preg_match('/^' . preg_quote($prefix, '/') . '(\d+)$/', $no, $m)) $max = max($max, (int) $m[1]);
    return $prefix . str_pad((string) ($max + 1), 4, '0', STR_PAD_LEFT);
}

function quote_no_field(array $in, ?int $exceptId): ?string
{
    $no = trim((string) ($in['quote_no'] ?? ''));
    if ($no === '') return null;
    if (mb_strlen($no) > 40 || !preg_match('/^[\p{L}\p{N}\-\/._ #]+$/u', $no)) json_fail('Quote number can use letters, numbers, - / . _ and #.', 422);
    $dup = q('SELECT id FROM quotes WHERE quote_no = ?', [$no])->fetchColumn();
    if ($dup && (int) $dup !== $exceptId) json_fail("Quote number $no is already used.", 422);
    return $no;
}

/** Header fields of a quote. Currency and exchange rate work as on projects. */
function quote_fields(array $in, int $clientId): array
{
    $f = [
        'title'       => str_field($in, 'title', 'Quote title', true, 200),
        'contact_id'  => project_contact_field($in, $clientId),
        'issue_date'  => date_field($in, 'issue_date', 'Quote date', true),
        'valid_until' => date_field($in, 'valid_until', 'Valid until'),
        'notes'       => str_field($in, 'notes', 'Notes', false, 5000),
        'terms'       => str_field($in, 'terms', 'Terms', false, 5000),
    ];
    if ($f['valid_until'] && $f['valid_until'] < $f['issue_date']) json_fail("“Valid until” can't be before the quote date.", 422);
    $pf = project_fields(['currency' => $in['currency'] ?? '', 'exchange_rate' => $in['exchange_rate'] ?? '1'], true);
    $f['currency'] = $pf['currency'];
    $f['exchange_rate'] = $pf['exchange_rate'];
    $tax = str_replace([',', ' ', '%'], '', (string) ($in['tax_rate'] ?? '0'));
    if ($tax === '') $tax = '0';
    if (!is_numeric($tax) || (float) $tax < 0 || (float) $tax > 100) json_fail('Tax rate must be 0 to 100%.', 422);
    $f['tax_rate'] = round((float) $tax, 2);
    return $f;
}

function save_quote_lines(int $id, array $lines, float $taxRate): void
{
    q('DELETE FROM quote_lines WHERE quote_id = ?', [$id]);
    foreach ($lines as $pos => $l) {
        q('INSERT INTO quote_lines (quote_id, position, source_lang, target_lang, service, unit, rate, volume, amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [$id, $pos, $l['source'] ?: null, $l['target'] ?: null, $l['service'], $l['unit'], $l['rate'], $l['volume'], $l['cost']]);
    }
    $sub = round(array_sum(array_column($lines, 'cost')), 2);
    $tax = round($sub * $taxRate / 100, 2);
    q('UPDATE quotes SET subtotal = ?, tax_amount = ?, total = ? WHERE id = ?', [$sub, $tax, $sub + $tax, $id]);
}

function quote_lines_input(array $in): array
{
    $lines = project_services_field(['services' => $in['lines'] ?? []]) ?? [];
    if (!$lines) json_fail('Add at least one line to the quote.', 422);
    return $lines;
}

/** Status change bookkeeping. Returns the project id when accepting created a new project. */
const QUOTE_EVENT = ['draft' => 'moved back to Draft', 'sent' => 'sent', 'negotiation' => 'in negotiation', 'accepted' => 'accepted', 'rejected' => 'rejected'];

function quote_set_status(array $q, string $status, array $in = []): ?int
{
    $f = ['status' => $status, 'lost_reason' => null, 'lost_note' => null];
    if ($status === 'rejected') {
        $f['lost_reason'] = str_field($in, 'lost_reason', 'Reason', false, 100);
        $f['lost_note'] = str_field($in, 'lost_note', 'Note', false, 500);
    }
    $closed = in_array($status, ['accepted', 'rejected'], true);
    if ($closed && $status !== $q['status']) $f['closed_at'] = date('Y-m-d H:i:s');
    if (!$closed) $f['closed_at'] = null;
    if ($status !== 'draft' && !$q['sent_at']) $f['sent_at'] = date('Y-m-d H:i:s');
    q('UPDATE quotes SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($f))) . ' WHERE id = ?', [...array_values($f), $q['id']]);
    $why = $status === 'rejected' ? trim(($f['lost_reason'] ?? '') . ($f['lost_note'] ? ' — ' . $f['lost_note'] : '')) : '';
    log_event("Quote {$q['quote_no']} " . QUOTE_EVENT[$status], ['client_id' => $q['client_id'], 'quote_id' => $q['id']], $why ?: null);
    if ($status === 'accepted' && $q['status'] !== 'accepted') {
        $had = q('SELECT 1 FROM projects WHERE quote_id = ?', [$q['id']])->fetch();
        $pid = project_from_quote((int) $q['id']);
        convert_on_win((int) $q['client_id']);
        $owner = q('SELECT owner_id, name FROM clients WHERE id = ?', [$q['client_id']])->fetch();
        notify((int) $owner['owner_id'], current_user()['name'] . " marked quote {$q['quote_no']} accepted ({$owner['name']})", '#/quotes/' . $q['id']);
        return $had ? null : $pid;       // only a new project counts
    }
    return null;
}

function quotes_create(): void
{
    $u = require_create('quotes');
    $in = body();
    $clientId = (int) ($in['client_id'] ?? 0);
    visible_client($clientId);
    $f = quote_fields($in, $clientId);
    $lines = quote_lines_input($in);
    $status = enum_field($in, 'status', QUOTE_STATUSES, 'Status', 'draft');
    db()->beginTransaction();
    $f += ['client_id' => $clientId, 'quote_no' => quote_no_field($in, null) ?? next_quote_no(), 'status' => 'draft', 'created_by' => $u['id']];
    q('INSERT INTO quotes (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
    $id = (int) db()->lastInsertId();
    save_quote_lines($id, $lines, (float) $f['tax_rate']);
    log_event("Quote {$f['quote_no']} created", ['client_id' => $clientId, 'quote_id' => $id]);
    $pid = $status !== 'draft' ? quote_set_status(q('SELECT * FROM quotes WHERE id = ?', [$id])->fetch(), $status, $in) : null;
    db()->commit();
    json_out(['id' => $id, 'quote_no' => $f['quote_no'], 'project_id' => $pid, 'created_project' => $pid !== null], 201);
}

function quotes_update(int $id): void
{
    require_login();
    $q = visible_quote($id, true);
    $in = body();
    db()->beginTransaction();
    if (array_key_exists('lines', $in)) {
        if (in_array($q['status'], ['accepted', 'rejected'], true)) json_fail('Move the quote back to Draft or Sent before changing it.', 422);
        $f = quote_fields($in, (int) $q['client_id']);
        $no = quote_no_field($in, $id);
        if ($no !== null) $f['quote_no'] = $no;
        $lines = quote_lines_input($in);
        q('UPDATE quotes SET ' . implode(', ', array_map(fn($k) => "$k = ?", array_keys($f))) . ' WHERE id = ?', [...array_values($f), $id]);
        save_quote_lines($id, $lines, (float) $f['tax_rate']);
    }
    $pid = null;
    if (array_key_exists('status', $in)) {
        $status = enum_field($in, 'status', QUOTE_STATUSES, 'Status', 'draft');
        if ($status !== $q['status']) $pid = quote_set_status($q, $status, $in);
        elseif ($status === 'rejected' && (array_key_exists('lost_reason', $in) || array_key_exists('lost_note', $in))) {
            q('UPDATE quotes SET lost_reason = ?, lost_note = ? WHERE id = ?',
              [str_field($in, 'lost_reason', 'Reason', false, 100), str_field($in, 'lost_note', 'Note', false, 500), $id]);
        }
    }
    db()->commit();
    $project = q('SELECT id FROM projects WHERE quote_id = ?', [$id])->fetchColumn();
    json_out(['ok' => true, 'project_id' => $project ? (int) $project : null, 'created_project' => $pid !== null]);
}

/** A copy as a new draft: same client, lines and terms, dated today. */
function quotes_copy(int $id): void
{
    $u = require_create('quotes');
    $q = visible_quote($id);
    $days = (int) (settings_all()['quote_valid_days'] ?: 30);
    db()->beginTransaction();
    $no = next_quote_no();
    q('INSERT INTO quotes (quote_no, client_id, contact_id, title, status, issue_date, valid_until, currency, exchange_rate, tax_rate, notes, terms, created_by)
       VALUES (?, ?, ?, ?, "draft", CURDATE(), CURDATE() + INTERVAL ? DAY, ?, ?, ?, ?, ?, ?)',
      [$no, $q['client_id'], $q['contact_id'], $q['title'], $days, $q['currency'], $q['exchange_rate'], $q['tax_rate'], $q['notes'], $q['terms'], $u['id']]);
    $new = (int) db()->lastInsertId();
    q('INSERT INTO quote_lines (quote_id, position, source_lang, target_lang, service, unit, rate, volume, amount)
       SELECT ?, position, source_lang, target_lang, service, unit, rate, volume, amount FROM quote_lines WHERE quote_id = ?', [$new, $id]);
    q('UPDATE quotes SET subtotal = ?, tax_amount = ?, total = ? WHERE id = ?', [$q['subtotal'], $q['tax_amount'], $q['total'], $new]);
    log_event("Quote $no created as a copy of {$q['quote_no']}", ['client_id' => $q['client_id'], 'quote_id' => $new]);
    db()->commit();
    json_out(['id' => $new, 'quote_no' => $no], 201);
}

function quotes_delete(int $id): void
{
    require_login();
    $q = visible_quote($id);
    $q['owner_id'] = q('SELECT owner_id FROM clients WHERE id = ?', [$q['client_id']])->fetchColumn();
    if (!quote_allowed($q, 'delete')) json_fail('Your role cannot delete this quote.', 403);
    q('DELETE FROM quotes WHERE id = ?', [$id]);    // a project made from it stays
    q('DELETE FROM record_shares WHERE record_type = "quote" AND record_id = ?', [$id]);
    audit('delete', "Deleted the quote {$q['quote_no']}");
    json_out(['ok' => true]);
}

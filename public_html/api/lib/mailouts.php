<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/*
 * Emails sent from the CRM: quotes and invoices to clients, purchase orders to vendors,
 * and plain emails to a client or vendor. Every email is logged, and appears on the
 * record's timeline. Sending a draft quote marks it Sent.
 */

const MAIL_KINDS = ['quote', 'invoice', 'po', 'client', 'vendor'];

function h(?string $s): string { return htmlspecialchars((string) $s, ENT_QUOTES, 'UTF-8'); }
function fmt_money($v, ?string $cur): string { return ($cur ?: cfg('currency', 'USD')) . ' ' . number_format((float) $v, 2); }
function fmt_num($v): string { $s = rtrim(rtrim(number_format((float) $v, 4, '.', ','), '0'), '.'); return $s === '' ? '0' : $s; }
function fmt_date(?string $d): string { return $d ? date('j M Y', strtotime($d)) : ''; }

function mail_wrap(string $intro, string $doc): string
{
    $co = settings_all();
    $sig = conn('email_signature');
    return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111827;max-width:720px">'
        . '<div>' . nl2br(h($intro)) . '</div>'
        . ($sig !== '' ? '<div style="margin-top:14px;color:#374151">' . nl2br(h($sig)) . '</div>' : '')
        . ($doc !== '' ? '<div style="margin-top:22px;border:1px solid #e5e7eb;border-radius:10px;padding:20px">' . $doc . '</div>' : '')
        . '<p style="margin-top:18px;color:#6b7280;font-size:12px">' . h($co['company_legal_name']) . ($co['company_address'] ? ' · ' . h(str_replace("\n", ', ', $co['company_address'])) : '') . '</p>'
        . '</div>';
}

function doc_table(array $head, array $rows, array $numCols): string
{
    $th = 'style="text-align:left;padding:7px 8px;border-bottom:2px solid #e5e7eb;font-size:12px;color:#6b7280"';
    $out = '<table style="width:100%;border-collapse:collapse;margin:12px 0"><tr>';
    foreach ($head as $i => $c) $out .= '<th ' . (in_array($i, $numCols, true) ? str_replace('left', 'right', $th) : $th) . '>' . h($c) . '</th>';
    $out .= '</tr>';
    foreach ($rows as $r) {
        $out .= '<tr>';
        foreach ($r as $i => $c) $out .= '<td style="padding:7px 8px;border-bottom:1px solid #f1f5f9;' . (in_array($i, $numCols, true) ? 'text-align:right;white-space:nowrap' : '') . '">' . h((string) $c) . '</td>';
        $out .= '</tr>';
    }
    return $out . '</table>';
}

function totals_block(array $pairs): string
{
    $out = '<table style="margin-left:auto;border-collapse:collapse">';
    foreach ($pairs as [$k, $v, $bold]) $out .= '<tr><td style="padding:3px 12px;color:#6b7280">' . h($k) . '</td><td style="padding:3px 0;text-align:right;' . ($bold ? 'font-weight:700' : '') . '">' . h($v) . '</td></tr>';
    return $out . '</table>';
}

function quote_doc_html(array $qt): string
{
    $lines = q('SELECT * FROM quote_lines WHERE quote_id = ? ORDER BY position', [$qt['id']])->fetchAll();
    $cur = $qt['currency'] ?: cfg('currency', 'USD');
    $rows = array_map(fn($l) => [trim(($l['source_lang'] ? $l['source_lang'] . ' → ' . $l['target_lang'] . ' · ' : '') . $l['service']), fmt_num($l['volume']) . ' ' . $l['unit'], fmt_num($l['rate']), fmt_money($l['amount'], $cur)], $lines);
    $t = [['Subtotal', fmt_money($qt['subtotal'], $cur), false]];
    if ((float) $qt['tax_rate'] > 0) $t[] = ['Tax ' . fmt_num($qt['tax_rate']) . '%', fmt_money($qt['tax_amount'], $cur), false];
    $t[] = ['Total', fmt_money($qt['total'], $cur), true];
    return '<h2 style="margin:0 0 4px">Quote ' . h($qt['quote_no']) . '</h2>'
        . '<p style="margin:0;color:#6b7280">' . h($qt['title']) . ' · ' . fmt_date($qt['issue_date']) . ($qt['valid_until'] ? ' · valid until ' . fmt_date($qt['valid_until']) : '') . '</p>'
        . doc_table(['Service', 'Volume', 'Rate', 'Amount'], $rows, [1, 2, 3]) . totals_block($t)
        . ($qt['terms'] ? '<p style="margin-top:16px;font-size:12.5px;color:#374151">' . nl2br(h($qt['terms'])) . '</p>' : '');
}

function invoice_doc_html(array $i): string
{
    $co = settings_all();
    $lines = q('SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY position', [$i['id']])->fetchAll();
    $cur = $i['currency'] ?: cfg('currency', 'USD');
    $rows = array_map(fn($l) => [$l['description'], fmt_num($l['quantity']) . ' ' . $l['unit'], fmt_num($l['rate']), fmt_money($l['amount'], $cur)], $lines);
    $t = [['Subtotal', fmt_money($i['subtotal'], $cur), false]];
    if ((float) $i['tax_rate'] > 0) $t[] = ['Tax ' . fmt_num($i['tax_rate']) . '%', fmt_money($i['tax_amount'], $cur), false];
    $t[] = ['Total due', fmt_money($i['total'], $cur), true];
    return '<h2 style="margin:0 0 4px">Invoice ' . h($i['invoice_no']) . '</h2>'
        . '<p style="margin:0;color:#6b7280">Issued ' . fmt_date($i['issue_date']) . ($i['due_date'] ? ' · due ' . fmt_date($i['due_date']) : '') . '</p>'
        . doc_table(['Description', 'Quantity', 'Rate', 'Amount'], $rows, [1, 2, 3]) . totals_block($t)
        . ($co['bank_details'] ? '<p style="margin-top:16px;font-size:12.5px"><b>Payment details</b><br>' . nl2br(h($co['bank_details'])) . '</p>' : '')
        . ($co['company_tax_id'] ? '<p style="font-size:12px;color:#6b7280">Tax / VAT ID: ' . h($co['company_tax_id']) . '</p>' : '');
}

function po_number(array $t, array $p): string { return 'PO-' . $p['project_no'] . '-' . $t['id']; }

function po_doc_html(array $t): string
{
    $p = q('SELECT * FROM projects WHERE id = ?', [$t['project_id']])->fetch();
    $v = $t['vendor_id'] ? q('SELECT * FROM vendors WHERE id = ?', [$t['vendor_id']])->fetch() : null;
    $cur = ($v['currency'] ?? '') ?: cfg('currency', 'USD');
    $lines = q("SELECT * FROM task_services WHERE task_id = ? AND kind = 'vendor' ORDER BY position", [$t['id']])->fetchAll();
    $rows = array_map(fn($l) => [trim(($l['source_lang'] ? $l['source_lang'] . ' → ' . $l['target_lang'] . ' · ' : '') . $l['service']), fmt_num($l['volume']) . ' ' . $l['unit'], fmt_num($l['rate']), fmt_money($l['cost'], $cur)], $lines);
    $total = array_sum(array_map(fn($l) => (float) $l['cost'], $lines));
    $due = $t['due_date'] ? fmt_date($t['due_date']) . ($t['due_time'] ? ' ' . substr($t['due_time'], 0, 5) : '') . ($p['time_zone'] ? ' (' . $p['time_zone'] . ')' : '') : 'To be agreed';
    $co = settings_all();
    return '<h2 style="margin:0 0 4px">Purchase order ' . h(po_number($t, $p)) . '</h2>'
        . '<p style="margin:0;color:#6b7280">' . h(trim(($t['task_type'] ?: 'Task') . ($t['title'] ? ' · ' . $t['title'] : ''))) . ' · Project #' . h((string) $p['project_no']) . '</p>'
        . '<p style="margin:10px 0 0"><b>Vendor:</b> ' . h($v['name'] ?? $t['assignee_name'] ?? '') . '<br><b>Language pair:</b> ' . h($t['source_lang'] ? $t['source_lang'] . ' → ' . $t['target_lang'] : '—')
        . '<br><b>Deadline:</b> ' . h($due) . '</p>'
        . ($rows ? doc_table(['Service', 'Volume', 'Rate', 'Amount'], $rows, [1, 2, 3]) . totals_block([['PO total', fmt_money($total, $cur), true]]) : '<p>Rates to be confirmed.</p>')
        . ($t['instructions'] ? '<p style="margin-top:14px"><b>Instructions</b><br>' . nl2br(h($t['instructions'])) . '</p>' : '')
        . '<p style="margin-top:14px;font-size:12.5px;color:#374151">Please quote ' . h(po_number($t, $p)) . ' on your invoice to ' . h($co['company_legal_name']) . '.</p>';
}

/** What an email is about: record, default recipients, subject, intro, the record's links and attachable files. */
function mail_context(string $kind, int $id): array
{
    $u = current_user();
    $first = fn(string $name) => trim(explode(' ', trim($name))[0] ?? '');
    switch ($kind) {
        case 'quote':
            $qt = visible_quote($id, true);
            $c = q('SELECT * FROM clients WHERE id = ?', [$qt['client_id']])->fetch();
            $ct = $qt['contact_id'] ? q('SELECT * FROM client_contacts WHERE id = ?', [$qt['contact_id']])->fetch() : null;
            $to = $ct['email'] ?? $c['email'] ?? '';
            return ['to' => $to, 'subject' => "Quote {$qt['quote_no']}: {$qt['title']}",
                'intro' => 'Dear ' . ($ct ? $first($ct['name']) : $c['name']) . ",\n\nPlease find our quote {$qt['quote_no']} below. Let me know if you have any questions.\n\nBest regards,\n{$u['name']}",
                'doc' => fn() => quote_doc_html($qt), 'links' => ['client_id' => $qt['client_id'], 'quote_id' => $id],
                'files' => ['client' => (int) $qt['client_id']], 'record' => $qt, 'label' => 'Quote ' . $qt['quote_no']];
        case 'invoice':
            $i = visible_invoice($id, true);
            if ($i['kind'] !== 'client') json_fail('Vendor invoices are not emailed from the CRM.', 422);
            $c = q('SELECT * FROM clients WHERE id = ?', [$i['client_id']])->fetch();
            $ct = q('SELECT * FROM client_contacts WHERE client_id = ? ORDER BY is_primary DESC, id LIMIT 1', [$i['client_id']])->fetch();
            return ['to' => $c['email'] ?: ($ct['email'] ?? ''), 'subject' => "Invoice {$i['invoice_no']}",
                'intro' => "Dear " . ($ct ? $first($ct['name']) : $c['name']) . ",\n\nPlease find invoice {$i['invoice_no']} below" . ($i['due_date'] ? ', due on ' . fmt_date($i['due_date']) : '') . ".\n\nThank you,\n{$u['name']}",
                'doc' => fn() => invoice_doc_html($i), 'links' => ['client_id' => $i['client_id'], 'invoice_id' => $id],
                'files' => ['client' => (int) $i['client_id']], 'record' => $i, 'label' => 'Invoice ' . $i['invoice_no']];
        case 'po':
            $t = visible_task($id);
            if (!can_edit_task_project($t) && !is_task_helper($t)) json_fail('Task not found.', 404);
            $p = q('SELECT * FROM projects WHERE id = ?', [$t['project_id']])->fetch();
            $v = $t['vendor_id'] ? q('SELECT * FROM vendors WHERE id = ?', [$t['vendor_id']])->fetch() : null;
            if (!$v) json_fail('Choose a vendor for this task first.', 422);
            return ['to' => $v['email'] ?? '', 'subject' => 'Purchase order ' . po_number($t, $p) . ($t['source_lang'] ? " · {$t['source_lang']} → {$t['target_lang']}" : ''),
                'intro' => 'Dear ' . $first($v['name']) . ",\n\nPlease find the purchase order for this job below. Reply to confirm, and send the delivery by the deadline.\n\nThank you,\n{$u['name']}",
                'doc' => fn() => po_doc_html($t), 'links' => ['client_id' => $p['client_id'], 'project_id' => $p['id'], 'task_id' => $id, 'vendor_id' => $v['id']],
                'files' => ['task' => $id, 'project' => (int) $p['id']], 'record' => $t, 'label' => po_number($t, $p)];
        case 'client':
            $c = visible_client($id, false);
            return ['to' => $c['email'] ?? '', 'subject' => '', 'intro' => "Dear {$c['name']},\n\n\n\nBest regards,\n{$u['name']}", 'doc' => fn() => '',
                'links' => ['client_id' => $id], 'files' => ['client' => $id], 'record' => $c, 'label' => $c['name']];
        case 'vendor':
            $v = q('SELECT * FROM vendors WHERE id = ?', [$id])->fetch() ?: json_fail('Vendor not found.', 404);
            return ['to' => $v['email'] ?? '', 'subject' => '', 'intro' => 'Dear ' . $first($v['name']) . ",\n\n\n\nBest regards,\n{$u['name']}", 'doc' => fn() => '',
                'links' => ['vendor_id' => $id], 'files' => ['vendor' => $id], 'record' => $v, 'label' => $v['name']];
    }
    json_fail('Unknown email type.', 422);
}

function mail_files(array $where): array
{
    $out = [];
    foreach ($where as $t => $id) {
        $sql = $t === 'project'
            ? 'SELECT id, title, file_name, size, doc_type FROM documents WHERE project_id = ? ORDER BY created_at DESC'
            : "SELECT id, title, file_name, size, doc_type FROM documents WHERE {$t}_id = ? ORDER BY created_at DESC";
        foreach (q($sql, [$id])->fetchAll() as $r) $out[$r['id']] = $r;
    }
    return array_values($out);
}

function email_draft(): void
{
    $u = require_login();
    $kind = (string) ($_GET['kind'] ?? '');
    $id = (int) ($_GET['id'] ?? 0);
    $c = mail_context($kind, $id);
    $contacts = [];
    if (!empty($c['links']['client_id']) && $kind !== 'po') {
        $contacts = q('SELECT name, email FROM client_contacts WHERE client_id = ? AND email IS NOT NULL AND email <> "" ORDER BY is_primary DESC, name', [$c['links']['client_id']])->fetchAll();
    }
    json_out(['to' => $c['to'], 'subject' => $c['subject'], 'message' => $c['intro'], 'has_document' => $c['doc']() !== '',
              'files' => mail_files($c['files']), 'contacts' => $contacts, 'ready' => email_ready(),
              'from' => email_ready() ? sender_for($u)['from'] : null, 'label' => $c['label']]);
}

function addr_list($v, string $label, bool $required): array
{
    $list = is_array($v) ? $v : preg_split('/[\s,;]+/', (string) $v);
    $list = array_values(array_unique(array_filter(array_map('trim', $list))));
    foreach ($list as $a) if (!filter_var($a, FILTER_VALIDATE_EMAIL)) json_fail("$label: “" . mb_substr($a, 0, 80) . '” is not a valid email address.', 422);
    if ($required && !$list) json_fail("$label: add at least one email address.", 422);
    if (count($list) > 20) json_fail("$label: at most 20 addresses.", 422);
    return $list;
}

function email_send(): void
{
    $u = require_login();
    $in = body();
    $kind = (string) ($in['kind'] ?? '');
    $id = (int) ($in['id'] ?? 0);
    $c = mail_context($kind, $id);
    $to = addr_list($in['to'] ?? '', 'To', true);
    $cc = addr_list($in['cc'] ?? '', 'Cc', false);
    $subject = str_field($in, 'subject', 'Subject', true, 200);
    $message = str_field($in, 'message', 'Message', false, 20000) ?? '';
    $withDoc = !array_key_exists('include_document', $in) || $in['include_document'];
    $allowed = array_column(mail_files($c['files']), null, 'id');
    $att = [];
    $total = 0;
    foreach ((array) ($in['attach'] ?? []) as $docId) {
        $docId = (int) $docId;
        if (!isset($allowed[$docId])) json_fail('One of the attachments is not available for this email.', 422);
        $d = q('SELECT * FROM documents WHERE id = ?', [$docId])->fetch();
        try { $data = storage_read($d['storage'], $d['storage_key']); } catch (Throwable $e) { json_fail('Could not read “' . $d['file_name'] . '”: ' . $e->getMessage(), 422); }
        $total += strlen($data);
        if ($total > 25 * 1048576) json_fail('Attachments add up to more than 25 MB. Send fewer files, or share a link instead.', 422);
        $att[] = ['name' => $d['file_name'], 'mime' => $d['mime'], 'data' => $data];
    }
    $s = sender_for($u);
    $bcc = conn('email_bcc_sender', '1') === '1' && !in_array(strtolower($u['email']), array_map('strtolower', [...$to, ...$cc]), true) ? [$u['email']] : [];
    $html = mail_wrap($message, $withDoc ? $c['doc']() : '');
    $log = ['to_addr' => mb_substr(implode(', ', $to), 0, 1000), 'cc_addr' => $cc ? mb_substr(implode(', ', $cc), 0, 1000) : null, 'from_addr' => $s['from'],
            'subject' => $subject, 'kind' => $kind, 'attachments' => count($att), 'sent_by' => $u['id']]
         + array_intersect_key($c['links'], array_flip(['client_id', 'vendor_id', 'quote_id', 'invoice_id', 'project_id', 'task_id']));
    try {
        $msgId = ses_send($s + ['to' => $to, 'cc' => $cc, 'bcc' => $bcc, 'subject' => $subject, 'html' => $html, 'attachments' => $att]);
    } catch (Throwable $e) {
        $log += ['status' => 'failed', 'error' => mb_substr($e->getMessage(), 0, 500)];
        q('INSERT INTO emails (' . implode(', ', array_keys($log)) . ') VALUES (' . implode(', ', array_fill(0, count($log), '?')) . ')', array_values($log));
        json_fail($e->getMessage(), 422);
    }
    $log += ['status' => 'sent', 'message_id' => mb_substr($msgId, 0, 200)];
    q('INSERT INTO emails (' . implode(', ', array_keys($log)) . ') VALUES (' . implode(', ', array_fill(0, count($log), '?')) . ')', array_values($log));

    // Timeline entry, and what sending means for the record.
    $links = array_intersect_key($c['links'], array_flip(['client_id', 'vendor_id', 'quote_id', 'project_id', 'invoice_id']));
    q('INSERT INTO activities (' . implode(', ', array_keys($links)) . ', kind, subject, body, created_by, done_at) VALUES (' . implode(', ', array_fill(0, count($links), '?')) . ', "email", ?, ?, ?, NOW())',
      [...array_values($links), mb_substr("Emailed {$c['label']} to " . implode(', ', $to), 0, 200), mb_substr($subject . ($att ? ' (' . count($att) . ' attachment' . (count($att) === 1 ? '' : 's') . ')' : ''), 0, 500), $u['id']]);
    if ($kind === 'quote' && $c['record']['status'] === 'draft') quote_set_status($c['record'], 'sent');
    if ($kind === 'po') q('UPDATE project_tasks SET po_sent_at = NOW() WHERE id = ?', [$id]);
    json_out(['ok' => true, 'message_id' => $msgId]);
}

function emails_list(): void
{
    $u = require_login();
    $where = []; $args = [];
    foreach (['quote', 'invoice', 'task', 'project', 'client', 'vendor'] as $t) {
        if (!empty($_GET[$t]) && ctype_digit((string) $_GET[$t])) { $where[] = "e.{$t}_id = ?"; $args[] = (int) $_GET[$t]; }
    }
    if (!$where && !can('settings')) { $where[] = 'e.sent_by = ?'; $args[] = $u['id']; }
    // Records: check access to the first filter given.
    if (!empty($_GET['quote'])) visible_quote((int) $_GET['quote']);
    if (!empty($_GET['invoice'])) visible_invoice((int) $_GET['invoice']);
    if (!empty($_GET['task'])) visible_task((int) $_GET['task'], true);
    if (!empty($_GET['project'])) visible_project((int) $_GET['project'], false);
    if (!empty($_GET['client'])) visible_client((int) $_GET['client']);
    $rows = q('SELECT e.*, u.name AS sent_by_name FROM emails e LEFT JOIN users u ON u.id = e.sent_by'
              . ($where ? ' WHERE ' . implode(' AND ', $where) : '') . ' ORDER BY e.created_at DESC LIMIT 300', $args)->fetchAll();
    json_out($rows);
}

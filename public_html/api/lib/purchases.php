<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

function purchase_fields(array $in, bool $partial): array
{
    $map = [
        'description'   => fn() => str_field($in, 'description', 'Description', true, 255),
        'amount'        => fn() => money_field($in, 'amount', 'Amount'),
        'purchase_date' => fn() => date_field($in, 'purchase_date', 'Date', true),
        'invoice_no'    => fn() => str_field($in, 'invoice_no', 'Invoice number', false, 60),
    ];
    $out = [];
    foreach ($map as $k => $f) if (!$partial || array_key_exists($k, $in)) $out[$k] = $f();
    return $out;
}

function visible_purchase(int $id): array
{
    $p = q('SELECT * FROM purchases WHERE id = ?', [$id])->fetch();
    if (!$p) json_fail('Purchase not found.', 404);
    visible_client((int) $p['client_id'], true);
    return $p;
}

function purchases_create(): void
{
    $u = require_login();
    $in = body();
    $clientId = (int) ($in['client_id'] ?? 0);
    visible_client($clientId, true);
    $f = purchase_fields($in, false);
    q('INSERT INTO purchases (client_id, description, amount, purchase_date, invoice_no, created_by) VALUES (?, ?, ?, ?, ?, ?)',
        [$clientId, $f['description'], $f['amount'], $f['purchase_date'], $f['invoice_no'], $u['id']]);
    json_out(['id' => (int) db()->lastInsertId()], 201);
}

function purchases_update(int $id): void
{
    require_login();
    visible_purchase($id);
    $f = purchase_fields(body(), true);
    if (!$f) json_out(['ok' => true]);
    $sets = implode(', ', array_map(fn($k) => "$k = ?", array_keys($f)));
    q("UPDATE purchases SET $sets WHERE id = ?", [...array_values($f), $id]);
    json_out(['ok' => true]);
}

function purchases_delete(int $id): void
{
    require_login();
    visible_purchase($id);
    q('DELETE FROM purchases WHERE id = ?', [$id]);
    json_out(['ok' => true]);
}

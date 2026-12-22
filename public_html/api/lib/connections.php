<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/*
 * Connections to outside services: Amazon SES for email, and file storage
 * (this server's disk, Amazon S3, or any S3-compatible service such as Cloudflare R2).
 *
 * Settings are saved in the database by an admin from Settings -> Connections.
 * Secret keys are encrypted with a key kept in a private file next to crm-config.php,
 * and are never sent back to the browser. Any value can instead be set in
 * crm-config.php (for example 'ses_secret_access_key' => '...'); the file wins.
 */

const CONN_KEYS = [
    // email (Amazon SES)
    'ses_region', 'ses_access_key_id', 'ses_secret_access_key', 'ses_endpoint',
    'email_from', 'email_from_name', 'email_send_as_user', 'email_bcc_sender', 'email_signature',
    // file storage
    'storage_driver', 's3_bucket', 's3_region', 's3_endpoint', 's3_access_key_id', 's3_secret_access_key', 's3_prefix', 'upload_max_mb',
    // vendor portal; the site's address for links in emails
    'portal_days', 'site_url',
];
const CONN_SECRETS = ['ses_secret_access_key', 's3_secret_access_key'];

/* ---------- Encryption of saved secrets ---------- */

function crm_secret_key(): string
{
    static $key = null;
    if ($key !== null) return $key;
    $cfgKey = cfg('secret_key');
    if (is_string($cfgKey) && strlen($cfgKey) >= 32) return $key = hash('sha256', $cfgKey, true);
    // A .php file, so a web server never shows it even if it sits in a public folder.
    $dir = dirname(find_config() ?? (dirname(__DIR__, 3) . '/crm-config.php'));
    $file = $dir . '/crm-secret-key.php';
    if (is_file($file)) {
        $k = include $file;
        if (is_string($k) && strlen($k) === 64) return $key = hex2bin($k);
    }
    $hex = bin2hex(random_bytes(32));
    if (@file_put_contents($file, "<?php\n// Encrypts saved connection keys. Keep this file private and back it up with crm-config.php.\nreturn '$hex';\n", LOCK_EX) === false) {
        json_fail('The CRM could not save its encryption key next to crm-config.php. Make that folder writable, or add the keys to crm-config.php instead.', 500);
    }
    @chmod($file, 0600);
    return $key = hex2bin($hex);
}

function seal(string $plain): string
{
    $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);
    return 'v1:' . base64_encode($nonce . sodium_crypto_secretbox($plain, $nonce, crm_secret_key()));
}

function unseal(string $box): ?string
{
    if (!str_starts_with($box, 'v1:')) return null;
    $raw = base64_decode(substr($box, 3), true);
    if ($raw === false || strlen($raw) < SODIUM_CRYPTO_SECRETBOX_NONCEBYTES) return null;
    $out = sodium_crypto_secretbox_open(substr($raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), substr($raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), crm_secret_key());
    return $out === false ? null : $out;
}

/* ---------- Reading connection settings ---------- */

/** A connection setting: crm-config.php first, then the database. Secrets come back decrypted. */
function conn(string $k, string $default = ''): string
{
    static $db = null;
    $c = cfg($k);
    if ($c !== null && $c !== '') return (string) $c;
    if ($db === null) {
        $db = [];
        $marks = implode(',', array_fill(0, count(CONN_KEYS), '?'));
        foreach (q("SELECT k, v FROM settings WHERE k IN ($marks)", CONN_KEYS)->fetchAll() as $r) $db[$r['k']] = (string) $r['v'];
    }
    $v = $db[$k] ?? '';
    if (in_array($k, CONN_SECRETS, true) && $v !== '') $v = unseal($v) ?? '';
    return $v !== '' ? $v : $default;
}

function email_ready(): bool
{
    return conn('ses_region') !== '' && conn('ses_access_key_id') !== '' && conn('ses_secret_access_key') !== '' && conn('email_from') !== '';
}

function connections_get(): void
{
    require_perm('settings');
    $out = [];
    foreach (CONN_KEYS as $k) {
        $fromCfg = cfg($k) !== null && cfg($k) !== '';
        if (in_array($k, CONN_SECRETS, true)) {
            $v = conn($k);
            $out[$k] = $v === '' ? '' : '••••' . substr($v, -4);
        } else {
            $out[$k] = conn($k);
        }
        if ($fromCfg) $out['locked'][] = $k;
    }
    $out['locked'] ??= [];
    $out['email_ready'] = email_ready();
    $out['local_dir'] = local_files_dir(false);
    $out['local_dir_ok'] = is_dir($out['local_dir']) ? is_writable($out['local_dir']) : is_writable(dirname($out['local_dir']));
    $out['php_upload_mb'] = php_upload_limit_mb();
    json_out($out);
}

function connections_update(): void
{
    require_perm('settings');
    $in = body();
    foreach (CONN_KEYS as $k) {
        if (!array_key_exists($k, $in)) continue;
        $v = trim((string) $in[$k]);
        if (in_array($k, CONN_SECRETS, true)) {
            if ($v === '' || str_starts_with($v, '••••')) { if (empty($in['clear_' . $k])) continue; $v = ''; }
            if ($v !== '') $v = seal($v);
        }
        if (mb_strlen($v) > 2000) json_fail('One of the values is too long.', 422);
        if (in_array($k, ['ses_region', 's3_region'], true) && $v !== '' && !preg_match('/^[a-z]{2}(-[a-z]+)+-\d$/', $v)) json_fail('Region looks wrong. Use the code, for example eu-west-1.', 422);
        if (in_array($k, ['ses_endpoint', 's3_endpoint'], true) && $v !== '' && !preg_match('~^https?://[^\s/]+(:\d+)?/?$~', $v)) json_fail('The endpoint must be an address like https://example.r2.cloudflarestorage.com', 422);
        if ($k === 'email_from' && $v !== '' && !filter_var($v, FILTER_VALIDATE_EMAIL)) json_fail('The From address is not a valid email.', 422);
        if ($k === 'storage_driver' && !in_array($v, ['local', 's3'], true)) json_fail('Choose where files are stored.', 422);
        if ($k === 's3_bucket' && $v !== '' && !preg_match('/^[a-z0-9][a-z0-9.\-]{1,61}[a-z0-9]$/', $v)) json_fail('Bucket name looks wrong (lowercase letters, numbers, dots and dashes).', 422);
        if ($k === 'upload_max_mb' && $v !== '' && (!ctype_digit($v) || (int) $v < 1 || (int) $v > 200)) json_fail('Largest upload must be 1 to 200 MB.', 422);
        if ($k === 'portal_days' && $v !== '' && (!ctype_digit($v) || (int) $v < 1 || (int) $v > 365)) json_fail('Portal links must last 1 to 365 days.', 422);
        if ($k === 's3_prefix') $v = trim($v, '/');
        if ($k === 'site_url') { $v = rtrim($v, '/'); if ($v !== '' && !preg_match('~^https?://[^\s/?#]+(/[^\s?#]*)?$~', $v)) json_fail('The site address must look like https://crm.yourcompany.com', 422); }
        q('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$k, $v]);
        $changed[] = $k . (in_array($k, CONN_SECRETS, true) ? ($v === '' ? ' (cleared)' : ' (new key saved)') : '');
    }
    if (!empty($changed)) audit('settings', 'Changed connection settings', implode(', ', $changed));
    json_out(['ok' => true]);
}

/* ---------- Amazon request signing (Signature Version 4) ---------- */

function aws_uri_encode(string $s, bool $slash = true): string
{
    $e = rawurlencode($s);
    return $slash ? $e : str_replace('%2F', '/', $e);
}

/**
 * Sign a request. Returns the headers to send (with Authorization).
 * $path must already be URI-encoded; $query is an array of name => value.
 */
function aws_sign(string $method, string $host, string $path, array $query, array $headers, string $payloadHash,
                  string $region, string $service, string $keyId, string $secret, ?string $amzDate = null): array
{
    $amzDate ??= gmdate('Ymd\THis\Z');
    $day = substr($amzDate, 0, 8);
    $headers['host'] = $host;
    $headers['x-amz-date'] = $amzDate;
    if ($service === 's3') $headers['x-amz-content-sha256'] = $payloadHash;
    $h = [];
    foreach ($headers as $k => $v) $h[strtolower($k)] = trim(preg_replace('/\s+/', ' ', (string) $v));
    ksort($h);
    $canonHeaders = '';
    foreach ($h as $k => $v) $canonHeaders .= "$k:$v\n";
    $signed = implode(';', array_keys($h));
    ksort($query);
    $qs = [];
    foreach ($query as $k => $v) $qs[] = aws_uri_encode((string) $k) . '=' . aws_uri_encode((string) $v);
    $canon = implode("\n", [$method, $path, implode('&', $qs), $canonHeaders, $signed, $payloadHash]);
    $scope = "$day/$region/$service/aws4_request";
    $toSign = "AWS4-HMAC-SHA256\n$amzDate\n$scope\n" . hash('sha256', $canon);
    $k = hash_hmac('sha256', $day, 'AWS4' . $secret, true);
    $k = hash_hmac('sha256', $region, $k, true);
    $k = hash_hmac('sha256', $service, $k, true);
    $k = hash_hmac('sha256', 'aws4_request', $k, true);
    $sig = hash_hmac('sha256', $toSign, $k);
    $headers['Authorization'] = "AWS4-HMAC-SHA256 Credential=$keyId/$scope, SignedHeaders=$signed, Signature=$sig";
    return $headers;
}

/** @return array{0:int,1:string} status and body */
function http_call(string $method, string $url, array $headers, string $body = ''): array
{
    $ch = curl_init($url);
    $hl = [];
    foreach ($headers as $k => $v) if (strtolower($k) !== 'host') $hl[] = "$k: $v";
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_HTTPHEADER => $hl,
        CURLOPT_CONNECTTIMEOUT => 10, CURLOPT_TIMEOUT => 60,
    ]);
    if ($body !== '' || in_array($method, ['POST', 'PUT'], true)) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    $res = curl_exec($ch);
    if ($res === false) {
        $err = curl_error($ch);
        curl_close($ch);
        throw new RuntimeException('Could not connect: ' . $err);
    }
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    return [$code, (string) $res];
}

/** A short, readable error from an AWS reply (JSON or XML). */
function aws_error(int $code, string $body): string
{
    $msg = '';
    $j = json_decode($body, true);
    if (is_array($j)) $msg = $j['message'] ?? $j['Message'] ?? '';
    if ($msg === '' && preg_match('~<Message>(.*?)</Message>~s', $body, $m)) $msg = html_entity_decode($m[1]);
    if ($msg === '' && preg_match('~<Code>(.*?)</Code>~s', $body, $m)) $msg = $m[1];
    return "Amazon replied $code" . ($msg !== '' ? ': ' . mb_substr($msg, 0, 300) : '.');
}

/* ---------- Email through Amazon SES ---------- */

function mime_header(string $s): string
{
    return preg_match('/[^\x20-\x7e]/', $s) ? '=?UTF-8?B?' . base64_encode($s) . '?=' : $s;
}

function mime_addr(string $email, string $name = ''): string
{
    $name = trim(str_replace(['"', "\r", "\n"], '', $name));
    return $name === '' ? $email : (preg_match('/[^\x20-\x7e]/', $name) ? mime_header($name) : '"' . $name . '"') . " <$email>";
}

/**
 * Send an email. $m: to[], cc[], bcc[], subject, html, text, reply_to, from, from_name,
 * attachments: [{name, mime, data}]. Returns the SES message id; throws on failure.
 */
function ses_send(array $m): string
{
    if (!email_ready()) throw new RuntimeException('Email sending is not set up. An admin can connect Amazon SES in Settings → Connections.');
    foreach (['to', 'cc', 'bcc'] as $k) $m[$k] = array_values(array_unique(array_filter($m[$k] ?? [])));
    $b = bin2hex(random_bytes(12));
    $alt = 'alt' . $b; $mix = 'mix' . $b;
    $text = $m['text'] ?? trim(html_entity_decode(strip_tags(preg_replace('~<(br|/p|/tr|/h\d|/li)[^>]*>~i', "\n", $m['html']))));
    $hdr = [
        'From: ' . mime_addr($m['from'], $m['from_name'] ?? ''),
        'To: ' . implode(', ', $m['to']),
    ];
    if ($m['cc']) $hdr[] = 'Cc: ' . implode(', ', $m['cc']);
    if (!empty($m['reply_to'])) $hdr[] = 'Reply-To: ' . $m['reply_to'];
    $hdr[] = 'Subject: ' . mime_header($m['subject']);
    $hdr[] = 'MIME-Version: 1.0';
    $altPart = "Content-Type: multipart/alternative; boundary=\"$alt\"\r\n\r\n"
        . "--$alt\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($text))
        . "--$alt\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($m['html']))
        . "--$alt--\r\n";
    if (!empty($m['attachments'])) {
        $raw = implode("\r\n", $hdr) . "\r\nContent-Type: multipart/mixed; boundary=\"$mix\"\r\n\r\n--$mix\r\n" . $altPart;
        foreach ($m['attachments'] as $a) {
            $fn = str_replace(['"', "\r", "\n"], '', $a['name']);
            $raw .= "--$mix\r\nContent-Type: {$a['mime']}; name=\"" . mime_header($fn) . "\"\r\nContent-Transfer-Encoding: base64\r\n"
                  . "Content-Disposition: attachment; filename=\"" . mime_header($fn) . "\"\r\n\r\n" . chunk_split(base64_encode($a['data']));
        }
        $raw .= "--$mix--\r\n";
    } else {
        $raw = implode("\r\n", $hdr) . "\r\n" . $altPart;
    }
    if (strlen($raw) > 38 * 1024 * 1024) throw new RuntimeException('The email is too large to send (attachments over about 28 MB).');

    $region = conn('ses_region');
    $endpoint = rtrim(conn('ses_endpoint', "https://email.$region.amazonaws.com"), '/');
    $host = parse_url($endpoint, PHP_URL_HOST) . (parse_url($endpoint, PHP_URL_PORT) ? ':' . parse_url($endpoint, PHP_URL_PORT) : '');
    $path = '/v2/email/outbound-emails';
    $payload = json_encode([
        'FromEmailAddress' => mime_addr($m['from'], $m['from_name'] ?? ''),
        'Destination' => array_filter(['ToAddresses' => $m['to'], 'CcAddresses' => $m['cc'], 'BccAddresses' => $m['bcc']]),
        'Content' => ['Raw' => ['Data' => base64_encode($raw)]],
    ], JSON_UNESCAPED_SLASHES);
    $headers = aws_sign('POST', $host, $path, [], ['content-type' => 'application/json'], hash('sha256', $payload),
                        $region, 'ses', conn('ses_access_key_id'), conn('ses_secret_access_key'));
    [$code, $res] = http_call('POST', $endpoint . $path, $headers, $payload);
    if ($code < 200 || $code >= 300) throw new RuntimeException(aws_error($code, $res));
    return (string) (json_decode($res, true)['MessageId'] ?? '');
}

/** The From address for the signed-in user: their own address when it is on the verified domain, else the company one. */
function sender_for(array $u): array
{
    $from = conn('email_from');
    $domain = strtolower(substr(strrchr($from, '@') ?: '', 1));
    $mine = strtolower((string) $u['email']);
    if (conn('email_send_as_user', '1') === '1' && $domain !== '' && str_ends_with($mine, '@' . $domain)) {
        return ['from' => $u['email'], 'from_name' => $u['name'], 'reply_to' => $u['email']];
    }
    return ['from' => $from, 'from_name' => conn('email_from_name', (string) cfg('company_name', '')), 'reply_to' => $u['email']];
}

function connections_test_email(): void
{
    $u = require_perm('settings');
    $in = body();
    $to = email_field($in, 'to', 'Send to', true);
    $s = sender_for($u);
    try {
        $id = ses_send($s + ['to' => [$to], 'subject' => 'CRM test email',
            'html' => '<p>This is a test from your CRM. Email sending through Amazon SES works.</p><p>Sent by ' . htmlspecialchars($u['name']) . '.</p>']);
    } catch (Throwable $e) {
        json_fail($e->getMessage(), 422);
    }
    json_out(['ok' => true, 'message_id' => $id, 'from' => $s['from']]);
}

/* ---------- File storage ---------- */

function php_upload_limit_mb(): int
{
    $toMb = function (string $v): int {
        $n = (int) $v; $u = strtolower(substr(trim($v), -1));
        return match ($u) { 'g' => $n * 1024, 'k' => max(1, intdiv($n, 1024)), 'm' => $n, default => max(1, intdiv($n, 1048576)) };
    };
    return min($toMb((string) ini_get('upload_max_filesize')), $toMb((string) ini_get('post_max_size')));
}

/** Private folder for uploads on this server: next to crm-config.php, outside the public folder. */
function local_files_dir(bool $create = true): string
{
    $dir = cfg('files_dir') ?: dirname(find_config() ?? (dirname(__DIR__, 3) . '/crm-config.php')) . '/crm-files';
    if (str_starts_with(realpath(dirname($dir)) ?: '', realpath(dirname(__DIR__, 2)) ?: '/nonexistent')) {
        // Never inside the public web folder: fall back to one level above it.
        $dir = dirname(__DIR__, 3) . '/crm-files';
    }
    if ($create && !is_dir($dir)) {
        if (!@mkdir($dir, 0700, true)) throw new RuntimeException('The CRM cannot create its files folder on this server. Connect Amazon S3 or Cloudflare R2 in Settings → Connections, or make the folder above the site writable.');
    }
    return $dir;
}

function s3_target(string $key): array
{
    $bucket = conn('s3_bucket');
    $region = conn('s3_region', 'us-east-1');
    if ($bucket === '' || conn('s3_access_key_id') === '' || conn('s3_secret_access_key') === '') throw new RuntimeException('S3 storage is not fully set up (bucket and keys).');
    $ep = conn('s3_endpoint');
    $objPath = '/' . aws_uri_encode($key, false);
    if ($ep !== '') {                                   // custom endpoint (R2 and others): path-style
        $base = rtrim($ep, '/');
        $host = parse_url($base, PHP_URL_HOST) . (parse_url($base, PHP_URL_PORT) ? ':' . parse_url($base, PHP_URL_PORT) : '');
        $path = '/' . $bucket . $objPath;
        return [$base . $path, $host, $path, $region === '' ? 'auto' : $region];
    }
    $host = "$bucket.s3.$region.amazonaws.com";
    return ["https://$host$objPath", $host, $objPath, $region];
}

function s3_request(string $method, string $key, string $body = '', array $extra = []): string
{
    [$url, $host, $path, $region] = s3_target($key);
    $headers = aws_sign($method, $host, $path, [], $extra, hash('sha256', $body), $region, 's3', conn('s3_access_key_id'), conn('s3_secret_access_key'));
    [$code, $res] = http_call($method, $url, $headers, $body);
    if ($code < 200 || $code >= 300) throw new RuntimeException(aws_error($code, $res));
    return $res;
}

/** A link to download straight from S3, valid for a few minutes. */
function s3_presign(string $key, string $fileName, string $mime, int $seconds = 300): string
{
    [$url, $host, $path, $region] = s3_target($key);
    $amzDate = gmdate('Ymd\THis\Z');
    $scope = substr($amzDate, 0, 8) . "/$region/s3/aws4_request";
    $q = [
        'X-Amz-Algorithm' => 'AWS4-HMAC-SHA256', 'X-Amz-Credential' => conn('s3_access_key_id') . '/' . $scope,
        'X-Amz-Date' => $amzDate, 'X-Amz-Expires' => (string) $seconds, 'X-Amz-SignedHeaders' => 'host',
        'response-content-disposition' => 'attachment; filename="' . str_replace('"', '', $fileName) . '"; filename*=UTF-8\'\'' . rawurlencode($fileName),
        'response-content-type' => $mime,
    ];
    ksort($q);
    $qs = [];
    foreach ($q as $k => $v) $qs[] = aws_uri_encode($k) . '=' . aws_uri_encode($v);
    $canon = implode("\n", ['GET', $path, implode('&', $qs), "host:$host\n", 'host', 'UNSIGNED-PAYLOAD']);
    $toSign = "AWS4-HMAC-SHA256\n$amzDate\n$scope\n" . hash('sha256', $canon);
    $k = hash_hmac('sha256', substr($amzDate, 0, 8), 'AWS4' . conn('s3_secret_access_key'), true);
    foreach ([$region, 's3', 'aws4_request'] as $part) $k = hash_hmac('sha256', $part, $k, true);
    return $url . '?' . implode('&', $qs) . '&X-Amz-Signature=' . hash_hmac('sha256', $toSign, $k);
}

/** Store bytes; returns [storage, key]. */
function storage_put(string $data, string $mime): array
{
    $key = date('Y/m/') . bin2hex(random_bytes(16));
    if (conn('storage_driver', 'local') === 's3') {
        $prefix = conn('s3_prefix');
        $full = ($prefix !== '' ? $prefix . '/' : '') . $key;
        s3_request('PUT', $full, $data, ['content-type' => $mime]);
        return ['s3', $full];
    }
    $dir = local_files_dir() . '/' . dirname($key);
    if (!is_dir($dir) && !@mkdir($dir, 0700, true)) throw new RuntimeException('Could not create a folder for the file on this server.');
    if (@file_put_contents(local_files_dir() . '/' . $key, $data, LOCK_EX) === false) throw new RuntimeException('Could not save the file on this server.');
    return ['local', $key];
}

function storage_read(string $storage, string $key): string
{
    if ($storage === 's3') return s3_request('GET', $key);
    $f = local_files_dir(false) . '/' . $key;
    if (!preg_match('~^\d{4}/\d{2}/[0-9a-f]{32}$~', $key) || !is_file($f)) throw new RuntimeException('The file is missing from storage.');
    return (string) file_get_contents($f);
}

function storage_delete(string $storage, string $key): void
{
    try {
        if ($storage === 's3') { s3_request('DELETE', $key); return; }
        if (preg_match('~^\d{4}/\d{2}/[0-9a-f]{32}$~', $key)) @unlink(local_files_dir(false) . '/' . $key);
    } catch (Throwable $e) {
        error_log('[crm] could not delete stored file ' . $key . ': ' . $e->getMessage());
    }
}

function connections_test_storage(): void
{
    require_perm('settings');
    try {
        $data = 'CRM storage test ' . date('c');
        [$st, $key] = storage_put($data, 'text/plain');
        $back = storage_read($st, $key);
        storage_delete($st, $key);
        if ($back !== $data) throw new RuntimeException('The file came back different from what was saved.');
    } catch (Throwable $e) {
        json_fail($e->getMessage(), 422);
    }
    json_out(['ok' => true, 'storage' => $st]);
}

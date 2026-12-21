<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

/*
 * Documents: files uploaded on a client, project, task, vendor, case or expense, or
 * company documents for everyone. Files live in private storage (this server's disk
 * outside the public folder, or S3/R2); every download is checked against the record.
 */

const DOC_OWNERS = ['client', 'project', 'task', 'vendor', 'case', 'expense', 'employee'];
const DOC_SAFE_INLINE = ['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'];

/** Check access to the record a document hangs off. $write: may add or remove files there. */
function doc_owner_check(string $type, int $id, bool $write): void
{
    switch ($type) {
        case 'client':  visible_client($id, $write); return;
        case 'project': $p = visible_project($id, false);
                        if ($write && !works_on_project($p)) visible_project($id, true);
                        return;
        case 'task':    visible_task($id, true); return;
        case 'vendor':  require_login(); q('SELECT id FROM vendors WHERE id = ?', [$id])->fetch() ?: json_fail('Vendor not found.', 404); return;
        case 'case':    visible_case($id); return;
        case 'expense': visible_expense($id, $write); return;
        case 'employee': require_login(); require_employee($id, $write ? 'edit' : 'view'); return;
        case 'company': require_login(); if ($write && !has_flag('company_docs')) json_fail('Your role cannot change company documents.', 403); return;
    }
    json_fail('Unknown record.', 422);
}

function doc_owner_of(array $d): array
{
    if ((int) $d['is_company'] === 1) return ['company', 0];
    foreach (DOC_OWNERS as $t) if (!empty($d[$t . '_id'])) return [$t, (int) $d[$t . '_id']];
    return ['', 0];
}

const DOC_SELECT = 'SELECT d.id, d.client_id, d.project_id, d.task_id, d.vendor_id, d.case_id, d.expense_id, d.employee_id, d.is_company, d.doc_type, d.title,
                           d.file_name, d.mime, d.size, d.uploaded_by, d.uploaded_by_vendor, d.created_at, COALESCE(u.name, uv.name) AS uploaded_by_name,
                           t.task_type, t.title AS task_title, t.source_lang, t.target_lang
                      FROM documents d LEFT JOIN users u ON u.id = d.uploaded_by LEFT JOIN vendors uv ON uv.id = d.uploaded_by_vendor LEFT JOIN project_tasks t ON t.id = d.task_id';

function doc_row(array $d): array
{
    $me = current_user()['id'];
    $d['can_delete'] = in_scope(perm('documents', 'delete'), [$d['uploaded_by']]);
    $d['inline'] = in_array($d['mime'], DOC_SAFE_INLINE, true);
    return $d;
}

function documents_list(): void
{
    require_login();
    foreach (DOC_OWNERS as $t) {
        if (!empty($_GET[$t]) && ctype_digit((string) $_GET[$t])) {
            $id = (int) $_GET[$t];
            doc_owner_check($t, $id, false);
            if ($t === 'project') {
                // A project shows its own files and its tasks' files.
                $rows = q(DOC_SELECT . ' WHERE d.project_id = ? OR d.task_id IN (SELECT id FROM project_tasks WHERE project_id = ?) ORDER BY d.created_at DESC', [$id, $id])->fetchAll();
            } else {
                $rows = q(DOC_SELECT . " WHERE d.{$t}_id = ? ORDER BY d.created_at DESC", [$id])->fetchAll();
            }
            json_out(array_map('doc_row', $rows));
        }
    }
    if (!empty($_GET['company'])) json_out(array_map('doc_row', q(DOC_SELECT . ' WHERE d.is_company = 1 ORDER BY d.doc_type, d.title')->fetchAll()));
    json_fail('Say which record the documents belong to.', 422);
}

function upload_error(int $err): string
{
    return match ($err) {
        UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => 'The file is larger than this server accepts (' . php_upload_limit_mb() . ' MB). Ask your host to raise upload_max_filesize and post_max_size.',
        UPLOAD_ERR_PARTIAL => 'The upload was interrupted. Try again.',
        UPLOAD_ERR_NO_FILE => 'Choose a file to upload.',
        default => 'The server could not receive the file (error ' . $err . ').',
    };
}

/** Store an uploaded file ($_FILES entry) and return the new document id. */
function save_upload(array $file, array $links, ?string $title = null, ?string $docType = null): int
{
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) json_fail(upload_error((int) ($file['error'] ?? UPLOAD_ERR_NO_FILE)), 422);
    $max = (int) conn('upload_max_mb', '25');
    if ($file['size'] > $max * 1048576) json_fail("Files can be up to $max MB.", 422);
    if (!is_uploaded_file($file['tmp_name'])) json_fail('Upload failed.', 422);
    $name = trim(preg_replace('/[\x00-\x1f\/\\\\]+/', '_', (string) $file['name'])) ?: 'file';
    $name = mb_substr($name, 0, 200);
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']) ?: 'application/octet-stream';
    $data = (string) file_get_contents($file['tmp_name']);
    try { [$storage, $key] = storage_put($data, $mime); }
    catch (Throwable $e) { json_fail($e->getMessage(), 422); }
    $f = $links + ['title' => mb_substr($title ?: preg_replace('/\.[^.]{1,8}$/', '', $name), 0, 200), 'doc_type' => $docType,
                   'file_name' => $name, 'mime' => mb_substr($mime, 0, 120), 'size' => (int) $file['size'],
                   'storage' => $storage, 'storage_key' => $key, 'uploaded_by' => current_user()['id'] ?? null];
    q('INSERT INTO documents (' . implode(', ', array_keys($f)) . ') VALUES (' . implode(', ', array_fill(0, count($f), '?')) . ')', array_values($f));
    return (int) db()->lastInsertId();
}

function documents_create(): void
{
    require_login();
    $type = (string) ($_POST['owner'] ?? '');
    $id = (int) ($_POST['owner_id'] ?? 0);
    if (!in_array($type, [...DOC_OWNERS, 'company'], true)) json_fail('Say which record the file belongs to.', 422);
    // Receipts on your own expense are always allowed; other uploads need the role's Documents "create" right.
    if ($type !== 'expense' && $type !== 'company' && !perm('documents', 'create')) json_fail('Your role cannot upload files.', 403);
    doc_owner_check($type, $id, true);
    $links = $type === 'company' ? ['is_company' => 1] : [$type . '_id' => $id];
    $title = trim((string) ($_POST['title'] ?? '')) ?: null;
    $docType = trim((string) ($_POST['doc_type'] ?? '')) ?: null;
    if ($docType !== null) $docType = mb_substr($docType, 0, 60);
    $files = $_FILES['file'] ?? null;
    if (!$files) json_fail(empty($_POST) && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0 ? upload_error(UPLOAD_ERR_INI_SIZE) : 'Choose a file to upload.', 422);
    // One or several files.
    $list = is_array($files['name']) ? array_map(fn($i) => array_combine(array_keys($files), array_column($files, $i)), array_keys($files['name'])) : [$files];
    $ids = [];
    foreach ($list as $f) $ids[] = save_upload($f, $links, count($list) === 1 ? $title : null, $docType);
    json_out(['ids' => $ids], 201);
}

function visible_document(int $id): array
{
    $d = q('SELECT * FROM documents WHERE id = ?', [$id])->fetch();
    if (!$d) json_fail('Document not found.', 404);
    [$t, $oid] = doc_owner_of($d);
    if ($t === '') { if (!is_admin()) json_fail('Document not found.', 404); }
    else doc_owner_check($t, $oid, false);
    return $d;
}

function documents_download(int $id): void
{
    require_login();
    $d = visible_document($id);
    document_stream($d, !empty($_GET['inline']));
}

/** Send a stored file to the browser (or redirect to a short-lived S3 link). */
function document_stream(array $d, bool $inline): void
{
    $inline = $inline && in_array($d['mime'], DOC_SAFE_INLINE, true);
    if ($d['storage'] === 's3' && !$inline) {
        try { $url = s3_presign($d['storage_key'], $d['file_name'], $d['mime']); }
        catch (Throwable $e) { json_fail($e->getMessage(), 500); }
        header('Location: ' . $url, true, 302);
        exit;
    }
    try { $data = storage_read($d['storage'], $d['storage_key']); }
    catch (Throwable $e) { json_fail($e->getMessage(), 404); }
    $type = $inline ? $d['mime'] : (in_array($d['mime'], DOC_SAFE_INLINE, true) || str_starts_with($d['mime'], 'application/') && !preg_match('/(x-httpd|php|javascript|xhtml|x-sh)/', $d['mime']) ? $d['mime'] : 'application/octet-stream');
    header('Content-Type: ' . $type);
    header('Content-Length: ' . strlen($data));
    header("Content-Security-Policy: default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    header('Cache-Control: private, no-store');
    header('Content-Disposition: ' . ($inline ? 'inline' : 'attachment') . '; filename="' . str_replace(['"', "\r", "\n"], '', $d['file_name']) . '"; filename*=UTF-8\'\'' . rawurlencode($d['file_name']));
    echo $data;
    exit;
}

function documents_update(int $id): void
{
    require_login();
    $d = visible_document($id);
    [$t, $oid] = doc_owner_of($d);
    if ($t !== '') doc_owner_check($t, $oid, true);
    $in = body();
    q('UPDATE documents SET title = ?, doc_type = ? WHERE id = ?', [str_field($in, 'title', 'Title', true, 200), str_field($in, 'doc_type', 'Type', false, 60), $id]);
    json_out(['ok' => true]);
}

function documents_delete(int $id): void
{
    require_login();
    $d = visible_document($id);
    if (!in_scope(perm('documents', 'delete'), [$d['uploaded_by']])) json_fail('Your role cannot delete this file.', 403);
    q('DELETE FROM documents WHERE id = ?', [$id]);
    audit('delete', "Deleted the file {$d['file_name']}");
    storage_delete($d['storage'], $d['storage_key']);
    json_out(['ok' => true]);
}

/** Remove stored files whose record was deleted (their links were cleared by the database). */
function documents_sweep(): void
{
    try {
        $rows = q('SELECT id, storage, storage_key FROM documents WHERE is_company = 0 AND client_id IS NULL AND project_id IS NULL AND task_id IS NULL
                     AND vendor_id IS NULL AND case_id IS NULL AND expense_id IS NULL AND employee_id IS NULL LIMIT 500')->fetchAll();
        foreach ($rows as $r) { storage_delete($r['storage'], $r['storage_key']); q('DELETE FROM documents WHERE id = ?', [$r['id']]); }
    } catch (Throwable $e) {
        error_log('[crm] document sweep: ' . $e->getMessage());
    }
}

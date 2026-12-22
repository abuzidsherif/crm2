<?php
declare(strict_types=1);

/*
 * CRM JSON API. Every request comes through this file:
 *   /api/index.php?r=clients/5   (works on Apache and Nginx, no URL rewriting needed)
 */

define('CRM', true);

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

set_exception_handler(function (Throwable $e) {
    error_log('[crm] ' . $e);
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Something went wrong on the server.']);
});

require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/auth.php';
require __DIR__ . '/lib/roles.php';
require __DIR__ . '/lib/users.php';
require __DIR__ . '/lib/leads.php';
require __DIR__ . '/lib/clients.php';
require __DIR__ . '/lib/quotes.php';
require __DIR__ . '/lib/projects.php';
require __DIR__ . '/lib/tasks.php';
require __DIR__ . '/lib/tm.php';
require __DIR__ . '/lib/reports.php';
require __DIR__ . '/lib/vendors.php';
require __DIR__ . '/lib/invoices.php';
require __DIR__ . '/lib/activities.php';
require __DIR__ . '/lib/connections.php';
require __DIR__ . '/lib/reminders.php';
require __DIR__ . '/lib/documents.php';
require __DIR__ . '/lib/mailouts.php';
require __DIR__ . '/lib/dashboard.php';
require __DIR__ . '/lib/cases.php';
require __DIR__ . '/lib/portal.php';
require __DIR__ . '/lib/expenses.php';
require __DIR__ . '/lib/hr.php';

db(); // connects and applies any new database migrations first
$method = $_SERVER['REQUEST_METHOD'];
// Route from ?r=clients/5 (works everywhere), or from /index.php/clients/5 where the server supports it.
$path   = trim((string) ($_GET['r'] ?? ''), '/');
if ($path === '') $path = trim((string) ($_SERVER['PATH_INFO'] ?? ''), '/');
$parts  = $path === '' ? [] : explode('/', $path);

// The vendor portal has no session: the private link's token (sent in a header) is the key.
if (($parts[0] ?? '') === 'portal') {
    $pid = isset($parts[2]) && ctype_digit($parts[2]) ? (int) $parts[2] : 0;
    $pk  = $method . ' ' . implode('/', array_map(fn($x) => ctype_digit($x) ? ':id' : $x, $parts));
    $portal = [
        'GET portal'                    => fn() => portal_me(),
        'POST portal/offers/:id/accept' => fn() => portal_offer_reply($pid, true),
        'POST portal/offers/:id/decline'=> fn() => portal_offer_reply($pid, false),
        'GET portal/tasks/:id'          => fn() => portal_task_get($pid),
        'POST portal/tasks/:id/deliver' => fn() => portal_deliver($pid),
        'GET portal/tasks/:id/po'       => fn() => portal_po($pid),
        'GET portal/files/:id'          => fn() => portal_file($pid),
    ];
    if (!isset($portal[$pk])) json_fail('Not found.', 404);
    $portal[$pk]();
    exit;
}

start_session();
csrf_check();
// Backup for hosts without the scheduled job: reminders run after the reply, at most every 10 minutes.
register_shutdown_function('maybe_run_reminders');

$res    = $parts[0] ?? '';
$id     = isset($parts[1]) && ctype_digit($parts[1]) ? (int) $parts[1] : null;
$sub    = $parts[2] ?? null;

$routes = [
    'POST login'          => fn() => auth_login(),
    'POST logout'         => fn() => auth_logout(),
    'POST password/forgot' => fn() => auth_forgot(),
    'GET reminders/settings'   => fn() => reminders_settings_get(),
    'PATCH reminders/settings' => fn() => reminders_settings_update(),
    'POST reminders/run'       => fn() => reminders_run_now(),
    'PATCH me/notify'          => fn() => me_notify_email(),
    'GET password/reset'  => fn() => auth_reset_check(),
    'POST password/reset' => fn() => auth_reset(),
    'GET me'              => fn() => auth_me(),
    'POST me/password'    => fn() => auth_change_password(),

    'GET users'           => fn() => users_list(),
    'POST users'          => fn() => users_create(),
    'PATCH users/:id'     => fn() => users_update($id),

    'GET clients'         => fn() => clients_list(),
    'POST clients'        => fn() => clients_create(),
    'GET clients/:id'     => fn() => clients_get($id),
    'PATCH clients/:id'   => fn() => clients_update($id),
    'DELETE clients/:id'  => fn() => clients_delete($id),
    'POST clients/:id/convert'  => fn() => clients_convert($id),
    'POST clients/:id/contacts' => fn() => contacts_create($id),
    'PATCH contacts/:id'  => fn() => contacts_update($id),
    'DELETE contacts/:id' => fn() => contacts_delete($id),
    'POST clients/:id/payments' => fn() => client_payments_create($id),
    'PATCH client-payments/:id' => fn() => client_payments_update($id),
    'DELETE client-payments/:id' => fn() => client_payments_delete($id),
    'POST clients/:id/notes' => fn() => notes_create($id),
    'DELETE notes/:id'    => fn() => notes_delete($id),

    'GET lookups'         => fn() => lookups_list(),
    'POST lookups'        => fn() => lookups_create(),
    'PATCH lookups/:id'   => fn() => lookups_update($id),
    'DELETE lookups/:id'  => fn() => lookups_delete($id),

    'GET quotes'          => fn() => quotes_list(),
    'POST quotes'         => fn() => quotes_create(),
    'GET quotes/:id'      => fn() => quotes_get($id),
    'PATCH quotes/:id'    => fn() => quotes_update($id),
    'DELETE quotes/:id'   => fn() => quotes_delete($id),
    'POST quotes/:id/copy' => fn() => quotes_copy($id),

    'GET projects'        => fn() => projects_list(),
    'POST projects'       => fn() => projects_create(),
    'GET projects/:id'    => fn() => projects_get($id),
    'PATCH projects/:id'  => fn() => projects_update($id),
    'DELETE projects/:id' => fn() => projects_delete($id),

    'POST projects/:id/tm'    => fn() => project_tm_create($id),
    'DELETE tm/:id'           => fn() => project_tm_delete($id),
    'POST projects/:id/notes' => fn() => project_notes_create($id),
    'DELETE project-notes/:id' => fn() => project_notes_delete($id),
    'GET invoices'            => fn() => invoices_list(),
    'POST invoices'           => fn() => invoices_create(),
    'GET invoices/:id'        => fn() => invoices_get($id),
    'PATCH invoices/:id'      => fn() => invoices_update($id),
    'DELETE invoices/:id'     => fn() => invoices_delete($id),
    'GET invoiceable'         => fn() => invoiceable(),
    'GET settings'            => fn() => settings_get(),
    'PATCH settings'          => fn() => settings_update(),
    'GET vendors'             => fn() => vendors_list(),
    'POST vendors'            => fn() => vendors_create(),
    'GET vendors/:id'         => fn() => vendors_get($id),
    'PATCH vendors/:id'       => fn() => vendors_update($id),
    'DELETE vendors/:id'      => fn() => vendors_delete($id),
    'GET tm-schemes'          => fn() => tm_schemes_list(),
    'POST tm-schemes'         => fn() => tm_scheme_save(null),
    'PATCH tm-schemes/:id'    => fn() => tm_scheme_save($id),
    'DELETE tm-schemes/:id'   => fn() => tm_scheme_delete($id),
    'DELETE sample-data'      => fn() => sample_data_remove(),

    'GET tasks'           => fn() => tasks_list(),
    'POST tasks'          => fn() => tasks_create(),
    'PATCH tasks/:id'     => fn() => tasks_update($id),
    'GET tasks/:id'       => fn() => tasks_get($id),
    'POST tasks/:id/comments' => fn() => task_comments_create($id),
    'DELETE task-comments/:id' => fn() => task_comments_delete($id),
    'POST tasks/:id/tm'   => fn() => task_tm_create($id),
    'GET productivity'    => fn() => productivity_list(),
    'POST productivity'   => fn() => productivity_save(null),
    'PATCH productivity/:id'  => fn() => productivity_save($id),
    'DELETE productivity/:id' => fn() => productivity_delete($id),
    'DELETE tasks/:id'    => fn() => tasks_delete($id),

    'GET dashboard'       => fn() => dashboard(),
    'GET reports/types'   => fn() => reports_types(),
    'GET reports'         => fn() => reports_run(),
    'GET roles'           => fn() => roles_list(),
    'POST roles'          => fn() => roles_create(),
    'PATCH roles/:id'     => fn() => roles_update($id),
    'DELETE roles/:id'    => fn() => roles_delete($id),
    'POST roles/:id/copy' => fn() => roles_copy($id),
    'GET shares'          => fn() => shares_list(),
    'POST shares'         => fn() => shares_create(),
    'DELETE shares/:id'   => fn() => shares_delete($id),
    'GET audit'           => fn() => audit_list(),
    'GET notifications'   => fn() => notifications_list(),
    'POST notifications/read' => fn() => notifications_read(),
    'GET activities'      => fn() => activities_list(),
    'POST activities'     => fn() => activities_create(),
    'PATCH activities/:id'  => fn() => activities_update($id),
    'DELETE activities/:id' => fn() => activities_delete($id),
    'GET search'          => fn() => search(),
    'GET connections'     => fn() => connections_get(),
    'PATCH connections'   => fn() => connections_update(),
    'POST connections/test-email'   => fn() => connections_test_email(),
    'POST connections/test-storage' => fn() => connections_test_storage(),
    'GET documents'       => fn() => documents_list(),
    'POST documents'      => fn() => documents_create(),
    'GET documents/:id/download' => fn() => documents_download($id),
    'PATCH documents/:id' => fn() => documents_update($id),
    'DELETE documents/:id' => fn() => documents_delete($id),
    'GET email/draft'     => fn() => email_draft(),
    'POST email/send'     => fn() => email_send(),
    'GET emails'          => fn() => emails_list(),
    'GET clients/duplicates' => fn() => clients_duplicates(),

    'GET cases'           => fn() => cases_list(),
    'POST cases'          => fn() => cases_create(),
    'GET cases/:id'       => fn() => cases_get($id),
    'PATCH cases/:id'     => fn() => cases_update($id),
    'DELETE cases/:id'    => fn() => cases_delete($id),

    'GET tasks/:id/offers'   => fn() => offers_list($id),
    'POST tasks/:id/offers'  => fn() => offers_create($id),
    'POST offers/:id/approve'  => fn() => offers_approve($id),
    'POST offers/:id/withdraw' => fn() => offers_withdraw($id),
    'POST vendors/:id/portal-link'   => fn() => vendors_portal_link($id),
    'POST vendors/:id/portal-revoke' => fn() => vendors_portal_revoke($id),

    'GET expenses'        => fn() => expenses_list(),
    'POST expenses'       => fn() => expenses_create(),
    'GET expenses/:id'    => fn() => expenses_get($id),
    'PATCH expenses/:id'  => fn() => expenses_update($id),
    'DELETE expenses/:id' => fn() => expenses_delete($id),
    'POST expenses/:id/decision' => fn() => expenses_decide($id),

    'GET departments'        => fn() => departments_list(),
    'POST departments'       => fn() => departments_save(null),
    'PATCH departments/:id'  => fn() => departments_save($id),
    'DELETE departments/:id' => fn() => departments_delete($id),
    'GET employees'          => fn() => employees_list(),
    'POST employees'         => fn() => employees_create(),
    'GET employees/:id'      => fn() => employees_get($id),
    'PATCH employees/:id'    => fn() => employees_update($id),
    'DELETE employees/:id'   => fn() => employees_delete($id),
    'POST employees/:id/salaries' => fn() => salaries_create($id),
    'DELETE salaries/:id'    => fn() => salaries_delete($id),
    'GET attendance'         => fn() => attendance_day(),
    'GET attendance/summary' => fn() => attendance_summary(),
    'PUT attendance'         => fn() => attendance_save(),
    'GET payslips'           => fn() => payslips_list(),
    'POST payslips/generate' => fn() => payslips_generate(),
    'GET payslips/:id'       => fn() => payslips_get($id),
    'PATCH payslips/:id'     => fn() => payslips_update($id),
    'POST payslips/:id/pay'  => fn() => payslips_pay($id),
    'DELETE payslips/:id'    => fn() => payslips_delete($id),
    'GET me/hr'              => fn() => me_hr(),
    'POST me/attendance'     => fn() => me_attendance(),
];

$key = $method . ' ' . $res
     . ($id !== null ? '/:id' : (isset($parts[1]) ? '/' . $parts[1] : ''))
     . ($sub !== null ? '/' . $sub : '');

if (!isset($routes[$key])) json_fail('Not found.', 404);
$routes[$key]();

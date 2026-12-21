<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

function dashboard(): void
{
    $u = require_login();
    // Admins see the whole company, salespeople their own numbers (even if they can browse all clients).
    // Reports scope: own figures, the team they supervise, or the whole company.
    $rs = perm('reports', 'view');
    if ($rs === 'none') $rs = 'own';
    $scope = $rs === 'all' ? '' : ' AND ' . scope_sql($rs, ['c.owner_id']);
    $owner = !empty($_GET['owner']) && ctype_digit((string) $_GET['owner']) ? (int) $_GET['owner'] : 0;
    if ($owner && ($rs === 'all' || in_array($owner, team_ids(), true))) {
        $scope = ' AND c.owner_id = ' . $owner;
    }

    // Quote values are before tax, in the main currency.
    $val = 'ROUND(d.subtotal * d.exchange_rate, 2)';
    $stages = q("SELECT d.status AS stage, COUNT(*) cnt, COALESCE(SUM($val),0) total
                   FROM quotes d JOIN clients c ON c.id = d.client_id
                  WHERE d.status IN ('draft','sent','negotiation') $scope GROUP BY d.status")->fetchAll();

    $monthStart = date('Y-m-01');
    $won = q("SELECT COUNT(*) cnt, COALESCE(SUM($val),0) total
                FROM quotes d JOIN clients c ON c.id = d.client_id
               WHERE d.status = 'accepted' AND d.closed_at >= ? $scope", [$monthStart])->fetch();
    $lost = (int) q("SELECT COUNT(*) FROM quotes d JOIN clients c ON c.id = d.client_id
               WHERE d.status = 'rejected' AND d.closed_at >= (NOW() - INTERVAL 90 DAY) $scope")->fetchColumn();
    $won90 = (int) q("SELECT COUNT(*) FROM quotes d JOIN clients c ON c.id = d.client_id
               WHERE d.status = 'accepted' AND d.closed_at >= (NOW() - INTERVAL 90 DAY) $scope")->fetchColumn();

    $from = date('Y-m-01', strtotime('-11 months', strtotime($monthStart)));
    // Project value in the main currency, by starting date (or creation date), cancelled projects excluded.
    $pv = "(SELECT pr.id, pr.client_id, COALESCE(pr.start_date, DATE(pr.created_at)) d,
                   ROUND(COALESCE(SUM(s.cost), 0) * pr.exchange_rate, 2) v
              FROM projects pr LEFT JOIN project_services s ON s.project_id = pr.id
             WHERE pr.status <> 'cancelled' GROUP BY pr.id)";
    $monthly = q("SELECT DATE_FORMAT(p.d, '%Y-%m') ym, COALESCE(SUM(p.v),0) total
                    FROM $pv p JOIN clients c ON c.id = p.client_id
                   WHERE p.d >= ? $scope GROUP BY ym ORDER BY ym", [$from])->fetchAll();

    $top = q("SELECT c.id, c.name, c.company, SUM(p.v) total, COUNT(*) cnt
                FROM $pv p JOIN clients c ON c.id = p.client_id
               WHERE p.d >= (CURDATE() - INTERVAL 12 MONTH) $scope
               GROUP BY c.id, c.name, c.company ORDER BY total DESC LIMIT 5")->fetchAll();

    // Sent or in negotiation, expiring in the next two weeks (or already past their date).
    $dueSoon = q("SELECT d.id, d.quote_no, d.title, $val AS value, d.status AS stage, d.valid_until AS expected_close, c.id client_id, c.name client_name
                    FROM quotes d JOIN clients c ON c.id = d.client_id
                   WHERE d.status IN ('sent','negotiation') AND d.valid_until IS NOT NULL
                     AND d.valid_until <= (CURDATE() + INTERVAL 14 DAY) $scope
                   ORDER BY d.valid_until LIMIT 8")->fetchAll();

    // Why quotes were rejected in the last 12 months.
    $lostReasons = q("SELECT COALESCE(d.lost_reason, 'No reason given') reason, COUNT(*) cnt, COALESCE(SUM($val),0) total
                        FROM quotes d JOIN clients c ON c.id = d.client_id
                       WHERE d.status = 'rejected' AND d.closed_at >= (NOW() - INTERVAL 12 MONTH) $scope
                       GROUP BY reason ORDER BY cnt DESC, total DESC LIMIT 6")->fetchAll();

    $reps = [];
    if ($rs !== 'own') {
        $reps = q("SELECT u.id, u.name,
                     (SELECT COALESCE(SUM($val),0) FROM quotes d JOIN clients c ON c.id = d.client_id
                       WHERE c.owner_id = u.id AND d.status IN ('draft','sent','negotiation')) open_value,
                     (SELECT COALESCE(SUM($val),0) FROM quotes d JOIN clients c ON c.id = d.client_id
                       WHERE c.owner_id = u.id AND d.status = 'accepted' AND d.closed_at >= ?) won_month
                     FROM users u WHERE u.active = 1 AND " . ($rs === 'all' ? '1 = 1' : scope_sql('team', ['u.id'])) . " ORDER BY won_month DESC, open_value DESC", [$monthStart])->fetchAll();
    }

    json_out([
        'stages'   => $stages,
        'wonMonth' => $won,
        'winRate'  => ($won90 + $lost) > 0 ? round($won90 / ($won90 + $lost) * 100) : null,
        'monthly'  => $monthly,
        'monthsFrom' => $from,
        'top'      => $top,
        'dueSoon'  => $dueSoon,
        'reps'     => $reps,
        'lostReasons' => $lostReasons,
    ]);
}

<?php
declare(strict_types=1);

if (!defined('CRM')) { http_response_code(404); exit; }

function dashboard(): void
{
    $u = require_login();
    // Admins see the whole company, salespeople their own numbers (even if they can browse all clients).
    $scope = is_admin() ? '' : ' AND c.owner_id = ' . (int) $u['id'];
    if (is_admin() && !empty($_GET['owner']) && ctype_digit((string) $_GET['owner'])) {
        $scope = ' AND c.owner_id = ' . (int) $_GET['owner'];
    }

    $stages = q("SELECT d.stage, COUNT(*) cnt, COALESCE(SUM(d.value),0) total
                   FROM deals d JOIN clients c ON c.id = d.client_id
                  WHERE d.stage NOT IN ('won','lost') $scope GROUP BY d.stage")->fetchAll();

    $monthStart = date('Y-m-01');
    $won = q("SELECT COUNT(*) cnt, COALESCE(SUM(d.value),0) total
                FROM deals d JOIN clients c ON c.id = d.client_id
               WHERE d.stage = 'won' AND d.closed_at >= ? $scope", [$monthStart])->fetch();
    $lost = (int) q("SELECT COUNT(*) FROM deals d JOIN clients c ON c.id = d.client_id
               WHERE d.stage = 'lost' AND d.closed_at >= (NOW() - INTERVAL 90 DAY) $scope")->fetchColumn();
    $won90 = (int) q("SELECT COUNT(*) FROM deals d JOIN clients c ON c.id = d.client_id
               WHERE d.stage = 'won' AND d.closed_at >= (NOW() - INTERVAL 90 DAY) $scope")->fetchColumn();

    $from = date('Y-m-01', strtotime('-11 months', strtotime($monthStart)));
    $monthly = q("SELECT DATE_FORMAT(p.purchase_date, '%Y-%m') ym, COALESCE(SUM(p.amount),0) total
                    FROM purchases p JOIN clients c ON c.id = p.client_id
                   WHERE p.purchase_date >= ? $scope GROUP BY ym ORDER BY ym", [$from])->fetchAll();

    $top = q("SELECT c.id, c.name, c.company, SUM(p.amount) total, COUNT(*) cnt
                FROM purchases p JOIN clients c ON c.id = p.client_id
               WHERE p.purchase_date >= (CURDATE() - INTERVAL 12 MONTH) $scope
               GROUP BY c.id, c.name, c.company ORDER BY total DESC LIMIT 5")->fetchAll();

    $dueSoon = q("SELECT d.id, d.title, d.value, d.stage, d.expected_close, c.id client_id, c.name client_name
                    FROM deals d JOIN clients c ON c.id = d.client_id
                   WHERE d.stage NOT IN ('won','lost') AND d.expected_close IS NOT NULL
                     AND d.expected_close <= (CURDATE() + INTERVAL 14 DAY) $scope
                   ORDER BY d.expected_close LIMIT 8")->fetchAll();

    $reps = [];
    if (is_admin()) {
        $reps = q("SELECT u.id, u.name,
                     (SELECT COALESCE(SUM(d.value),0) FROM deals d JOIN clients c ON c.id = d.client_id
                       WHERE c.owner_id = u.id AND d.stage NOT IN ('won','lost')) open_value,
                     (SELECT COALESCE(SUM(d.value),0) FROM deals d JOIN clients c ON c.id = d.client_id
                       WHERE c.owner_id = u.id AND d.stage = 'won' AND d.closed_at >= ?) won_month
                     FROM users u WHERE u.active = 1 ORDER BY won_month DESC, open_value DESC", [$monthStart])->fetchAll();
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
    ]);
}

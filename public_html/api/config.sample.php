<?php
// setup.php writes api/config.php for you. This sample shows what it contains,
// in case you prefer to create it by hand.
return [
    'db_host' => 'localhost',
    'db_port' => 3306,
    'db_name' => 'crm',
    'db_user' => 'crm_user',
    'db_pass' => 'change-me',
    'company_name' => 'Your company',
    'currency' => 'USD',
    // false: salespeople see only their own clients. true: they can view everyone's (but edit only their own).
    'sales_see_all_clients' => false,
    'session_idle_minutes' => 480,
];

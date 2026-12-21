-- 020: permissions as in the old system, improved: for each module a role can create,
-- view, edit and delete, each with a scope (none, own records, own + team they supervise,
-- all), plus export and module-specific rights. Records can be shared with named people.
-- Every change to roles, accounts and sharing goes to an audit log.

CREATE TABLE IF NOT EXISTS record_shares (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  record_type  VARCHAR(20) NOT NULL,       -- client, quote, project, task, case, invoice
  record_id    INT UNSIGNED NOT NULL,
  user_id      INT UNSIGNED NOT NULL,
  level        ENUM('view','edit') NOT NULL DEFAULT 'view',
  shared_by    INT UNSIGNED NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (record_type, record_id, user_id),
  INDEX (user_id, record_type),
  CONSTRAINT fk_share_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_share_by FOREIGN KEY (shared_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_log (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NULL,
  action      VARCHAR(60) NOT NULL,
  subject     VARCHAR(250) NOT NULL,
  detail      TEXT NULL,
  ip          VARCHAR(45) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (created_at), INDEX (action),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE roles MODIFY perms MEDIUMTEXT NOT NULL;

-- The built-in roles in the new format (custom roles are converted the first time they are read).
UPDATE roles SET description = 'Their own leads, clients, quotes and projects; tasks they work on.', perms = '{"m":{"clients":{"view":"own","create":1,"edit":"own","delete":"own","export":1},"quotes":{"view":"own","create":1,"edit":"own","delete":"own","export":1},"projects":{"view":"own","create":1,"edit":"own","delete":"none","export":1},"tasks":{"view":"own","create":1,"edit":"own","delete":"own","export":1,"deliver":1},"vendors":{"view":"all","create":1,"edit":"own","delete":"none","export":0},"invoices":{"view":"own","create":1,"edit":"own","delete":"none","export":1},"cases":{"view":"own","create":1,"edit":"own","delete":"own","export":0},"activities":{"view":"own","create":1,"edit":"own","delete":"own"},"documents":{"view":"all"},"expenses":{"view":"own","create":1,"edit":"own","delete":"own"},"employees":{"view":"own"},"reports":{"view":"own"}},"f":[]}' WHERE name = 'Sales';
UPDATE roles SET description = 'Runs projects and tasks for every client, manages vendors and sends POs.', perms = '{"m":{"clients":{"view":"all","create":1,"edit":"own","delete":"none","export":1},"quotes":{"view":"all","create":1,"edit":"own","delete":"none","export":1},"projects":{"view":"all","create":1,"edit":"all","delete":"own","export":1},"tasks":{"view":"all","create":1,"edit":"all","delete":"all","export":1,"deliver":1},"vendors":{"view":"all","create":1,"edit":"all","delete":"own","export":1},"invoices":{"view":"own","create":1,"edit":"own","delete":"none","export":0},"cases":{"view":"all","create":1,"edit":"all","delete":"own","export":1},"activities":{"view":"team","create":1,"edit":"own","delete":"own"},"documents":{"view":"all"},"expenses":{"view":"own","create":1,"edit":"own","delete":"own"},"employees":{"view":"team","attendance":1},"reports":{"view":"all"}},"f":[]}' WHERE name = 'Project manager';
UPDATE roles SET description = 'Sees and edits every client, quote and project; leads the sales team.', perms = '{"m":{"clients":{"view":"all","create":1,"edit":"all","delete":"team","export":1},"quotes":{"view":"all","create":1,"edit":"all","delete":"team","export":1},"projects":{"view":"all","create":1,"edit":"all","delete":"team","export":1},"tasks":{"view":"all","create":1,"edit":"all","delete":"team","export":1,"deliver":1},"vendors":{"view":"all","create":1,"edit":"all","delete":"none","export":1},"invoices":{"view":"all","create":1,"edit":"all","delete":"none","export":1},"cases":{"view":"all","create":1,"edit":"all","delete":"team","export":1},"activities":{"view":"all","create":1,"edit":"team","delete":"own"},"documents":{"view":"all"},"expenses":{"view":"team","create":1,"edit":"own","delete":"own"},"employees":{"view":"team","attendance":1},"reports":{"view":"all"}},"f":[]}' WHERE name = 'Sales manager';
UPDATE roles SET description = 'Client and vendor invoices, payments, expenses and reports.', perms = '{"m":{"clients":{"view":"all","create":0,"edit":"none","delete":"none","export":1},"quotes":{"view":"all","export":1},"projects":{"view":"all","export":1},"tasks":{"view":"all","export":1},"vendors":{"view":"all","edit":"all","export":1,"payment":1},"invoices":{"view":"all","create":1,"edit":"all","delete":"all","export":1},"vendor_invoices":{"view":"all","create":1,"edit":"all","delete":"all","export":1},"cases":{"view":"own","create":1,"edit":"own"},"activities":{"view":"own","create":1,"edit":"own","delete":"own"},"documents":{"view":"all","create":1,"delete":"own"},"expenses":{"view":"all","create":1,"edit":"all","delete":"all","export":1,"approve":1},"employees":{"view":"own"},"reports":{"view":"all"}},"f":[]}' WHERE name = 'Accountant';
UPDATE roles SET description = 'Employees, departments, attendance, salaries and payslips.', perms = '{"m":{"clients":{"view":"none"},"quotes":{"view":"none"},"projects":{"view":"none"},"tasks":{"view":"own","edit":"own","deliver":1},"vendors":{"view":"none"},"cases":{"view":"own","create":1,"edit":"own"},"activities":{"view":"own","create":1,"edit":"own","delete":"own"},"documents":{"view":"all","create":1,"delete":"own"},"expenses":{"view":"all","create":1,"edit":"own","delete":"own","approve":1,"export":1},"employees":{"view":"all","create":1,"edit":"all","delete":"all","export":1,"attendance":1,"payroll":1},"reports":{"view":"own"}},"f":[]}' WHERE name = 'HR';

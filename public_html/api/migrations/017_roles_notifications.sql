-- 017: roles with permissions (Super admin stays the "admin" role on users),
-- and in-app notifications.

CREATE TABLE IF NOT EXISTS roles (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(80) NOT NULL UNIQUE,
  description VARCHAR(300) NULL,
  perms       TEXT NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO roles (name, description, perms) VALUES
  ('Sales', 'Works on their own leads, clients, quotes and projects.', '["vendors.manage"]'),
  ('Project manager', 'Runs projects and tasks for every client, and manages vendors.', '["clients.view_all","projects.all","vendors.manage","cases.all","reports"]'),
  ('Sales manager', 'Sees and edits every client, quote and project; sees reports.', '["clients.view_all","clients.edit_all","projects.all","vendors.manage","cases.all","reports","invoices.all"]'),
  ('Accountant', 'Invoices, vendor invoices, vendor payments, expenses and reports.', '["clients.view_all","invoices.all","vendor_invoices","expenses.approve","reports"]'),
  ('HR', 'Employees, departments, attendance and salaries.', '["hr","expenses.approve"]');

ALTER TABLE users ADD COLUMN role_id INT UNSIGNED NULL AFTER role,
                  ADD CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE SET NULL;

UPDATE users SET role_id = (SELECT id FROM roles WHERE name = 'Sales') WHERE role <> 'admin';

CREATE TABLE IF NOT EXISTS notifications (
  id         INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id    INT UNSIGNED NOT NULL,
  title      VARCHAR(250) NOT NULL,
  body       VARCHAR(500) NULL,
  link       VARCHAR(200) NULL,
  actor_id   INT UNSIGNED NULL,
  read_at    DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_notif_user (user_id, read_at, created_at),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_notif_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

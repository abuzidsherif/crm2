-- 003: projects replace purchases.
-- Each project has general information, service lines (language pair, service, unit, rate, volume, cost)
-- and instructions. Existing purchases are converted into projects; the old table is kept as purchases_archive.

CREATE TABLE IF NOT EXISTS projects (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id      INT UNSIGNED NOT NULL,
  project_no     INT UNSIGNED NOT NULL,
  title          VARCHAR(200) NULL,
  manager_id     INT UNSIGNED NULL,
  client_contact VARCHAR(160) NULL,
  status         ENUM('new','in_progress','on_hold','delivered','completed','cancelled') NOT NULL DEFAULT 'new',
  purchase_order VARCHAR(100) NULL,
  industry       VARCHAR(120) NULL,
  start_date     DATE NULL,
  start_time     TIME NULL,
  due_date       DATE NULL,
  due_time       TIME NULL,
  time_zone      VARCHAR(64) NOT NULL DEFAULT 'UTC',
  currency       CHAR(3) NULL,              -- NULL means the CRM's main currency
  exchange_rate  DECIMAL(14,6) NOT NULL DEFAULT 1, -- 1 unit of the project currency in the main currency
  invoice_no     VARCHAR(60) NULL,
  instructions   TEXT NULL,
  deal_id        INT UNSIGNED NULL,
  legacy_purchase_id INT UNSIGNED NULL,
  created_by     INT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_project_no (project_no),
  UNIQUE KEY uq_project_deal (deal_id),
  INDEX (client_id), INDEX (status), INDEX (due_date), INDEX (start_date),
  CONSTRAINT fk_projects_client  FOREIGN KEY (client_id)  REFERENCES clients(id) ON DELETE CASCADE,
  CONSTRAINT fk_projects_manager FOREIGN KEY (manager_id) REFERENCES users(id)   ON DELETE SET NULL,
  CONSTRAINT fk_projects_deal    FOREIGN KEY (deal_id)    REFERENCES deals(id)   ON DELETE SET NULL,
  CONSTRAINT fk_projects_creator FOREIGN KEY (created_by) REFERENCES users(id)   ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS project_services (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  project_id  INT UNSIGNED NOT NULL,
  position    SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  source_lang VARCHAR(60) NULL,
  target_lang VARCHAR(60) NULL,
  service     VARCHAR(80) NOT NULL,
  price_unit  VARCHAR(30) NOT NULL,
  rate        DECIMAL(12,4) NOT NULL DEFAULT 0,
  volume      DECIMAL(14,2) NOT NULL DEFAULT 0,
  cost        DECIMAL(14,2) NOT NULL DEFAULT 0,
  INDEX (project_id),
  CONSTRAINT fk_services_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Convert each existing purchase into a completed project with one service line.
INSERT INTO projects (client_id, project_no, title, status, start_date, due_date, invoice_no, deal_id, legacy_purchase_id, created_by, created_at)
  SELECT p.client_id, p.id, p.description, 'completed', p.purchase_date, p.purchase_date, p.invoice_no, p.deal_id, p.id, p.created_by, p.created_at
    FROM purchases p;

INSERT INTO project_services (project_id, position, service, price_unit, rate, volume, cost)
  SELECT pr.id, 0, LEFT(p.description, 80), 'Project', p.amount, 1, p.amount
    FROM purchases p JOIN projects pr ON pr.legacy_purchase_id = p.id;

RENAME TABLE purchases TO purchases_archive;

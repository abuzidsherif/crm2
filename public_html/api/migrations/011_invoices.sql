-- 011: invoices. Client invoices are made from a client's projects; vendor
-- invoices (bills we owe) from a vendor's tasks. Plus company details for the
-- invoice header.

CREATE TABLE IF NOT EXISTS settings (
  k VARCHAR(60) PRIMARY KEY,
  v TEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (k, v) VALUES ('invoice_terms_days', '30'), ('default_tax_rate', '0'),
  ('invoice_footer', 'Thank you for your business.');

CREATE TABLE IF NOT EXISTS invoices (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kind          ENUM('client','vendor') NOT NULL,
  invoice_no    VARCHAR(40) NOT NULL,
  client_id     INT UNSIGNED NULL,
  vendor_id     INT UNSIGNED NULL,
  vendor_ref    VARCHAR(60) NULL,                 -- the vendor's own invoice number
  status        ENUM('open','paid','cancelled') NOT NULL DEFAULT 'open',
  issue_date    DATE NOT NULL,
  due_date      DATE NULL,
  currency      CHAR(3) NULL,                     -- NULL means the CRM's main currency, as on projects
  tax_rate      DECIMAL(5,2) NOT NULL DEFAULT 0,
  subtotal      DECIMAL(14,2) NOT NULL DEFAULT 0,
  tax_amount    DECIMAL(14,2) NOT NULL DEFAULT 0,
  total         DECIMAL(14,2) NOT NULL DEFAULT 0,
  paid_date     DATE NULL,
  payment_method VARCHAR(60) NULL,
  payment_note  VARCHAR(255) NULL,
  notes         TEXT NULL,                        -- printed on the invoice
  is_sample     TINYINT(1) NOT NULL DEFAULT 0,
  created_by    INT UNSIGNED NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_invoice_no (kind, invoice_no),
  INDEX (client_id), INDEX (vendor_id), INDEX (status), INDEX (due_date),
  CONSTRAINT fk_inv_client  FOREIGN KEY (client_id)  REFERENCES clients(id) ON DELETE CASCADE,
  CONSTRAINT fk_inv_vendor  FOREIGN KEY (vendor_id)  REFERENCES vendors(id) ON DELETE CASCADE,
  CONSTRAINT fk_inv_creator FOREIGN KEY (created_by) REFERENCES users(id)   ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoice_lines (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  invoice_id  INT UNSIGNED NOT NULL,
  position    SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  project_id  INT UNSIGNED NULL,
  task_id     INT UNSIGNED NULL,
  description VARCHAR(300) NOT NULL,
  quantity    DECIMAL(14,2) NOT NULL DEFAULT 1,
  unit        VARCHAR(30) NULL,
  rate        DECIMAL(12,4) NOT NULL DEFAULT 0,
  amount      DECIMAL(14,2) NOT NULL DEFAULT 0,
  INDEX (invoice_id), INDEX (project_id), INDEX (task_id),
  CONSTRAINT fk_ilines_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
  CONSTRAINT fk_ilines_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  CONSTRAINT fk_ilines_task    FOREIGN KEY (task_id)    REFERENCES project_tasks(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Which invoice a project, and which vendor invoice a task, is on.
ALTER TABLE projects
  ADD COLUMN invoice_id INT UNSIGNED NULL AFTER invoice_no,
  ADD CONSTRAINT fk_projects_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL;
ALTER TABLE project_tasks
  ADD COLUMN vendor_invoice_id INT UNSIGNED NULL,
  ADD CONSTRAINT fk_tasks_vinvoice FOREIGN KEY (vendor_invoice_id) REFERENCES invoices(id) ON DELETE SET NULL;

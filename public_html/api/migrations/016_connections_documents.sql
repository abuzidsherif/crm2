-- 016: uploaded documents (on clients, projects, tasks, vendors, or the company)
-- and a log of every email the CRM sends.

CREATE TABLE IF NOT EXISTS documents (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id   INT UNSIGNED NULL,
  project_id  INT UNSIGNED NULL,
  task_id     INT UNSIGNED NULL,
  vendor_id   INT UNSIGNED NULL,
  case_id     INT UNSIGNED NULL,
  expense_id  INT UNSIGNED NULL,
  employee_id INT UNSIGNED NULL,
  is_company  TINYINT(1) NOT NULL DEFAULT 0,
  doc_type    VARCHAR(60) NULL,
  title       VARCHAR(200) NOT NULL,
  file_name   VARCHAR(255) NOT NULL,
  mime        VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
  size        INT UNSIGNED NOT NULL DEFAULT 0,
  storage     ENUM('local','s3') NOT NULL,
  storage_key VARCHAR(400) NOT NULL,
  uploaded_by INT UNSIGNED NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_doc_client (client_id), INDEX idx_doc_project (project_id), INDEX idx_doc_task (task_id), INDEX idx_doc_vendor (vendor_id),
  CONSTRAINT fk_doc_client  FOREIGN KEY (client_id)  REFERENCES clients(id)  ON DELETE SET NULL,
  CONSTRAINT fk_doc_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  CONSTRAINT fk_doc_task    FOREIGN KEY (task_id)    REFERENCES project_tasks(id) ON DELETE SET NULL,
  CONSTRAINT fk_doc_vendor  FOREIGN KEY (vendor_id)  REFERENCES vendors(id)  ON DELETE SET NULL,
  CONSTRAINT fk_doc_user    FOREIGN KEY (uploaded_by) REFERENCES users(id)   ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS emails (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  to_addr     VARCHAR(1000) NOT NULL,
  cc_addr     VARCHAR(1000) NULL,
  from_addr   VARCHAR(255) NULL,
  subject     VARCHAR(250) NOT NULL,
  kind        VARCHAR(40) NULL,
  client_id   INT UNSIGNED NULL,
  vendor_id   INT UNSIGNED NULL,
  quote_id    INT UNSIGNED NULL,
  invoice_id  INT UNSIGNED NULL,
  project_id  INT UNSIGNED NULL,
  task_id     INT UNSIGNED NULL,
  attachments SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  status      ENUM('sent','failed') NOT NULL,
  error       VARCHAR(500) NULL,
  message_id  VARCHAR(200) NULL,
  sent_by     INT UNSIGNED NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_email_created (created_at),
  CONSTRAINT fk_email_user FOREIGN KEY (sent_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO settings (k, v) VALUES ('storage_driver', 'local'), ('email_bcc_sender', '1'), ('email_send_as_user', '1'), ('upload_max_mb', '25');

ALTER TABLE project_tasks ADD COLUMN po_sent_at DATETIME NULL;

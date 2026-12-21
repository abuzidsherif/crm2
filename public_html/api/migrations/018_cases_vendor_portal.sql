-- 018: cases (complaints, quality issues, queries) and the vendor portal:
-- offering a task to several vendors, who accept or decline from a link.

CREATE TABLE IF NOT EXISTS cases (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  case_no         INT UNSIGNED NOT NULL,
  title           VARCHAR(200) NOT NULL,
  category        VARCHAR(60) NULL,
  priority        ENUM('low','normal','high') NOT NULL DEFAULT 'normal',
  status          ENUM('open','completed') NOT NULL DEFAULT 'open',
  case_date       DATE NOT NULL,
  due_date        DATE NULL,
  description     TEXT NULL,
  client_action   TEXT NULL,
  internal_action TEXT NULL,
  reply           TEXT NULL,
  result          TEXT NULL,
  client_id       INT UNSIGNED NULL,
  project_id      INT UNSIGNED NULL,
  task_id         INT UNSIGNED NULL,
  vendor_id       INT UNSIGNED NULL,
  assigned_to     INT UNSIGNED NULL,
  created_by      INT UNSIGNED NULL,
  completed_at    DATETIME NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (case_no),
  INDEX (status), INDEX (client_id), INDEX (project_id), INDEX (task_id), INDEX (vendor_id),
  CONSTRAINT fk_cases_client  FOREIGN KEY (client_id)   REFERENCES clients(id) ON DELETE CASCADE,
  CONSTRAINT fk_cases_project FOREIGN KEY (project_id)  REFERENCES projects(id) ON DELETE SET NULL,
  CONSTRAINT fk_cases_task    FOREIGN KEY (task_id)     REFERENCES project_tasks(id) ON DELETE SET NULL,
  CONSTRAINT fk_cases_vendor  FOREIGN KEY (vendor_id)   REFERENCES vendors(id) ON DELETE SET NULL,
  CONSTRAINT fk_cases_assign  FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_cases_creator FOREIGN KEY (created_by)  REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS case_contacts (
  case_id    INT UNSIGNED NOT NULL,
  contact_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (case_id, contact_id),
  CONSTRAINT fk_cc_case    FOREIGN KEY (case_id)    REFERENCES cases(id) ON DELETE CASCADE,
  CONSTRAINT fk_cc_contact FOREIGN KEY (contact_id) REFERENCES client_contacts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE documents ADD CONSTRAINT fk_docs_case FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE SET NULL;
ALTER TABLE documents ADD COLUMN uploaded_by_vendor INT UNSIGNED NULL,
  ADD CONSTRAINT fk_docs_up_vendor FOREIGN KEY (uploaded_by_vendor) REFERENCES vendors(id) ON DELETE SET NULL;

-- Lists become open-ended (more lists are added later without schema changes).
ALTER TABLE lookups MODIFY kind VARCHAR(40) NOT NULL;

INSERT IGNORE INTO lookups (kind, name) VALUES
  ('case_category', 'Client complaint'), ('case_category', 'Quality issue'), ('case_category', 'Late delivery'),
  ('case_category', 'Terminology query'), ('case_category', 'Source file problem'), ('case_category', 'Billing query'),
  ('case_category', 'Vendor issue'), ('case_category', 'Other');

-- One row per vendor a task is offered to.
CREATE TABLE IF NOT EXISTS task_offers (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  task_id       INT UNSIGNED NOT NULL,
  vendor_id     INT UNSIGNED NOT NULL,
  status        ENUM('pending','accepted','declined','approved','not_selected','withdrawn') NOT NULL DEFAULT 'pending',
  rate          DECIMAL(12,4) NOT NULL DEFAULT 0,
  unit          VARCHAR(30) NOT NULL DEFAULT 'Word',
  volume        DECIMAL(14,2) NOT NULL DEFAULT 0,
  currency      CHAR(3) NOT NULL DEFAULT 'USD',
  message       TEXT NULL,
  respond_by    DATETIME NULL,
  vendor_rate   DECIMAL(12,4) NULL,       -- a different rate the vendor proposed
  vendor_note   TEXT NULL,
  emailed_at    DATETIME NULL,
  responded_at  DATETIME NULL,
  created_by    INT UNSIGNED NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY (task_id, vendor_id),
  INDEX (vendor_id, status),
  CONSTRAINT fk_offers_task   FOREIGN KEY (task_id)   REFERENCES project_tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_offers_vendor FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,
  CONSTRAINT fk_offers_user   FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Portal links: only a hash of each token is kept.
CREATE TABLE IF NOT EXISTS vendor_portal_tokens (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  vendor_id     INT UNSIGNED NOT NULL,
  token_hash    CHAR(64) NOT NULL,
  expires_at    DATETIME NOT NULL,
  last_used_at  DATETIME NULL,
  revoked_at    DATETIME NULL,
  created_by    INT UNSIGNED NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY (token_hash),
  INDEX (vendor_id),
  CONSTRAINT fk_vpt_vendor FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE,
  CONSTRAINT fk_vpt_user   FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE project_tasks ADD COLUMN delivered_at DATETIME NULL, ADD COLUMN delivery_note TEXT NULL;

INSERT IGNORE INTO settings (k, v) VALUES ('portal_days', '30');

-- Sample cases on the sample clients.
INSERT INTO cases (case_no, title, category, priority, status, case_date, due_date, description, client_action, internal_action, reply, result, client_id, project_id, created_by, assigned_to, completed_at)
  SELECT 1, 'Inconsistent term for “adverse event” in Spanish ICF', 'Quality issue', 'high', 'completed', CURDATE() - INTERVAL 20 DAY, CURDATE() - INTERVAL 13 DAY,
         'The client found two different translations for “adverse event” across the informed consent form.',
         'Client asked for a corrected file and confirmation of the approved term.', 'Reviewer to update the termbase and recheck all files in the batch.',
         'We corrected the file within 24 hours and added the approved term to your glossary.', 'Corrected file accepted. Termbase updated.',
         c.id, (SELECT p.id FROM projects p WHERE p.client_id = c.id ORDER BY p.id LIMIT 1), c.owner_id, c.owner_id, NOW() - INTERVAL 12 DAY
    FROM clients c WHERE c.is_sample = 1 AND c.lead_status = 'converted' ORDER BY c.id LIMIT 1;
INSERT INTO cases (case_no, title, category, priority, status, case_date, due_date, description, client_action, client_id, created_by, assigned_to)
  SELECT 2, 'Request for certified copies of the device IFU translation', 'Client complaint', 'normal', 'open', CURDATE() - INTERVAL 2 DAY, CURDATE() + INTERVAL 5 DAY,
         'Client says the certificate of accuracy was missing from the delivery.', 'Wants the certificate before submitting to the notified body.',
         c.id, c.owner_id, c.owner_id
    FROM clients c WHERE c.is_sample = 1 AND c.lead_status = 'converted' ORDER BY c.id LIMIT 1 OFFSET 1;

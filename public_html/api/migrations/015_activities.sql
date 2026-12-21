-- 015: activity timeline and follow-ups (calls, emails, meetings, to-dos, and
-- automatic events), quote rejection reasons, and a "Lost reasons" list.

CREATE TABLE IF NOT EXISTS activities (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  client_id   INT UNSIGNED NULL,
  vendor_id   INT UNSIGNED NULL,
  quote_id    INT UNSIGNED NULL,
  project_id  INT UNSIGNED NULL,
  invoice_id  INT UNSIGNED NULL,
  kind        ENUM('call','email','meeting','note','follow_up','event') NOT NULL,
  subject     VARCHAR(200) NOT NULL,
  body        TEXT NULL,
  due_at      DATETIME NULL,
  done_at     DATETIME NULL,
  assigned_to INT UNSIGNED NULL,
  created_by  INT UNSIGNED NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_act_client (client_id, created_at),
  INDEX idx_act_vendor (vendor_id, created_at),
  INDEX idx_act_due (assigned_to, done_at, due_at),
  CONSTRAINT fk_act_client  FOREIGN KEY (client_id)  REFERENCES clients(id)  ON DELETE CASCADE,
  CONSTRAINT fk_act_vendor  FOREIGN KEY (vendor_id)  REFERENCES vendors(id)  ON DELETE CASCADE,
  CONSTRAINT fk_act_quote   FOREIGN KEY (quote_id)   REFERENCES quotes(id)   ON DELETE SET NULL,
  CONSTRAINT fk_act_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  CONSTRAINT fk_act_invoice FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL,
  CONSTRAINT fk_act_assigned FOREIGN KEY (assigned_to) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_act_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE quotes ADD COLUMN lost_reason VARCHAR(100) NULL AFTER closed_at,
                   ADD COLUMN lost_note VARCHAR(500) NULL AFTER lost_reason;

ALTER TABLE lookups MODIFY kind ENUM('lead_source','company_type','industry','company_class','lost_reason') NOT NULL;

INSERT IGNORE INTO lookups (kind, name) VALUES
  ('lost_reason', 'Price too high'), ('lost_reason', 'Deadline too tight'),
  ('lost_reason', 'Chose another provider'), ('lost_reason', 'No response from client'),
  ('lost_reason', 'Project cancelled'), ('lost_reason', 'Other');

-- History so far, so timelines are not empty after the update.
INSERT INTO activities (client_id, kind, subject, created_by, created_at)
  SELECT id, 'event', 'Added to the CRM', created_by, created_at FROM clients;
INSERT INTO activities (client_id, kind, subject, created_by, created_at)
  SELECT id, 'event', 'Lead converted to client', NULL, converted_at FROM clients WHERE converted_at > created_at + INTERVAL 1 MINUTE;
INSERT INTO activities (client_id, quote_id, kind, subject, created_by, created_at)
  SELECT client_id, id, 'event', CONCAT('Quote ', quote_no, ' created'), created_by, created_at FROM quotes;
INSERT INTO activities (client_id, quote_id, kind, subject, created_at)
  SELECT client_id, id, 'event', CONCAT('Quote ', quote_no, IF(status = 'accepted', ' accepted', ' rejected')), closed_at
    FROM quotes WHERE status IN ('accepted','rejected') AND closed_at IS NOT NULL;
INSERT INTO activities (client_id, vendor_id, invoice_id, kind, subject, created_by, created_at)
  SELECT client_id, vendor_id, id, 'event', CONCAT(IF(kind = 'client', 'Invoice ', 'Vendor invoice '), invoice_no, ' created'), created_by, created_at FROM invoices;
INSERT INTO activities (client_id, vendor_id, invoice_id, kind, subject, created_at)
  SELECT client_id, vendor_id, id, 'event', CONCAT(IF(kind = 'client', 'Invoice ', 'Vendor invoice '), invoice_no, ' paid'), TIMESTAMP(paid_date, '12:00:00')
    FROM invoices WHERE status = 'paid' AND paid_date IS NOT NULL;

-- Sample follow-ups and logged calls on the sample clients (removed with them).
INSERT INTO activities (client_id, kind, subject, body, due_at, assigned_to, created_by, created_at)
  SELECT c.id, 'follow_up', 'Call back about the next clinical trial batch', 'They expect new site documents next month.',
         TIMESTAMP(CURDATE() + INTERVAL 1 DAY, '10:00:00'), c.owner_id, c.owner_id, NOW() - INTERVAL 3 DAY
    FROM clients c WHERE c.is_sample = 1 AND c.lead_status = 'converted' ORDER BY c.id LIMIT 1;
INSERT INTO activities (client_id, kind, subject, due_at, assigned_to, created_by, created_at)
  SELECT c.id, 'follow_up', 'Send updated rate card', TIMESTAMP(CURDATE() - INTERVAL 2 DAY, '15:00:00'), c.owner_id, c.owner_id, NOW() - INTERVAL 6 DAY
    FROM clients c WHERE c.is_sample = 1 AND c.lead_status = 'converted' ORDER BY c.id LIMIT 1 OFFSET 1;
INSERT INTO activities (client_id, kind, subject, due_at, assigned_to, created_by, created_at)
  SELECT c.id, 'follow_up', 'Follow up on the introduction email', TIMESTAMP(CURDATE(), '16:00:00'), c.owner_id, c.owner_id, NOW() - INTERVAL 2 DAY
    FROM clients c WHERE c.is_sample = 1 AND c.lead_status <> 'converted' ORDER BY c.id LIMIT 1;
INSERT INTO activities (client_id, kind, subject, body, created_by, created_at)
  SELECT c.id, 'call', 'Intro call with the procurement team', 'Interested in Arabic and French for patient leaflets. Asked for a quote.',
         c.owner_id, NOW() - INTERVAL 9 DAY
    FROM clients c WHERE c.is_sample = 1 ORDER BY c.id LIMIT 2;
INSERT INTO activities (client_id, kind, subject, created_by, created_at, done_at, due_at, assigned_to)
  SELECT c.id, 'follow_up', 'Confirm receipt of the signed NDA', c.owner_id, NOW() - INTERVAL 12 DAY, NOW() - INTERVAL 10 DAY,
         NOW() - INTERVAL 10 DAY, c.owner_id
    FROM clients c WHERE c.is_sample = 1 ORDER BY c.id LIMIT 1;

UPDATE quotes q JOIN clients c ON c.id = q.client_id SET q.lost_reason = 'Price too high'
 WHERE q.status = 'rejected' AND c.is_sample = 1 AND q.lost_reason IS NULL;

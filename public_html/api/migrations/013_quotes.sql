-- 013: quotes replace deals. Each deal becomes a quote with the same client,
-- title, notes and value (as one "As quoted" line). Stages map to statuses:
-- new lead / contacted -> draft, quote sent -> sent, negotiation -> negotiation,
-- won -> accepted, lost -> rejected. Projects made from won deals keep the link.

RENAME TABLE deals TO quotes;

ALTER TABLE quotes
  ADD COLUMN quote_no      VARCHAR(40) NULL AFTER id,
  ADD COLUMN contact_id    INT UNSIGNED NULL AFTER client_id,
  ADD COLUMN status        ENUM('draft','sent','negotiation','accepted','rejected') NOT NULL DEFAULT 'draft' AFTER title,
  ADD COLUMN issue_date    DATE NULL AFTER status,
  CHANGE expected_close valid_until DATE NULL,
  ADD COLUMN currency      CHAR(3) NULL,                          -- NULL means the main currency
  ADD COLUMN exchange_rate DECIMAL(14,6) NOT NULL DEFAULT 1,      -- 1 unit of the quote currency in the main currency
  ADD COLUMN tax_rate      DECIMAL(5,2)  NOT NULL DEFAULT 0,
  ADD COLUMN subtotal      DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN tax_amount    DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN total         DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN terms         TEXT NULL,                             -- printed on the quote
  ADD COLUMN sent_at       DATETIME NULL,
  ADD COLUMN created_by    INT UNSIGNED NULL;

UPDATE quotes SET
  status = CASE stage WHEN 'quote_sent' THEN 'sent' WHEN 'negotiation' THEN 'negotiation'
                      WHEN 'won' THEN 'accepted' WHEN 'lost' THEN 'rejected' ELSE 'draft' END,
  subtotal = value, total = value, issue_date = DATE(created_at),
  sent_at = IF(stage IN ('quote_sent','negotiation','won','lost'), updated_at, NULL);

SET @n := 0;
UPDATE quotes SET quote_no = CONCAT('Q-', YEAR(created_at), '-', LPAD(@n := @n + 1, 4, '0')) ORDER BY id;

CREATE TABLE IF NOT EXISTS quote_lines (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  quote_id    INT UNSIGNED NOT NULL,
  position    SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  source_lang VARCHAR(60) NULL,
  target_lang VARCHAR(60) NULL,
  service     VARCHAR(80) NOT NULL,
  unit        VARCHAR(30) NOT NULL,
  rate        DECIMAL(12,4) NOT NULL DEFAULT 0,
  volume      DECIMAL(14,2) NOT NULL DEFAULT 0,
  amount      DECIMAL(14,2) NOT NULL DEFAULT 0,
  INDEX (quote_id),
  CONSTRAINT fk_qlines_quote FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO quote_lines (quote_id, position, service, unit, rate, volume, amount)
  SELECT id, 0, 'As quoted', 'Project', value, 1, value FROM quotes WHERE value <> 0;

ALTER TABLE quotes
  DROP COLUMN stage,
  DROP COLUMN value,
  MODIFY quote_no VARCHAR(40) NOT NULL,
  ADD UNIQUE KEY uq_quote_no (quote_no),
  ADD INDEX (status),
  ADD CONSTRAINT fk_quotes_contact FOREIGN KEY (contact_id) REFERENCES client_contacts(id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_quotes_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE projects DROP FOREIGN KEY fk_projects_deal;
ALTER TABLE projects CHANGE deal_id quote_id INT UNSIGNED NULL;
ALTER TABLE projects ADD CONSTRAINT fk_projects_quote FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE SET NULL;

INSERT IGNORE INTO settings (k, v) VALUES
  ('quote_valid_days', '30'),
  ('quote_terms', 'Prices are valid until the date shown. Deadlines are confirmed when the quote is accepted and the files are received.');

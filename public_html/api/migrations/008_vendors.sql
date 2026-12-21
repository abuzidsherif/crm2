-- 008: vendors (freelance linguists and agencies), their rates, and on each
-- task: the vendor, what we pay them, and a quality rating.

CREATE TABLE IF NOT EXISTS vendors (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name            VARCHAR(160) NOT NULL,
  company         VARCHAR(160) NULL,
  vendor_type     ENUM('freelancer','company') NOT NULL DEFAULT 'freelancer',
  status          ENUM('approved','testing','inactive') NOT NULL DEFAULT 'testing',
  email           VARCHAR(190) NULL,
  mobile_phone    VARCHAR(60)  NULL,
  office_phone    VARCHAR(60)  NULL,
  country         VARCHAR(80)  NULL,
  native_language VARCHAR(60)  NULL,
  address         VARCHAR(500) NULL,
  billing_address VARCHAR(500) NULL,
  website         VARCHAR(255) NULL,
  linkedin        VARCHAR(255) NULL,
  currency        CHAR(3) NULL,
  payment_method  VARCHAR(60)  NULL,
  payment_details TEXT NULL,          -- shown to admins only
  notes           TEXT NULL,
  is_sample       TINYINT(1) NOT NULL DEFAULT 0,
  created_by      INT UNSIGNED NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX (status), INDEX (name),
  CONSTRAINT fk_vendors_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS vendor_rates (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  vendor_id   INT UNSIGNED NOT NULL,
  source_lang VARCHAR(60) NOT NULL,
  target_lang VARCHAR(60) NOT NULL,
  service     VARCHAR(80) NOT NULL DEFAULT '',
  unit        VARCHAR(30) NULL,
  rate        DECIMAL(12,4) NULL,
  currency    CHAR(3) NULL,
  UNIQUE KEY uq_vendor_rate (vendor_id, source_lang, target_lang, service),
  INDEX (source_lang, target_lang),
  CONSTRAINT fk_vrates_vendor FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE project_tasks
  ADD COLUMN vendor_id     INT UNSIGNED NULL AFTER assignee_name,
  ADD COLUMN vendor_unit   VARCHAR(30) NULL,
  ADD COLUMN vendor_rate   DECIMAL(12,4) NULL,
  ADD COLUMN vendor_volume DECIMAL(14,2) NULL,
  ADD COLUMN vendor_cost   DECIMAL(14,2) NULL,   -- in the project's currency
  ADD COLUMN rating        TINYINT UNSIGNED NULL, -- 1 to 5
  ADD INDEX (vendor_id),
  ADD CONSTRAINT fk_tasks_vendor FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE SET NULL;
